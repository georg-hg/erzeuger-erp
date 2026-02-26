const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { naechsteNummer } = require('../middleware/errorHandler');
const PDFDocument = require('pdfkit');

router.use(authenticate);

// ============================================================
// LIEFERSCHEINE
// ============================================================

router.get('/lieferscheine', async (req, res, next) => {
  try {
    const { kunden_id, status, von, bis } = req.query;
    let sql = `
      SELECT ls.*, k.firmenname AS kunden_name, ps.bezeichnung AS packstelle_name,
             lp.plan_nr,
             COUNT(pos.id) AS positionen_anzahl,
             COALESCE(SUM(pos.gesamtpreis), 0) AS gesamtbetrag
      FROM lieferscheine ls
      JOIN kunden k ON ls.kunden_id = k.id
      LEFT JOIN packstellen ps ON ls.packstelle_id = ps.id
      LEFT JOIN lieferplaene lp ON ls.lieferplan_id = lp.id
      LEFT JOIN lieferschein_positionen pos ON pos.lieferschein_id = ls.id
      WHERE 1=1`;
    const params = [];
    if (kunden_id) { params.push(kunden_id); sql += ` AND ls.kunden_id = $${params.length}`; }
    if (status)    { params.push(status);    sql += ` AND ls.status = $${params.length}`; }
    if (von)       { params.push(von);       sql += ` AND ls.lieferdatum >= $${params.length}`; }
    if (bis)       { params.push(bis);       sql += ` AND ls.lieferdatum <= $${params.length}`; }
    sql += ' GROUP BY ls.id, k.firmenname, ps.bezeichnung, lp.plan_nr ORDER BY ls.lieferdatum DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/lieferscheine/:id', async (req, res, next) => {
  try {
    const ls = await db.query(
      `SELECT ls.*, k.firmenname AS kunden_name, k.adresse AS kunden_adresse,
              ps.bezeichnung AS packstelle_name
       FROM lieferscheine ls
       JOIN kunden k ON ls.kunden_id = k.id
       LEFT JOIN packstellen ps ON ls.packstelle_id = ps.id
       WHERE ls.id = $1`,
      [req.params.id]
    );
    if (ls.rows.length === 0) return res.status(404).json({ error: 'Lieferschein nicht gefunden.' });

    const positionen = await db.query(
      `SELECT pos.*, pr.bezeichnung AS produkt_name, s.sortenname,
              b.betrieb_name AS bauer_name
       FROM lieferschein_positionen pos
       JOIN produkte pr ON pos.produkt_id = pr.id
       LEFT JOIN sorten s ON pos.sorte_id = s.id
       LEFT JOIN bauern b ON pos.bauer_id = b.id
       WHERE pos.lieferschein_id = $1 ORDER BY pr.bezeichnung`,
      [req.params.id]
    );
    res.json({ ...ls.rows[0], positionen: positionen.rows });
  } catch (err) { next(err); }
});

router.post('/lieferscheine', async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { kunden_id, packstelle_id, lieferplan_id, lieferdatum, fahrer,
            kennzeichen, bemerkung, positionen } = req.body;
    const ls_nr = await naechsteNummer(client, 'LIEFERSCHEIN');

    // Lieferplan-Validierung: muss AKTIV sein wenn angegeben
    if (lieferplan_id) {
      const plan = await client.query(
        'SELECT status FROM lieferplaene WHERE id=$1', [lieferplan_id]
      );
      if (plan.rows.length === 0) throw { status: 404, message: 'Lieferplan nicht gefunden.' };
      if (plan.rows[0].status !== 'AKTIV') {
        throw { status: 400, message: `Lieferschein kann nur aus einem AKTIV-Lieferplan erstellt werden (aktuell: ${plan.rows[0].status}).` };
      }
    }

    const ls = await client.query(
      `INSERT INTO lieferscheine (ls_nr, kunden_id, packstelle_id, lieferplan_id,
        lieferdatum, fahrer, kennzeichen, bemerkung, erstellt_von)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [ls_nr, kunden_id, packstelle_id, lieferplan_id || null, lieferdatum,
       fahrer, kennzeichen, bemerkung, req.user.id]
    );

    // Lieferplan → GELIEFERT setzen
    if (lieferplan_id) {
      await client.query(
        `UPDATE lieferplaene SET status='GELIEFERT', geaendert_am=NOW() WHERE id=$1`,
        [lieferplan_id]
      );
    }

    for (const pos of (positionen || [])) {
      await client.query(
        `INSERT INTO lieferschein_positionen
           (lieferschein_id, bauer_id, produkt_id, sorte_id, menge_kg, einheit, preis_je_einheit, charge)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [ls.rows[0].id, pos.bauer_id, pos.produkt_id, pos.sorte_id,
         pos.menge_kg, pos.einheit || 'kg', pos.preis_je_einheit, pos.charge]
      );

      // Automatisch Auslagerung buchen, falls lagerort_id übergeben
      if (pos.lagerort_id) {
        await client.query(
          `INSERT INTO lagerbewegungen
             (lagerort_id, bauer_id, produkt_id, sorte_id, bewegungsart, menge_kg, charge,
              referenz_typ, referenz_id, erstellt_von)
           VALUES ($1,$2,$3,$4,'AUSLAGERUNG',$5,$6,'LIEFERSCHEIN',$7,$8)`,
          [pos.lagerort_id, pos.bauer_id, pos.produkt_id, pos.sorte_id,
           -Math.abs(pos.menge_kg), pos.charge, ls.rows[0].id, req.user.id]
        );
        // Lagerbestand anpassen
        await client.query(
          `UPDATE lagerbestand SET menge_kg = menge_kg - $1, geaendert_am = NOW()
           WHERE lagerort_id=$2 AND bauer_id=$3 AND produkt_id=$4 AND COALESCE(sorte_id,0)=COALESCE($5,0)`,
          [Math.abs(pos.menge_kg), pos.lagerort_id, pos.bauer_id, pos.produkt_id, pos.sorte_id]
        );
      }
    }
    await client.query('COMMIT');
    res.status(201).json(ls.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
});

// PDF-Lieferschein generieren
router.get('/lieferscheine/:id/pdf', async (req, res, next) => {
  try {
    const ls = await db.query(
      `SELECT ls.*, k.firmenname, k.adresse AS kunden_adresse, k.plz, k.ort
       FROM lieferscheine ls JOIN kunden k ON ls.kunden_id = k.id WHERE ls.id = $1`,
      [req.params.id]
    );
    if (ls.rows.length === 0) return res.status(404).json({ error: 'Lieferschein nicht gefunden.' });

    const positionen = await db.query(
      `SELECT pos.*, pr.bezeichnung AS produkt_name, s.sortenname
       FROM lieferschein_positionen pos
       JOIN produkte pr ON pos.produkt_id = pr.id
       LEFT JOIN sorten s ON pos.sorte_id = s.id
       WHERE pos.lieferschein_id = $1`,
      [req.params.id]
    );

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename=lieferschein-${ls.rows[0].ls_nr}.pdf`);
    doc.pipe(res);

    const data = ls.rows[0];
    doc.fontSize(20).text('Lieferschein', { align: 'center' });
    doc.moveDown();
    doc.fontSize(12).text(`Lieferschein-Nr.: ${data.ls_nr}`);
    doc.text(`Datum: ${new Date(data.lieferdatum).toLocaleDateString('de-DE')}`);
    doc.moveDown();
    doc.text(`Kunde: ${data.firmenname}`);
    doc.text(`Adresse: ${data.kunden_adresse || ''}, ${data.plz || ''} ${data.ort || ''}`);
    doc.moveDown();

    // Tabellenkopf
    doc.font('Helvetica-Bold');
    doc.text('Produkt', 50, doc.y, { width: 180, continued: true });
    doc.text('Sorte', { width: 120, continued: true });
    doc.text('Menge (kg)', { width: 100, continued: true });
    doc.text('Preis/kg', { width: 80, continued: true });
    doc.text('Gesamt', { width: 80 });
    doc.font('Helvetica');
    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(0.3);

    let gesamt = 0;
    for (const pos of positionen.rows) {
      const zeile_y = doc.y;
      doc.text(pos.produkt_name, 50, zeile_y, { width: 180, continued: true });
      doc.text(pos.sortenname || '', { width: 120, continued: true });
      doc.text(`${parseFloat(pos.menge_kg).toFixed(2)}`, { width: 100, continued: true });
      doc.text(`${parseFloat(pos.preis_je_einheit).toFixed(4)} €`, { width: 80, continued: true });
      doc.text(`${parseFloat(pos.gesamtpreis).toFixed(2)} €`, { width: 80 });
      gesamt += parseFloat(pos.gesamtpreis);
    }

    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').text(`Gesamt: ${gesamt.toFixed(2)} € (netto)`, { align: 'right' });

    if (data.fahrer) {
      doc.moveDown();
      doc.font('Helvetica').fontSize(10);
      doc.text(`Fahrer: ${data.fahrer}  |  Kennzeichen: ${data.kennzeichen || '-'}`);
    }

    doc.end();
  } catch (err) { next(err); }
});

// ============================================================
// REKLAMATIONEN
// ============================================================

router.get('/reklamationen', async (req, res, next) => {
  try {
    const { kunden_id, status } = req.query;
    let sql = `
      SELECT r.*, k.firmenname AS kunden_name,
             ls.ls_nr AS lieferschein_nr
      FROM reklamationen r
      JOIN kunden k ON r.kunden_id = k.id
      LEFT JOIN lieferscheine ls ON r.lieferschein_id = ls.id
      WHERE 1=1`;
    const params = [];
    if (kunden_id) { params.push(kunden_id); sql += ` AND r.kunden_id = $${params.length}`; }
    if (status)    { params.push(status);    sql += ` AND r.status = $${params.length}`; }
    sql += ' ORDER BY r.datum DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/reklamationen', async (req, res, next) => {
  try {
    const { lieferschein_id, kunden_id, datum, grund, menge_kg, betrag } = req.body;
    const rekla_nr = await naechsteNummer(db, 'REKLAMATION');
    const result = await db.query(
      `INSERT INTO reklamationen (rekla_nr, lieferschein_id, kunden_id, datum, grund, menge_kg, betrag, erstellt_von)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [rekla_nr, lieferschein_id, kunden_id, datum, grund, menge_kg, betrag, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/reklamationen/:id', async (req, res, next) => {
  try {
    const { status, massnahme } = req.body;
    const result = await db.query(
      `UPDATE reklamationen SET status=$1, massnahme=$2, geaendert_am=NOW() WHERE id=$3 RETURNING *`,
      [status, massnahme, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Reklamation nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

module.exports = router;

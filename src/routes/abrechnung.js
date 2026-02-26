const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { naechsteNummer } = require('../middleware/errorHandler');
const PDFDocument = require('pdfkit');

router.use(authenticate);

// ============================================================
// RECHNUNGEN
// ============================================================

router.get('/rechnungen', async (req, res, next) => {
  try {
    const { kunden_id, status, von, bis } = req.query;
    const mid = req.user.mandant_id || 1;
    let sql = `
      SELECT r.*, k.firmenname AS kunden_name
      FROM rechnungen r JOIN kunden k ON r.kunden_id = k.id
      WHERE r.mandant_id = $1`;
    const params = [mid];
    if (kunden_id) { params.push(kunden_id); sql += ` AND r.kunden_id = $${params.length}`; }
    if (status)    { params.push(status);    sql += ` AND r.status = $${params.length}`; }
    if (von)       { params.push(von);       sql += ` AND r.rechnungsdatum >= $${params.length}`; }
    if (bis)       { params.push(bis);       sql += ` AND r.rechnungsdatum <= $${params.length}`; }
    sql += ' ORDER BY r.rechnungsdatum DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/rechnungen/:id', async (req, res, next) => {
  try {
    const rechnung = await db.query(
      `SELECT r.*, k.firmenname, k.adresse, k.plz, k.ort, k.ust_id AS kunden_ust_id,
              k.zahlungsziel, k.skonto_prozent
       FROM rechnungen r JOIN kunden k ON r.kunden_id = k.id WHERE r.id = $1`,
      [req.params.id]
    );
    if (rechnung.rows.length === 0) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });

    const positionen = await db.query(
      `SELECT rp.*, ls.ls_nr AS lieferschein_nr
       FROM rechnungspositionen rp
       LEFT JOIN lieferscheine ls ON rp.lieferschein_id = ls.id
       WHERE rp.rechnungs_id = $1`,
      [req.params.id]
    );
    res.json({ ...rechnung.rows[0], positionen: positionen.rows });
  } catch (err) { next(err); }
});

router.post('/rechnungen', authorize('admin', 'manager'), async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { kunden_id, rechnungsdatum, positionen, bemerkung } = req.body;

    // Zahlungsziel aus Kundendaten holen
    const kunde = await client.query('SELECT zahlungsziel FROM kunden WHERE id = $1', [kunden_id]);
    if (kunde.rows.length === 0) throw { status: 404, message: 'Kunde nicht gefunden.' };

    const zahlungsziel = kunde.rows[0].zahlungsziel || 30;
    const faelligkeitsdatum = new Date(rechnungsdatum);
    faelligkeitsdatum.setDate(faelligkeitsdatum.getDate() + zahlungsziel);

    const netto = positionen.reduce((s, p) => s + parseFloat(p.nettobetrag), 0);
    const mwst  = positionen.reduce((s, p) => s + (parseFloat(p.nettobetrag) * parseFloat(p.mwst_satz || 10) / 100), 0);
    const brutto = netto + mwst;

    const rechnungs_nr = await naechsteNummer(client, 'RECHNUNG');
    const rechnung = await client.query(
      `INSERT INTO rechnungen (rechnungs_nr, kunden_id, rechnungsdatum, faelligkeitsdatum,
        nettobetrag, mwst_betrag, bruttobetrag, bemerkung, erstellt_von, mandant_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [rechnungs_nr, kunden_id, rechnungsdatum, faelligkeitsdatum.toISOString().split('T')[0],
       netto.toFixed(2), mwst.toFixed(2), brutto.toFixed(2), bemerkung, req.user.id,
       req.user.mandant_id || 1]
    );

    for (const pos of positionen) {
      await client.query(
        `INSERT INTO rechnungspositionen
           (rechnungs_id, lieferschein_id, beschreibung, menge, einheit, preis_je_einheit, nettobetrag, mwst_satz)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [rechnung.rows[0].id, pos.lieferschein_id, pos.beschreibung, pos.menge,
         pos.einheit || 'kg', pos.preis_je_einheit, pos.nettobetrag, pos.mwst_satz || 7]
      );
      // Lieferschein als verrechnet markieren + Lieferplan auf ABGERECHNET setzen
      if (pos.lieferschein_id) {
        await client.query(
          `UPDATE lieferscheine SET status='VERRECHNET', geaendert_am=NOW() WHERE id=$1`,
          [pos.lieferschein_id]
        );
        // Zugehörigen Lieferplan auf ABGERECHNET setzen
        await client.query(
          `UPDATE lieferplaene SET status='ABGERECHNET', geaendert_am=NOW()
           WHERE id = (SELECT lieferplan_id FROM lieferscheine WHERE id=$1)
             AND status = 'GELIEFERT'`,
          [pos.lieferschein_id]
        );
      }
    }
    await client.query('COMMIT');
    res.status(201).json(rechnung.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
});

// Status-Workflow: ENTWURF → FREIGEGEBEN → BEZAHLT | STORNIERT | GEMAHNT
router.put('/rechnungen/:id/status', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { status, notiz } = req.body;
    const erlaubt = ['ENTWURF','FREIGEGEBEN','BEZAHLT','STORNIERT','GEMAHNT','TEILBEZAHLT'];
    if (!erlaubt.includes(status)) return res.status(400).json({ error: 'Ungültiger Status.' });
    const mid = req.user.mandant_id || 1;
    const result = await db.query(
      `UPDATE rechnungen SET status=$1, geaendert_am=NOW()
       WHERE id=$2 AND mandant_id=$3 RETURNING *`,
      [status, req.params.id, mid]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/rechnungen/:id/bezahlt', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { bezahlt_am, bezahlter_betrag } = req.body;
    const result = await db.query(
      `UPDATE rechnungen SET status='BEZAHLT', bezahlt_am=$1, bezahlter_betrag=$2,
       geaendert_am=NOW() WHERE id=$3 RETURNING *`,
      [bezahlt_am, bezahlter_betrag, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// PDF-Rechnung
router.get('/rechnungen/:id/pdf', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT r.*, k.firmenname, k.adresse AS k_adresse, k.plz, k.ort, k.ust_id AS k_ust_id
       FROM rechnungen r JOIN kunden k ON r.kunden_id = k.id WHERE r.id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });

    const positionen = await db.query(
      `SELECT * FROM rechnungspositionen WHERE rechnungs_id = $1`, [req.params.id]
    );

    const d = rows[0];
    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename=rechnung-${d.rechnungs_nr}.pdf`);
    doc.pipe(res);

    doc.fontSize(20).text('Rechnung', { align: 'right' });
    doc.fontSize(10).text(`Rechnungs-Nr.: ${d.rechnungs_nr}`, { align: 'right' });
    doc.text(`Datum: ${new Date(d.rechnungsdatum).toLocaleDateString('de-DE')}`, { align: 'right' });
    doc.text(`Fällig bis: ${new Date(d.faelligkeitsdatum).toLocaleDateString('de-DE')}`, { align: 'right' });
    doc.moveDown();
    doc.fontSize(12).text(d.firmenname);
    doc.fontSize(10).text(`${d.k_adresse || ''}`);
    doc.text(`${d.plz || ''} ${d.ort || ''}`);
    if (d.k_ust_id) doc.text(`USt-IdNr.: ${d.k_ust_id}`);
    doc.moveDown(2);

    doc.font('Helvetica-Bold');
    doc.text('Beschreibung', 50, doc.y, { width: 250, continued: true });
    doc.text('Menge', { width: 80, continued: true });
    doc.text('Preis', { width: 80, continued: true });
    doc.text('MwSt.', { width: 60, continued: true });
    doc.text('Betrag', { width: 80 });
    doc.font('Helvetica');
    doc.moveTo(50, doc.y + 3).lineTo(545, doc.y + 3).stroke();
    doc.moveDown();

    for (const pos of positionen.rows) {
      doc.text(pos.beschreibung, 50, doc.y, { width: 250, continued: true });
      doc.text(`${pos.menge} ${pos.einheit}`, { width: 80, continued: true });
      doc.text(`${parseFloat(pos.preis_je_einheit).toFixed(4)} €`, { width: 80, continued: true });
      doc.text(`${pos.mwst_satz}%`, { width: 60, continued: true });
      doc.text(`${parseFloat(pos.nettobetrag).toFixed(2)} €`, { width: 80 });
    }

    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(0.5);
    doc.font('Helvetica-Bold');
    doc.text(`Nettobetrag: ${parseFloat(d.nettobetrag).toFixed(2)} €`, { align: 'right' });
    doc.font('Helvetica');
    doc.text(`MwSt.: ${parseFloat(d.mwst_betrag).toFixed(2)} €`, { align: 'right' });
    doc.font('Helvetica-Bold');
    doc.text(`Bruttobetrag: ${parseFloat(d.bruttobetrag).toFixed(2)} €`, { align: 'right' });
    doc.end();
  } catch (err) { next(err); }
});

// ============================================================
// GUTSCHRIFTEN
// ============================================================

router.get('/gutschriften', async (req, res, next) => {
  try {
    const { kunden_id } = req.query;
    const mid = req.user.mandant_id || 1;
    let sql = `SELECT g.*, k.firmenname FROM gutschriften g JOIN kunden k ON g.kunden_id = k.id
               WHERE g.mandant_id = $1`;
    const params = [mid];
    if (kunden_id) { params.push(kunden_id); sql += ` AND g.kunden_id = $${params.length}`; }
    sql += ' ORDER BY g.datum DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/gutschriften', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { rechnungs_id, reklamation_id, kunden_id, datum, nettobetrag, mwst_satz, grund } = req.body;
    const mwst = parseFloat(nettobetrag) * parseFloat(mwst_satz || 7) / 100;
    const brutto = parseFloat(nettobetrag) + mwst;
    const gutschrift_nr = await naechsteNummer(db, 'GUTSCHRIFT');
    const result = await db.query(
      `INSERT INTO gutschriften (gutschrift_nr, rechnungs_id, reklamation_id, kunden_id, datum,
        nettobetrag, mwst_betrag, bruttobetrag, grund, erstellt_von, mandant_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [gutschrift_nr, rechnungs_id || null, reklamation_id || null, kunden_id, datum,
       nettobetrag, mwst.toFixed(2), brutto.toFixed(2), grund, req.user.id,
       req.user.mandant_id || 1]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// Status-Workflow Gutschriften: ENTWURF → FREIGEGEBEN | STORNIERT
router.put('/gutschriften/:id/status', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { status } = req.body;
    const erlaubt = ['ENTWURF','FREIGEGEBEN','STORNIERT'];
    if (!erlaubt.includes(status)) return res.status(400).json({ error: 'Ungültiger Status.' });
    const mid = req.user.mandant_id || 1;
    const result = await db.query(
      `UPDATE gutschriften SET status=$1, geaendert_am=NOW()
       WHERE id=$2 AND mandant_id=$3 RETURNING *`,
      [status, req.params.id, mid]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Gutschrift nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// BAUERNABRECHNUNG
// ============================================================

router.get('/bauernabrechnung', async (req, res, next) => {
  try {
    const { bauer_id, status, jahr } = req.query;
    const mid = req.user.mandant_id || 1;
    let sql = `
      SELECT ba.*, b.betrieb_name, b.nachname AS bauer_nachname
      FROM bauernabrechnung ba JOIN bauern b ON ba.bauer_id = b.id
      WHERE ba.mandant_id = $1`;
    const params = [mid];
    if (bauer_id) { params.push(bauer_id); sql += ` AND ba.bauer_id = $${params.length}`; }
    if (status)   { params.push(status);   sql += ` AND ba.status = $${params.length}`; }
    if (jahr)     { params.push(jahr);     sql += ` AND EXTRACT(YEAR FROM ba.periode_von) = $${params.length}`; }
    sql += ' ORDER BY ba.periode_von DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

// Status-Workflow Bauernabrechnung
router.put('/bauernabrechnung/:id/status', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { status } = req.body;
    const erlaubt = ['ENTWURF','FREIGEGEBEN','BEZAHLT','STORNIERT'];
    if (!erlaubt.includes(status)) return res.status(400).json({ error: 'Ungültiger Status.' });
    const mid = req.user.mandant_id || 1;
    const result = await db.query(
      `UPDATE bauernabrechnung SET status=$1, geaendert_am=NOW()
       WHERE id=$2 AND mandant_id=$3 RETURNING *`,
      [status, req.params.id, mid]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Abrechnung nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.post('/bauernabrechnung', authorize('admin', 'manager'), async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { bauer_id, periode_von, periode_bis } = req.body;

    // Lieferschein-Positionen des Bauern im Zeitraum ermitteln
    const positionen = await client.query(
      `SELECT lsp.*, pr.id AS prod_id, s.id AS sort_id,
              bp.preis AS bauernpreis
       FROM lieferschein_positionen lsp
       JOIN lieferscheine ls ON lsp.lieferschein_id = ls.id
       JOIN produkte pr ON lsp.produkt_id = pr.id
       LEFT JOIN sorten s ON lsp.sorte_id = s.id
       LEFT JOIN LATERAL (
         SELECT preis FROM bauernpreise bp2
         WHERE bp2.produkt_id = lsp.produkt_id
           AND (bp2.sorte_id = lsp.sorte_id OR bp2.sorte_id IS NULL)
           AND bp2.gueltig_ab <= ls.lieferdatum
           AND (bp2.gueltig_bis IS NULL OR bp2.gueltig_bis >= ls.lieferdatum)
         ORDER BY bp2.sorte_id DESC NULLS LAST, bp2.gueltig_ab DESC LIMIT 1
       ) bp ON true
       WHERE lsp.bauer_id = $1
         AND ls.lieferdatum BETWEEN $2 AND $3
         AND ls.status != 'STORNIERT'`,
      [bauer_id, periode_von, periode_bis]
    );

    const gesamt_menge = positionen.rows.reduce((s, p) => s + parseFloat(p.menge_kg), 0);
    const auszahlung   = positionen.rows.reduce((s, p) =>
      s + (parseFloat(p.menge_kg) * parseFloat(p.bauernpreis || 0)), 0);

    const abrechnung_nr = await naechsteNummer(client, 'BAUERNABRECHNUNG');
    const abrechnung = await client.query(
      `INSERT INTO bauernabrechnung
         (abrechnung_nr, bauer_id, periode_von, periode_bis, gesamt_menge_kg, auszahlungsbetrag, erstellt_von)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [abrechnung_nr, bauer_id, periode_von, periode_bis,
       gesamt_menge.toFixed(3), auszahlung.toFixed(2), req.user.id]
    );

    for (const pos of positionen.rows) {
      await client.query(
        `INSERT INTO bauernabrechnung_positionen
           (abrechnung_id, lieferschein_pos_id, produkt_id, sorte_id, menge_kg, preis_je_kg, betrag)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [abrechnung.rows[0].id, pos.id, pos.produkt_id, pos.sorte_id,
         pos.menge_kg, pos.bauernpreis || 0,
         (parseFloat(pos.menge_kg) * parseFloat(pos.bauernpreis || 0)).toFixed(2)]
      );
    }
    await client.query('COMMIT');
    res.status(201).json(abrechnung.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
});

module.exports = router;

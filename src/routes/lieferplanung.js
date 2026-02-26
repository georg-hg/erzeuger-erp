const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { naechsteNummer } = require('../middleware/errorHandler');

router.use(authenticate);

// ============================================================
// LIEFERPLÄNE
// ============================================================

router.get('/', async (req, res, next) => {
  try {
    const { kunden_id, status, kw, jahr } = req.query;
    let sql = `
      SELECT lp.*,
             k.firmenname AS kunden_name,
             u.benutzername AS erstellt_von_name,
             COUNT(pos.id) AS anzahl_positionen,
             COALESCE(SUM(pos.geplante_menge), 0) AS gesamt_menge
      FROM lieferplaene lp
      JOIN kunden k ON lp.kunden_id = k.id
      LEFT JOIN benutzer u ON lp.erstellt_von = u.id
      LEFT JOIN lieferplan_positionen pos ON pos.lieferplan_id = lp.id
      WHERE 1=1`;
    const params = [];
    if (kunden_id) { params.push(kunden_id); sql += ` AND lp.kunden_id = $${params.length}`; }
    if (status)    { params.push(status);    sql += ` AND lp.status = $${params.length}`; }
    if (kw)        { params.push(kw);        sql += ` AND lp.lieferwoche = $${params.length}`; }
    if (jahr)      { params.push(jahr);      sql += ` AND lp.lieferjahr = $${params.length}`; }
    sql += ' GROUP BY lp.id, k.firmenname, u.benutzername ORDER BY lp.lieferjahr DESC, lp.lieferwoche DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const plan = await db.query(
      `SELECT lp.*, k.firmenname AS kunden_name FROM lieferplaene lp
       JOIN kunden k ON lp.kunden_id = k.id WHERE lp.id = $1`,
      [req.params.id]
    );
    if (plan.rows.length === 0) return res.status(404).json({ error: 'Lieferplan nicht gefunden.' });

    const positionen = await db.query(
      `SELECT pos.*, pr.bezeichnung AS produkt_name, s.sortenname
       FROM lieferplan_positionen pos
       JOIN produkte pr ON pos.produkt_id = pr.id
       LEFT JOIN sorten s ON pos.sorte_id = s.id
       WHERE pos.lieferplan_id = $1 ORDER BY pr.bezeichnung`,
      [req.params.id]
    );
    res.json({ ...plan.rows[0], positionen: positionen.rows });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { kunden_id, lieferwoche, lieferjahr, lieferdatum, bemerkung, positionen } = req.body;
    const plan_nr = await naechsteNummer(client, 'LIEFERPLAN');

    const plan = await client.query(
      `INSERT INTO lieferplaene (plan_nr, kunden_id, lieferwoche, lieferjahr, lieferdatum, bemerkung, erstellt_von)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [plan_nr, kunden_id, lieferwoche, lieferjahr, lieferdatum, bemerkung, req.user.id]
    );

    if (positionen && positionen.length > 0) {
      for (const pos of positionen) {
        await client.query(
          `INSERT INTO lieferplan_positionen (lieferplan_id, produkt_id, sorte_id, geplante_menge, einheit, preis, bemerkung)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [plan.rows[0].id, pos.produkt_id, pos.sorte_id, pos.geplante_menge,
           pos.einheit || 'kg', pos.preis, pos.bemerkung]
        );
      }
    }
    await client.query('COMMIT');
    res.status(201).json(plan.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
});

router.put('/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    const erlaubteStatus = ['ENTWURF', 'AKTIV', 'GELIEFERT', 'ABGERECHNET', 'STORNIERT'];
    if (!erlaubteStatus.includes(status)) {
      return res.status(400).json({ error: `Ungültiger Status. Erlaubt: ${erlaubteStatus.join(', ')}` });
    }
    // Übergänge prüfen
    const current = await db.query('SELECT status FROM lieferplaene WHERE id=$1', [req.params.id]);
    if (current.rows.length === 0) return res.status(404).json({ error: 'Lieferplan nicht gefunden.' });
    const von = current.rows[0].status;
    const erlaubteUebergaenge = {
      ENTWURF:      ['AKTIV', 'STORNIERT'],
      AKTIV:        ['GELIEFERT', 'STORNIERT'],
      GELIEFERT:    ['ABGERECHNET', 'STORNIERT'],
      ABGERECHNET:  [],
      STORNIERT:    [],
    };
    if (!erlaubteUebergaenge[von]?.includes(status)) {
      return res.status(400).json({ error: `Übergang von ${von} nach ${status} nicht erlaubt.` });
    }
    const result = await db.query(
      `UPDATE lieferplaene SET status=$1, geaendert_am=NOW() WHERE id=$2 RETURNING *`,
      [status, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// Export als CSV
router.get('/:id/export', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT pr.bezeichnung AS produkt, s.sortenname AS sorte,
              pos.geplante_menge, pos.einheit, pos.preis, pos.bemerkung
       FROM lieferplan_positionen pos
       JOIN produkte pr ON pos.produkt_id = pr.id
       LEFT JOIN sorten s ON pos.sorte_id = s.id
       WHERE pos.lieferplan_id = $1`,
      [req.params.id]
    );
    const header = 'Produkt;Sorte;Menge;Einheit;Preis;Bemerkung\n';
    const csv = header + rows.map(r =>
      `${r.produkt};${r.sorte||''};${r.geplante_menge};${r.einheit};${r.preis||''};${r.bemerkung||''}`
    ).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=lieferplan-${req.params.id}.csv`);
    res.send('\uFEFF' + csv); // BOM für Excel
  } catch (err) { next(err); }
});

module.exports = router;

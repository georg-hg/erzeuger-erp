const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// ============================================================
// LAGERORTE
// ============================================================

router.get('/orte', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT l.*, p.bezeichnung AS packstelle_name
       FROM lagerorte l JOIN packstellen p ON l.packstelle_id = p.id
       WHERE l.aktiv = true ORDER BY p.bezeichnung, l.bezeichnung`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/orte', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { packstelle_id, bezeichnung, kapazitaet_kg } = req.body;
    const result = await db.query(
      `INSERT INTO lagerorte (packstelle_id, bezeichnung, kapazitaet_kg) VALUES ($1,$2,$3) RETURNING *`,
      [packstelle_id, bezeichnung, kapazitaet_kg]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/orte/:id', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { packstelle_id, bezeichnung, kapazitaet_kg, aktiv } = req.body;
    const result = await db.query(
      `UPDATE lagerorte SET packstelle_id=$1, bezeichnung=$2, kapazitaet_kg=$3, aktiv=$4
       WHERE id=$5 RETURNING *`,
      [packstelle_id, bezeichnung, kapazitaet_kg || null, aktiv !== false, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Lagerort nicht gefunden' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.delete('/orte/:id', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    await db.query(`UPDATE lagerorte SET aktiv=false WHERE id=$1`, [req.params.id]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// ============================================================
// LAGERBESTAND
// ============================================================

router.get('/bestand', async (req, res, next) => {
  try {
    const { bauer_id, produkt_id, packstelle_id } = req.query;
    let sql = `
      SELECT lb.*,
             b.betrieb_name, b.betrieb_nr,
             pr.bezeichnung AS produkt_name, pr.einheit,
             s.sortenname,
             lo.bezeichnung AS lagerort_name,
             ps.bezeichnung AS packstelle_name
      FROM lagerbestand lb
      JOIN bauern b ON lb.bauer_id = b.id
      JOIN produkte pr ON lb.produkt_id = pr.id
      LEFT JOIN sorten s ON lb.sorte_id = s.id
      JOIN lagerorte lo ON lb.lagerort_id = lo.id
      JOIN packstellen ps ON lo.packstelle_id = ps.id
      WHERE lb.menge_kg > 0`;
    const params = [];
    if (bauer_id)     { params.push(bauer_id);     sql += ` AND lb.bauer_id = $${params.length}`; }
    if (produkt_id)   { params.push(produkt_id);   sql += ` AND lb.produkt_id = $${params.length}`; }
    if (packstelle_id){ params.push(packstelle_id); sql += ` AND lo.packstelle_id = $${params.length}`; }
    sql += ' ORDER BY ps.bezeichnung, b.betrieb_name, pr.bezeichnung';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

// Gesamtbestand je Produkt/Sorte
router.get('/bestand/gesamt', async (req, res, next) => {
  try {
    const result = await db.query(`
      SELECT pr.id AS produkt_id, pr.bezeichnung AS produkt_name, pr.einheit,
             s.id AS sorte_id, s.sortenname,
             SUM(lb.menge_kg) AS gesamt_kg,
             COUNT(DISTINCT lb.bauer_id) AS anzahl_bauern
      FROM lagerbestand lb
      JOIN produkte pr ON lb.produkt_id = pr.id
      LEFT JOIN sorten s ON lb.sorte_id = s.id
      WHERE lb.menge_kg > 0
      GROUP BY pr.id, pr.bezeichnung, pr.einheit, s.id, s.sortenname
      ORDER BY pr.bezeichnung, s.sortenname`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// ============================================================
// LAGERBEWEGUNGEN
// ============================================================

router.get('/bewegungen', async (req, res, next) => {
  try {
    const { bauer_id, produkt_id, von, bis, art } = req.query;
    let sql = `
      SELECT lbw.*,
             b.betrieb_name, b.betrieb_nr,
             pr.bezeichnung AS produkt_name,
             s.sortenname,
             lo.bezeichnung AS lagerort_name,
             u.benutzername AS erstellt_von_name
      FROM lagerbewegungen lbw
      JOIN bauern b ON lbw.bauer_id = b.id
      JOIN produkte pr ON lbw.produkt_id = pr.id
      LEFT JOIN sorten s ON lbw.sorte_id = s.id
      JOIN lagerorte lo ON lbw.lagerort_id = lo.id
      LEFT JOIN benutzer u ON lbw.erstellt_von = u.id
      WHERE 1=1`;
    const params = [];
    if (bauer_id)   { params.push(bauer_id);   sql += ` AND lbw.bauer_id = $${params.length}`; }
    if (produkt_id) { params.push(produkt_id); sql += ` AND lbw.produkt_id = $${params.length}`; }
    if (art)        { params.push(art);         sql += ` AND lbw.bewegungsart = $${params.length}`; }
    if (von)        { params.push(von);         sql += ` AND lbw.buchungsdatum >= $${params.length}`; }
    if (bis)        { params.push(bis);         sql += ` AND lbw.buchungsdatum <= $${params.length}`; }
    sql += ' ORDER BY lbw.buchungsdatum DESC LIMIT 500';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

// Neue Lagerbewegung buchen
router.post('/bewegungen', async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { lagerort_id, bauer_id, produkt_id, sorte_id, bewegungsart,
            menge_kg, charge, referenz_typ, referenz_id, bemerkung } = req.body;

    // Menge je nach Art positiv/negativ setzen
    const mengeVorzeichen = ['EINLAGERUNG'].includes(bewegungsart) ? 1 : -1;
    const mengeMitVorzeichen = Math.abs(menge_kg) * mengeVorzeichen;

    // Bewegung buchen
    const bewegung = await client.query(
      `INSERT INTO lagerbewegungen
         (lagerort_id, bauer_id, produkt_id, sorte_id, bewegungsart, menge_kg, charge,
          referenz_typ, referenz_id, bemerkung, erstellt_von)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [lagerort_id, bauer_id, produkt_id, sorte_id, bewegungsart, mengeMitVorzeichen,
       charge, referenz_typ, referenz_id, bemerkung, req.user.id]
    );

    // Lagerbestand aktualisieren (Upsert)
    await client.query(
      `INSERT INTO lagerbestand (lagerort_id, bauer_id, produkt_id, sorte_id, menge_kg, einlagerdatum, charge, geaendert_am)
       VALUES ($1, $2, $3, $4, $5, NOW(), $6, NOW())
       ON CONFLICT (lagerort_id, bauer_id, produkt_id, sorte_id, charge)
       DO UPDATE SET menge_kg = lagerbestand.menge_kg + EXCLUDED.menge_kg, geaendert_am = NOW()`,
      [lagerort_id, bauer_id, produkt_id, sorte_id, mengeMitVorzeichen, charge || '']
    );

    await client.query('COMMIT');
    res.status(201).json(bewegung.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;

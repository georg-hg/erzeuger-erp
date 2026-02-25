const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// ============================================================
// BENUTZER
// ============================================================

router.get('/benutzer', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT b.id, b.benutzername, b.vorname, b.nachname, b.email, b.rolle, b.aktiv,
              b.letzter_login, p.bezeichnung AS packstelle
       FROM benutzer b LEFT JOIN packstellen p ON b.packstelle_id = p.id
       ORDER BY b.nachname, b.vorname`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/benutzer', authorize('admin'), async (req, res, next) => {
  try {
    const { benutzername, passwort, vorname, nachname, email, rolle, packstelle_id } = req.body;
    const result = await db.query(
      `INSERT INTO benutzer (benutzername, passwort_hash, vorname, nachname, email, rolle, packstelle_id)
       VALUES ($1, crypt($2, gen_salt('bf')), $3, $4, $5, $6, $7) RETURNING id, benutzername, email, rolle`,
      [benutzername, passwort, vorname, nachname, email, rolle || 'mitarbeiter', packstelle_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/benutzer/:id', authorize('admin'), async (req, res, next) => {
  try {
    const { vorname, nachname, email, rolle, aktiv, packstelle_id } = req.body;
    const result = await db.query(
      `UPDATE benutzer SET vorname=$1, nachname=$2, email=$3, rolle=$4, aktiv=$5,
       packstelle_id=$6, geaendert_am=NOW() WHERE id=$7 RETURNING *`,
      [vorname, nachname, email, rolle, aktiv, packstelle_id, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Benutzer nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// BAUERN
// ============================================================

router.get('/bauern', async (req, res, next) => {
  try {
    const { aktiv, packstelle_id, q } = req.query;
    let sql = `SELECT b.*, p.bezeichnung AS packstelle_name
               FROM bauern b LEFT JOIN packstellen p ON b.packstelle_id = p.id WHERE 1=1`;
    const params = [];
    if (aktiv !== undefined) { params.push(aktiv === 'true'); sql += ` AND b.aktiv = $${params.length}`; }
    if (packstelle_id) { params.push(packstelle_id); sql += ` AND b.packstelle_id = $${params.length}`; }
    if (q) { params.push(`%${q}%`); sql += ` AND (b.betrieb_name ILIKE $${params.length} OR b.nachname ILIKE $${params.length})`; }
    sql += ' ORDER BY b.betrieb_name';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/bauern/:id', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT b.*, p.bezeichnung AS packstelle_name
       FROM bauern b LEFT JOIN packstellen p ON b.packstelle_id = p.id WHERE b.id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Bauer nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.post('/bauern', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { betrieb_nr, betrieb_name, vorname, nachname, adresse, plz, ort,
            telefon, email, iban, bic, bank_name, ust_id, packstelle_id } = req.body;
    const result = await db.query(
      `INSERT INTO bauern (betrieb_nr, betrieb_name, vorname, nachname, adresse, plz, ort,
        telefon, email, iban, bic, bank_name, ust_id, packstelle_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [betrieb_nr, betrieb_name, vorname, nachname, adresse, plz, ort,
       telefon, email, iban, bic, bank_name, ust_id, packstelle_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/bauern/:id', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { betrieb_name, vorname, nachname, adresse, plz, ort, telefon,
            email, iban, bic, bank_name, ust_id, packstelle_id, aktiv } = req.body;
    const result = await db.query(
      `UPDATE bauern SET betrieb_name=$1, vorname=$2, nachname=$3, adresse=$4, plz=$5,
        ort=$6, telefon=$7, email=$8, iban=$9, bic=$10, bank_name=$11, ust_id=$12,
        packstelle_id=$13, aktiv=$14, geaendert_am=NOW() WHERE id=$15 RETURNING *`,
      [betrieb_name, vorname, nachname, adresse, plz, ort, telefon, email,
       iban, bic, bank_name, ust_id, packstelle_id, aktiv, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Bauer nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// KUNDEN
// ============================================================

router.get('/kunden', async (req, res, next) => {
  try {
    const { aktiv, q } = req.query;
    let sql = 'SELECT * FROM kunden WHERE 1=1';
    const params = [];
    if (aktiv !== undefined) { params.push(aktiv === 'true'); sql += ` AND aktiv = $${params.length}`; }
    if (q) { params.push(`%${q}%`); sql += ` AND firmenname ILIKE $${params.length}`; }
    sql += ' ORDER BY firmenname';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/kunden/:id', async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM kunden WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Kunde nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.post('/kunden', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { kunden_nr, firmenname, ansprechpartner, adresse, plz, ort, land,
            telefon, email, ust_id, zahlungsziel, skonto_prozent } = req.body;
    const result = await db.query(
      `INSERT INTO kunden (kunden_nr, firmenname, ansprechpartner, adresse, plz, ort, land,
        telefon, email, ust_id, zahlungsziel, skonto_prozent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [kunden_nr, firmenname, ansprechpartner, adresse, plz, ort, land || 'Deutschland',
       telefon, email, ust_id, zahlungsziel || 30, skonto_prozent || 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/kunden/:id', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { firmenname, ansprechpartner, adresse, plz, ort, land, telefon,
            email, ust_id, zahlungsziel, skonto_prozent, aktiv } = req.body;
    const result = await db.query(
      `UPDATE kunden SET firmenname=$1, ansprechpartner=$2, adresse=$3, plz=$4, ort=$5,
        land=$6, telefon=$7, email=$8, ust_id=$9, zahlungsziel=$10, skonto_prozent=$11,
        aktiv=$12, geaendert_am=NOW() WHERE id=$13 RETURNING *`,
      [firmenname, ansprechpartner, adresse, plz, ort, land, telefon, email,
       ust_id, zahlungsziel, skonto_prozent, aktiv, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Kunde nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// PRODUKTE & SORTEN
// ============================================================

router.get('/produkte', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT p.*, COALESCE(json_agg(s ORDER BY s.sortenname) FILTER (WHERE s.id IS NOT NULL), '[]') AS sorten
       FROM produkte p LEFT JOIN sorten s ON s.produkt_id = p.id AND s.aktiv = true
       GROUP BY p.id ORDER BY p.bezeichnung`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/produkte', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { produkt_nr, bezeichnung, einheit } = req.body;
    const result = await db.query(
      `INSERT INTO produkte (produkt_nr, bezeichnung, einheit) VALUES ($1,$2,$3) RETURNING *`,
      [produkt_nr, bezeichnung, einheit || 'kg']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.post('/sorten', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { produkt_id, sortenname, sortencode, beschreibung } = req.body;
    const result = await db.query(
      `INSERT INTO sorten (produkt_id, sortenname, sortencode, beschreibung) VALUES ($1,$2,$3,$4) RETURNING *`,
      [produkt_id, sortenname, sortencode, beschreibung]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// PREISE
// ============================================================

router.get('/preise', async (req, res, next) => {
  try {
    const { produkt_id, kunden_id } = req.query;
    let sql = `SELECT p.*, pr.bezeichnung AS produkt_name, s.sortenname,
                      k.firmenname AS kunden_name
               FROM preise p
               JOIN produkte pr ON p.produkt_id = pr.id
               LEFT JOIN sorten s ON p.sorte_id = s.id
               LEFT JOIN kunden k ON p.kunden_id = k.id WHERE 1=1`;
    const params = [];
    if (produkt_id) { params.push(produkt_id); sql += ` AND p.produkt_id = $${params.length}`; }
    if (kunden_id) { params.push(kunden_id); sql += ` AND p.kunden_id = $${params.length}`; }
    sql += ' ORDER BY pr.bezeichnung, p.gueltig_ab DESC';
    const result = await db.query(sql, params);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/preise', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { produkt_id, sorte_id, kunden_id, preis, einheit, gueltig_ab, gueltig_bis } = req.body;
    const result = await db.query(
      `INSERT INTO preise (produkt_id, sorte_id, kunden_id, preis, einheit, gueltig_ab, gueltig_bis)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [produkt_id, sorte_id, kunden_id, preis, einheit || 'kg', gueltig_ab, gueltig_bis]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// ============================================================
// PACKSTELLEN
// ============================================================

router.get('/packstellen', async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM packstellen ORDER BY bezeichnung');
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.post('/packstellen', authorize('admin'), async (req, res, next) => {
  try {
    const { kuerzel, bezeichnung, adresse } = req.body;
    const result = await db.query(
      `INSERT INTO packstellen (kuerzel, bezeichnung, adresse) VALUES ($1,$2,$3) RETURNING *`,
      [kuerzel, bezeichnung, adresse]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

router.put('/packstellen/:id', authorize('admin', 'manager'), async (req, res, next) => {
  try {
    const { kuerzel, bezeichnung, adresse, aktiv } = req.body;
    const result = await db.query(
      `UPDATE packstellen SET kuerzel=$1, bezeichnung=$2, adresse=$3, aktiv=$4, geaendert_am=NOW()
       WHERE id=$5 RETURNING *`,
      [kuerzel, bezeichnung, adresse, aktiv !== false, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Packstelle nicht gefunden' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

router.delete('/packstellen/:id', authorize('admin'), async (req, res, next) => {
  try {
    await db.query(`UPDATE packstellen SET aktiv=false, geaendert_am=NOW() WHERE id=$1`, [req.params.id]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;

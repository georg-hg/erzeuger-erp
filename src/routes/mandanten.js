const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// Alle Mandanten abrufen (nur Super-Admin oder mandant_id-Filter)
router.get('/', authorize('admin'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT m.*, COUNT(b.id) AS benutzer_anzahl
       FROM mandanten m LEFT JOIN benutzer b ON b.mandant_id = m.id
       GROUP BY m.id ORDER BY m.bezeichnung`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

// Neuen Mandanten anlegen
router.post('/', authorize('admin'), async (req, res, next) => {
  try {
    const { kuerzel, bezeichnung } = req.body;
    const result = await db.query(
      `INSERT INTO mandanten (kuerzel, bezeichnung) VALUES ($1,$2) RETURNING *`,
      [kuerzel, bezeichnung]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { next(err); }
});

// Mandanten aktualisieren
router.put('/:id', authorize('admin'), async (req, res, next) => {
  try {
    const { kuerzel, bezeichnung, aktiv } = req.body;
    const result = await db.query(
      `UPDATE mandanten SET kuerzel=$1, bezeichnung=$2, aktiv=$3 WHERE id=$4 RETURNING *`,
      [kuerzel, bezeichnung, aktiv !== false, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Mandant nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

// Benutzer einem Mandanten zuweisen
router.put('/:id/benutzer/:uid', authorize('admin'), async (req, res, next) => {
  try {
    await db.query(`UPDATE benutzer SET mandant_id=$1 WHERE id=$2`, [req.params.id, req.params.uid]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Neuen Benutzer für einen Mandanten anlegen
router.post('/:id/benutzer', authorize('admin'), async (req, res, next) => {
  try {
    const { benutzername, vorname, nachname, email, rolle, passwort } = req.body;
    if (!benutzername || !passwort) {
      return res.status(400).json({ error: 'Benutzername und Passwort sind Pflichtfelder.' });
    }
    const erlaubteRollen = ['admin', 'verwaltung', 'lager'];
    if (!erlaubteRollen.includes(rolle)) {
      return res.status(400).json({ error: 'Ungültige Rolle.' });
    }
    const result = await db.query(
      `INSERT INTO benutzer (benutzername, passwort_hash, vorname, nachname, email, rolle, mandant_id)
       VALUES ($1, crypt($2, gen_salt('bf')), $3, $4, $5, $6, $7) RETURNING id, benutzername, rolle`,
      [benutzername, passwort, vorname || null, nachname || null, email || null, rolle, req.params.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Benutzername bereits vergeben.' });
    next(err);
  }
});

module.exports = router;

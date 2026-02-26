const express = require('express');
const router = express.Router();
const db = require('../db');
const { createToken, authenticate } = require('../middleware/auth');

/**
 * POST /api/auth/login
 * Benutzer einloggen
 */
router.post('/login', async (req, res, next) => {
  try {
    const { benutzername, passwort } = req.body;
    if (!benutzername || !passwort) {
      return res.status(400).json({ error: 'Benutzername und Passwort erforderlich.' });
    }

    const result = await db.query(
      `SELECT id, benutzername, vorname, nachname, email, rolle, aktiv, mandant_id
       FROM benutzer
       WHERE benutzername = $1
         AND passwort_hash = crypt($2, passwort_hash)
         AND aktiv = true`,
      [benutzername, passwort]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Ungültige Anmeldedaten.' });
    }

    const benutzer = result.rows[0];
    await db.query('UPDATE benutzer SET letzter_login = NOW() WHERE id = $1', [benutzer.id]);

    const token = createToken(benutzer);
    res.json({ token, benutzer: { id: benutzer.id, benutzername: benutzer.benutzername,
      vorname: benutzer.vorname, nachname: benutzer.nachname, rolle: benutzer.rolle } });
  } catch (err) { next(err); }
});

/**
 * GET /api/auth/me
 * Aktuellen Benutzer abrufen
 */
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT id, benutzername, vorname, nachname, email, rolle, letzter_login
       FROM benutzer WHERE id = $1`,
      [req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Benutzer nicht gefunden.' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

/**
 * PUT /api/auth/me  – Profil aktualisieren (Name, Email)
 */
router.put('/me', authenticate, async (req, res, next) => {
  try {
    const { vorname, nachname, email } = req.body;
    const result = await db.query(
      `UPDATE benutzer SET vorname=$1, nachname=$2, email=$3, geaendert_am=NOW()
       WHERE id=$4 RETURNING id, benutzername, vorname, nachname, email, rolle`,
      [vorname, nachname, email, req.user.id]
    );
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});

/**
 * POST /api/auth/passwort-aendern
 */
router.post('/passwort-aendern', authenticate, async (req, res, next) => {
  try {
    const { altes_passwort, neues_passwort } = req.body;
    const check = await db.query(
      `SELECT id FROM benutzer WHERE id = $1 AND passwort_hash = crypt($2, passwort_hash)`,
      [req.user.id, altes_passwort]
    );
    if (check.rows.length === 0) {
      return res.status(400).json({ error: 'Altes Passwort ist falsch.' });
    }
    await db.query(
      `UPDATE benutzer SET passwort_hash = crypt($1, gen_salt('bf')) WHERE id = $2`,
      [neues_passwort, req.user.id]
    );
    res.json({ message: 'Passwort erfolgreich geändert.' });
  } catch (err) { next(err); }
});

module.exports = router;

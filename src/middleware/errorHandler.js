/**
 * Zentraler Fehler-Handler
 */
const errorHandler = (err, req, res, next) => {
  console.error(err.stack);

  // PostgreSQL-spezifische Fehler
  if (err.code) {
    switch (err.code) {
      case '23505': // unique_violation
        return res.status(409).json({ error: 'Datensatz existiert bereits (Duplikat).', detail: err.detail });
      case '23503': // foreign_key_violation
        return res.status(409).json({ error: 'Referenz auf nicht vorhandenen Datensatz.', detail: err.detail });
      case '23502': // not_null_violation
        return res.status(400).json({ error: 'Pflichtfeld fehlt.', detail: err.detail });
      case '42P01': // undefined_table
        return res.status(500).json({ error: 'Datenbankfehler: Tabelle nicht gefunden.' });
    }
  }

  const status = err.status || 500;
  res.status(status).json({
    error: err.message || 'Interner Serverfehler',
  });
};

/**
 * Hilfsfunktion: Nächste Nummer aus Nummernkreis holen
 */
const naechsteNummer = async (db, typ) => {
  const result = await db.query(
    `UPDATE nummernkreise
     SET letzter_wert = letzter_wert + 1
     WHERE typ = $1
     RETURNING praefix, letzter_wert, stellen`,
    [typ]
  );
  if (result.rows.length === 0) throw new Error(`Nummernkreis '${typ}' nicht gefunden`);
  const { praefix, letzter_wert, stellen } = result.rows[0];
  const nr = String(letzter_wert).padStart(stellen, '0');
  return praefix ? `${praefix}-${nr}` : nr;
};

module.exports = { errorHandler, naechsteNummer };

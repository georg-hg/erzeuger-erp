/**
 * DB-Migrationen – wird bei jedem Build nach db-init.js ausgeführt.
 * Alle Statements sind idempotent (IF NOT EXISTS / ON CONFLICT DO NOTHING).
 */
require('dotenv').config();
const { Pool } = require('pg');

async function migrate() {
  const poolConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }
    : { host: process.env.DB_HOST||'localhost', database: process.env.DB_NAME||'erzeuger',
        user: process.env.DB_USER||'postgres', password: process.env.DB_PASSWORD };

  const pool = new Pool(poolConfig);
  try {
    console.log('🔄 Starte DB-Migrationen…');

    // ── Migration 1: mandanten-Tabelle ─────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mandanten (
        id            SERIAL PRIMARY KEY,
        kuerzel       VARCHAR(50) NOT NULL UNIQUE,
        bezeichnung   VARCHAR(255) NOT NULL,
        aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
        erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      INSERT INTO mandanten (id, kuerzel, bezeichnung)
      VALUES (1, 'EG1', 'Erzeugergemeinschaft 1')
      ON CONFLICT (id) DO NOTHING
    `);

    // ── mandant_id zu Kerntabellen (DEFAULT 1 = bestehende Daten) ──────────
    const alterColumns = [
      `ALTER TABLE benutzer       ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE bauern         ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE kunden         ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE packstellen    ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE rechnungen     ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE gutschriften   ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE bauernabrechnung ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
      `ALTER TABLE lieferscheine  ADD COLUMN IF NOT EXISTS mandant_id INT REFERENCES mandanten(id) DEFAULT 1`,
    ];
    for (const sql of alterColumns) {
      await pool.query(sql);
    }

    // ── Migration 2: Status ENTWURF für Rechnungen ─────────────────────────
    // Status-Spalten waren TEXT, bestehende Stati bleiben erhalten
    // Rechnungen: ENTWURF → FREIGEGEBEN → BEZAHLT | STORNIERT | GEMAHNT
    // Gutschriften: ENTWURF → FREIGEGEBEN | STORNIERT
    // Bauernabrechnung: ENTWURF → FREIGEGEBEN → BEZAHLT | STORNIERT

    // ── Migration 3: Profil-Update-Endpunkt – kein Schema-Change nötig ────
    // Email/Vorname/Nachname bereits in benutzer-Tabelle vorhanden

    // ── Migration 4: Bestehende benutzer mandant_id setzen (falls NULL) ───
    await pool.query(`UPDATE benutzer SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE bauern SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE kunden SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE packstellen SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE rechnungen SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE gutschriften SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE bauernabrechnung SET mandant_id = 1 WHERE mandant_id IS NULL`);
    await pool.query(`UPDATE lieferscheine SET mandant_id = 1 WHERE mandant_id IS NULL`);

    console.log('✅ DB-Migrationen abgeschlossen.');
  } catch (err) {
    console.error('❌ Fehler bei Migration:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();

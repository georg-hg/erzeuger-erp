/**
 * DB-Initialisierung für Render
 * Wird via "buildCommand" oder manuell ausgeführt.
 * Spielt das Schema ein, falls die Tabellen noch nicht existieren.
 */
require('dotenv').config();
const { Pool } = require('pg');
const fs   = require('fs');
const path = require('path');

async function init() {
  const poolConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } }
    : {
        host:     process.env.DB_HOST || 'localhost',
        database: process.env.DB_NAME || 'erzeuger',
        user:     process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD,
      };

  const pool = new Pool(poolConfig);
  try {
    // Prüfen ob DB schon initialisiert
    const check = await pool.query(
      `SELECT to_regclass('public.benutzer') AS exists`
    );
    if (check.rows[0].exists) {
      console.log('✅ Datenbank bereits initialisiert – überspringe Schema-Import.');
      return;
    }

    console.log('🗄️  Spiele Datenbankschema ein…');
    const schema = fs.readFileSync(
      path.join(__dirname, '../db/schema.sql'), 'utf8'
    );
    await pool.query(schema);
    console.log('✅ Schema erfolgreich eingespielt.');
  } catch (err) {
    console.error('❌ Fehler beim DB-Init:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

init();

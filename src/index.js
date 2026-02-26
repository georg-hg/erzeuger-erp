require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================
// Middleware
// ============================================================
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// ============================================================
// Statische Dateien (Frontend)
// ============================================================
app.use(express.static(path.join(__dirname, '../public')));

// ============================================================
// API-Routen
// ============================================================
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/stammdaten',    require('./routes/stammdaten'));
app.use('/api/lager',         require('./routes/lager'));
app.use('/api/lieferplanung', require('./routes/lieferplanung'));
app.use('/api/verkauf',       require('./routes/verkauf'));
app.use('/api/abrechnung',    require('./routes/abrechnung'));
app.use('/api/reporting',     require('./routes/reporting'));
app.use('/api/mandanten',     require('./routes/mandanten'));

// Health-Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '1.0.0' });
});

// Alle anderen Routen → SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ============================================================
// Fehlerbehandlung
// ============================================================
const { errorHandler } = require('./middleware/errorHandler');
app.use(errorHandler);

// ============================================================
// Server starten
// ============================================================
app.listen(PORT, () => {
  console.log(`\n🥔 Erzeugergemeinschaft-Server läuft auf http://localhost:${PORT}`);
  console.log(`   Umgebung: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   API:      http://localhost:${PORT}/api`);
  console.log(`   Health:   http://localhost:${PORT}/api/health\n`);
});

module.exports = app;

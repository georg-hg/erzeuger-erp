const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

/**
 * GET /api/reporting/dashboard
 * Übersicht-Kennzahlen
 */
router.get('/dashboard', async (req, res, next) => {
  try {
    const [bestand, umsatz, offene_rechnungen, lagerbewegungen_heute] = await Promise.all([
      db.query(`SELECT COALESCE(SUM(menge_kg), 0) AS gesamt_kg FROM lagerbestand WHERE menge_kg > 0`),
      db.query(`SELECT COALESCE(SUM(bruttobetrag), 0) AS umsatz_ytd FROM rechnungen
                WHERE EXTRACT(YEAR FROM rechnungsdatum) = EXTRACT(YEAR FROM NOW())`),
      db.query(`SELECT COUNT(*) AS anzahl, COALESCE(SUM(bruttobetrag), 0) AS betrag
                FROM rechnungen WHERE status IN ('OFFEN', 'GEMAHNT')`),
      db.query(`SELECT COUNT(*) AS anzahl FROM lagerbewegungen
                WHERE buchungsdatum::date = CURRENT_DATE`),
    ]);

    res.json({
      lagerbestand_kg:         parseFloat(bestand.rows[0].gesamt_kg),
      umsatz_ytd:               parseFloat(umsatz.rows[0].umsatz_ytd),
      offene_rechnungen_anzahl: parseInt(offene_rechnungen.rows[0].anzahl),
      offene_rechnungen_betrag: parseFloat(offene_rechnungen.rows[0].betrag),
      lagerbewegungen_heute:    parseInt(lagerbewegungen_heute.rows[0].anzahl),
    });
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/umsatz-je-kunde
 * Umsatz je Kunde im Zeitraum
 */
router.get('/umsatz-je-kunde', async (req, res, next) => {
  try {
    const { von, bis } = req.query;
    const result = await db.query(
      `SELECT k.id, k.firmenname,
              COUNT(r.id) AS anzahl_rechnungen,
              COALESCE(SUM(r.nettobetrag), 0) AS netto,
              COALESCE(SUM(r.bruttobetrag), 0) AS brutto
       FROM kunden k
       LEFT JOIN rechnungen r ON r.kunden_id = k.id
         AND ($1::date IS NULL OR r.rechnungsdatum >= $1)
         AND ($2::date IS NULL OR r.rechnungsdatum <= $2)
         AND r.status != 'STORNIERT'
       GROUP BY k.id, k.firmenname
       ORDER BY brutto DESC`,
      [von || null, bis || null]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/lager-je-bauer
 * Lagerbestand je Bauer
 */
router.get('/lager-je-bauer', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT b.id, b.betrieb_nr, b.betrieb_name,
              COUNT(DISTINCT lb.produkt_id) AS produkt_arten,
              COALESCE(SUM(lb.menge_kg), 0) AS gesamt_kg
       FROM bauern b
       LEFT JOIN lagerbestand lb ON lb.bauer_id = b.id AND lb.menge_kg > 0
       WHERE b.aktiv = true
       GROUP BY b.id, b.betrieb_nr, b.betrieb_name
       ORDER BY gesamt_kg DESC`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/mengen-je-produkt
 * Gelieferte Mengen je Produkt/Sorte im Zeitraum
 */
router.get('/mengen-je-produkt', async (req, res, next) => {
  try {
    const { von, bis } = req.query;
    const result = await db.query(
      `SELECT pr.bezeichnung AS produkt, s.sortenname AS sorte,
              COALESCE(SUM(pos.menge_kg), 0) AS geliefert_kg,
              COUNT(DISTINCT ls.kunden_id) AS kunden
       FROM lieferschein_positionen pos
       JOIN lieferscheine ls ON pos.lieferschein_id = ls.id
       JOIN produkte pr ON pos.produkt_id = pr.id
       LEFT JOIN sorten s ON pos.sorte_id = s.id
       WHERE ls.status != 'STORNIERT'
         AND ($1::date IS NULL OR ls.lieferdatum >= $1)
         AND ($2::date IS NULL OR ls.lieferdatum <= $2)
       GROUP BY pr.bezeichnung, s.sortenname
       ORDER BY geliefert_kg DESC`,
      [von || null, bis || null]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/bauernabrechnung-uebersicht
 */
router.get('/bauernabrechnung-uebersicht', async (req, res, next) => {
  try {
    const { jahr } = req.query;
    const result = await db.query(
      `SELECT b.betrieb_nr, b.betrieb_name,
              COUNT(ba.id) AS abrechnungen,
              COALESCE(SUM(ba.gesamt_menge_kg), 0) AS gesamt_kg,
              COALESCE(SUM(ba.auszahlungsbetrag), 0) AS gesamt_auszahlung
       FROM bauern b
       LEFT JOIN bauernabrechnung ba ON ba.bauer_id = b.id
         AND ($1::int IS NULL OR EXTRACT(YEAR FROM ba.periode_von) = $1)
       WHERE b.aktiv = true
       GROUP BY b.id, b.betrieb_nr, b.betrieb_name
       ORDER BY gesamt_auszahlung DESC`,
      [jahr ? parseInt(jahr) : null]
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/offene-posten
 * Offene Rechnungen mit Fälligkeit
 */
router.get('/offene-posten', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT r.rechnungs_nr, r.rechnungsdatum, r.faelligkeitsdatum,
              r.bruttobetrag, r.status,
              k.firmenname,
              (CURRENT_DATE - r.faelligkeitsdatum) AS ueberfaellig_tage
       FROM rechnungen r
       JOIN kunden k ON r.kunden_id = k.id
       WHERE r.status IN ('OFFEN', 'GEMAHNT', 'TEILBEZAHLT')
       ORDER BY r.faelligkeitsdatum ASC`
    );
    res.json(result.rows);
  } catch (err) { next(err); }
});

/**
 * GET /api/reporting/export-csv
 * Generischer CSV-Export für Berichte
 */
router.get('/export-csv/:bericht', async (req, res, next) => {
  try {
    const { bericht } = req.params;
    const { von, bis } = req.query;

    const berichte = {
      'lieferungen': {
        query: `SELECT ls.ls_nr, ls.lieferdatum, k.firmenname AS kunde,
                       pr.bezeichnung AS produkt, s.sortenname AS sorte,
                       pos.menge_kg, pos.preis_je_einheit, pos.gesamtpreis
                FROM lieferschein_positionen pos
                JOIN lieferscheine ls ON pos.lieferschein_id = ls.id
                JOIN kunden k ON ls.kunden_id = k.id
                JOIN produkte pr ON pos.produkt_id = pr.id
                LEFT JOIN sorten s ON pos.sorte_id = s.id
                WHERE ls.status != 'STORNIERT'
                ORDER BY ls.lieferdatum DESC`,
        header: 'LS-Nr;Lieferdatum;Kunde;Produkt;Sorte;Menge kg;Preis/kg;Gesamt EUR'
      },
      'lagerbewegungen': {
        query: `SELECT lbw.buchungsdatum::date AS datum, lbw.bewegungsart,
                       b.betrieb_name AS bauer, pr.bezeichnung AS produkt,
                       s.sortenname AS sorte, lbw.menge_kg, lo.bezeichnung AS lagerort
                FROM lagerbewegungen lbw
                JOIN bauern b ON lbw.bauer_id = b.id
                JOIN produkte pr ON lbw.produkt_id = pr.id
                LEFT JOIN sorten s ON lbw.sorte_id = s.id
                JOIN lagerorte lo ON lbw.lagerort_id = lo.id
                ORDER BY lbw.buchungsdatum DESC LIMIT 10000`,
        header: 'Datum;Art;Bauer;Produkt;Sorte;Menge kg;Lagerort'
      }
    };

    if (!berichte[bericht]) {
      return res.status(400).json({ error: `Bericht '${bericht}' nicht bekannt. Verfügbar: ${Object.keys(berichte).join(', ')}` });
    }

    const { rows } = await db.query(berichte[bericht].query);
    const values = rows.map(r => Object.values(r).map(v =>
      v === null || v === undefined ? '' : String(v).replace(/;/g, ',')
    ).join(';')).join('\n');

    const csv = berichte[bericht].header + '\n' + values;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=${bericht}-export.csv`);
    res.send('\uFEFF' + csv);
  } catch (err) { next(err); }
});

module.exports = router;

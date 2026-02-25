# 🥔 Erzeugergemeinschaft – ERP-System

Webbasiertes Verwaltungssystem für eine Erzeugergemeinschaft mit 100 Betrieben und 5 Packstellen.

## Funktionsumfang (gemäß Pflichtenheft)

| Modul             | Funktionen |
|-------------------|-----------|
| Stammdaten        | Benutzer, Bauern, Kunden, Produkte, Sorten, Preise, Packstellen |
| Lagerverwaltung   | Lagerbestände, Lagerbewegungen, Buchungen, Historie |
| Lieferplanung     | Lieferpläne (KW-basiert), Positionen, CSV-Export |
| Verkauf           | Lieferscheine mit PDF, Verkaufsbuchungen, Reklamationen |
| Abrechnung        | Rechnungen mit PDF, Gutschriften, Bauernabrechnung |
| Reporting         | Dashboard, Umsatz je Kunde, Mengen je Produkt, CSV-Exporte |

## Tech-Stack

- **Backend:** Node.js 18+ / Express.js 4
- **Datenbank:** PostgreSQL 14+
- **Authentifizierung:** JWT (Bearer Token, 8h Gültigkeit)
- **Frontend:** Vanilla HTML/CSS/JS (Single Page App, kein Framework)
- **PDF-Erzeugung:** pdfkit

## Schnellstart

### 1. Voraussetzungen

- Node.js ≥ 18
- PostgreSQL ≥ 14
- npm

### 2. Installation

```bash
# Repository klonen / entpacken
cd erzeuger-app

# Abhängigkeiten installieren
npm install

# Umgebungsvariablen einrichten
cp .env.example .env
# .env bearbeiten und Datenbankpasswort setzen

# Datenbank erstellen
createdb -U postgres erzeuger

# Schema und Demodaten einspielen
psql -U postgres -d erzeuger -f db/schema.sql
```

### 3. Server starten

```bash
# Entwicklung (mit Auto-Reload)
npm run dev

# Produktion
npm start
```

Anschließend im Browser öffnen: **http://localhost:3000**

### Demo-Login

| Feld        | Wert      |
|-------------|-----------|
| Benutzername | `admin`   |
| Passwort     | `admin123` |

## API-Übersicht

| Prefix             | Beschreibung               |
|--------------------|----------------------------|
| `POST /api/auth/login`      | Anmeldung                 |
| `GET /api/stammdaten/bauern` | Bauern-Stammdaten         |
| `GET /api/stammdaten/kunden` | Kunden-Stammdaten         |
| `GET /api/stammdaten/produkte` | Produkte & Sorten        |
| `GET/POST /api/lager/bestand` | Lagerbestand             |
| `GET/POST /api/lager/bewegungen` | Lagerbewegungen        |
| `GET/POST /api/lieferplanung` | Lieferpläne              |
| `GET /api/lieferplanung/:id/export` | CSV-Export           |
| `GET/POST /api/verkauf/lieferscheine` | Lieferscheine       |
| `GET /api/verkauf/lieferscheine/:id/pdf` | PDF-Erzeugung    |
| `GET/POST /api/abrechnung/rechnungen` | Rechnungen          |
| `GET /api/abrechnung/rechnungen/:id/pdf` | Rechnungs-PDF    |
| `GET/POST /api/abrechnung/bauernabrechnung` | Bauernabrechnung |
| `GET /api/reporting/dashboard` | Kennzahlen-Dashboard    |
| `GET /api/reporting/export-csv/:bericht` | CSV-Export       |

Alle Endpunkte (außer `/api/auth/login` und `/api/health`) erfordern einen JWT-Bearer-Token.

## Benutzerrollen

| Rolle        | Berechtigungen |
|--------------|----------------|
| `admin`      | Alle Operationen |
| `manager`    | Lesen + Schreiben (keine Benutzerverwaltung) |
| `mitarbeiter` | Lesen + Lagerbuchungen |
| `bauer`      | Eigene Lagerbestände lesen |
| `packstelle` | Lagerbuchungen für eigene Packstelle |

## Projektstruktur

```
erzeuger-app/
├── src/
│   ├── index.js              Express-App Entry-Point
│   ├── db.js                 PostgreSQL-Connection-Pool
│   ├── middleware/
│   │   ├── auth.js           JWT-Authentifizierung & Autorisierung
│   │   └── errorHandler.js   Zentraler Fehler-Handler & Nummernkreise
│   └── routes/
│       ├── auth.js           Login, /me, Passwort ändern
│       ├── stammdaten.js     Bauern, Kunden, Produkte, Preise, Packstellen
│       ├── lager.js          Lagerorte, Bestand, Bewegungen
│       ├── lieferplanung.js  Lieferpläne, CSV-Export
│       ├── verkauf.js        Lieferscheine (+ PDF), Reklamationen
│       ├── abrechnung.js     Rechnungen (+ PDF), Gutschriften, Bauernabrechnung
│       └── reporting.js      Dashboard, Auswertungen, CSV-Exporte
├── db/
│   └── schema.sql            Vollständiges PostgreSQL-Schema + Demodaten
├── public/
│   ├── index.html            SPA-Shell
│   ├── css/style.css         Styling
│   └── js/app.js             Frontend-JavaScript
├── .env.example              Vorlage für Umgebungsvariablen
├── package.json
└── README.md
```

## Datenmigration

Für die Übernahme bestehender Daten empfiehlt sich:
1. CSV-Export aus dem Altsystem erstellen
2. Demodaten in `db/schema.sql` anpassen oder
3. Import-Skript mit `COPY`-Befehlen (PostgreSQL) erstellen

## Hosting-Hinweise

- Datenbankpasswort und JWT-Secret unbedingt in `.env` anpassen
- Für Produktion: `NODE_ENV=production` setzen
- HTTPS über Reverse-Proxy (nginx/Apache) einrichten
- Regelmäßige PostgreSQL-Backups einplanen (`pg_dump`)

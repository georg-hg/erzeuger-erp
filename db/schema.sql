-- ============================================================
-- Erzeugergemeinschaft - Datenbanksschema (PostgreSQL)
-- ============================================================

-- Erweiterungen
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- STAMMDATEN
-- ============================================================

-- Packstellen
CREATE TABLE packstellen (
    id          SERIAL PRIMARY KEY,
    kuerzel     VARCHAR(20) NOT NULL UNIQUE,
    bezeichnung VARCHAR(255) NOT NULL,
    adresse     TEXT,
    aktiv       BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Benutzer
CREATE TABLE benutzer (
    id           SERIAL PRIMARY KEY,
    benutzername VARCHAR(100) NOT NULL UNIQUE,
    passwort_hash TEXT NOT NULL,
    vorname      VARCHAR(100),
    nachname     VARCHAR(100),
    email        VARCHAR(255) NOT NULL UNIQUE,
    rolle        VARCHAR(50) NOT NULL DEFAULT 'mitarbeiter',
    -- Rollen: admin, manager, mitarbeiter, bauer, packstelle
    packstelle_id INT REFERENCES packstellen(id),
    aktiv        BOOLEAN NOT NULL DEFAULT TRUE,
    letzter_login TIMESTAMP,
    erstellt_am  TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Bauern
CREATE TABLE bauern (
    id            SERIAL PRIMARY KEY,
    betrieb_nr    VARCHAR(50) NOT NULL UNIQUE,
    betrieb_name  VARCHAR(255) NOT NULL,
    vorname       VARCHAR(100),
    nachname      VARCHAR(100) NOT NULL,
    adresse       TEXT,
    plz           VARCHAR(10),
    ort           VARCHAR(100),
    telefon       VARCHAR(50),
    email         VARCHAR(255),
    iban          VARCHAR(50),
    bic           VARCHAR(20),
    bank_name     VARCHAR(255),
    ust_id        VARCHAR(50),
    packstelle_id INT REFERENCES packstellen(id),
    aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Kunden
CREATE TABLE kunden (
    id            SERIAL PRIMARY KEY,
    kunden_nr     VARCHAR(50) NOT NULL UNIQUE,
    firmenname    VARCHAR(255) NOT NULL,
    ansprechpartner VARCHAR(255),
    adresse       TEXT,
    plz           VARCHAR(10),
    ort           VARCHAR(100),
    land          VARCHAR(100) DEFAULT 'Deutschland',
    telefon       VARCHAR(50),
    email         VARCHAR(255),
    ust_id        VARCHAR(50),
    zahlungsziel  INT NOT NULL DEFAULT 30,   -- Tage
    skonto_prozent DECIMAL(5,2) DEFAULT 0,
    aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Produkte
CREATE TABLE produkte (
    id            SERIAL PRIMARY KEY,
    produkt_nr    VARCHAR(50) NOT NULL UNIQUE,
    bezeichnung   VARCHAR(255) NOT NULL,
    einheit       VARCHAR(20) NOT NULL DEFAULT 'kg',  -- kg, Stk, Kiste
    aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Sorten
CREATE TABLE sorten (
    id            SERIAL PRIMARY KEY,
    produkt_id    INT NOT NULL REFERENCES produkte(id),
    sortenname    VARCHAR(255) NOT NULL,
    sortencode    VARCHAR(50),
    beschreibung  TEXT,
    aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE(produkt_id, sortenname)
);

-- Preise (Verkaufspreise an Kunden)
CREATE TABLE preise (
    id            SERIAL PRIMARY KEY,
    produkt_id    INT NOT NULL REFERENCES produkte(id),
    sorte_id      INT REFERENCES sorten(id),
    kunden_id     INT REFERENCES kunden(id),  -- NULL = Standardpreis
    preis         DECIMAL(10,4) NOT NULL,
    einheit       VARCHAR(20) NOT NULL DEFAULT 'kg',
    gueltig_ab    DATE NOT NULL,
    gueltig_bis   DATE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Bauernpreise (Auszahlungspreise an Bauern)
CREATE TABLE bauernpreise (
    id            SERIAL PRIMARY KEY,
    produkt_id    INT NOT NULL REFERENCES produkte(id),
    sorte_id      INT REFERENCES sorten(id),
    preis         DECIMAL(10,4) NOT NULL,
    einheit       VARCHAR(20) NOT NULL DEFAULT 'kg',
    gueltig_ab    DATE NOT NULL,
    gueltig_bis   DATE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ============================================================
-- LAGERVERWALTUNG
-- ============================================================

-- Lagerorte
CREATE TABLE lagerorte (
    id            SERIAL PRIMARY KEY,
    packstelle_id INT NOT NULL REFERENCES packstellen(id),
    bezeichnung   VARCHAR(255) NOT NULL,
    kapazitaet_kg DECIMAL(12,2),
    aktiv         BOOLEAN NOT NULL DEFAULT TRUE,
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Lagerbestand (aktueller Stand)
CREATE TABLE lagerbestand (
    id            SERIAL PRIMARY KEY,
    lagerort_id   INT NOT NULL REFERENCES lagerorte(id),
    bauer_id      INT NOT NULL REFERENCES bauern(id),
    produkt_id    INT NOT NULL REFERENCES produkte(id),
    sorte_id      INT REFERENCES sorten(id),
    menge_kg      DECIMAL(12,3) NOT NULL DEFAULT 0,
    einlagerdatum DATE,
    charge        VARCHAR(100),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE(lagerort_id, bauer_id, produkt_id, sorte_id, charge)
);

-- Lagerbewegungen (Buchungsjournal)
CREATE TABLE lagerbewegungen (
    id              SERIAL PRIMARY KEY,
    buchungsdatum   TIMESTAMP NOT NULL DEFAULT NOW(),
    lagerort_id     INT NOT NULL REFERENCES lagerorte(id),
    bauer_id        INT NOT NULL REFERENCES bauern(id),
    produkt_id      INT NOT NULL REFERENCES produkte(id),
    sorte_id        INT REFERENCES sorten(id),
    bewegungsart    VARCHAR(50) NOT NULL,
    -- Arten: EINLAGERUNG, AUSLAGERUNG, UMBUCHUNG, KORREKTUR, ABGANG_VERLUST
    menge_kg        DECIMAL(12,3) NOT NULL,  -- positiv = Eingang, negativ = Ausgang
    charge          VARCHAR(100),
    referenz_typ    VARCHAR(50),             -- LIEFERSCHEIN, LIEFERPLAN, KORREKTUR
    referenz_id     INT,
    bemerkung       TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ============================================================
-- LIEFERPLANUNG
-- ============================================================

-- Lieferpläne (Wochenpläne)
CREATE TABLE lieferplaene (
    id            SERIAL PRIMARY KEY,
    plan_nr       VARCHAR(50) NOT NULL UNIQUE,
    kunden_id     INT NOT NULL REFERENCES kunden(id),
    lieferwoche   INT NOT NULL,    -- KW
    lieferjahr    INT NOT NULL,
    lieferdatum   DATE,
    status        VARCHAR(50) NOT NULL DEFAULT 'ENTWURF',
    -- Status: ENTWURF, FREIGEGEBEN, IN_LIEFERUNG, ABGESCHLOSSEN, STORNIERT
    bemerkung     TEXT,
    erstellt_von  INT REFERENCES benutzer(id),
    erstellt_am   TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Lieferplan-Positionen
CREATE TABLE lieferplan_positionen (
    id              SERIAL PRIMARY KEY,
    lieferplan_id   INT NOT NULL REFERENCES lieferplaene(id) ON DELETE CASCADE,
    produkt_id      INT NOT NULL REFERENCES produkte(id),
    sorte_id        INT REFERENCES sorten(id),
    geplante_menge  DECIMAL(12,3) NOT NULL,
    einheit         VARCHAR(20) NOT NULL DEFAULT 'kg',
    preis           DECIMAL(10,4),
    bemerkung       TEXT
);

-- ============================================================
-- VERKAUF
-- ============================================================

-- Lieferscheine
CREATE TABLE lieferscheine (
    id              SERIAL PRIMARY KEY,
    ls_nr           VARCHAR(50) NOT NULL UNIQUE,
    kunden_id       INT NOT NULL REFERENCES kunden(id),
    packstelle_id   INT REFERENCES packstellen(id),
    lieferplan_id   INT REFERENCES lieferplaene(id),
    lieferdatum     DATE NOT NULL,
    status          VARCHAR(50) NOT NULL DEFAULT 'OFFEN',
    -- Status: OFFEN, VERRECHNET, STORNIERT
    fahrer          VARCHAR(255),
    kennzeichen     VARCHAR(50),
    bemerkung       TEXT,
    pdf_pfad        TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am    TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Lieferschein-Positionen
CREATE TABLE lieferschein_positionen (
    id              SERIAL PRIMARY KEY,
    lieferschein_id INT NOT NULL REFERENCES lieferscheine(id) ON DELETE CASCADE,
    bauer_id        INT REFERENCES bauern(id),
    produkt_id      INT NOT NULL REFERENCES produkte(id),
    sorte_id        INT REFERENCES sorten(id),
    menge_kg        DECIMAL(12,3) NOT NULL,
    einheit         VARCHAR(20) NOT NULL DEFAULT 'kg',
    preis_je_einheit DECIMAL(10,4) NOT NULL,
    gesamtpreis     DECIMAL(12,2) GENERATED ALWAYS AS (menge_kg * preis_je_einheit) STORED,
    charge          VARCHAR(100)
);

-- Verkaufsbuchungen (abgeschlossene Verkäufe)
CREATE TABLE verkaufsbuchungen (
    id              SERIAL PRIMARY KEY,
    buchungs_nr     VARCHAR(50) NOT NULL UNIQUE,
    lieferschein_id INT REFERENCES lieferscheine(id),
    kunden_id       INT NOT NULL REFERENCES kunden(id),
    buchungsdatum   DATE NOT NULL,
    nettobetrag     DECIMAL(12,2) NOT NULL,
    mwst_satz       DECIMAL(5,2) NOT NULL DEFAULT 7.00,
    mwst_betrag     DECIMAL(12,2) NOT NULL,
    bruttobetrag    DECIMAL(12,2) NOT NULL,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Reklamationen
CREATE TABLE reklamationen (
    id              SERIAL PRIMARY KEY,
    rekla_nr        VARCHAR(50) NOT NULL UNIQUE,
    lieferschein_id INT REFERENCES lieferscheine(id),
    kunden_id       INT NOT NULL REFERENCES kunden(id),
    datum           DATE NOT NULL,
    grund           TEXT NOT NULL,
    menge_kg        DECIMAL(12,3),
    betrag          DECIMAL(12,2),
    status          VARCHAR(50) NOT NULL DEFAULT 'OFFEN',
    -- Status: OFFEN, IN_BEARBEITUNG, ABGESCHLOSSEN, ABGELEHNT
    massnahme       TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am    TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ============================================================
-- ABRECHNUNG
-- ============================================================

-- Rechnungen (an Kunden)
CREATE TABLE rechnungen (
    id              SERIAL PRIMARY KEY,
    rechnungs_nr    VARCHAR(50) NOT NULL UNIQUE,
    kunden_id       INT NOT NULL REFERENCES kunden(id),
    rechnungsdatum  DATE NOT NULL,
    faelligkeitsdatum DATE NOT NULL,
    status          VARCHAR(50) NOT NULL DEFAULT 'OFFEN',
    -- Status: OFFEN, BEZAHLT, TEILBEZAHLT, GEMAHNT, STORNIERT
    nettobetrag     DECIMAL(12,2) NOT NULL,
    mwst_betrag     DECIMAL(12,2) NOT NULL,
    bruttobetrag    DECIMAL(12,2) NOT NULL,
    bezahlt_am      DATE,
    bezahlter_betrag DECIMAL(12,2),
    pdf_pfad        TEXT,
    bemerkung       TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am    TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Rechnungspositionen
CREATE TABLE rechnungspositionen (
    id              SERIAL PRIMARY KEY,
    rechnungs_id    INT NOT NULL REFERENCES rechnungen(id) ON DELETE CASCADE,
    lieferschein_id INT REFERENCES lieferscheine(id),
    beschreibung    TEXT NOT NULL,
    menge           DECIMAL(12,3) NOT NULL,
    einheit         VARCHAR(20) NOT NULL DEFAULT 'kg',
    preis_je_einheit DECIMAL(10,4) NOT NULL,
    nettobetrag     DECIMAL(12,2) NOT NULL,
    mwst_satz       DECIMAL(5,2) NOT NULL DEFAULT 7.00
);

-- Gutschriften
CREATE TABLE gutschriften (
    id              SERIAL PRIMARY KEY,
    gutschrift_nr   VARCHAR(50) NOT NULL UNIQUE,
    rechnungs_id    INT REFERENCES rechnungen(id),
    reklamation_id  INT REFERENCES reklamationen(id),
    kunden_id       INT NOT NULL REFERENCES kunden(id),
    datum           DATE NOT NULL,
    nettobetrag     DECIMAL(12,2) NOT NULL,
    mwst_betrag     DECIMAL(12,2) NOT NULL,
    bruttobetrag    DECIMAL(12,2) NOT NULL,
    grund           TEXT,
    pdf_pfad        TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Bauernabrechnung
CREATE TABLE bauernabrechnung (
    id              SERIAL PRIMARY KEY,
    abrechnung_nr   VARCHAR(50) NOT NULL UNIQUE,
    bauer_id        INT NOT NULL REFERENCES bauern(id),
    periode_von     DATE NOT NULL,
    periode_bis     DATE NOT NULL,
    status          VARCHAR(50) NOT NULL DEFAULT 'ENTWURF',
    -- Status: ENTWURF, FREIGEGEBEN, BEZAHLT
    gesamt_menge_kg DECIMAL(12,3) NOT NULL DEFAULT 0,
    auszahlungsbetrag DECIMAL(12,2) NOT NULL DEFAULT 0,
    pdf_pfad        TEXT,
    erstellt_von    INT REFERENCES benutzer(id),
    erstellt_am     TIMESTAMP NOT NULL DEFAULT NOW(),
    geaendert_am    TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Bauernabrechnung-Positionen
CREATE TABLE bauernabrechnung_positionen (
    id                  SERIAL PRIMARY KEY,
    abrechnung_id       INT NOT NULL REFERENCES bauernabrechnung(id) ON DELETE CASCADE,
    lieferschein_pos_id INT REFERENCES lieferschein_positionen(id),
    produkt_id          INT NOT NULL REFERENCES produkte(id),
    sorte_id            INT REFERENCES sorten(id),
    menge_kg            DECIMAL(12,3) NOT NULL,
    preis_je_kg         DECIMAL(10,4) NOT NULL,
    betrag              DECIMAL(12,2) NOT NULL
);

-- ============================================================
-- SYSTEM
-- ============================================================

-- Nummernkreise
CREATE TABLE nummernkreise (
    id          SERIAL PRIMARY KEY,
    typ         VARCHAR(50) NOT NULL UNIQUE,
    praefix     VARCHAR(20),
    letzter_wert INT NOT NULL DEFAULT 0,
    stellen     INT NOT NULL DEFAULT 6
);

INSERT INTO nummernkreise (typ, praefix, letzter_wert, stellen) VALUES
    ('LIEFERSCHEIN', 'LS', 0, 6),
    ('RECHNUNG',     'RE', 0, 6),
    ('GUTSCHRIFT',   'GS', 0, 6),
    ('LIEFERPLAN',   'LP', 0, 6),
    ('REKLAMATION',  'RK', 0, 6),
    ('BAUERNABRECHNUNG', 'BA', 0, 6),
    ('VERKAUF',      'VK', 0, 6);

-- Audit-Log
CREATE TABLE audit_log (
    id          BIGSERIAL PRIMARY KEY,
    tabelle     VARCHAR(100) NOT NULL,
    datensatz_id INT NOT NULL,
    aktion      VARCHAR(20) NOT NULL,  -- INSERT, UPDATE, DELETE
    alte_werte  JSONB,
    neue_werte  JSONB,
    benutzer_id INT REFERENCES benutzer(id),
    zeitstempel TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ============================================================
-- INDIZES
-- ============================================================

CREATE INDEX idx_lagerbewegungen_datum     ON lagerbewegungen(buchungsdatum);
CREATE INDEX idx_lagerbewegungen_bauer     ON lagerbewegungen(bauer_id);
CREATE INDEX idx_lagerbewegungen_produkt   ON lagerbewegungen(produkt_id);
CREATE INDEX idx_lieferscheine_kunde       ON lieferscheine(kunden_id);
CREATE INDEX idx_lieferscheine_datum       ON lieferscheine(lieferdatum);
CREATE INDEX idx_rechnungen_kunde          ON rechnungen(kunden_id);
CREATE INDEX idx_rechnungen_faellig        ON rechnungen(faelligkeitsdatum);
CREATE INDEX idx_bauernabrechnung_bauer    ON bauernabrechnung(bauer_id);
CREATE INDEX idx_preise_produkt            ON preise(produkt_id, gueltig_ab);
CREATE INDEX idx_audit_tabelle             ON audit_log(tabelle, datensatz_id);

-- ============================================================
-- DEMODATEN
-- ============================================================

INSERT INTO packstellen (kuerzel, bezeichnung, adresse) VALUES
    ('PS1', 'Packstelle Nord', 'Hauptstraße 1, 12345 Musterstadt'),
    ('PS2', 'Packstelle Süd',  'Nebenstraße 5, 12346 Beispieldorf');

INSERT INTO benutzer (benutzername, passwort_hash, vorname, nachname, email, rolle) VALUES
    ('admin', crypt('admin123', gen_salt('bf')), 'Admin', 'User', 'admin@erzeuger.local', 'admin');

INSERT INTO produkte (produkt_nr, bezeichnung, einheit) VALUES
    ('KA', 'Kartoffeln',   'kg'),
    ('MO', 'Möhren',       'kg'),
    ('ZW', 'Zwiebeln',     'kg'),
    ('KO', 'Kohlrabi',     'Stk'),
    ('SP', 'Spinat',       'kg');

INSERT INTO sorten (produkt_id, sortenname, sortencode) VALUES
    (1, 'Agria',       'KA-AG'),
    (1, 'Belana',      'KA-BE'),
    (1, 'Linda',       'KA-LI'),
    (2, 'Nantaise',    'MO-NA'),
    (2, 'Yellowstone', 'MO-YE');

/* ============================================================
   Erzeugergemeinschaft ERP – Frontend App
   ============================================================ */

const API = '/api';
let authToken = localStorage.getItem('erzeuger_token') || null;
let currentUser = null;

// ============================================================
// API-Helfer
// ============================================================

async function apiFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
  const res = await fetch(API + path, { ...options, headers: { ...headers, ...options.headers } });
  if (res.status === 401) { logout(); return; }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Fehler' }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res;
}

const get  = (path)        => apiFetch(path);
const post = (path, body)  => apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
const put  = (path, body)  => apiFetch(path, { method: 'PUT',  body: JSON.stringify(body) });

// ============================================================
// Toast
// ============================================================

function toast(msg, type = 'success') {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  document.getElementById('toast-container').appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ============================================================
// Modal
// ============================================================

function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-overlay').style.display = 'flex';
}
function closeModal() {
  document.getElementById('modal-overlay').style.display = 'none';
}
document.getElementById('modal-close').onclick = closeModal;
document.getElementById('modal-overlay').onclick = e => { if (e.target === e.currentTarget) closeModal(); };

// ============================================================
// Login
// ============================================================

document.getElementById('login-form').onsubmit = async (e) => {
  e.preventDefault();
  const errDiv = document.getElementById('login-error');
  errDiv.style.display = 'none';
  try {
    const data = await post('/auth/login', {
      benutzername: document.getElementById('login-user').value,
      passwort:     document.getElementById('login-pass').value,
    });
    authToken = data.token;
    currentUser = data.benutzer;
    localStorage.setItem('erzeuger_token', authToken);
    showApp();
  } catch (err) {
    errDiv.textContent = err.message;
    errDiv.style.display = 'block';
  }
};

function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('user-display').textContent =
    `${currentUser.vorname || ''} ${currentUser.nachname || ''} (${currentUser.rolle})`;
  navigateTo('dashboard');
}

function logout() {
  authToken = null; currentUser = null;
  localStorage.removeItem('erzeuger_token');
  document.getElementById('app').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
}

document.getElementById('logout-btn').onclick = logout;

// ============================================================
// Navigation
// ============================================================

document.querySelectorAll('.nav-link').forEach(link => {
  link.onclick = e => { e.preventDefault(); navigateTo(link.dataset.page); };
});

function navigateTo(page) {
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
  const link = document.querySelector(`[data-page="${page}"]`);
  if (link) link.classList.add('active');
  const pc = document.getElementById('page-content');
  pc.innerHTML = '<div class="loading">⏳ Wird geladen…</div>';
  const pages = {
    'dashboard': renderDashboard,
    'bauern': renderBauern,
    'kunden': renderKunden,
    'produkte': renderProdukte,
    'preise': renderPreise,
    'packstellen': renderPackstellen,
    'lagerorte': renderLagerorte,
    'lagerbestand': renderLagerbestand,
    'lagerbuchung': renderLagerbuchung,
    'lagerbewegungen': renderLagerbewegungen,
    'lieferplanung': renderLieferplanung,
    'lieferscheine': renderLieferscheine,
    'reklamationen': renderReklamationen,
    'rechnungen': renderRechnungen,
    'gutschriften': renderGutschriften,
    'bauernabrechnung': renderBauernabrechnung,
    'reporting': renderReporting,
  };
  if (pages[page]) pages[page](pc);
  else pc.innerHTML = `<div class="empty-state"><div class="empty-icon">🚧</div><p>Seite "${page}" in Entwicklung</p></div>`;
}

// ============================================================
// DASHBOARD
// ============================================================

async function renderDashboard(el) {
  try {
    const d = await get('/reporting/dashboard');
    el.innerHTML = `
      <div class="page-header"><h2>📊 Dashboard</h2></div>
      <div class="dashboard-grid">
        <div class="stat-card">
          <div class="stat-icon">📦</div>
          <div class="stat-label">Lagerbestand</div>
          <div class="stat-value">${fmt(d.lagerbestand_kg)} kg</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">💶</div>
          <div class="stat-label">Umsatz YTD</div>
          <div class="stat-value">${fmtEur(d.umsatz_ytd)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">🧾</div>
          <div class="stat-label">Offene Rechnungen</div>
          <div class="stat-value">${fmtEur(d.offene_rechnungen_betrag)}</div>
          <div class="stat-label">${d.offene_rechnungen_anzahl} Stück</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon">🔄</div>
          <div class="stat-label">Lagerbewegungen heute</div>
          <div class="stat-value">${d.lagerbewegungen_heute}</div>
        </div>
      </div>
      <div class="two-col">
        <div id="dash-lager" class="card"><div class="loading">⏳</div></div>
        <div id="dash-offen" class="card"><div class="loading">⏳</div></div>
      </div>`;
    // Lager je Produkt
    const lager = await get('/lager/bestand/gesamt');
    document.getElementById('dash-lager').innerHTML = `
      <div class="card-title">📦 Lagerbestand je Produkt</div>
      <table><thead><tr><th>Produkt</th><th>Sorte</th><th class="text-right">Menge (kg)</th></tr></thead>
      <tbody>${lager.map(r => `<tr><td>${r.produkt_name}</td><td>${r.sortenname||'–'}</td>
        <td class="text-right">${fmt(r.gesamt_kg)}</td></tr>`).join('')}</tbody></table>`;
    // Offene Posten
    const op = await get('/reporting/offene-posten');
    document.getElementById('dash-offen').innerHTML = `
      <div class="card-title">🧾 Offene Posten (${op.length})</div>
      <table><thead><tr><th>Rechnung</th><th>Kunde</th><th>Fällig</th><th class="text-right">Betrag</th></tr></thead>
      <tbody>${op.slice(0,8).map(r => `<tr>
        <td>${r.rechnungs_nr}</td><td>${r.firmenname}</td>
        <td class="${r.ueberfaellig_tage > 0 ? 'text-danger' : ''}">${fmtDate(r.faelligkeitsdatum)}</td>
        <td class="text-right">${fmtEur(r.bruttobetrag)}</td></tr>`).join('')}</tbody></table>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// BAUERN
// ============================================================

async function renderBauern(el) {
  try {
    const bauern = await get('/stammdaten/bauern?aktiv=true');
    el.innerHTML = `
      <div class="page-header">
        <h2>🚜 Bauern (${bauern.length})</h2>
        <div class="page-actions">
          <button class="btn btn-primary" onclick="neuerBauer()">+ Neuer Bauer</button>
        </div>
      </div>
      <div class="card">
        <div class="table-container">
        <table><thead><tr>
          <th>Betrieb-Nr</th><th>Betriebsname</th><th>Inhaber</th>
          <th>Ort</th><th>Packstelle</th><th>Aktionen</th>
        </tr></thead><tbody>
        ${bauern.map(b => `<tr>
          <td><strong>${b.betrieb_nr}</strong></td>
          <td>${b.betrieb_name}</td>
          <td>${b.vorname||''} ${b.nachname}</td>
          <td>${b.plz||''} ${b.ort||''}</td>
          <td>${b.packstelle_name||'–'}</td>
          <td><button class="btn btn-sm btn-secondary" onclick="editBauer(${b.id})">✏️ Bearbeiten</button></td>
        </tr>`).join('')}
        </tbody></table></div>
      </div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerBauer() {
  const packstellen = await get('/stammdaten/packstellen');
  openModal('Neuer Bauer', `
    <form id="bauer-form" class="form-grid">
      <div class="form-group"><label>Betrieb-Nr *</label><input name="betrieb_nr" required></div>
      <div class="form-group"><label>Betriebsname *</label><input name="betrieb_name" required></div>
      <div class="form-group"><label>Vorname</label><input name="vorname"></div>
      <div class="form-group"><label>Nachname *</label><input name="nachname" required></div>
      <div class="form-group"><label>Adresse</label><input name="adresse"></div>
      <div class="form-group"><label>PLZ</label><input name="plz"></div>
      <div class="form-group"><label>Ort</label><input name="ort"></div>
      <div class="form-group"><label>Telefon</label><input name="telefon"></div>
      <div class="form-group"><label>E-Mail</label><input name="email" type="email"></div>
      <div class="form-group"><label>IBAN</label><input name="iban"></div>
      <div class="form-group"><label>Packstelle</label>
        <select name="packstelle_id"><option value="">– keine –</option>
        ${packstellen.map(p => `<option value="${p.id}">${p.bezeichnung}</option>`).join('')}
        </select></div>
    </form>
    <div class="mt-2"><button class="btn btn-primary btn-block" onclick="saveBauer()">Speichern</button></div>`);
}

async function saveBauer() {
  const form = document.getElementById('bauer-form');
  const data = Object.fromEntries(new FormData(form));
  try {
    await post('/stammdaten/bauern', data);
    closeModal(); toast('Bauer gespeichert'); navigateTo('bauern');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// KUNDEN
// ============================================================

async function renderKunden(el) {
  try {
    const kunden = await get('/stammdaten/kunden?aktiv=true');
    el.innerHTML = `
      <div class="page-header">
        <h2>🏪 Kunden (${kunden.length})</h2>
        <div class="page-actions">
          <button class="btn btn-primary" onclick="neuerKunde()">+ Neuer Kunde</button>
        </div>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Kunden-Nr</th><th>Firmenname</th><th>Ort</th>
          <th>Zahlungsziel</th><th>Aktionen</th>
        </tr></thead><tbody>
        ${kunden.map(k => `<tr>
          <td>${k.kunden_nr}</td><td><strong>${k.firmenname}</strong></td>
          <td>${k.plz||''} ${k.ort||''}</td>
          <td>${k.zahlungsziel} Tage</td>
          <td><button class="btn btn-sm btn-secondary">✏️</button></td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerKunde() {
  openModal('Neuer Kunde', `
    <form id="kunde-form" class="form-grid">
      <div class="form-group"><label>Kunden-Nr *</label><input name="kunden_nr" required></div>
      <div class="form-group"><label>Firmenname *</label><input name="firmenname" required></div>
      <div class="form-group"><label>Ansprechpartner</label><input name="ansprechpartner"></div>
      <div class="form-group"><label>Adresse</label><input name="adresse"></div>
      <div class="form-group"><label>PLZ</label><input name="plz"></div>
      <div class="form-group"><label>Ort</label><input name="ort"></div>
      <div class="form-group"><label>Telefon</label><input name="telefon"></div>
      <div class="form-group"><label>E-Mail</label><input name="email" type="email"></div>
      <div class="form-group"><label>USt-IdNr</label><input name="ust_id"></div>
      <div class="form-group"><label>Zahlungsziel (Tage)</label><input name="zahlungsziel" type="number" value="30"></div>
    </form>
    <div class="mt-2"><button class="btn btn-primary btn-block" onclick="saveKunde()">Speichern</button></div>`);
}

async function saveKunde() {
  const data = Object.fromEntries(new FormData(document.getElementById('kunde-form')));
  try {
    await post('/stammdaten/kunden', data);
    closeModal(); toast('Kunde gespeichert'); navigateTo('kunden');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// PRODUKTE
// ============================================================

async function renderProdukte(el) {
  try {
    const produkte = await get('/stammdaten/produkte');
    el.innerHTML = `
      <div class="page-header">
        <h2>🥕 Produkte & Sorten</h2>
        <button class="btn btn-primary" onclick="neuesProdukt()">+ Neues Produkt</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr><th>Nr</th><th>Produkt</th><th>Einheit</th><th>Sorten</th><th></th></tr></thead>
        <tbody>${produkte.map(p => `<tr>
          <td>${p.produkt_nr}</td><td><strong>${p.bezeichnung}</strong></td>
          <td>${p.einheit}</td>
          <td>${p.sorten.map(s => `<span class="badge badge-green">${s.sortenname}</span> `).join('')}</td>
          <td><button class="btn btn-sm btn-secondary" onclick="neueSorte(${p.id},'${p.bezeichnung}')">+ Sorte</button></td>
        </tr>`).join('')}</tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuesProdukt() {
  openModal('Neues Produkt', `
    <form id="produkt-form" class="form-grid">
      <div class="form-group"><label>Produkt-Nr *</label><input name="produkt_nr" required></div>
      <div class="form-group"><label>Bezeichnung *</label><input name="bezeichnung" required></div>
      <div class="form-group"><label>Einheit</label>
        <select name="einheit"><option>kg</option><option>Stk</option><option>Kiste</option></select></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('produkt-form')));
      post('/stammdaten/produkte',d).then(()=>{closeModal();toast('Produkt gespeichert');navigateTo('produkte')}).catch(e=>toast(e.message,'error'))
    ">Speichern</button>`);
}

async function neueSorte(produktId, produktName) {
  openModal(`Neue Sorte für: ${produktName}`, `
    <form id="sorte-form" class="form-grid">
      <div class="form-group"><label>Sortenname *</label><input name="sortenname" required></div>
      <div class="form-group"><label>Sortencode</label><input name="sortencode"></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('sorte-form')));
      d.produkt_id=${produktId};
      post('/stammdaten/sorten',d).then(()=>{closeModal();toast('Sorte gespeichert');navigateTo('produkte')}).catch(e=>toast(e.message,'error'))
    ">Speichern</button>`);
}

// ============================================================
// PREISE
// ============================================================

async function renderPreise(el) {
  try {
    const preise = await get('/stammdaten/preise');
    el.innerHTML = `
      <div class="page-header">
        <h2>💶 Preise</h2>
        <button class="btn btn-primary" onclick="neuerPreis()">+ Neuer Preis</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr><th>Produkt</th><th>Sorte</th><th>Kunde</th>
          <th class="text-right">Preis/kg</th><th>Gültig ab</th><th>Gültig bis</th></tr></thead>
        <tbody>${preise.map(p => `<tr>
          <td>${p.produkt_name}</td><td>${p.sortenname||'Alle Sorten'}</td>
          <td>${p.kunden_name||'<em>Standardpreis</em>'}</td>
          <td class="text-right"><strong>${fmtEur(p.preis)}</strong></td>
          <td>${fmtDate(p.gueltig_ab)}</td><td>${p.gueltig_bis ? fmtDate(p.gueltig_bis) : '–'}</td>
        </tr>`).join('')}</tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerPreis() {
  const [produkte, kunden] = await Promise.all([get('/stammdaten/produkte'), get('/stammdaten/kunden')]);
  openModal('Neuer Preis', `
    <form id="preis-form" class="form-grid">
      <div class="form-group"><label>Produkt *</label>
        <select name="produkt_id" required id="pp-produkt" onchange="loadSortenPreis(this.value)">
          <option value="">– wählen –</option>
          ${produkte.map(p=>`<option value="${p.id}">${p.bezeichnung}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Sorte</label>
        <select name="sorte_id" id="pp-sorte"><option value="">Alle Sorten</option></select></div>
      <div class="form-group"><label>Kunde</label>
        <select name="kunden_id"><option value="">Standardpreis</option>
          ${kunden.map(k=>`<option value="${k.id}">${k.firmenname}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Preis/kg *</label><input name="preis" type="number" step="0.0001" required></div>
      <div class="form-group"><label>Gültig ab *</label><input name="gueltig_ab" type="date" value="${today()}" required></div>
      <div class="form-group"><label>Gültig bis</label><input name="gueltig_bis" type="date"></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="savePreis()">Speichern</button>`);
}

async function savePreis() {
  const data = Object.fromEntries(new FormData(document.getElementById('preis-form')));
  try {
    await post('/stammdaten/preise', data);
    closeModal(); toast('Preis gespeichert'); navigateTo('preise');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// PACKSTELLEN
// ============================================================

async function renderPackstellen(el) {
  try {
    const packstellen = await get('/stammdaten/packstellen');
    const aktive = packstellen.filter(p => p.aktiv);
    const inaktive = packstellen.filter(p => !p.aktiv);
    el.innerHTML = `
      <div class="page-header">
        <h2>🏭 Packstellen (${aktive.length})</h2>
        <div class="page-actions">
          <button class="btn btn-primary" onclick="neuePackstelle()">+ Neue Packstelle</button>
        </div>
      </div>
      <div class="card">
        <div class="table-container">
          <table><thead><tr>
            <th>Kürzel</th><th>Bezeichnung</th><th>Adresse</th><th>Status</th><th>Aktionen</th>
          </tr></thead><tbody>
          ${aktive.map(p => `<tr>
            <td><strong>${p.kuerzel}</strong></td>
            <td>${p.bezeichnung}</td>
            <td>${p.adresse || '–'}</td>
            <td><span class="badge badge-green">Aktiv</span></td>
            <td>
              <button class="btn btn-sm btn-secondary" onclick="editPackstelle(${p.id})">✏️ Bearbeiten</button>
              <button class="btn btn-sm btn-danger" onclick="deactivatePackstelle(${p.id},'${p.bezeichnung}')">🔴 Deaktivieren</button>
            </td>
          </tr>`).join('')}
          ${inaktive.map(p => `<tr style="opacity:0.5">
            <td><strong>${p.kuerzel}</strong></td>
            <td>${p.bezeichnung}</td>
            <td>${p.adresse || '–'}</td>
            <td><span class="badge">Inaktiv</span></td>
            <td><button class="btn btn-sm btn-secondary" onclick="editPackstelle(${p.id})">✏️ Bearbeiten</button></td>
          </tr>`).join('')}
          </tbody></table>
        </div>
      </div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuePackstelle() {
  openModal('Neue Packstelle', `
    <form id="packstelle-form" class="form-grid">
      <div class="form-group"><label>Kürzel *</label><input name="kuerzel" required placeholder="z.B. PS-NORD"></div>
      <div class="form-group"><label>Bezeichnung *</label><input name="bezeichnung" required placeholder="z.B. Packstelle Nord"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Adresse</label>
        <input name="adresse" placeholder="Straße, PLZ Ort"></div>
    </form>
    <div class="mt-2">
      <button class="btn btn-primary btn-block" onclick="savePackstelle()">Speichern</button>
    </div>`);
}

async function savePackstelle() {
  const data = Object.fromEntries(new FormData(document.getElementById('packstelle-form')));
  try {
    await post('/stammdaten/packstellen', data);
    closeModal(); toast('Packstelle gespeichert'); navigateTo('packstellen');
  } catch(e) { toast(e.message, 'error'); }
}

async function editPackstelle(id) {
  const packstellen = await get('/stammdaten/packstellen');
  const p = packstellen.find(x => x.id === id);
  if (!p) return;
  openModal('Packstelle bearbeiten', `
    <form id="packstelle-form" class="form-grid">
      <div class="form-group"><label>Kürzel *</label><input name="kuerzel" value="${p.kuerzel}" required></div>
      <div class="form-group"><label>Bezeichnung *</label><input name="bezeichnung" value="${p.bezeichnung}" required></div>
      <div class="form-group" style="grid-column:1/-1"><label>Adresse</label>
        <input name="adresse" value="${p.adresse || ''}"></div>
      <div class="form-group"><label>Status</label>
        <select name="aktiv">
          <option value="true" ${p.aktiv ? 'selected' : ''}>Aktiv</option>
          <option value="false" ${!p.aktiv ? 'selected' : ''}>Inaktiv</option>
        </select></div>
    </form>
    <div class="mt-2">
      <button class="btn btn-primary btn-block" onclick="updatePackstelle(${id})">Änderungen speichern</button>
    </div>`);
}

async function updatePackstelle(id) {
  const raw = Object.fromEntries(new FormData(document.getElementById('packstelle-form')));
  const data = { ...raw, aktiv: raw.aktiv === 'true' };
  try {
    await put(`/stammdaten/packstellen/${id}`, data);
    closeModal(); toast('Packstelle aktualisiert'); navigateTo('packstellen');
  } catch(e) { toast(e.message, 'error'); }
}

async function deactivatePackstelle(id, name) {
  if (!confirm(`Packstelle "${name}" wirklich deaktivieren?`)) return;
  try {
    await apiFetch(`/stammdaten/packstellen/${id}`, { method: 'DELETE' });
    toast('Packstelle deaktiviert'); navigateTo('packstellen');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// LAGERORTE
// ============================================================

async function renderLagerorte(el) {
  try {
    const [lagerorte, packstellen] = await Promise.all([
      get('/lager/orte'),
      get('/stammdaten/packstellen')
    ]);
    // Alle Lagerorte (inkl. inaktive) für die Verwaltung separat laden
    const alleOrte = lagerorte; // GET /lager/orte liefert nur aktive; wir zeigen diese an

    // Gruppierung nach Packstelle
    const grouped = {};
    packstellen.forEach(p => { grouped[p.id] = { packstelle: p, orte: [] }; });
    alleOrte.forEach(o => {
      if (grouped[o.packstelle_id]) grouped[o.packstelle_id].orte.push(o);
    });

    const rows = Object.values(grouped).filter(g => g.orte.length > 0 || g.packstelle.aktiv).map(g => `
      <tr class="table-group-header">
        <td colspan="5"><strong>🏭 ${g.packstelle.bezeichnung}</strong> (${g.packstelle.kuerzel})</td>
      </tr>
      ${g.orte.length === 0
        ? `<tr><td colspan="5" class="text-muted" style="padding-left:2rem">Keine Lagerorte vorhanden</td></tr>`
        : g.orte.map(o => `<tr>
            <td style="padding-left:2rem">🗄️ ${o.bezeichnung}</td>
            <td>${o.kapazitaet_kg ? fmt(o.kapazitaet_kg) + ' kg' : '–'}</td>
            <td><span class="badge badge-green">Aktiv</span></td>
            <td>
              <button class="btn btn-sm btn-secondary" onclick="editLagerort(${o.id})">✏️ Bearbeiten</button>
              <button class="btn btn-sm btn-danger" onclick="deactivateLagerort(${o.id},'${o.bezeichnung}')">🔴 Deaktivieren</button>
            </td>
          </tr>`).join('')
      }`).join('');

    el.innerHTML = `
      <div class="page-header">
        <h2>🗄️ Lagerorte (${alleOrte.length})</h2>
        <div class="page-actions">
          <button class="btn btn-primary" onclick="neuerLagerort()">+ Neuer Lagerort</button>
        </div>
      </div>
      <div class="card">
        <div class="table-container">
          <table><thead><tr>
            <th>Bezeichnung</th><th>Kapazität</th><th>Status</th><th>Aktionen</th>
          </tr></thead><tbody>
          ${rows || '<tr><td colspan="4" class="empty-state">Keine Lagerorte vorhanden</td></tr>'}
          </tbody></table>
        </div>
      </div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerLagerort() {
  const packstellen = await get('/stammdaten/packstellen');
  const aktive = packstellen.filter(p => p.aktiv);
  openModal('Neuer Lagerort', `
    <form id="lagerort-form" class="form-grid">
      <div class="form-group"><label>Packstelle *</label>
        <select name="packstelle_id" required>
          <option value="">– wählen –</option>
          ${aktive.map(p => `<option value="${p.id}">${p.bezeichnung}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Bezeichnung *</label>
        <input name="bezeichnung" required placeholder="z.B. Kühlhaus A"></div>
      <div class="form-group"><label>Kapazität (kg)</label>
        <input name="kapazitaet_kg" type="number" step="0.01" min="0" placeholder="optional"></div>
    </form>
    <div class="mt-2">
      <button class="btn btn-primary btn-block" onclick="saveLagerort()">Speichern</button>
    </div>`);
}

async function saveLagerort() {
  const data = Object.fromEntries(new FormData(document.getElementById('lagerort-form')));
  if (!data.kapazitaet_kg) delete data.kapazitaet_kg;
  try {
    await post('/lager/orte', data);
    closeModal(); toast('Lagerort gespeichert'); navigateTo('lagerorte');
  } catch(e) { toast(e.message, 'error'); }
}

async function editLagerort(id) {
  const [lagerorte, packstellen] = await Promise.all([
    get('/lager/orte'), get('/stammdaten/packstellen')
  ]);
  const o = lagerorte.find(x => x.id === id);
  if (!o) return;
  openModal('Lagerort bearbeiten', `
    <form id="lagerort-form" class="form-grid">
      <div class="form-group"><label>Packstelle *</label>
        <select name="packstelle_id" required>
          ${packstellen.map(p => `<option value="${p.id}" ${p.id === o.packstelle_id ? 'selected' : ''}>${p.bezeichnung}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Bezeichnung *</label>
        <input name="bezeichnung" value="${o.bezeichnung}" required></div>
      <div class="form-group"><label>Kapazität (kg)</label>
        <input name="kapazitaet_kg" type="number" step="0.01" min="0" value="${o.kapazitaet_kg || ''}"></div>
      <div class="form-group"><label>Status</label>
        <select name="aktiv">
          <option value="true" selected>Aktiv</option>
          <option value="false">Inaktiv</option>
        </select></div>
    </form>
    <div class="mt-2">
      <button class="btn btn-primary btn-block" onclick="updateLagerort(${id})">Änderungen speichern</button>
    </div>`);
}

async function updateLagerort(id) {
  const raw = Object.fromEntries(new FormData(document.getElementById('lagerort-form')));
  const data = { ...raw, aktiv: raw.aktiv === 'true' };
  if (!data.kapazitaet_kg) delete data.kapazitaet_kg;
  try {
    await put(`/lager/orte/${id}`, data);
    closeModal(); toast('Lagerort aktualisiert'); navigateTo('lagerorte');
  } catch(e) { toast(e.message, 'error'); }
}

async function deactivateLagerort(id, name) {
  if (!confirm(`Lagerort "${name}" wirklich deaktivieren?`)) return;
  try {
    await apiFetch(`/lager/orte/${id}`, { method: 'DELETE' });
    toast('Lagerort deaktiviert'); navigateTo('lagerorte');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// LAGERBESTAND
// ============================================================

async function renderLagerbestand(el) {
  try {
    const bestand = await get('/lager/bestand');
    el.innerHTML = `
      <div class="page-header"><h2>📦 Lagerbestand</h2></div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Betrieb</th><th>Produkt</th><th>Sorte</th><th>Lagerort</th>
          <th>Packstelle</th><th class="text-right">Menge (kg)</th><th>Eingelagert</th>
        </tr></thead><tbody>
        ${bestand.map(b => `<tr>
          <td>${b.betrieb_nr} – ${b.betrieb_name}</td>
          <td>${b.produkt_name}</td><td>${b.sortenname||'–'}</td>
          <td>${b.lagerort_name}</td><td>${b.packstelle_name}</td>
          <td class="text-right"><strong>${fmt(b.menge_kg)}</strong></td>
          <td>${b.einlagerdatum ? fmtDate(b.einlagerdatum) : '–'}</td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// LAGERBUCHUNG
// ============================================================

async function renderLagerbuchung(el) {
  try {
    const [lagerorte, bauern, produkte] = await Promise.all([
      get('/lager/orte'), get('/stammdaten/bauern?aktiv=true'), get('/stammdaten/produkte')
    ]);
    el.innerHTML = `
      <div class="page-header"><h2>📋 Lagerbuchung</h2></div>
      <div class="card">
        <form id="buchung-form" class="form-grid">
          <div class="form-group"><label>Bewegungsart *</label>
            <select name="bewegungsart" required>
              <option value="EINLAGERUNG">Einlagerung</option>
              <option value="AUSLAGERUNG">Auslagerung</option>
              <option value="KORREKTUR">Korrektur</option>
              <option value="ABGANG_VERLUST">Abgang / Verlust</option>
            </select></div>
          <div class="form-group"><label>Lagerort *</label>
            <select name="lagerort_id" required>
              ${lagerorte.map(l=>`<option value="${l.id}">${l.packstelle_name} – ${l.bezeichnung}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>Bauer *</label>
            <select name="bauer_id" required>
              ${bauern.map(b=>`<option value="${b.id}">${b.betrieb_nr} – ${b.betrieb_name}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>Produkt *</label>
            <select name="produkt_id" id="buch-produkt" required onchange="loadSortenBuchung(this.value)">
              <option value="">– wählen –</option>
              ${produkte.map(p=>`<option value="${p.id}">${p.bezeichnung}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>Sorte</label>
            <select name="sorte_id" id="buch-sorte"><option value="">– keine –</option></select></div>
          <div class="form-group"><label>Menge (kg) *</label>
            <input name="menge_kg" type="number" step="0.001" min="0.001" required></div>
          <div class="form-group"><label>Charge</label><input name="charge"></div>
          <div class="form-group"><label>Bemerkung</label><input name="bemerkung"></div>
        </form>
        <button class="btn btn-primary mt-2" onclick="saveBuchung()">💾 Buchung speichern</button>
      </div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function loadSortenBuchung(produktId) {
  if (!produktId) return;
  const produkte = await get('/stammdaten/produkte');
  const prod = produkte.find(p => p.id == produktId);
  const sel = document.getElementById('buch-sorte');
  sel.innerHTML = `<option value="">– keine –</option>` +
    (prod?.sorten||[]).map(s=>`<option value="${s.id}">${s.sortenname}</option>`).join('');
}

async function saveBuchung() {
  const data = Object.fromEntries(new FormData(document.getElementById('buchung-form')));
  try {
    await post('/lager/bewegungen', data);
    toast('Buchung gespeichert'); navigateTo('lagerbuchung');
  } catch(e) { toast(e.message, 'error'); }
}

// ============================================================
// LAGERBEWEGUNGEN
// ============================================================

async function renderLagerbewegungen(el) {
  try {
    const bewegungen = await get('/lager/bewegungen');
    el.innerHTML = `
      <div class="page-header"><h2>🔄 Lagerbewegungen</h2></div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Datum</th><th>Art</th><th>Bauer</th><th>Produkt</th><th>Sorte</th>
          <th>Lagerort</th><th class="text-right">Menge (kg)</th>
        </tr></thead><tbody>
        ${bewegungen.map(b => `<tr>
          <td>${fmtDateTime(b.buchungsdatum)}</td>
          <td><span class="badge ${artBadge(b.bewegungsart)}">${b.bewegungsart}</span></td>
          <td>${b.betrieb_name}</td><td>${b.produkt_name}</td>
          <td>${b.sortenname||'–'}</td><td>${b.lagerort_name}</td>
          <td class="text-right ${b.menge_kg >= 0 ? 'text-success' : 'text-danger'}">
            ${b.menge_kg >= 0 ? '+' : ''}${fmt(b.menge_kg)}</td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// LIEFERPLANUNG
// ============================================================

async function renderLieferplanung(el) {
  try {
    const plaene = await get('/lieferplanung?');
    el.innerHTML = `
      <div class="page-header">
        <h2>📅 Lieferpläne</h2>
        <button class="btn btn-primary" onclick="neuerLieferplan()">+ Neuer Plan</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Plan-Nr</th><th>Kunde</th><th>KW / Jahr</th><th>Lieferdatum</th>
          <th>Positionen</th><th>Status</th><th>Aktionen</th>
        </tr></thead><tbody>
        ${plaene.map(p => `<tr>
          <td>${p.plan_nr}</td><td>${p.kunden_name}</td>
          <td>KW ${p.lieferwoche} / ${p.lieferjahr}</td>
          <td>${p.lieferdatum ? fmtDate(p.lieferdatum) : '–'}</td>
          <td>${p.anzahl_positionen}</td>
          <td><span class="badge ${statusBadge(p.status)}">${p.status}</span></td>
          <td>
            <a href="/api/lieferplanung/${p.id}/export" class="btn btn-sm btn-secondary">📥 CSV</a>
          </td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerLieferplan() {
  const kunden = await get('/stammdaten/kunden?aktiv=true');
  openModal('Neuer Lieferplan', `
    <form id="lp-form" class="form-grid">
      <div class="form-group"><label>Kunde *</label>
        <select name="kunden_id" required>
          ${kunden.map(k=>`<option value="${k.id}">${k.firmenname}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Kalenderwoche *</label>
        <input name="lieferwoche" type="number" min="1" max="53" required></div>
      <div class="form-group"><label>Jahr *</label>
        <input name="lieferjahr" type="number" value="${new Date().getFullYear()}" required></div>
      <div class="form-group"><label>Lieferdatum</label><input name="lieferdatum" type="date"></div>
      <div class="form-group"><label>Bemerkung</label><input name="bemerkung"></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('lp-form')));
      post('/lieferplanung',{...d,positionen:[]}).then(()=>{closeModal();toast('Lieferplan erstellt');navigateTo('lieferplanung')}).catch(e=>toast(e.message,'error'))
    ">Speichern</button>`);
}

// ============================================================
// LIEFERSCHEINE
// ============================================================

async function renderLieferscheine(el) {
  try {
    const ls = await get('/verkauf/lieferscheine');
    el.innerHTML = `
      <div class="page-header">
        <h2>🚛 Lieferscheine</h2>
        <button class="btn btn-primary" onclick="neuerLieferschein()">+ Neuer Lieferschein</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>LS-Nr</th><th>Datum</th><th>Kunde</th><th>Packstelle</th>
          <th class="text-right">Betrag (netto)</th><th>Status</th><th>Aktionen</th>
        </tr></thead><tbody>
        ${ls.map(l => `<tr>
          <td><strong>${l.ls_nr}</strong></td>
          <td>${fmtDate(l.lieferdatum)}</td>
          <td>${l.kunden_name}</td>
          <td>${l.packstelle_name||'–'}</td>
          <td class="text-right">${fmtEur(l.gesamtbetrag)}</td>
          <td><span class="badge ${statusBadge(l.status)}">${l.status}</span></td>
          <td>
            <a href="/api/verkauf/lieferscheine/${l.id}/pdf" target="_blank" class="btn btn-sm btn-secondary">📄 PDF</a>
          </td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neuerLieferschein() {
  const [kunden, packstellen] = await Promise.all([
    get('/stammdaten/kunden?aktiv=true'), get('/stammdaten/packstellen')
  ]);
  openModal('Neuer Lieferschein', `
    <form id="ls-form" class="form-grid">
      <div class="form-group"><label>Kunde *</label>
        <select name="kunden_id" required>
          ${kunden.map(k=>`<option value="${k.id}">${k.firmenname}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Packstelle</label>
        <select name="packstelle_id">
          ${packstellen.map(p=>`<option value="${p.id}">${p.bezeichnung}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Lieferdatum *</label>
        <input name="lieferdatum" type="date" value="${today()}" required></div>
      <div class="form-group"><label>Fahrer</label><input name="fahrer"></div>
      <div class="form-group"><label>Kennzeichen</label><input name="kennzeichen"></div>
      <div class="form-group"><label>Bemerkung</label><input name="bemerkung"></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('ls-form')));
      post('/verkauf/lieferscheine',{...d,positionen:[]}).then(r=>{closeModal();toast('Lieferschein '+r.ls_nr+' erstellt');navigateTo('lieferscheine')}).catch(e=>toast(e.message,'error'))
    ">Speichern</button>`);
}

// ============================================================
// REKLAMATIONEN
// ============================================================

async function renderReklamationen(el) {
  try {
    const rekla = await get('/verkauf/reklamationen');
    el.innerHTML = `
      <div class="page-header">
        <h2>⚠️ Reklamationen</h2>
        <button class="btn btn-primary" onclick="neueReklamation()">+ Neue Reklamation</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Rekla-Nr</th><th>Datum</th><th>Kunde</th><th>Lieferschein</th>
          <th class="text-right">Betrag</th><th>Status</th>
        </tr></thead><tbody>
        ${rekla.map(r => `<tr>
          <td>${r.rekla_nr}</td><td>${fmtDate(r.datum)}</td>
          <td>${r.kunden_name}</td><td>${r.lieferschein_nr||'–'}</td>
          <td class="text-right">${r.betrag ? fmtEur(r.betrag) : '–'}</td>
          <td><span class="badge ${statusBadge(r.status)}">${r.status}</span></td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neueReklamation() {
  const kunden = await get('/stammdaten/kunden?aktiv=true');
  openModal('Neue Reklamation', `
    <form id="rekla-form" class="form-grid">
      <div class="form-group"><label>Kunde *</label>
        <select name="kunden_id" required>
          ${kunden.map(k=>`<option value="${k.id}">${k.firmenname}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Datum *</label><input name="datum" type="date" value="${today()}" required></div>
      <div class="form-group"><label>Menge (kg)</label><input name="menge_kg" type="number" step="0.001"></div>
      <div class="form-group"><label>Betrag (€)</label><input name="betrag" type="number" step="0.01"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Grund *</label>
        <textarea name="grund" required rows="3" style="resize:vertical"></textarea></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('rekla-form')));
      post('/verkauf/reklamationen',d).then(()=>{closeModal();toast('Reklamation gespeichert');navigateTo('reklamationen')}).catch(e=>toast(e.message,'error'))
    ">Speichern</button>`);
}

// ============================================================
// RECHNUNGEN
// ============================================================

async function renderRechnungen(el) {
  try {
    const rechnungen = await get('/abrechnung/rechnungen');
    el.innerHTML = `
      <div class="page-header"><h2>🧾 Rechnungen</h2></div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Rechnungs-Nr</th><th>Datum</th><th>Fällig</th><th>Kunde</th>
          <th class="text-right">Netto</th><th class="text-right">Brutto</th>
          <th>Status</th><th>Aktionen</th>
        </tr></thead><tbody>
        ${rechnungen.map(r => `<tr>
          <td><strong>${r.rechnungs_nr}</strong></td>
          <td>${fmtDate(r.rechnungsdatum)}</td>
          <td>${fmtDate(r.faelligkeitsdatum)}</td>
          <td>${r.kunden_name}</td>
          <td class="text-right">${fmtEur(r.nettobetrag)}</td>
          <td class="text-right"><strong>${fmtEur(r.bruttobetrag)}</strong></td>
          <td><span class="badge ${statusBadge(r.status)}">${r.status}</span></td>
          <td>
            <a href="/api/abrechnung/rechnungen/${r.id}/pdf" target="_blank" class="btn btn-sm btn-secondary">📄 PDF</a>
          </td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// GUTSCHRIFTEN
// ============================================================

async function renderGutschriften(el) {
  try {
    const gs = await get('/abrechnung/gutschriften');
    el.innerHTML = `
      <div class="page-header"><h2>✅ Gutschriften</h2></div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>GS-Nr</th><th>Datum</th><th>Kunde</th>
          <th class="text-right">Brutto</th><th>Grund</th>
        </tr></thead><tbody>
        ${gs.map(g => `<tr>
          <td>${g.gutschrift_nr}</td><td>${fmtDate(g.datum)}</td>
          <td>${g.firmenname}</td>
          <td class="text-right"><strong>${fmtEur(g.bruttobetrag)}</strong></td>
          <td>${g.grund||'–'}</td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// BAUERNABRECHNUNG
// ============================================================

async function renderBauernabrechnung(el) {
  try {
    const ba = await get('/abrechnung/bauernabrechnung');
    el.innerHTML = `
      <div class="page-header">
        <h2>💰 Bauernabrechnung</h2>
        <button class="btn btn-primary" onclick="neueBauernabrechnung()">+ Neue Abrechnung</button>
      </div>
      <div class="card"><div class="table-container">
        <table><thead><tr>
          <th>Abr-Nr</th><th>Bauer</th><th>Zeitraum</th>
          <th class="text-right">Menge (kg)</th><th class="text-right">Auszahlung</th>
          <th>Status</th>
        </tr></thead><tbody>
        ${ba.map(a => `<tr>
          <td>${a.abrechnung_nr}</td>
          <td>${a.betrieb_name}</td>
          <td>${fmtDate(a.periode_von)} – ${fmtDate(a.periode_bis)}</td>
          <td class="text-right">${fmt(a.gesamt_menge_kg)}</td>
          <td class="text-right"><strong>${fmtEur(a.auszahlungsbetrag)}</strong></td>
          <td><span class="badge ${statusBadge(a.status)}">${a.status}</span></td>
        </tr>`).join('')}
        </tbody></table></div></div>`;
  } catch(e) { el.innerHTML = err(e); }
}

async function neueBauernabrechnung() {
  const bauern = await get('/stammdaten/bauern?aktiv=true');
  openModal('Neue Bauernabrechnung', `
    <form id="ba-form" class="form-grid">
      <div class="form-group"><label>Bauer *</label>
        <select name="bauer_id" required>
          ${bauern.map(b=>`<option value="${b.id}">${b.betrieb_nr} – ${b.betrieb_name}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Periode von *</label><input name="periode_von" type="date" required></div>
      <div class="form-group"><label>Periode bis *</label><input name="periode_bis" type="date" required></div>
    </form>
    <button class="btn btn-primary btn-block mt-2" onclick="
      const d=Object.fromEntries(new FormData(document.getElementById('ba-form')));
      post('/abrechnung/bauernabrechnung',d).then(r=>{closeModal();toast('Abrechnung '+r.abrechnung_nr+' erstellt');navigateTo('bauernabrechnung')}).catch(e=>toast(e.message,'error'))
    ">Abrechnung erstellen</button>`);
}

// ============================================================
// REPORTING
// ============================================================

async function renderReporting(el) {
  try {
    const [umsatz, mengen] = await Promise.all([
      get('/reporting/umsatz-je-kunde'), get('/reporting/mengen-je-produkt')
    ]);
    el.innerHTML = `
      <div class="page-header">
        <h2>📈 Reporting & Auswertungen</h2>
        <div class="page-actions">
          <a href="/api/reporting/export-csv/lieferungen" class="btn btn-secondary">📥 Lieferungen CSV</a>
          <a href="/api/reporting/export-csv/lagerbewegungen" class="btn btn-secondary">📥 Lagerbewegungen CSV</a>
        </div>
      </div>
      <div class="two-col">
        <div class="card">
          <div class="card-title">💶 Umsatz je Kunde (YTD)</div>
          <table><thead><tr><th>Kunde</th><th>Rechnungen</th><th class="text-right">Brutto</th></tr></thead>
          <tbody>${umsatz.map(k=>`<tr>
            <td>${k.firmenname}</td><td class="text-center">${k.anzahl_rechnungen}</td>
            <td class="text-right">${fmtEur(k.brutto)}</td>
          </tr>`).join('')}</tbody></table>
        </div>
        <div class="card">
          <div class="card-title">🥕 Gelieferte Mengen je Produkt</div>
          <table><thead><tr><th>Produkt</th><th>Sorte</th><th class="text-right">Menge (kg)</th></tr></thead>
          <tbody>${mengen.map(m=>`<tr>
            <td>${m.produkt}</td><td>${m.sorte||'–'}</td>
            <td class="text-right"><strong>${fmt(m.geliefert_kg)}</strong></td>
          </tr>`).join('')}</tbody></table>
        </div>
      </div>`;
  } catch(e) { el.innerHTML = err(e); }
}

// ============================================================
// Hilfsfunktionen
// ============================================================

function fmt(n)    { return parseFloat(n||0).toLocaleString('de-DE', {minimumFractionDigits:2, maximumFractionDigits:3}); }
function fmtEur(n) { return parseFloat(n||0).toLocaleString('de-DE', {style:'currency', currency:'EUR'}); }
function fmtDate(d){ return d ? new Date(d).toLocaleDateString('de-DE') : '–'; }
function fmtDateTime(d){ return d ? new Date(d).toLocaleString('de-DE') : '–'; }
function today()   { return new Date().toISOString().split('T')[0]; }
function err(e)    { return `<div class="error-msg">❌ ${e.message}</div>`; }

function statusBadge(s) {
  const map = {
    OFFEN:'badge-yellow', FREIGEGEBEN:'badge-blue', IN_LIEFERUNG:'badge-blue',
    ABGESCHLOSSEN:'badge-green', STORNIERT:'badge-red', BEZAHLT:'badge-green',
    ENTWURF:'badge-gray', VERRECHNET:'badge-blue', TEILBEZAHLT:'badge-yellow',
    GEMAHNT:'badge-red', IN_BEARBEITUNG:'badge-blue', ABGELEHNT:'badge-red'
  };
  return map[s] || 'badge-gray';
}

function artBadge(a) {
  return a === 'EINLAGERUNG' ? 'badge-green' : a === 'AUSLAGERUNG' ? 'badge-yellow' : 'badge-red';
}

async function loadSortenPreis(produktId) {
  if (!produktId) return;
  const produkte = await get('/stammdaten/produkte');
  const prod = produkte.find(p => p.id == produktId);
  const sel = document.getElementById('pp-sorte');
  if (sel) sel.innerHTML = `<option value="">Alle Sorten</option>` +
    (prod?.sorten||[]).map(s=>`<option value="${s.id}">${s.sortenname}</option>`).join('');
}

// ============================================================
// Initialisierung
// ============================================================

if (authToken) {
  get('/auth/me').then(user => {
    currentUser = user;
    showApp();
  }).catch(() => {
    authToken = null;
    localStorage.removeItem('erzeuger_token');
  });
}

/* ============================================================
   மொய் காத்துக்குத்து பதிவு — Moi Register
   Offline PWA — IndexedDB storage, role-based access
   ============================================================ */

(() => {
'use strict';

/* =========================================================
   1. CONSTANTS & HELPERS
   ========================================================= */

const DB_NAME = 'MoiRegisterDB';
const DB_VERSION = 1;
const STORES = {
  settings: 'settings',
  events: 'events',
  transactions: 'transactions',
  users: 'users',
};

const $ = (sel, root=document) => root.querySelector(sel);
const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));

const escapeHtml = (s) => {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
};

const fmtINR = (n) => {
  const num = Number(n) || 0;
  return '₹' + num.toLocaleString('en-IN');
};

const fmtDate = (iso) => {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (e) { return iso; }
};

const todayISO = () => new Date().toISOString().slice(0, 10);

const initials = (name) => {
  if (!name) return '?';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

/* ---- Gold parser ---- */
const GOLD_TYPE_MAP = {
  'coin': { en: 'Coin', ta: 'நாணயம்', emoji: '🪙' },
  'chain': { en: 'Chain', ta: 'செயின்', emoji: '⛓️' },
  'dollar': { en: 'Dollar', ta: 'டாலர்', emoji: '💰' },
  'மோதிரம்': { en: 'Ring', ta: 'மோதிரம்', emoji: '💍' },
  'ring': { en: 'Ring', ta: 'மோதிரம்', emoji: '💍' },
  'நெக்லஸ்': { en: 'Necklace', ta: 'நெக்லஸ்', emoji: '📿' },
  'necklace': { en: 'Necklace', ta: 'நெக்லஸ்', emoji: '📿' },
  'தோடு': { en: 'Earring', ta: 'தோடு', emoji: '✨' },
  'earring': { en: 'Earring', ta: 'தோடு', emoji: '✨' },
  'bangle': { en: 'Bangle', ta: 'வளையல்', emoji: '⭕' },
  'வளையல்': { en: 'Bangle', ta: 'வளையல்', emoji: '⭕' },
};

const parseGoldItems = (goldStr) => {
  if (!goldStr || goldStr === '-' || goldStr === '–' || goldStr === '—') return [];
  // Split by comma for multiple items
  const parts = String(goldStr).split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const items = [];
  for (const part of parts) {
    // Match patterns like: "1 பவுன் Chain", "2 கிராம் மோதிரம்", "1+1 பவுன் Coin", "2x2 கிராம் Coin"
    const m = part.match(/^([\d.+x×*]+)\s*(பவுன்|கிராம்|gram|grams|pavan|pavun|sovereign)\s*(.*)/i);
    if (!m) {
      // Try without unit — just a description
      items.push({ grams: 0, pavun: 0, type: 'other', typeName: { en: 'Other', ta: 'மற்றவை', emoji: '💎' }, original: part });
      continue;
    }
    // Parse qty: handle "1+1", "2x2", "10+8+4+2"
    let qty = 0;
    const qtyStr = m[1].replace(/×/g, 'x');
    if (qtyStr.includes('+')) {
      qty = qtyStr.split('+').reduce((s, v) => s + (parseFloat(v) || 0), 0);
    } else if (qtyStr.toLowerCase().includes('x')) {
      qty = qtyStr.toLowerCase().split('x').reduce((p, v) => p * (parseFloat(v) || 1), 1);
    } else {
      qty = parseFloat(qtyStr) || 0;
    }
    const unit = m[2].toLowerCase();
    const isPavun = unit.includes('பவுன்') || unit.includes('pavan') || unit.includes('pavun') || unit.includes('sovereign');
    const grams = isPavun ? qty * 8 : qty;
    const pavun = isPavun ? qty : qty / 8;

    // Detect type
    const typeRaw = m[3].trim().toLowerCase().replace(/[()0-9\s\r\n]/g, '');
    let typeKey = 'other';
    for (const [k] of Object.entries(GOLD_TYPE_MAP)) {
      if (typeRaw.includes(k.toLowerCase())) { typeKey = k; break; }
    }
    const typeName = GOLD_TYPE_MAP[typeKey] || { en: 'Other', ta: 'மற்றவை', emoji: '💎' };
    items.push({ grams, pavun, type: typeKey, typeName, original: part, qty, isPavun });
  }
  return items;
};

const fmtGrams = (g) => {
  if (g <= 0) return '0g';
  const pavun = g / 8;
  if (g % 8 === 0) return pavun + ' பவுன் (' + g + 'g)';
  return g.toFixed(1) + 'g (' + pavun.toFixed(2) + ' பவுன்)';
};

const sha256 = async (text) => {
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2,'0')).join('');
};

const toast = (msg, type='info', ms=2400) => {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .25s';
    setTimeout(() => el.remove(), 250);
  }, ms);
};

const confirmDialog = (title, message, confirmText='Confirm', cancelText='Cancel') => {
  return new Promise(resolve => {
    const html = `
      <div class="modal-backdrop">
        <div class="modal" style="position:relative;">
          <div class="modal-title">${escapeHtml(title)}</div>
          <div class="modal-sub">${escapeHtml(message)}</div>
          <div class="btn-row">
            <button class="btn-ghost" data-cancel>${escapeHtml(cancelText)}</button>
            <button class="btn-danger" data-confirm>${escapeHtml(confirmText)}</button>
          </div>
        </div>
      </div>`;
    const root = $('#modal-root');
    root.innerHTML = html;
    const close = (val) => { root.innerHTML = ''; resolve(val); };
    root.querySelector('[data-cancel]').onclick = () => close(false);
    root.querySelector('[data-confirm]').onclick = () => close(true);
    root.querySelector('.modal-backdrop').onclick = (e) => {
      if (e.target.classList.contains('modal-backdrop')) close(false);
    };
  });
};

const showModal = (innerHTML) => {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" style="position:relative;">${innerHTML}</div></div>`;
  const close = () => root.innerHTML = '';
  root.querySelector('.modal-backdrop').onclick = (e) => {
    if (e.target.classList.contains('modal-backdrop')) close();
  };
  return { close, root: root.querySelector('.modal') };
};

/* =========================================================
   2. DATABASE LAYER (IndexedDB)
   ========================================================= */

const DB = (() => {
  let db = null;

  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onupgradeneeded = (e) => {
      const _db = e.target.result;
      if (!_db.objectStoreNames.contains(STORES.settings)) {
        _db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
      if (!_db.objectStoreNames.contains(STORES.events)) {
        const s = _db.createObjectStore(STORES.events, { keyPath: 'id', autoIncrement: true });
        s.createIndex('date', 'date', { unique: false });
        s.createIndex('type', 'type', { unique: false });
      }
      if (!_db.objectStoreNames.contains(STORES.transactions)) {
        const s = _db.createObjectStore(STORES.transactions, { keyPath: 'id', autoIncrement: true });
        s.createIndex('eventId', 'eventId', { unique: false });
        s.createIndex('personName', 'personName', { unique: false });
        s.createIndex('place', 'place', { unique: false });
      }
      if (!_db.objectStoreNames.contains(STORES.users)) {
        _db.createObjectStore(STORES.users, { keyPath: 'username' });
      }
    };
  });

  const tx = (storeName, mode='readonly') => {
    const t = db.transaction(storeName, mode);
    return t.objectStore(storeName);
  };

  const promisify = (req) => new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });

  const get = (store, key) => promisify(tx(store).get(key));
  const getAll = (store) => promisify(tx(store).getAll());
  const put = (store, value) => promisify(tx(store, 'readwrite').put(value));
  const add = (store, value) => promisify(tx(store, 'readwrite').add(value));
  const del = (store, key) => promisify(tx(store, 'readwrite').delete(key));
  const clear = (store) => promisify(tx(store, 'readwrite').clear());

  const getByIndex = (store, indexName, value) => {
    const idx = tx(store).index(indexName);
    return promisify(idx.getAll(value));
  };

  return { open, get, getAll, put, add, del, clear, getByIndex };
})();

/* =========================================================
   3. APP STATE
   ========================================================= */

const state = {
  currentUser: null,         // { username, role }
  currentPage: 'dashboard',
  events: [],
  transactions: [],
  loginRole: 'user',
};

const isAdmin = () => state.currentUser && state.currentUser.role === 'admin';

const refreshData = async () => {
  state.events = await DB.getAll(STORES.events);
  state.transactions = await DB.getAll(STORES.transactions);
  state.events.sort((a,b) => (b.date || '').localeCompare(a.date || ''));
};

/* =========================================================
   4. AUTH / LOGIN
   ========================================================= */

const initAuth = async () => {
  const adminCred = await DB.get(STORES.settings, 'adminCredentials');

  if (!adminCred) {
    // First-time setup
    $('#setup-block').classList.remove('hidden');
    $('#login-block').classList.add('hidden');
  } else {
    $('#setup-block').classList.add('hidden');
    $('#login-block').classList.remove('hidden');
  }

  // Setup handler
  $('#setup-btn').onclick = async () => {
    const username = $('#setup-username').value.trim();
    const pw = $('#setup-password').value;
    const pw2 = $('#setup-password2').value;
    if (!username) return toast('Username required', 'error');
    if (pw.length < 4) return toast('Password too short (min 4 chars)', 'error');
    if (pw !== pw2) return toast('Passwords do not match', 'error');
    const hash = await sha256(pw);
    await DB.put(STORES.settings, { key: 'adminCredentials', username, hash });
    toast('Admin account created', 'success');
    $('#setup-block').classList.add('hidden');
    $('#login-block').classList.remove('hidden');
  };

  // Role tabs
  $$('.role-tab').forEach(t => {
    t.onclick = () => {
      $$('.role-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      state.loginRole = t.dataset.role;
      $('#user-form').classList.toggle('hidden', state.loginRole !== 'user');
      $('#admin-form').classList.toggle('hidden', state.loginRole !== 'admin');
    };
  });

  // User login
  $('#user-login-btn').onclick = async () => {
    const name = $('#user-name').value.trim();
    if (!name) return toast('Enter your name', 'error');
    if (name.length < 2) return toast('Name too short', 'error');
    await DB.put(STORES.users, { username: name, lastLogin: new Date().toISOString() });
    state.currentUser = { username: name, role: 'user' };
    sessionStorage.setItem('moiUser', JSON.stringify(state.currentUser));
    enterApp();
  };

  // Admin login
  $('#admin-login-btn').onclick = async () => {
    const username = $('#admin-username').value.trim();
    const pw = $('#admin-password').value;
    if (!username || !pw) return toast('Enter credentials', 'error');
    const cred = await DB.get(STORES.settings, 'adminCredentials');
    if (!cred) return toast('No admin account', 'error');
    const hash = await sha256(pw);
    if (username !== cred.username || hash !== cred.hash) {
      return toast('Invalid credentials', 'error');
    }
    state.currentUser = { username, role: 'admin' };
    sessionStorage.setItem('moiUser', JSON.stringify(state.currentUser));
    enterApp();
  };

  // Enter key support
  $('#user-name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#user-login-btn').click(); });
  $('#admin-password').addEventListener('keydown', e => { if (e.key === 'Enter') $('#admin-login-btn').click(); });
  $('#setup-password2').addEventListener('keydown', e => { if (e.key === 'Enter') $('#setup-btn').click(); });
};

const tryAutoLogin = () => {
  const saved = sessionStorage.getItem('moiUser');
  if (saved) {
    try {
      state.currentUser = JSON.parse(saved);
      return true;
    } catch (e) { /* ignore */ }
  }
  return false;
};

const enterApp = async () => {
  $('#view-login').classList.remove('active');
  $('#app-shell').classList.remove('hidden');
  $('#user-badge').textContent = (isAdmin() ? '🛡️ ' : '') + state.currentUser.username;
  await refreshData();
  renderPage('dashboard');
};

const logout = async () => {
  const ok = await confirmDialog('Logout?', 'You will need to login again.', 'Logout');
  if (!ok) return;
  sessionStorage.removeItem('moiUser');
  state.currentUser = null;
  location.reload();
};

/* =========================================================
   5. ROUTING & PAGE RENDER
   ========================================================= */

const PAGE_TITLES = {
  dashboard: { en: 'Dashboard', ta: 'முகப்பு' },
  events: { en: 'Events', ta: 'நிகழ்வுகள்' },
  add: { en: 'Add Entry', ta: 'புதிய பதிவு' },
  people: { en: 'People', ta: 'நபர்கள்' },
  more: { en: 'More', ta: 'மேலும்' },
  eventDetail: { en: 'Event Details', ta: 'விவரங்கள்' },
  personDetail: { en: 'Person Details', ta: 'விவரங்கள்' },
  bulkUpload: { en: 'Bulk Upload', ta: 'பல்நிலை பதிவேற்றம்' },
  settings: { en: 'Settings', ta: 'அமைப்புகள்' },
  newEvent: { en: 'New Event', ta: 'புதிய நிகழ்வு' },
};

const renderPage = async (page, params={}) => {
  state.currentPage = page;
  await refreshData();

  // Update top bar
  const titles = PAGE_TITLES[page] || { en: page };
  $('#page-title').textContent = titles.en;
  $('#page-sub').textContent = titles.ta || '';

  // Update bottom nav active state
  $$('.nav-btn').forEach(b => b.classList.remove('active'));
  const navMap = { dashboard:'dashboard', events:'events', add:'add', people:'people', more:'more',
                   eventDetail:'events', personDetail:'people', bulkUpload:'more', settings:'more', newEvent:'events' };
  const activeNav = navMap[page];
  if (activeNav) {
    const btn = $$('.nav-btn').find(b => b.dataset.page === activeNav);
    if (btn) btn.classList.add('active');
  }

  // Render content
  const content = $('#page-content');
  switch(page) {
    case 'dashboard':    renderDashboard(content); break;
    case 'events':       renderEvents(content); break;
    case 'eventDetail':  renderEventDetail(content, params.eventId); break;
    case 'add':          renderAdd(content, params); break;
    case 'people':       renderPeople(content); break;
    case 'personDetail': renderPersonDetail(content, params.personName); break;
    case 'more':         renderMore(content); break;
    case 'bulkUpload':   renderBulkUpload(content); break;
    case 'settings':     renderSettings(content); break;
    case 'newEvent':     renderEventForm(content, params.eventId); break;
    default:             content.innerHTML = '<div class="empty-state"><h3>Page not found</h3></div>';
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
};

/* =========================================================
   6. DASHBOARD
   ========================================================= */

const calcTotals = () => {
  let creditAmt = 0, debitAmt = 0;
  let creditTxns = 0, debitTxns = 0;
  let creditEvents = 0, debitEvents = 0;
  let creditGold = [], debitGold = [];
  let totalGoldGrams = 0;
  const goldByType = {};   // key: normalized type key, value: { typeName, totalGrams, items: [{personName, original, grams}] }
  const placeMap = {};     // key: place, value: { amount, goldGrams, entries: [{personName, amount, gold}] }

  for (const t of state.transactions) {
    const amt = Number(t.amount) || 0;
    if (t.type === 'credit') { creditAmt += amt; creditTxns++; if (t.gold) creditGold.push(t.gold); }
    else if (t.type === 'debit') { debitAmt += amt; debitTxns++; if (t.gold) debitGold.push(t.gold); }

    // Gold breakdown
    if (t.gold) {
      const items = parseGoldItems(t.gold);
      for (const item of items) {
        totalGoldGrams += item.grams;
        const key = item.typeName.en;
        if (!goldByType[key]) goldByType[key] = { typeName: item.typeName, totalGrams: 0, totalPavun: 0, items: [] };
        goldByType[key].totalGrams += item.grams;
        goldByType[key].totalPavun += (item.pavun || item.grams / 8);
        goldByType[key].items.push({ personName: t.personName, original: item.original, grams: item.grams, place: t.place });
      }
    }

    // Place-wise
    const placeKey = (t.place || '').trim() || 'Unknown';
    if (!placeMap[placeKey]) placeMap[placeKey] = { amount: 0, goldGrams: 0, goldCount: 0, entries: [] };
    placeMap[placeKey].amount += amt;
    const placeGoldItems = t.gold ? parseGoldItems(t.gold) : [];
    const placeGoldGrams = placeGoldItems.reduce((s, g) => s + g.grams, 0);
    placeMap[placeKey].goldGrams += placeGoldGrams;
    if (t.gold && placeGoldItems.length > 0) placeMap[placeKey].goldCount++;
    placeMap[placeKey].entries.push({ personName: t.personName, amount: amt, gold: t.gold || '' });
  }
  for (const e of state.events) {
    if (e.type === 'credit') creditEvents++;
    else if (e.type === 'debit') debitEvents++;
  }
  // Sort places by amount desc
  const placeSorted = Object.entries(placeMap)
    .map(([place, d]) => ({ place, ...d }))
    .sort((a, b) => b.amount - a.amount);
  // Sort gold types by totalGrams desc
  const goldTypesSorted = Object.entries(goldByType)
    .map(([key, d]) => ({ key, ...d }))
    .sort((a, b) => b.totalGrams - a.totalGrams);

  return {
    creditAmt, debitAmt, creditTxns, debitTxns, creditEvents, debitEvents,
    creditGoldCount: creditGold.length, debitGoldCount: debitGold.length,
    balance: creditAmt - debitAmt,
    totalGoldGrams, goldTypesSorted, placeSorted,
  };
};

const chevronSVG = `<svg class="dsh-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>`;

const renderDashboard = (root) => {
  const t = calcTotals();
  const totalEvents = state.events.length;
  const totalTxns = state.transactions.length;
  const totalPavun = t.totalGoldGrams / 8;
  const goldHeroParts = [];
  if (t.totalGoldGrams > 0) {
    if (t.totalGoldGrams % 8 === 0) goldHeroParts.push(totalPavun + ' பவுன்');
    else goldHeroParts.push(t.totalGoldGrams.toFixed(1) + 'g (' + totalPavun.toFixed(2) + ' பவுன்)');
  }

  // Per-event summary
  const eventSummaries = state.events.map(ev => {
    const txns = state.transactions.filter(x => x.eventId === ev.id);
    const total = txns.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const goldCount = txns.filter(x => x.gold).length;
    return { ev, total, goldCount, count: txns.length };
  }).sort((a,b) => (b.ev.date || '').localeCompare(a.ev.date || ''));

  const recentEvents = eventSummaries.slice(0, 4);

  // Credit/debit gold grams
  let creditGoldGrams = 0, debitGoldGrams = 0;
  for (const tx of state.transactions) {
    if (tx.gold) {
      const g = parseGoldItems(tx.gold).reduce((s, i) => s + i.grams, 0);
      if (tx.type === 'credit') creditGoldGrams += g;
      else debitGoldGrams += g;
    }
  }
  const creditPavun = creditGoldGrams / 8;
  const debitPavun = debitGoldGrams / 8;

  root.innerHTML = `
    <div class="summary-hero">
      <div class="summary-hero-label">Net Balance · நிகர மீதி</div>
      <div class="summary-hero-value">${fmtINR(t.balance)}</div>
      <div class="summary-hero-meta">${totalEvents} events · ${totalTxns} entries</div>
      ${t.totalGoldGrams > 0 ? `
        <div class="hero-gold-badge">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm.31-8.86c-1.77-.45-2.34-.94-2.34-1.67 0-.84.79-1.43 2.1-1.43 1.38 0 1.9.66 1.94 1.64h1.71c-.05-1.34-.87-2.57-2.49-2.97V5H11.5v1.69c-1.51.32-2.72 1.3-2.72 2.81 0 1.79 1.49 2.69 3.66 3.21 1.95.46 2.34 1.15 2.34 1.87 0 .53-.39 1.39-2.1 1.39-1.6 0-2.23-.72-2.32-1.64H8.65c.1 1.7 1.36 2.66 2.85 2.97V19h1.73v-1.67c1.52-.29 2.72-1.16 2.72-2.74 0-2.21-1.9-2.97-3.64-3.45z"/></svg>
          ${goldHeroParts[0]}
        </div>
      ` : ''}
    </div>

    <div class="stat-grid">
      <div class="stat-card credit">
        <div class="stat-label">Received</div>
        <div class="stat-value">${fmtINR(t.creditAmt)}</div>
        <div class="stat-sub">${t.creditTxns} entries · ${t.creditGoldCount} gold</div>
        ${creditGoldGrams > 0 ? `<div class="stat-gold-badge">${creditGoldGrams % 8 === 0 ? creditPavun + ' பவுன்' : creditGoldGrams.toFixed(1) + 'g'}</div>` : ''}
      </div>
      <div class="stat-card debit">
        <div class="stat-label">Given</div>
        <div class="stat-value">${fmtINR(t.debitAmt)}</div>
        <div class="stat-sub">${t.debitTxns} entries · ${t.debitGoldCount} gold</div>
        ${debitGoldGrams > 0 ? `<div class="stat-gold-badge">${debitGoldGrams % 8 === 0 ? debitPavun + ' பவுன்' : debitGoldGrams.toFixed(1) + 'g'}</div>` : ''}
      </div>
    </div>

    ${t.goldTypesSorted.length > 0 ? `
    <!-- Gold Summary Section -->
    <div class="dash-section" id="gold-section">
      <div class="dash-section-header" id="gold-toggle">
        <div class="dsh-left">
          <div class="dsh-icon gold-icon">💛</div>
          <div>
            <div class="dsh-title">Gold Summary · தங்கம் விவரம்</div>
            <div class="dsh-sub">${t.goldTypesSorted.length} types · ${t.goldTypesSorted.reduce((s, g) => s + g.items.length, 0)} items</div>
          </div>
        </div>
        <div class="dsh-right">
          <div class="dsh-value" style="color:#7B2D8E;">${fmtGrams(t.totalGoldGrams)}</div>
          ${chevronSVG}
        </div>
      </div>
      <div class="dash-section-body" id="gold-body">
        <div class="dash-section-body-inner" id="gold-cards"></div>
      </div>
    </div>
    ` : ''}

    ${t.placeSorted.length > 0 ? `
    <!-- Place-wise Split Section -->
    <div class="dash-section" id="place-section">
      <div class="dash-section-header" id="place-toggle">
        <div class="dsh-left">
          <div class="dsh-icon place-icon">📍</div>
          <div>
            <div class="dsh-title">Place-wise Split · ஊர் வாரியாக</div>
            <div class="dsh-sub">${t.placeSorted.length} places</div>
          </div>
        </div>
        <div class="dsh-right">
          <div class="dsh-value">${fmtINR(t.creditAmt + t.debitAmt)}</div>
          ${chevronSVG}
        </div>
      </div>
      <div class="dash-section-body" id="place-body">
        <div class="dash-section-body-inner" id="place-cards"></div>
      </div>
    </div>
    ` : ''}

    <h2 class="section-title">Recent Events</h2>
    <div id="recent-events">
      ${recentEvents.length === 0 ? `
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <h3>No events yet</h3>
          <p>Add an event from the Events tab to begin</p>
        </div>
      ` : recentEvents.map(({ ev, total, goldCount, count }) => `
        <div class="event-row" data-event-id="${ev.id}">
          <div class="event-icon ${ev.type}">${ev.type === 'credit' ? '↓' : '↑'}</div>
          <div class="event-body">
            <div class="event-name">${escapeHtml(ev.name)}</div>
            <div class="event-meta">
              <span>${fmtDate(ev.date)}</span>
              ${ev.place ? `<span>· ${escapeHtml(ev.place)}</span>` : ''}
              <span>· ${count} entries</span>
            </div>
          </div>
          <div class="event-amount">
            <div class="event-amount-value ${ev.type}">${fmtINR(total)}</div>
            ${goldCount > 0 ? `<div class="event-amount-sub">${goldCount} gold</div>` : ''}
          </div>
        </div>
      `).join('')}
    </div>

    ${eventSummaries.length > 4 ? `
      <button class="btn-secondary" id="see-all-events">See all ${eventSummaries.length} events</button>
    ` : ''}
  `;

  // --- Gold section interactivity ---
  const goldToggle = $('#gold-toggle', root);
  const goldBody = $('#gold-body', root);
  if (goldToggle && goldBody) {
    // Render gold type cards
    const goldCardsDiv = $('#gold-cards', root);
    goldCardsDiv.innerHTML = t.goldTypesSorted.map((g, idx) => `
      <div class="gold-type-card" data-gtc="${idx}">
        <div class="gtc-left">
          <div class="gtc-emoji">${g.typeName.emoji}</div>
          <div>
            <div class="gtc-name">${escapeHtml(g.typeName.en)} · ${escapeHtml(g.typeName.ta)}</div>
            <div class="gtc-count">${g.items.length} entries</div>
          </div>
        </div>
        <div class="gtc-right">
          <div class="gtc-grams">${g.totalGrams.toFixed(1)}g</div>
          <div class="gtc-pavun">${g.totalPavun.toFixed(2)} பவுன்</div>
        </div>
      </div>
      <div class="gold-detail-rows" id="gdr-${idx}">
        ${g.items.map(item => `
          <div class="gold-detail-row">
            <span class="gdr-name">${escapeHtml(item.personName)}${item.place ? ' · ' + escapeHtml(item.place) : ''}</span>
            <span class="gdr-desc">${escapeHtml(item.original)}</span>
          </div>
        `).join('')}
      </div>
    `).join('');

    goldToggle.onclick = () => {
      goldToggle.classList.toggle('open');
      goldBody.classList.toggle('open');
    };

    $$('.gold-type-card', goldCardsDiv).forEach(card => {
      card.onclick = () => {
        const idx = card.dataset.gtc;
        const detail = $(`#gdr-${idx}`, goldCardsDiv);
        if (detail) detail.classList.toggle('open');
      };
    });
  }

  // --- Place section interactivity ---
  const placeToggle = $('#place-toggle', root);
  const placeBody = $('#place-body', root);
  if (placeToggle && placeBody) {
    const placeCardsDiv = $('#place-cards', root);
    placeCardsDiv.innerHTML = t.placeSorted.map((p, idx) => `
      <div class="place-card" data-pc="${idx}">
        <div class="pc-left">
          <div class="pc-dot"></div>
          <div>
            <div class="pc-name">${escapeHtml(p.place)}</div>
            <div class="pc-count">${p.entries.length} entries</div>
          </div>
        </div>
        <div class="pc-right">
          <div class="pc-amount">${fmtINR(p.amount)}</div>
          ${p.goldGrams > 0 ? `<div class="pc-gold">${p.goldGrams.toFixed(1)}g gold</div>` : ''}
        </div>
      </div>
      <div class="place-detail-rows" id="pdr-${idx}">
        ${p.entries.map(e => `
          <div class="place-detail-row">
            <span class="pdr-name">${escapeHtml(e.personName)}</span>
            <span class="pdr-amt">${e.amount > 0 ? fmtINR(e.amount) : '-'}</span>
            <span class="pdr-gold">${e.gold || '-'}</span>
          </div>
        `).join('')}
      </div>
    `).join('');

    placeToggle.onclick = () => {
      placeToggle.classList.toggle('open');
      placeBody.classList.toggle('open');
    };

    $$('.place-card', placeCardsDiv).forEach(card => {
      card.onclick = () => {
        const idx = card.dataset.pc;
        const detail = $(`#pdr-${idx}`, placeCardsDiv);
        if (detail) detail.classList.toggle('open');
      };
    });
  }

  // --- Event rows ---
  $$('.event-row', root).forEach(el => {
    el.onclick = () => renderPage('eventDetail', { eventId: Number(el.dataset.eventId) });
  });
  const seeAll = $('#see-all-events', root);
  if (seeAll) seeAll.onclick = () => renderPage('events');
};

/* =========================================================
   7. EVENTS LIST & DETAIL
   ========================================================= */

const renderEvents = (root) => {
  const eventSummaries = state.events.map(ev => {
    const txns = state.transactions.filter(x => x.eventId === ev.id);
    const total = txns.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const goldCount = txns.filter(x => x.gold).length;
    return { ev, total, goldCount, count: txns.length };
  });

  root.innerHTML = `
    <div class="btn-row" style="margin-bottom:14px;">
      <button class="btn-primary btn-inline" id="new-event-btn">+ New Event</button>
      ${isAdmin() ? '<button class="btn-secondary btn-inline" id="bulk-upload-btn">↑ Bulk Upload</button>' : ''}
    </div>
    ${eventSummaries.length === 0 ? `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <h3>No events yet</h3>
        <p>Create an event to start tracking gifts/contributions</p>
      </div>
    ` : eventSummaries.map(({ ev, total, goldCount, count }) => `
      <div class="event-row" data-event-id="${ev.id}">
        <div class="event-icon ${ev.type}">${ev.type === 'credit' ? '↓' : '↑'}</div>
        <div class="event-body">
          <div class="event-name">${escapeHtml(ev.name)}
            <span class="badge ${ev.type}" style="margin-left:6px;font-size:9px;">
              ${ev.type === 'credit' ? 'Received' : 'Given'}
            </span>
          </div>
          <div class="event-meta">
            <span>${fmtDate(ev.date)}</span>
            ${ev.place ? `<span>· ${escapeHtml(ev.place)}</span>` : ''}
            <span>· ${count} entries</span>
          </div>
        </div>
        <div class="event-amount">
          <div class="event-amount-value ${ev.type}">${fmtINR(total)}</div>
          ${goldCount > 0 ? `<div class="event-amount-sub">${goldCount} gold</div>` : ''}
        </div>
      </div>
    `).join('')}
  `;

  $('#new-event-btn', root).onclick = () => renderPage('newEvent');
  const bulkBtn = $('#bulk-upload-btn', root);
  if (bulkBtn) bulkBtn.onclick = () => renderPage('bulkUpload');
  $$('.event-row', root).forEach(el => {
    el.onclick = () => renderPage('eventDetail', { eventId: Number(el.dataset.eventId) });
  });
};

const renderEventDetail = (root, eventId) => {
  const ev = state.events.find(e => e.id === eventId);
  if (!ev) {
    root.innerHTML = `<div class="empty-state"><h3>Event not found</h3></div>`;
    return;
  }
  const txns = state.transactions
    .filter(t => t.eventId === eventId)
    .sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const total = txns.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const goldEntries = txns.filter(x => x.gold).map(x => x.gold);

  root.innerHTML = `
    <button class="detail-back" id="back-btn">←</button>
    <div class="detail-header">
      <div class="detail-header-info">
        <h2 style="font-size:20px;font-weight:700;margin-bottom:4px;">
          ${escapeHtml(ev.name)}
          <span class="badge ${ev.type}" style="margin-left:6px;">
            ${ev.type === 'credit' ? 'Received' : 'Given'}
          </span>
        </h2>
        <div style="font-size:13px;color:var(--ink-mute);">
          ${fmtDate(ev.date)}${ev.place ? ' · ' + escapeHtml(ev.place) : ''}
        </div>
      </div>
    </div>

    <div class="kv-list" style="margin-bottom:16px;">
      <div class="kv-row">
        <div class="kv-key">Total Amount</div>
        <div class="kv-value ${ev.type}" style="color:var(--${ev.type});font-weight:700;">${fmtINR(total)}</div>
      </div>
      <div class="kv-row">
        <div class="kv-key">Entries</div>
        <div class="kv-value">${txns.length}</div>
      </div>
      <div class="kv-row">
        <div class="kv-key">Gold/Jewellery</div>
        <div class="kv-value">${goldEntries.length} entries</div>
      </div>
      ${ev.notes ? `<div class="kv-row"><div class="kv-key">Notes</div><div class="kv-value">${escapeHtml(ev.notes)}</div></div>` : ''}
    </div>

    <div class="btn-row" style="margin-bottom:14px;">
      <button class="btn-primary btn-inline" id="add-to-event-btn">+ Add Entry</button>
      ${isAdmin() ? `
        <button class="btn-secondary btn-inline" id="edit-event-btn">Edit Event</button>
        <button class="btn-ghost btn-inline" id="export-event-btn">Export</button>
      ` : ''}
    </div>

    <h3 class="section-title">Entries (${txns.length})</h3>
    <div class="search-bar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="txn-search" type="text" placeholder="Search by name or place" />
    </div>

    <div id="txn-list">
      ${renderTxnList(txns, ev)}
    </div>

    ${isAdmin() && txns.length === 0 ? `
      <button class="btn-ghost" id="delete-event-btn" style="margin-top:20px;color:var(--debit);border-color:var(--debit-bg);">
        Delete Event
      </button>
    ` : ''}
    ${isAdmin() && txns.length > 0 ? `
      <button class="btn-ghost" id="delete-event-btn" style="margin-top:20px;color:var(--debit);border-color:var(--debit-bg);">
        Delete Event (and ${txns.length} entries)
      </button>
    ` : ''}
  `;

  $('#back-btn', root).onclick = () => renderPage('events');
  $('#add-to-event-btn', root).onclick = () => renderPage('add', { eventId });

  const editBtn = $('#edit-event-btn', root);
  if (editBtn) editBtn.onclick = () => renderPage('newEvent', { eventId });

  const expBtn = $('#export-event-btn', root);
  if (expBtn) expBtn.onclick = () => exportEvent(ev, txns);

  const delBtn = $('#delete-event-btn', root);
  if (delBtn) delBtn.onclick = async () => {
    const ok = await confirmDialog(
      'Delete event?',
      `This will permanently delete "${ev.name}" and all its entries.`,
      'Delete'
    );
    if (!ok) return;
    for (const t of txns) await DB.del(STORES.transactions, t.id);
    await DB.del(STORES.events, ev.id);
    toast('Event deleted', 'success');
    renderPage('events');
  };

  // Search filter
  $('#txn-search', root).addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase().trim();
    const filtered = !q ? txns : txns.filter(x =>
      (x.personName || '').toLowerCase().includes(q) ||
      (x.place || '').toLowerCase().includes(q) ||
      (x.gold || '').toLowerCase().includes(q)
    );
    $('#txn-list').innerHTML = renderTxnList(filtered, ev);
    attachTxnHandlers($('#txn-list'), ev);
  });

  attachTxnHandlers($('#txn-list', root), ev);
};

const renderTxnList = (txns, ev) => {
  if (txns.length === 0) {
    return `<div class="empty-state" style="padding:24px;"><h3>No entries</h3><p>Tap "Add Entry" to create one</p></div>`;
  }
  return txns.map(t => `
    <div class="txn-row" data-txn-id="${t.id}">
      <div class="txn-info">
        <div class="txn-name">${escapeHtml(t.personName)}</div>
        ${t.place ? `<div class="txn-place">${escapeHtml(t.place)}</div>` : ''}
        ${t.gold ? `<div class="txn-gold">🪙 ${escapeHtml(t.gold)}</div>` : ''}
        ${isAdmin() ? `
          <div class="txn-actions">
            <button class="edit">Edit</button>
            <button class="delete">Delete</button>
          </div>
        ` : ''}
      </div>
      <div class="txn-amount ${ev.type}">
        ${(Number(t.amount) || 0) > 0 ? fmtINR(t.amount) : '—'}
      </div>
    </div>
  `).join('');
};

const attachTxnHandlers = (root, ev) => {
  $$('.txn-row .edit', root).forEach(b => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const id = Number(b.closest('.txn-row').dataset.txnId);
      editTransactionDialog(id);
    };
  });
  $$('.txn-row .delete', root).forEach(b => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const id = Number(b.closest('.txn-row').dataset.txnId);
      const t = state.transactions.find(x => x.id === id);
      if (!t) return;
      const ok = await confirmDialog('Delete entry?', `Delete entry for ${t.personName}?`, 'Delete');
      if (!ok) return;
      await DB.del(STORES.transactions, id);
      toast('Entry deleted', 'success');
      renderPage('eventDetail', { eventId: ev.id });
    };
  });
};

/* =========================================================
   8. ADD / EDIT TRANSACTION
   ========================================================= */

const renderAdd = (root, params={}) => {
  const editing = params.txnId ? state.transactions.find(t => t.id === params.txnId) : null;
  const presetEventId = params.eventId || (editing && editing.eventId);
  const presetEvent = state.events.find(e => e.id === presetEventId);

  if (state.events.length === 0) {
    root.innerHTML = `
      <div class="empty-state">
        <h3>Create an event first</h3>
        <p>You need an event before adding entries to it</p>
        <button class="btn-primary" id="create-event-first" style="margin-top:16px;max-width:240px;">+ Create New Event</button>
      </div>
    `;
    $('#create-event-first', root).onclick = () => renderPage('newEvent');
    return;
  }

  // unique people & places for autocomplete
  const people = [...new Map(state.transactions.map(t => [t.personName, { name: t.personName, place: t.place }])).values()];
  const places = [...new Set(state.transactions.map(t => t.place).filter(Boolean))];

  root.innerHTML = `
    <div class="card">
      <h2 style="font-size:17px;margin-bottom:14px;">${editing ? 'Edit Entry' : 'Add New Entry'}</h2>

      <div class="form-field">
        <label>Event <span class="req">*</span></label>
        <select id="f-event">
          <option value="">Select event...</option>
          ${state.events.map(e => `
            <option value="${e.id}" ${presetEventId === e.id ? 'selected' : ''}>
              ${escapeHtml(e.name)} — ${fmtDate(e.date)} (${e.type === 'credit' ? 'Received' : 'Given'})
            </option>
          `).join('')}
        </select>
        <div class="hint">Each event has its own type (Received / Given). Pick the correct event.</div>
      </div>

      <div class="form-field autocomplete">
        <label>Person Name <span class="req">*</span></label>
        <input id="f-name" type="text" autocomplete="off" placeholder="Type or select existing name"
          value="${escapeHtml(editing?.personName || '')}" />
        <div class="hint">Start typing to see existing names</div>
      </div>

      <div class="form-field autocomplete">
        <label>Place / ஊர்</label>
        <input id="f-place" type="text" autocomplete="off" placeholder="Town / village"
          value="${escapeHtml(editing?.place || '')}" />
      </div>

      <div class="form-field">
        <label>Amount (₹)</label>
        <input id="f-amount" type="number" inputmode="numeric" min="0" step="1" placeholder="0"
          value="${editing?.amount || ''}" />
      </div>

      <div class="form-field">
        <label>Gold / Jewellery</label>
        <input id="f-gold" type="text" placeholder="e.g. 1 பவுன் Coin, 2 கிராம் மோதிரம்"
          value="${escapeHtml(editing?.gold || '')}" />
        <div class="hint">Optional. Leave blank if cash only</div>
      </div>

      <div class="form-field">
        <label>Notes</label>
        <input id="f-notes" type="text" placeholder="Optional notes"
          value="${escapeHtml(editing?.notes || '')}" />
      </div>

      <div class="btn-row">
        <button class="btn-ghost" id="cancel-add">Cancel</button>
        <button class="btn-primary" id="save-add">${editing ? 'Update' : 'Save Entry'}</button>
      </div>
    </div>
  `;

  // Autocomplete logic for name
  const nameInput = $('#f-name', root);
  const placeInput = $('#f-place', root);

  setupAutocomplete(nameInput, () => people.map(p => ({ label: p.name, sub: p.place || '', value: p.name, extra: p })), (picked) => {
    nameInput.value = picked.value;
    if (picked.extra?.place && !placeInput.value) placeInput.value = picked.extra.place;
  });
  setupAutocomplete(placeInput, () => places.map(p => ({ label: p, value: p })), (picked) => {
    placeInput.value = picked.value;
  });

  $('#cancel-add', root).onclick = () => {
    if (editing) renderPage('eventDetail', { eventId: editing.eventId });
    else renderPage('dashboard');
  };

  $('#save-add', root).onclick = async () => {
    const eventId = Number($('#f-event', root).value);
    const personName = $('#f-name', root).value.trim();
    const place = $('#f-place', root).value.trim();
    const amount = Number($('#f-amount', root).value) || 0;
    const gold = $('#f-gold', root).value.trim();
    const notes = $('#f-notes', root).value.trim();

    if (!eventId) return toast('Select an event', 'error');
    if (!personName) return toast('Enter person name', 'error');
    if (amount === 0 && !gold) return toast('Enter amount or gold/jewellery', 'error');

    const ev = state.events.find(e => e.id === eventId);

    const record = {
      eventId,
      personName,
      place,
      amount,
      gold,
      notes,
      type: ev.type,
      createdBy: state.currentUser.username,
      createdAt: new Date().toISOString(),
    };

    if (editing) {
      record.id = editing.id;
      record.createdAt = editing.createdAt;
      record.updatedAt = new Date().toISOString();
      record.updatedBy = state.currentUser.username;
      await DB.put(STORES.transactions, record);
      toast('Entry updated', 'success');
      renderPage('eventDetail', { eventId });
    } else {
      await DB.add(STORES.transactions, record);
      toast('Entry saved', 'success');
      // Clear form for quick repeat entry
      if (params.eventId) {
        // From event detail - go back
        renderPage('eventDetail', { eventId });
      } else {
        // Quick add - clear form, keep event selected, focus name
        nameInput.value = '';
        placeInput.value = '';
        $('#f-amount', root).value = '';
        $('#f-gold', root).value = '';
        $('#f-notes', root).value = '';
        nameInput.focus();
        refreshData();
      }
    }
  };
};

const editTransactionDialog = (txnId) => {
  renderPage('add', { txnId });
};

/* =========================================================
   9. AUTOCOMPLETE
   ========================================================= */

const setupAutocomplete = (input, getOptions, onPick) => {
  let listEl = null;
  let highlighted = -1;

  const close = () => {
    if (listEl) { listEl.remove(); listEl = null; highlighted = -1; }
  };

  const show = () => {
    const q = input.value.trim().toLowerCase();
    const opts = getOptions();
    const matches = !q ? opts.slice(0, 10) :
      opts.filter(o => o.label.toLowerCase().includes(q)).slice(0, 10);

    close();
    if (matches.length === 0) return;

    listEl = document.createElement('div');
    listEl.className = 'autocomplete-list';
    listEl.innerHTML = matches.map((m, i) => `
      <div class="autocomplete-item" data-i="${i}">
        ${escapeHtml(m.label)}
        ${m.sub ? `<span class="ac-sub">${escapeHtml(m.sub)}</span>` : ''}
      </div>
    `).join('');
    input.parentElement.appendChild(listEl);

    $$('.autocomplete-item', listEl).forEach((el, i) => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        onPick(matches[i]);
        close();
      });
    });
  };

  input.addEventListener('input', show);
  input.addEventListener('focus', show);
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (!listEl) return;
    const items = $$('.autocomplete-item', listEl);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      highlighted = Math.min(highlighted + 1, items.length - 1);
      items.forEach((el, i) => el.classList.toggle('highlight', i === highlighted));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      highlighted = Math.max(highlighted - 1, 0);
      items.forEach((el, i) => el.classList.toggle('highlight', i === highlighted));
    } else if (e.key === 'Enter' && highlighted >= 0) {
      e.preventDefault();
      items[highlighted].dispatchEvent(new Event('mousedown'));
    } else if (e.key === 'Escape') {
      close();
    }
  });
};

/* =========================================================
   10. EVENT CREATE / EDIT
   ========================================================= */

const renderEventForm = (root, eventId) => {
  const editing = eventId ? state.events.find(e => e.id === eventId) : null;

  root.innerHTML = `
    <button class="detail-back" id="back-btn">←</button>
    <div class="card">
      <h2 style="font-size:17px;margin-bottom:14px;">${editing ? 'Edit Event' : 'Create New Event'}</h2>

      <div class="form-field">
        <label>Event Type <span class="req">*</span></label>
        <div class="segmented" id="ev-type-seg">
          <button data-type="credit" class="${(!editing || editing.type === 'credit') ? 'active credit-active' : ''}">
            ↓ Received (Credit)
          </button>
          <button data-type="debit" class="${editing && editing.type === 'debit' ? 'active debit-active' : ''}">
            ↑ Given (Debit)
          </button>
        </div>
        <div class="hint">Choose if this event records money received from others or given to others</div>
      </div>

      <div class="form-field">
        <label>Event / Function Name <span class="req">*</span></label>
        <input id="ev-name" type="text" placeholder="e.g. Son's Wedding, Karthik's Ear-piercing"
          value="${escapeHtml(editing?.name || '')}" />
      </div>

      <div class="form-field">
        <label>Date <span class="req">*</span></label>
        <input id="ev-date" type="date" value="${editing?.date || todayISO()}" />
      </div>

      <div class="form-field">
        <label>Place / Venue</label>
        <input id="ev-place" type="text" placeholder="e.g. Vadalur, Cuddalore"
          value="${escapeHtml(editing?.place || '')}" />
      </div>

      <div class="form-field">
        <label>Notes</label>
        <input id="ev-notes" type="text" placeholder="Optional notes"
          value="${escapeHtml(editing?.notes || '')}" />
      </div>

      <div class="btn-row">
        <button class="btn-ghost" id="ev-cancel">Cancel</button>
        <button class="btn-primary" id="ev-save">${editing ? 'Update Event' : 'Create Event'}</button>
      </div>
    </div>
  `;

  let selectedType = editing?.type || 'credit';

  $$('#ev-type-seg button', root).forEach(b => {
    b.onclick = () => {
      $$('#ev-type-seg button', root).forEach(x => x.classList.remove('active', 'credit-active', 'debit-active'));
      b.classList.add('active');
      b.classList.add(b.dataset.type + '-active');
      selectedType = b.dataset.type;
    };
  });

  $('#back-btn', root).onclick = () => editing ? renderPage('eventDetail', { eventId }) : renderPage('events');
  $('#ev-cancel', root).onclick = () => editing ? renderPage('eventDetail', { eventId }) : renderPage('events');

  $('#ev-save', root).onclick = async () => {
    const name = $('#ev-name', root).value.trim();
    const date = $('#ev-date', root).value;
    const place = $('#ev-place', root).value.trim();
    const notes = $('#ev-notes', root).value.trim();

    if (!name) return toast('Enter event name', 'error');
    if (!date) return toast('Pick a date', 'error');

    const record = {
      name, date, place, notes,
      type: selectedType,
      createdBy: state.currentUser.username,
      createdAt: editing ? editing.createdAt : new Date().toISOString(),
    };

    if (editing) {
      record.id = editing.id;
      record.updatedAt = new Date().toISOString();
      record.updatedBy = state.currentUser.username;

      // If type changed, also update all linked transactions
      const oldType = editing.type;
      await DB.put(STORES.events, record);
      if (oldType !== selectedType) {
        const txns = state.transactions.filter(t => t.eventId === editing.id);
        for (const t of txns) {
          t.type = selectedType;
          await DB.put(STORES.transactions, t);
        }
      }
      toast('Event updated', 'success');
      renderPage('eventDetail', { eventId: editing.id });
    } else {
      const id = await DB.add(STORES.events, record);
      toast('Event created', 'success');
      renderPage('eventDetail', { eventId: id });
    }
  };
};

/* =========================================================
   11. PEOPLE LIST & DETAIL
   ========================================================= */

const renderPeople = (root) => {
  // Group by person name
  const groups = new Map();
  for (const t of state.transactions) {
    const key = t.personName;
    if (!groups.has(key)) {
      groups.set(key, { name: key, place: t.place || '', creditAmt: 0, debitAmt: 0, count: 0, places: new Set(), gold: 0 });
    }
    const g = groups.get(key);
    g.count++;
    if (t.place) g.places.add(t.place);
    if (t.gold) g.gold++;
    if (t.type === 'credit') g.creditAmt += Number(t.amount) || 0;
    else if (t.type === 'debit') g.debitAmt += Number(t.amount) || 0;
  }
  const people = Array.from(groups.values())
    .map(g => ({ ...g, place: g.places.size > 0 ? Array.from(g.places).join(', ') : '' }))
    .sort((a, b) => a.name.localeCompare(b.name));

  root.innerHTML = `
    <div class="search-bar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="ppl-search" type="text" placeholder="Search by name or place" />
    </div>
    <div style="font-size:13px;color:var(--ink-mute);margin-bottom:10px;">
      ${people.length} unique people
    </div>
    <div id="ppl-list">${renderPeopleList(people)}</div>
  `;

  const attach = () => {
    $$('.person-row', root).forEach(el => {
      el.onclick = () => renderPage('personDetail', { personName: el.dataset.name });
    });
  };
  attach();

  $('#ppl-search', root).addEventListener('input', e => {
    const q = e.target.value.toLowerCase().trim();
    const filtered = !q ? people : people.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.place || '').toLowerCase().includes(q)
    );
    $('#ppl-list', root).innerHTML = renderPeopleList(filtered);
    attach();
  });
};

const renderPeopleList = (people) => {
  if (people.length === 0) {
    return `<div class="empty-state"><h3>No people yet</h3><p>Add entries to start tracking people</p></div>`;
  }
  return people.map(p => `
    <div class="person-row" data-name="${escapeHtml(p.name)}">
      <div class="person-avatar">${escapeHtml(initials(p.name))}</div>
      <div class="person-body">
        <div class="person-name">${escapeHtml(p.name)}</div>
        <div class="person-place">
          ${p.place ? escapeHtml(p.place) + ' · ' : ''}${p.count} entries${p.gold ? ' · ' + p.gold + ' gold' : ''}
        </div>
      </div>
      <div class="person-totals">
        ${p.creditAmt > 0 ? `<div class="credit">+${fmtINR(p.creditAmt)}</div>` : ''}
        ${p.debitAmt > 0 ? `<div class="debit">−${fmtINR(p.debitAmt)}</div>` : ''}
      </div>
    </div>
  `).join('');
};

const renderPersonDetail = (root, personName) => {
  const txns = state.transactions
    .filter(t => t.personName === personName)
    .sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  if (txns.length === 0) {
    root.innerHTML = `<div class="empty-state"><h3>Person not found</h3></div>`;
    return;
  }
  const creditAmt = txns.filter(t => t.type === 'credit').reduce((s,t) => s + (Number(t.amount) || 0), 0);
  const debitAmt = txns.filter(t => t.type === 'debit').reduce((s,t) => s + (Number(t.amount) || 0), 0);
  const balance = creditAmt - debitAmt;
  const places = [...new Set(txns.map(t => t.place).filter(Boolean))];

  root.innerHTML = `
    <button class="detail-back" id="back-btn">←</button>
    <div class="detail-header">
      <div class="person-avatar" style="width:56px;height:56px;font-size:18px;">${escapeHtml(initials(personName))}</div>
      <div class="detail-header-info">
        <h2 style="font-size:20px;font-weight:700;margin-bottom:4px;">${escapeHtml(personName)}</h2>
        <div style="font-size:13px;color:var(--ink-mute);">${places.join(', ') || '—'}</div>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card credit">
        <div class="stat-label">Received from them</div>
        <div class="stat-value">${fmtINR(creditAmt)}</div>
      </div>
      <div class="stat-card debit">
        <div class="stat-label">Given to them</div>
        <div class="stat-value">${fmtINR(debitAmt)}</div>
      </div>
    </div>

    <div class="kv-list" style="margin-bottom:16px;">
      <div class="kv-row">
        <div class="kv-key">Net Balance</div>
        <div class="kv-value" style="color:${balance>=0?'var(--credit)':'var(--debit)'};font-weight:700;">
          ${balance >= 0 ? '+' : ''}${fmtINR(balance)}
        </div>
      </div>
      <div class="kv-row">
        <div class="kv-key">Total Entries</div>
        <div class="kv-value">${txns.length}</div>
      </div>
    </div>

    <h3 class="section-title">History</h3>
    ${txns.map(t => {
      const ev = state.events.find(e => e.id === t.eventId);
      return `
        <div class="txn-row" data-event-id="${t.eventId}" style="cursor:pointer;">
          <div class="txn-info">
            <div class="txn-name">${ev ? escapeHtml(ev.name) : 'Unknown Event'}</div>
            <div class="txn-place">${ev ? fmtDate(ev.date) : ''} ${t.place ? '· ' + escapeHtml(t.place) : ''}</div>
            ${t.gold ? `<div class="txn-gold">🪙 ${escapeHtml(t.gold)}</div>` : ''}
          </div>
          <div class="txn-amount ${t.type}">
            ${t.type === 'credit' ? '+' : '−'}${fmtINR(t.amount || 0)}
          </div>
        </div>
      `;
    }).join('')}
  `;
  $('#back-btn', root).onclick = () => renderPage('people');
  $$('.txn-row', root).forEach(el => {
    el.onclick = () => renderPage('eventDetail', { eventId: Number(el.dataset.eventId) });
  });
};

/* =========================================================
   12. MORE / SETTINGS
   ========================================================= */

const renderMore = (root) => {
  root.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg,var(--maroon),var(--maroon-light));color:var(--white);">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;opacity:.8;">Signed in as</div>
      <div style="font-size:18px;font-weight:700;margin-top:2px;">${escapeHtml(state.currentUser.username)}</div>
      <div style="font-size:12px;opacity:.8;margin-top:2px;">${isAdmin() ? 'Administrator' : 'Standard User'}</div>
    </div>

    <h3 class="section-title">Data</h3>

    <button class="menu-item" id="menu-upload">
      <div class="menu-item-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
      </div>
      <div class="menu-item-body">
        <div class="menu-item-title">Bulk Upload from Excel</div>
        <div class="menu-item-sub">Import entries from .xlsx / .xls / .csv</div>
      </div>
      <div class="menu-item-chev">›</div>
    </button>

    <button class="menu-item" id="menu-export-all">
      <div class="menu-item-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
      </div>
      <div class="menu-item-body">
        <div class="menu-item-title">Export All Data</div>
        <div class="menu-item-sub">Download as Excel workbook</div>
      </div>
      <div class="menu-item-chev">›</div>
    </button>

    ${isAdmin() ? `
      <h3 class="section-title">Admin</h3>
      <button class="menu-item" id="menu-settings">
        <div class="menu-item-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </div>
        <div class="menu-item-body">
          <div class="menu-item-title">Admin Settings</div>
          <div class="menu-item-sub">Change password, manage data</div>
        </div>
        <div class="menu-item-chev">›</div>
      </button>
    ` : ''}

    <h3 class="section-title">About</h3>

    <button class="menu-item" id="menu-about">
      <div class="menu-item-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
      </div>
      <div class="menu-item-body">
        <div class="menu-item-title">About this App</div>
        <div class="menu-item-sub">Offline · Data on this device only</div>
      </div>
      <div class="menu-item-chev">›</div>
    </button>
  `;

  $('#menu-upload', root).onclick = () => renderPage('bulkUpload');
  $('#menu-export-all', root).onclick = () => exportAll();
  const settingsBtn = $('#menu-settings', root);
  if (settingsBtn) settingsBtn.onclick = () => renderPage('settings');
  $('#menu-about', root).onclick = () => showAbout();
};

const renderSettings = (root) => {
  if (!isAdmin()) {
    root.innerHTML = `<div class="empty-state"><h3>Admin only</h3></div>`;
    return;
  }
  root.innerHTML = `
    <button class="detail-back" id="back-btn">←</button>
    <h2 style="font-size:18px;margin-bottom:16px;">Admin Settings</h2>

    <div class="card">
      <h3 style="font-size:15px;margin-bottom:10px;">Change Admin Password</h3>
      <div class="form-field">
        <label>Current Password</label>
        <input id="cur-pw" type="password" autocomplete="current-password" />
      </div>
      <div class="form-field">
        <label>New Password</label>
        <input id="new-pw" type="password" autocomplete="new-password" />
      </div>
      <div class="form-field">
        <label>Confirm New Password</label>
        <input id="new-pw2" type="password" autocomplete="new-password" />
      </div>
      <button class="btn-primary" id="change-pw">Change Password</button>
    </div>

    <div class="card">
      <h3 style="font-size:15px;margin-bottom:10px;">Change Admin Username</h3>
      <div class="form-field">
        <label>New Username</label>
        <input id="new-uname" type="text" autocomplete="off" />
      </div>
      <div class="form-field">
        <label>Confirm with Password</label>
        <input id="uname-pw" type="password" autocomplete="current-password" />
      </div>
      <button class="btn-secondary" id="change-uname">Change Username</button>
    </div>

    <div class="card" style="border-color:var(--debit-bg);">
      <h3 style="font-size:15px;margin-bottom:10px;color:var(--debit);">Danger Zone</h3>
      <p style="font-size:13px;color:var(--ink-mute);margin-bottom:10px;">
        Erase all events and entries. This cannot be undone.
      </p>
      <button class="btn-danger" id="clear-data">Clear All Data</button>
    </div>
  `;

  $('#back-btn', root).onclick = () => renderPage('more');

  $('#change-pw', root).onclick = async () => {
    const cur = $('#cur-pw', root).value;
    const np = $('#new-pw', root).value;
    const np2 = $('#new-pw2', root).value;
    if (!cur || !np) return toast('Fill all fields', 'error');
    if (np.length < 4) return toast('New password too short', 'error');
    if (np !== np2) return toast('Passwords do not match', 'error');
    const cred = await DB.get(STORES.settings, 'adminCredentials');
    const curHash = await sha256(cur);
    if (curHash !== cred.hash) return toast('Current password is wrong', 'error');
    cred.hash = await sha256(np);
    await DB.put(STORES.settings, cred);
    toast('Password changed', 'success');
    $('#cur-pw', root).value = '';
    $('#new-pw', root).value = '';
    $('#new-pw2', root).value = '';
  };

  $('#change-uname', root).onclick = async () => {
    const nu = $('#new-uname', root).value.trim();
    const pw = $('#uname-pw', root).value;
    if (!nu || !pw) return toast('Fill all fields', 'error');
    const cred = await DB.get(STORES.settings, 'adminCredentials');
    const h = await sha256(pw);
    if (h !== cred.hash) return toast('Wrong password', 'error');
    cred.username = nu;
    await DB.put(STORES.settings, cred);
    state.currentUser.username = nu;
    sessionStorage.setItem('moiUser', JSON.stringify(state.currentUser));
    $('#user-badge').textContent = '🛡️ ' + nu;
    toast('Username changed', 'success');
    $('#new-uname', root).value = '';
    $('#uname-pw', root).value = '';
  };

  $('#clear-data', root).onclick = async () => {
    const ok = await confirmDialog(
      'Clear ALL data?',
      'This will permanently erase every event and entry. Admin login remains.',
      'Yes, clear everything'
    );
    if (!ok) return;
    const ok2 = await confirmDialog(
      'Are you absolutely sure?',
      'There is no undo. Consider exporting first.',
      'Yes, I am sure'
    );
    if (!ok2) return;
    await DB.clear(STORES.transactions);
    await DB.clear(STORES.events);
    toast('All data cleared', 'success');
    renderPage('dashboard');
  };
};

const showAbout = () => {
  showModal(`
    <button class="modal-close" data-cancel>✕</button>
    <div class="modal-title">மொய் காத்துக்குத்து பதிவு</div>
    <div class="modal-sub">Moi / Gift Register · Offline App</div>
    <div style="font-size:14px;line-height:1.7;color:var(--ink-soft);">
      <p><strong>Records both directions:</strong></p>
      <ul style="margin:8px 0 12px 20px;">
        <li><strong>Received (Credit):</strong> Money/gold received from others at your events</li>
        <li><strong>Given (Debit):</strong> Money/gold given to others at their events</li>
      </ul>
      <p><strong>Roles:</strong></p>
      <ul style="margin:8px 0 12px 20px;">
        <li><strong>Admin:</strong> Full access (create, edit, delete)</li>
        <li><strong>User:</strong> Can add and view only</li>
      </ul>
      <p style="background:var(--cream-dark);padding:10px;border-radius:8px;font-size:13px;">
        <strong>Privacy:</strong> All data is stored only on this device. Nothing leaves your phone.
        Export regularly as backup.
      </p>
    </div>
    <button class="btn-primary" data-cancel>Close</button>
  `);
  $$('[data-cancel]').forEach(b => b.onclick = () => $('#modal-root').innerHTML = '');
};

/* =========================================================
   13. EXCEL IMPORT / EXPORT
   ========================================================= */

const exportEvent = (ev, txns) => {
  if (typeof XLSX === 'undefined') {
    toast('Excel library not loaded', 'error');
    return;
  }
  const wsData = [
    ['Event Name', ev.name],
    ['Date', ev.date],
    ['Place', ev.place || ''],
    ['Type', ev.type === 'credit' ? 'Received (Credit)' : 'Given (Debit)'],
    ['Notes', ev.notes || ''],
    [],
    ['ஊர் / Place', 'நபரின் பெயர் / Person Name', 'தங்கம் / Gold', 'பணம் / Amount (₹)'],
    ...txns.map(t => [t.place || '', t.personName, t.gold || '', Number(t.amount) || 0]),
    [],
    ['', '', 'Total', txns.reduce((s,t) => s + (Number(t.amount) || 0), 0)],
  ];
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] = [{ wch: 20 }, { wch: 32 }, { wch: 22 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Event');
  const safeName = (ev.name || 'event').replace(/[^a-zA-Z0-9\u0B80-\u0BFF\s-]/g, '').slice(0, 30);
  XLSX.writeFile(wb, `Moi_${safeName}_${ev.date}.xlsx`);
  toast('Exported', 'success');
};

const exportAll = () => {
  if (typeof XLSX === 'undefined') {
    toast('Excel library not loaded', 'error');
    return;
  }
  const wb = XLSX.utils.book_new();

  // Summary sheet
  const t = calcTotals();
  const summary = [
    ['மொய் காத்துக்குத்து பதிவு / Moi Register — Export'],
    ['Exported on', new Date().toLocaleString('en-IN')],
    [],
    ['SUMMARY'],
    ['Total Events', state.events.length],
    ['Total Entries', state.transactions.length],
    ['Total Received (Credit)', t.creditAmt],
    ['Total Given (Debit)', t.debitAmt],
    ['Net Balance', t.balance],
    [],
    ['EVENTS'],
    ['ID', 'Name', 'Date', 'Place', 'Type', 'Notes', 'Entries', 'Total Amount'],
    ...state.events.map(ev => {
      const txns = state.transactions.filter(x => x.eventId === ev.id);
      const total = txns.reduce((s,x) => s + (Number(x.amount) || 0), 0);
      return [ev.id, ev.name, ev.date, ev.place || '', ev.type, ev.notes || '', txns.length, total];
    }),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summary);
  wsSummary['!cols'] = [{wch:6},{wch:32},{wch:12},{wch:18},{wch:10},{wch:24},{wch:8},{wch:12}];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // All transactions
  const allTxns = [
    ['Event', 'Date', 'Type', 'Place / ஊர்', 'Person Name / பெயர்', 'Gold / தங்கம்', 'Amount (₹)', 'Notes', 'Added By'],
    ...state.transactions.map(t => {
      const ev = state.events.find(e => e.id === t.eventId);
      return [
        ev ? ev.name : '?',
        ev ? ev.date : '',
        t.type,
        t.place || '',
        t.personName,
        t.gold || '',
        Number(t.amount) || 0,
        t.notes || '',
        t.createdBy || '',
      ];
    }),
  ];
  const wsAll = XLSX.utils.aoa_to_sheet(allTxns);
  wsAll['!cols'] = [{wch:24},{wch:12},{wch:8},{wch:18},{wch:28},{wch:22},{wch:12},{wch:20},{wch:14}];
  XLSX.utils.book_append_sheet(wb, wsAll, 'All Entries');

  // Per-event sheets
  for (const ev of state.events) {
    const txns = state.transactions.filter(x => x.eventId === ev.id);
    if (txns.length === 0) continue;
    const wsData = [
      [ev.name],
      [`${fmtDate(ev.date)} · ${ev.place || ''} · ${ev.type === 'credit' ? 'Received' : 'Given'}`],
      [],
      ['ஊர் / Place', 'நபரின் பெயர்', 'தங்கம் / Gold', 'பணம் / Amount'],
      ...txns.map(t => [t.place || '', t.personName, t.gold || '', Number(t.amount) || 0]),
      [],
      ['', '', 'Total', txns.reduce((s,t) => s + (Number(t.amount) || 0), 0)],
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [{wch:18},{wch:28},{wch:22},{wch:12}];
    const safe = (ev.name || 'event').replace(/[^a-zA-Z0-9\u0B80-\u0BFF]/g, '_').slice(0, 28);
    try { XLSX.utils.book_append_sheet(wb, ws, safe + '_' + ev.id); }
    catch (e) { XLSX.utils.book_append_sheet(wb, ws, 'Event_' + ev.id); }
  }

  XLSX.writeFile(wb, `Moi_Register_${todayISO()}.xlsx`);
  toast('Exported full register', 'success');
};

/* =========================================================
   14. BULK UPLOAD
   ========================================================= */

const bulkState = {
  rawRows: [],       // raw rows from file
  headerRowIdx: 0,
  mapping: { place: -1, name: -1, gold: -1, amount: -1 },
  eventConfig: null, // { existing: id | null, name, date, place, type }
};

const renderBulkUpload = (root) => {
  bulkState.rawRows = [];
  bulkState.mapping = { place: -1, name: -1, gold: -1, amount: -1 };

  root.innerHTML = `
    <button class="detail-back" id="back-btn">←</button>
    <h2 style="font-size:18px;margin-bottom:6px;">Bulk Upload from Excel</h2>
    <p style="font-size:13px;color:var(--ink-mute);margin-bottom:18px;">
      Upload entries from .xlsx, .xls, .csv. Works similar to the Moi-Kaathukuthu format.
    </p>

    <div class="stepper">
      <div class="step-dot active" data-s="1"></div>
      <div class="step-dot" data-s="2"></div>
      <div class="step-dot" data-s="3"></div>
    </div>

    <div id="bulk-step-1">
      <div class="file-drop" id="file-drop">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        <div class="file-drop-title">Tap to choose file</div>
        <div class="file-drop-sub">.xlsx, .xls, .csv, .tsv, .ods</div>
        <input id="file-input" type="file" accept=".xlsx,.xls,.csv,.tsv,.ods" style="display:none;" />
      </div>
      <div style="background:var(--cream-dark);padding:12px;border-radius:10px;font-size:12px;color:var(--ink-soft);margin-top:14px;">
        <strong>Expected columns:</strong> Place (ஊர்), Person Name (பெயர்), Gold (தங்கம்/நகை), Amount (பணம்).
        Tamil headers and column order are handled automatically.
      </div>
    </div>

    <div id="bulk-step-2" class="hidden"></div>
    <div id="bulk-step-3" class="hidden"></div>
  `;

  $('#back-btn', root).onclick = () => renderPage('more');

  const drop = $('#file-drop', root);
  const inp = $('#file-input', root);
  drop.onclick = () => inp.click();
  inp.onchange = (e) => handleFile(e.target.files[0]);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.style.background = 'var(--cream-dark)'; });
  drop.addEventListener('dragleave', () => drop.style.background = '');
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.style.background = '';
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
};

const setBulkStep = (n) => {
  $$('.step-dot').forEach((d, i) => d.classList.toggle('active', i < n));
  ['#bulk-step-1', '#bulk-step-2', '#bulk-step-3'].forEach((s, i) => {
    $(s).classList.toggle('hidden', i !== n - 1);
  });
};

const handleFile = async (file) => {
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    toast('Excel library not loaded', 'error');
    return;
  }
  toast('Reading ' + file.name + '...', 'info', 1500);
  try {
    const ab = await file.arrayBuffer();
    const wb = XLSX.read(ab, { type: 'array' });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!rows || rows.length === 0) {
      return toast('No data in file', 'error');
    }
    bulkState.rawRows = rows.map(r => Array.isArray(r) ? r.map(c => c === null || c === undefined ? '' : String(c).trim()) : []);
    // Auto-detect header row & columns
    autoDetectHeaders();
    renderStep2();
  } catch (e) {
    console.error(e);
    toast('Could not read file: ' + e.message, 'error');
  }
};

const autoDetectHeaders = () => {
  const rows = bulkState.rawRows;
  // Find the row with the most non-empty cells in the first 10 rows
  let bestRow = 0, bestCount = 0;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const nonEmpty = rows[i].filter(c => c !== '').length;
    if (nonEmpty > bestCount) { bestCount = nonEmpty; bestRow = i; }
  }
  bulkState.headerRowIdx = bestRow;
  const header = (rows[bestRow] || []).map(h => String(h).toLowerCase());

  const looks = (h, words) => words.some(w => h.includes(w));
  bulkState.mapping.place = header.findIndex(h => looks(h, ['place', 'ஊர்', 'பகுதி', 'village', 'town']));
  bulkState.mapping.name = header.findIndex(h => looks(h, ['name', 'பெயர்', 'நபர்', 'person']));
  bulkState.mapping.gold = header.findIndex(h => looks(h, ['gold', 'தங்கம்', 'நகை', 'jewel']));
  bulkState.mapping.amount = header.findIndex(h => looks(h, ['amount', 'பணம்', 'rs', 'rupee', 'cash']));
};

const renderStep2 = () => {
  setBulkStep(2);
  const rows = bulkState.rawRows;
  const headerRow = rows[bulkState.headerRowIdx] || [];
  const colCount = Math.max(...rows.slice(0, 20).map(r => r.length), headerRow.length);
  const colLabels = Array.from({ length: colCount }, (_, i) => {
    const h = headerRow[i];
    return h && String(h).trim() ? String(h).substring(0, 20) : `Column ${String.fromCharCode(65 + i)}`;
  });

  const optionsHtml = (selected) =>
    `<option value="-1">— ignore —</option>` +
    colLabels.map((l, i) => `<option value="${i}" ${selected === i ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');

  // Preview first 8 rows of data after header
  const dataStart = bulkState.headerRowIdx + 1;
  const previewRows = rows.slice(dataStart, dataStart + 8).filter(r => r.some(c => c !== ''));

  $('#bulk-step-2').innerHTML = `
    <h3 style="font-size:16px;margin-bottom:10px;">Map Columns</h3>
    <p style="font-size:13px;color:var(--ink-mute);margin-bottom:12px;">
      ${rows.length} rows found. Header row: ${bulkState.headerRowIdx + 1}.
    </p>

    <div class="form-field">
      <label>Header Row</label>
      <select id="hdr-row">
        ${rows.slice(0, 10).map((_, i) => `<option value="${i}" ${i === bulkState.headerRowIdx ? 'selected' : ''}>Row ${i + 1}</option>`).join('')}
      </select>
    </div>

    <div class="column-mapper">
      <div class="form-field">
        <label>Place / ஊர்</label>
        <select id="map-place">${optionsHtml(bulkState.mapping.place)}</select>
      </div>
      <div class="form-field">
        <label>Person Name <span class="req">*</span></label>
        <select id="map-name">${optionsHtml(bulkState.mapping.name)}</select>
      </div>
      <div class="form-field">
        <label>Gold / தங்கம்</label>
        <select id="map-gold">${optionsHtml(bulkState.mapping.gold)}</select>
      </div>
      <div class="form-field">
        <label>Amount / பணம்</label>
        <select id="map-amount">${optionsHtml(bulkState.mapping.amount)}</select>
      </div>
    </div>

    <h3 style="font-size:14px;margin:10px 0 8px;">Preview</h3>
    <div class="preview-wrap">
      <table class="preview-table">
        <thead><tr>${colLabels.map(l => `<th>${escapeHtml(l)}</th>`).join('')}</tr></thead>
        <tbody>
          ${previewRows.map(r => `<tr>${colLabels.map((_, i) => `<td>${escapeHtml(r[i] || '')}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="btn-row" style="margin-top:18px;">
      <button class="btn-ghost" id="b2-back">Back</button>
      <button class="btn-primary" id="b2-next">Next →</button>
    </div>
  `;

  $('#hdr-row').onchange = (e) => {
    bulkState.headerRowIdx = Number(e.target.value);
    renderStep2();
  };
  ['place', 'name', 'gold', 'amount'].forEach(k => {
    $('#map-' + k).onchange = (e) => bulkState.mapping[k] = Number(e.target.value);
  });
  $('#b2-back').onclick = () => setBulkStep(1);
  $('#b2-next').onclick = () => {
    if (bulkState.mapping.name === -1) return toast('Please map "Person Name"', 'error');
    if (bulkState.mapping.amount === -1 && bulkState.mapping.gold === -1) {
      return toast('Map at least Amount or Gold column', 'error');
    }
    renderStep3();
  };
};

const renderStep3 = () => {
  setBulkStep(3);
  const rows = bulkState.rawRows;
  const dataRows = rows.slice(bulkState.headerRowIdx + 1);
  const m = bulkState.mapping;

  const validRows = dataRows.filter(r => {
    const name = m.name >= 0 ? String(r[m.name] || '').trim() : '';
    return name.length > 0;
  });

  $('#bulk-step-3').innerHTML = `
    <h3 style="font-size:16px;margin-bottom:10px;">Event for these entries</h3>
    <p style="font-size:13px;color:var(--ink-mute);margin-bottom:12px;">
      ${validRows.length} entries will be added to the selected event.
    </p>

    <div class="form-field">
      <label>Add to Existing Event or Create New?</label>
      <div class="segmented" id="ev-mode-seg">
        <button data-mode="new" class="active">Create New</button>
        <button data-mode="existing">Existing Event</button>
      </div>
    </div>

    <div id="ev-new-form">
      <div class="form-field">
        <label>Event Type <span class="req">*</span></label>
        <div class="segmented" id="bulk-type-seg">
          <button data-type="credit" class="active credit-active">↓ Received (Credit)</button>
          <button data-type="debit">↑ Given (Debit)</button>
        </div>
      </div>
      <div class="form-field">
        <label>Event Name <span class="req">*</span></label>
        <input id="bulk-ev-name" type="text" placeholder="e.g. Son's Wedding 2024" />
      </div>
      <div class="form-field">
        <label>Date <span class="req">*</span></label>
        <input id="bulk-ev-date" type="date" value="${todayISO()}" />
      </div>
      <div class="form-field">
        <label>Place / Venue</label>
        <input id="bulk-ev-place" type="text" />
      </div>
    </div>

    <div id="ev-existing-form" class="hidden">
      <div class="form-field">
        <label>Pick Event</label>
        <select id="bulk-existing-ev">
          <option value="">Select...</option>
          ${state.events.map(e => `<option value="${e.id}">${escapeHtml(e.name)} — ${fmtDate(e.date)} (${e.type === 'credit' ? 'Received' : 'Given'})</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="card" style="margin-top:12px;background:var(--cream-dark);">
      <div style="font-size:13px;font-weight:600;margin-bottom:6px;">Sample of what will be imported:</div>
      ${validRows.slice(0, 3).map(r => {
        const name = m.name >= 0 ? r[m.name] : '';
        const place = m.place >= 0 ? r[m.place] : '';
        const gold = m.gold >= 0 ? r[m.gold] : '';
        const amt = m.amount >= 0 ? r[m.amount] : '';
        return `<div style="font-size:12px;padding:6px 0;border-bottom:1px solid var(--line);">
          <strong>${escapeHtml(name)}</strong>${place ? ' · ' + escapeHtml(place) : ''}
          ${gold && gold !== '-' && gold !== '–' ? ' · 🪙 ' + escapeHtml(gold) : ''}
          ${amt && amt !== '-' && amt !== '–' ? ' · ₹' + escapeHtml(amt) : ''}
        </div>`;
      }).join('')}
      ${validRows.length > 3 ? `<div style="font-size:11px;color:var(--ink-mute);margin-top:6px;">...and ${validRows.length - 3} more</div>` : ''}
    </div>

    <div class="btn-row" style="margin-top:18px;">
      <button class="btn-ghost" id="b3-back">Back</button>
      <button class="btn-primary" id="b3-import">Import ${validRows.length} Entries</button>
    </div>
  `;

  let mode = 'new';
  let bulkType = 'credit';

  $$('#ev-mode-seg button').forEach(b => {
    b.onclick = () => {
      $$('#ev-mode-seg button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      mode = b.dataset.mode;
      $('#ev-new-form').classList.toggle('hidden', mode !== 'new');
      $('#ev-existing-form').classList.toggle('hidden', mode !== 'existing');
    };
  });

  $$('#bulk-type-seg button').forEach(b => {
    b.onclick = () => {
      $$('#bulk-type-seg button').forEach(x => x.classList.remove('active', 'credit-active', 'debit-active'));
      b.classList.add('active');
      b.classList.add(b.dataset.type + '-active');
      bulkType = b.dataset.type;
    };
  });

  $('#b3-back').onclick = () => renderStep2();

  $('#b3-import').onclick = async () => {
    let eventId, ev;
    if (mode === 'new') {
      const name = $('#bulk-ev-name').value.trim();
      const date = $('#bulk-ev-date').value;
      const place = $('#bulk-ev-place').value.trim();
      if (!name) return toast('Enter event name', 'error');
      if (!date) return toast('Pick a date', 'error');
      ev = {
        name, date, place,
        type: bulkType,
        notes: 'Imported from Excel',
        createdBy: state.currentUser.username,
        createdAt: new Date().toISOString(),
      };
      eventId = await DB.add(STORES.events, ev);
      ev.id = eventId;
    } else {
      eventId = Number($('#bulk-existing-ev').value);
      if (!eventId) return toast('Select an event', 'error');
      ev = state.events.find(e => e.id === eventId);
    }

    // Import rows
    let imported = 0, skipped = 0;
    const now = new Date().toISOString();
    for (const r of validRows) {
      try {
        const personName = String(m.name >= 0 ? r[m.name] : '').trim();
        if (!personName) { skipped++; continue; }
        let place = String(m.place >= 0 ? r[m.place] : '').trim();
        let gold = String(m.gold >= 0 ? r[m.gold] : '').trim();
        let amtRaw = m.amount >= 0 ? r[m.amount] : '';

        // Normalize "no value" markers
        if (gold === '-' || gold === '–' || gold.toLowerCase() === 'none') gold = '';
        let amount = 0;
        if (amtRaw !== '' && amtRaw !== '-' && amtRaw !== '–') {
          const n = parseFloat(String(amtRaw).replace(/[^\d.]/g, ''));
          if (!isNaN(n)) amount = n;
        }

        // Clean place trailing whitespace and newlines
        place = place.replace(/\s+/g, ' ').trim();

        if (!gold && amount === 0) { skipped++; continue; }

        await DB.add(STORES.transactions, {
          eventId,
          personName,
          place,
          gold,
          amount,
          notes: '',
          type: ev.type,
          createdBy: state.currentUser.username,
          createdAt: now,
        });
        imported++;
      } catch (err) {
        console.error('Row import failed', err, r);
        skipped++;
      }
    }
    toast(`Imported ${imported} entries${skipped ? ' (' + skipped + ' skipped)' : ''}`, 'success', 3000);
    renderPage('eventDetail', { eventId });
  };
};

/* =========================================================
   15. NAV / BOOTSTRAP
   ========================================================= */

const setupNav = () => {
  $$('.nav-btn').forEach(b => {
    b.onclick = () => renderPage(b.dataset.page);
  });
  $('#logout-btn').onclick = logout;
};

const main = async () => {
  try {
    await DB.open();
  } catch (e) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;"><h2>Browser not supported</h2><p>This app needs IndexedDB. Please use a modern browser (Chrome, Firefox, Safari, Edge).</p></div>';
    return;
  }

  setupNav();

  if (tryAutoLogin()) {
    enterApp();
  } else {
    await initAuth();
  }

  // Service worker registration
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('sw.js');
    } catch (e) { /* offline file:// will fail silently */ }
  }
};

document.addEventListener('DOMContentLoaded', main);

})();

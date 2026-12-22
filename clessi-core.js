/* Clessi – motore del Software per le attività.
   Nessuna interfaccia qui: lettura dei file del gestionale, previsione della domanda,
   rischio per lotto, avvisi con azione consigliata, riordino e ponte con il Marketplace.
   Funziona nel browser (window.ClessiCore) e in Node (require) per i test. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClessiCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ================= date (tutte in UTC, stringhe YYYY-MM-DD) ================= */
  const DAY = 864e5;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  /* memoria delle date già calcolate: con migliaia di prodotti le stesse settimane tornano milioni di volte */
  const memo = fn => { let m = new Map(); return s => { let v = m.get(s); if (v === undefined) { if (m.size > 20000) m = new Map(); m.set(s, v = fn(s)); } return v; }; };
  const msOf = memo(s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  const isoOf = memo(ms => iso(new Date(ms)));
  const toD = s => new Date(msOf(s));
  const addDays = (s, n) => isoOf(msOf(s) + n * DAY);
  const diffDays = (a, b) => Math.round((msOf(b) - msOf(a)) / DAY); // b - a
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const todayISO = () => { const t = new Date(); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); };
  /* lunedì della settimana */
  const weekStart = memo(s => { const d = toD(s); const wd = (d.getUTCDay() + 6) % 7; return addDays(s, -wd); });
  /* mese "di riferimento" di una settimana: quello del suo giovedì */
  const weekMonth = memo(ws => toD(addDays(ws, 3)).getUTCMonth());
  const fmtIT = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; };

  /* ================= numeri e date dai file italiani ================= */
  function parseNumber(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v).trim().replace(/[€\s]/g, '').replace(/^\+/, '');
    if (!s) return null;
    const neg = /^-/.test(s) || /^\(.*\)$/.test(s);
    s = s.replace(/[()\-]/g, '');
    if (s.includes(',') && s.includes('.')) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (s.includes(',')) s = s.replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.234 = migliaia
    const n = Number(s);
    return isFinite(n) ? (neg ? -n : n) : null;
  }

  /* Accetta: Date, numero seriale Excel, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YY, MM/YYYY, MM/YY, YYYYMMDD, YYYYMM.
     Una scadenza senza giorno vale l'ultimo giorno del mese (regola delle confezioni). */
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return iso(new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())));
    if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v).trim())) {
      const n = Number(v);
      if (n > 20000 && n < 80000) return iso(new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * DAY));
    }
    const s = String(v).trim();
    let m;
    const y2 = y => (y < 100 ? 2000 + y : y);
    const ok = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= lastDay(y, mo)) ? y + '-' + pad(mo) + '-' + pad(d) : null;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/) || s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})[ T]/))) return ok(y2(+m[3]), +m[2], +m[1]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{4}|\d{2})$/))) { const y = y2(+m[2]), mo = +m[1]; return mo >= 1 && mo <= 12 ? ok(y, mo, lastDay(y, mo)) : null; }
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})$/))) { const y = +m[1], mo = +m[2]; return mo >= 1 && mo <= 12 ? ok(y, mo, lastDay(y, mo)) : null; }
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{4})(\d{2})$/))) { const y = +m[1], mo = +m[2]; return mo >= 1 && mo <= 12 ? ok(y, mo, lastDay(y, mo)) : null; }
    return null;
  }

  /* ================= CSV ================= */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    const first = text.split(/\r?\n/).find(l => l.trim()) || '';
    const count = ch => (first.match(new RegExp('\\' + ch, 'g')) || []).length;
    const delim = [';', '\t', ',', '|'].map(c => [c, count(c)]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(x => x.trim() !== '')) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(x => x.trim() !== '')) rows.push(row);
    return rows.map(r => r.map(x => x.trim()));
  }

  /* ================= riconoscimento delle colonne ================= */
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const FIELDS = {
    ean: ['ean', 'codice ean', 'cod ean', 'ean13', 'barcode', 'codice a barre', 'bar code', 'gtin', 'cod barre'],
    minsan: ['minsan', 'aic', 'cod minsan', 'codice minsan', 'codice ministeriale', 'cod ministeriale', 'codice aic', 'paraf', 'codice prodotto', 'cod prodotto', 'codice', 'cod art', 'codice articolo', 'articolo'],
    name: ['descrizione', 'descrizione prodotto', 'prodotto', 'nome', 'nome prodotto', 'denominazione', 'desc', 'descr', 'des articolo'],
    lot: ['lotto', 'n lotto', 'num lotto', 'numero lotto', 'batch', 'lot', 'cod lotto'],
    exp: ['scadenza', 'data scadenza', 'scad', 'dt scadenza', 'exp', 'expiry', 'data scad', 'scadenza lotto'],
    qty: ['giacenza', 'quantita', 'qta', 'qt', 'pezzi', 'pz', 'esistenza', 'disponibile', 'giacenza attuale', 'q ta', 'qta giacenza', 'quantita venduta', 'qta venduta', 'venduto', 'pezzi venduti', 'qtà'],
    price: ['prezzo', 'prezzo vendita', 'prezzo al pubblico', 'pvp', 'p vendita', 'prezzo pubblico', 'prz vendita', 'prezzo listino', 'prezzo unitario'],
    cost: ['costo', 'prezzo acquisto', 'costo medio', 'ultimo costo', 'p acquisto', 'costo acquisto', 'prz acquisto', 'costo unitario', 'cmp'],
    cat: ['categoria', 'reparto', 'settore', 'tipologia', 'classe merceologica', 'gruppo merceologico', 'famiglia', 'tipo prodotto'],
    fascia: ['fascia', 'classe ssn', 'classe', 'fascia ssn', 'regime'],
    supplier: ['fornitore', 'grossista', 'ditta', 'produttore', 'distributore', 'ultimo fornitore'],
    date: ['data', 'data vendita', 'data movimento', 'giorno', 'data documento', 'data scontrino', 'dt vendita', 'data operazione'],
    recall: ['richiamo', 'richiamato', 'lotto richiamato', 'bloccato']
  };
  /* Tracciati preimpostati: nomi di colonna tipici delle esportazioni. Da verificare sui file veri delle farmacie del pilot. */
  const PRESETS = {
    auto: { label: 'Riconoscimento automatico', extra: {} },
    wingesfar: { label: 'CGM Wingesfar (esportazione Excel/CSV)', extra: { minsan: ['cod minsan', 'minsan'], name: ['descrizione'], qty: ['giacenza', 'esistenza'], exp: ['scadenza'], cost: ['costo medio ponderato', 'cmp'], price: ['prezzo pubblico'] } },
    winfarm: { label: 'Winfarm Evolution (esportazione Excel/CSV)', extra: { minsan: ['codice', 'cod paraf'], name: ['descrizione articolo'], qty: ['giacenza attuale', 'disponibilita'], exp: ['data scadenza'], price: ['prezzo vendita'] } },
    farmaclick: { label: 'Altro gestionale (CSV generico)', extra: {} }
  };

  function detectMapping(headers, preset) {
    const H = headers.map(norm);
    const syn = {};
    Object.keys(FIELDS).forEach(f => { syn[f] = ((PRESETS[preset] && PRESETS[preset].extra[f]) || []).concat(FIELDS[f]).map(norm); });
    const map = {}; const used = new Set();
    // 1) corrispondenza esatta, 2) inizio uguale, 3) contiene
    const passes = [(h, s) => h === s, (h, s) => h.startsWith(s + ' ') || s.startsWith(h + ' '), (h, s) => s.length > 3 && h.includes(s)];
    const order = ['exp', 'lot', 'ean', 'minsan', 'name', 'date', 'price', 'cost', 'cat', 'fascia', 'supplier', 'recall', 'qty'];
    passes.forEach(test => order.forEach(f => {
      if (map[f] != null) return;
      for (const s of syn[f]) { const i = H.findIndex((h, k) => !used.has(k) && h && test(h, s)); if (i >= 0) { map[f] = i; used.add(i); break; } }
    }));
    return map;
  }
  /* magazzino = ha scadenza o lotto senza data di movimento; vendite = ha data e quantità */
  function detectKind(map) {
    if (map.date != null && map.qty != null && map.exp == null) return 'vendite';
    if (map.qty != null) return 'magazzino';
    return null;
  }
  /* trova la riga delle intestazioni (i file dei gestionali hanno spesso righe di titolo sopra) */
  function findHeaderRow(rows) {
    let best = 0, score = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const m = detectMapping(rows[i].map(String));
      const sc = Object.keys(m).length;
      if (sc > score) { score = sc; best = i; }
    }
    return best;
  }

  /* ================= categorie ================= */
  const CATEGORIES = ['Integratori', 'Dermocosmesi', 'Infanzia', 'Igiene', 'Dispositivi medici', 'Erboristeria', 'Alimenti speciali', 'Sport', 'Veterinaria', 'Farmaci da banco', 'Farmaci con ricetta', 'Da classificare'];
  /* categorie che possono andare sul Marketplace: niente farmaci */
  const MARKET_OK = new Set(['Integratori', 'Dermocosmesi', 'Infanzia', 'Igiene', 'Dispositivi medici', 'Erboristeria', 'Alimenti speciali', 'Sport']);
  const DONATION_OK = new Set(['Integratori', 'Infanzia', 'Igiene', 'Alimenti speciali', 'Dispositivi medici', 'Farmaci da banco']);
  /* AIC dei medicinali: 9 cifre che iniziano per 0 (uso umano) o per 1 (veterinari) */
  const isAIC = code => /^0\d{8}$/.test(String(code || ''));
  const drugFascia = f => /^(a|c|h)\b|^c(bis|nn|op)\b|\b(fascia|classe) (a|c|h)\b|\b(sop|otc)\b/.test(norm(f));
  function normCategory(raw, fascia, code) {
    const s = norm(raw);
    const f = norm(fascia);
    // prima i farmaci: codice e fascia contano più del reparto ("Dermatologia" può essere una crema o un medicinale)
    if (/^(a|h)\b|\b(fascia|classe) (a|h)\b/.test(f) || /\betic[oi]\b|\bricetta\b|\bfascia (a|h)\b|^rx/.test(s)) return 'Farmaci con ricetta';
    if (drugFascia(f) || isAIC(code) || /\b(sop|otc)\b|automedic|\bbanco\b|\bfascia c\b/.test(s)) return 'Farmaci da banco';
    if (/^1\d{8}$/.test(String(code || ''))) return 'Veterinaria';
    if (/integrat|vitamin|probiot|fermenti|sali minerali|nutraceut/.test(s)) return 'Integratori';
    if (/cosm|derm|solar|viso|corpo|capell|trucc|bellezz/.test(s)) return 'Dermocosmesi';
    if (/infanz|bimb|bambin|neonat|latt|baby|pediatr|prima infanzia/.test(s)) return 'Infanzia';
    if (/igien|oral|dent|intim|deterg/.test(s)) return 'Igiene';
    if (/dispos|medical|elettromed|test|termometr|garz|cerott|ortoped/.test(s)) return 'Dispositivi medici';
    if (/erbor|fitoter|tisan|erbe|omeopat|oli essenz/.test(s)) return 'Erboristeria';
    if (/aliment|dietet|celiac|senza glutine|nutriz/.test(s)) return 'Alimenti speciali';
    if (/sport|protein|energ/.test(s)) return 'Sport';
    if (/veter|animal/.test(s)) return 'Veterinaria';
    if (/farmac|medicin/.test(s) && !/parafarm/.test(s)) return 'Farmaci da banco';
    // non riconosciuta: la farmacia la sceglie dalla scheda del prodotto, intanto resta fuori dal Marketplace
    return CATEGORIES.find(c => norm(c) === s) || 'Da classificare';
  }
  const isDrug = cat => cat === 'Farmaci da banco' || cat === 'Farmaci con ricetta';
  /* Regole del Marketplace, uguali a termini e server: niente farmaci, scadenza tra 30 giorni e 6 mesi, lotto non richiamato */
  const MARKET_MIN_DAYS = 30, MARKET_MAX_DAYS = 182;
  function marketable(p, l, today) {
    if (!p || !l || !l.exp || l.recalled || !MARKET_OK.has(p.cat) || isAIC(p.minsan) || isAIC(p.code) || drugFascia(p.fascia)) return false;
    const d = diffDays(today, l.exp);
    return d >= MARKET_MIN_DAYS && d <= MARKET_MAX_DAYS;
  }

  /* ================= importazione ================= */
  const cell = (r, i) => (i == null ? '' : r[i]);
  const ean8ok = c => { const d = c.split('').map(Number); return (10 - d.slice(0, 7).reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10) % 10 === d[7]; };
  /* codici vuoti o rovinati: "0", "-", "8,03E+12" (Excel ha perso le ultime cifre) */
  const cleanEan = v => { const s = String(v == null ? '' : v).replace(/\s/g, ''); return /^[0-]*$/.test(s) || /^\d+([.,]\d+)?e\+?\d+$/i.test(s) ? '' : s; };
  /* minsan a 9 cifre: toglie la A davanti e rimette lo zero iniziale perso da Excel */
  const cleanMinsan = v => { const s = cleanEan(v).replace(/^A(?=\d{9}$)/i, ''); return /^\d{8}$/.test(s) && !ean8ok(s) ? '0' + s : s; };
  const keyOf = (r, map) => cleanEan(cell(r, map.ean)) || cleanMinsan(cell(r, map.minsan));

  /* righe del magazzino -> prodotti e lotti */
  function importInventory(rows, map, opts) {
    opts = opts || {};
    const products = {}, lots = [], warnings = [];
    const byLot = new Map();
    rows.forEach((r, idx) => {
      const code = keyOf(r, map);
      if (!code) { if (r.some(x => String(x).trim())) warnings.push('Riga ' + (idx + 1) + ': codice del prodotto mancante o non leggibile'); return; }
      const qty = parseNumber(cell(r, map.qty));
      if (qty == null) { warnings.push('Riga ' + (idx + 1) + ': quantità non leggibile'); return; }
      if (qty <= 0) return;
      const exp = parseDate(cell(r, map.exp));
      const minsan = cleanMinsan(cell(r, map.minsan));
      const p = products[code] || (products[code] = {
        code, ean: cleanEan(cell(r, map.ean)), minsan,
        name: String(cell(r, map.name) || '').trim() || 'Prodotto ' + code,
        cat: normCategory(cell(r, map.cat), cell(r, map.fascia), minsan || code),
        fascia: String(cell(r, map.fascia) || '').trim().toUpperCase() || null,
        price: parseNumber(cell(r, map.price)), cost: parseNumber(cell(r, map.cost)),
        supplier: String(cell(r, map.supplier) || '').trim() || null
      });
      if (p.price == null) p.price = parseNumber(cell(r, map.price));
      if (p.cost == null) p.cost = parseNumber(cell(r, map.cost));
      if (!exp) warnings.push('Riga ' + (idx + 1) + ' (' + p.name + '): scadenza mancante o non leggibile');
      const lot = String(cell(r, map.lot) || '').trim() || 'SENZA LOTTO';
      const rc = norm(cell(r, map.recall));
      const recalled = /^(si|s|x|1|true|richiamato)$/.test(rc);
      const k = code + '|' + lot + '|' + (exp || ''), ex = byLot.get(k);
      if (ex) { ex.qty += qty; ex.recalled = ex.recalled || recalled; }
      else { const l = { id: 'L' + hash(k), code, lot, exp, qty, recalled }; byLot.set(k, l); lots.push(l); }
    });
    // prezzi e costi mancanti: stima dal margine medio di farmacia (circa 33% sul prezzo)
    Object.values(products).forEach(p => {
      if (p.price == null && p.cost != null) { p.price = round2(p.cost / 0.67); p.estPrice = true; }
      if (p.cost == null && p.price != null) { p.cost = round2(p.price * 0.67); p.estCost = true; }
      if (p.price == null) { p.price = 0; p.cost = 0; p.estPrice = p.estCost = true; warnings.push(p.name + ': prezzo e costo mancanti'); }
    });
    if (!lots.length) warnings.push('Nessuna giacenza letta: controlla le colonne');
    return { products, lots, warnings };
  }

  /* righe di vendita -> vendite settimanali per prodotto { code: { 'lunedì': pezzi } } */
  function importSales(rows, map) {
    const sales = {}, products = {}, warnings = []; let n = 0, from = null, to = null;
    rows.forEach((r, idx) => {
      const code = keyOf(r, map); const d = parseDate(cell(r, map.date)); const q = parseNumber(cell(r, map.qty));
      if (!code || !d || q == null) { if (r.some(x => String(x).trim())) warnings.push('Riga ' + (idx + 1) + ': data, codice o quantità non leggibili'); return; }
      const w = weekStart(d);
      (sales[code] = sales[code] || {})[w] = ((sales[code] || {})[w] || 0) + q;
      if (!products[code]) products[code] = { code, ean: cleanEan(cell(r, map.ean)), minsan: cleanMinsan(cell(r, map.minsan)), name: String(cell(r, map.name) || '').trim(), cat: map.cat != null ? normCategory(cell(r, map.cat), cell(r, map.fascia), cleanMinsan(cell(r, map.minsan)) || code) : null };
      n++; if (!from || d < from) from = d; if (!to || d > to) to = d;
    });
    return { sales, products, warnings, rows: n, from, to };
  }

  /* Lo stesso prodotto può arrivare con l'EAN in un file e con il minsan nell'altro: tabella "codice qualsiasi" → codice usato */
  function aliases(products) {
    const m = new Map();
    Object.values(products).forEach(p => { if (p.ean && p.minsan && p.code === p.ean && !m.has(p.minsan)) m.set(p.minsan, p.code); });
    return m;
  }
  /* unisce prodotti, lotti e vendite registrati con codici diversi. Si può richiamare quante volte si vuole. */
  function unifyCodes(state) {
    const products = state.products || {}, sales = state.sales || (state.sales = {});
    aliases(products).forEach((code, old) => {
      if (old === code) return;
      if (sales[old]) { const t = sales[code] = sales[code] || {}; Object.keys(sales[old]).forEach(w => { t[w] = Math.max(t[w] == null ? -Infinity : t[w], sales[old][w]); }); delete sales[old]; }
      (state.lots || []).forEach(l => { if (l.code === old) l.code = code; });
      if (products[old]) { if (products[old].catUser && !products[code].catUser) products[code].catUser = products[old].catUser; delete products[old]; }
    });
    // la categoria scelta a mano vale più di quella del file
    Object.values(products).forEach(p => { if (p.catUser) p.cat = p.catUser; });
    return state;
  }
  /* aggiunge vendite nuove: le settimane del file sostituiscono le vecchie. La prima e l'ultima, se il file
     non le copre per intero, non possono far scendere un totale già noto. */
  function mergeSales(sales, r, products) {
    const al = products ? aliases(products) : new Map(), neu = {};
    Object.keys(r.sales).forEach(c0 => { const c = al.get(c0) || c0, t = neu[c] = neu[c] || {}; Object.keys(r.sales[c0]).forEach(w => { t[w] = (t[w] || 0) + r.sales[c0][w]; }); });
    const part = new Set();
    if (r.from && weekStart(r.from) !== r.from) part.add(weekStart(r.from));
    if (r.to && addDays(weekStart(r.to), 6) !== r.to) part.add(weekStart(r.to));
    Object.keys(neu).forEach(c => { const t = sales[c] = sales[c] || {}; Object.keys(neu[c]).forEach(w => { t[w] = part.has(w) && t[w] != null ? Math.max(t[w], neu[c][w]) : neu[c][w]; }); });
    return sales;
  }

  /* Lettore Clessi sullo stesso dispositivo (formato v4) */
  function importFromLettore(D) {
    const products = {}, lots = [];
    if (!D || !Array.isArray(D.lots)) return { products, lots, warnings: ['Nessun dato del Lettore su questo dispositivo'] };
    const cat = D.cat || {};
    D.lots.filter(l => l.q > 0).forEach(l => {
      const c = cat[l.ean] || {};
      if (!products[l.ean]) products[l.ean] = { code: l.ean, ean: l.ean, minsan: '', name: c.n || 'Prodotto ' + l.ean, cat: c.med ? 'Farmaci da banco' : normCategory(c.c, null, l.ean), price: c.p || 0, cost: round2((c.p || 0) * 0.67), estCost: true, supplier: null };
      lots.push({ id: 'L' + hash(l.ean + '|' + l.lot + '|' + l.exp), code: l.ean, lot: l.lot, exp: l.exp, qty: l.q, recalled: false });
    });
    return { products, lots, warnings: [] };
  }

  /* Collegamento diretto (API REST del gestionale o del ponte installato in farmacia).
     Contratto descritto in docs/CONNETTORE.md. */
  async function fetchFromApi(cfg, fetchFn) {
    const f = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!f) throw new Error('fetch non disponibile');
    const base = String(cfg.url || '').replace(/\/+$/, '');
    if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) throw new Error('Serve un indirizzo https://');
    const h = { Accept: 'application/json' }; if (cfg.token) h.Authorization = 'Bearer ' + cfg.token;
    const get = async p => { const r = await f(base + p, { headers: h }); if (!r.ok) throw new Error('Il gestionale ha risposto ' + r.status + ' su ' + p); return r.json(); };
    const g = await get('/v1/giacenze');
    const since = cfg.since || addDays(todayISO(), -730);
    const v = await get('/v1/vendite?dal=' + since);
    const inv = importInventory((g.items || g).map(x => [x.ean, x.minsan, x.descrizione, x.lotto, x.scadenza, x.giacenza, x.prezzo, x.costo, x.categoria, x.fascia, x.fornitore, x.richiamato ? 'si' : '']),
      { ean: 0, minsan: 1, name: 2, lot: 3, exp: 4, qty: 5, price: 6, cost: 7, cat: 8, fascia: 9, supplier: 10, recall: 11 });
    const sal = importSales((v.items || v).map(x => [x.ean, x.data, x.quantita, x.minsan]), { ean: 0, date: 1, qty: 2, minsan: 3 });
    return { inventory: inv, sales: sal };
  }

  /* ================= previsione della domanda ================= */
  /* serie settimanale (vecchia -> recente) che termina con la settimana prima di 'endWeek' */
  function weeklySeries(salesOf, endWeek, n) {
    const out = [], weeks = [];
    for (let i = n; i >= 1; i--) { const w = addDays(endWeek, -7 * i); weeks.push(w); out.push(Math.max(0, (salesOf && salesOf[w]) || 0)); } // i resi dei clienti non diventano domanda negativa
    return { y: out, weeks };
  }
  /* quante settimane di storico reale ci sono (dalla prima vendita) */
  function historyWeeks(salesOf, endWeek) {
    const ks = Object.keys(salesOf || {}).filter(k => k < endWeek).sort();
    if (!ks.length) return 0;
    return Math.max(1, Math.round(diffDays(ks[0], endWeek) / 7));
  }

  /* Indici stagionali per mese (12 valori, media 1).
     Ogni prodotto pesa allo stesso modo: la serie è divisa per la sua media prima di sommare. */
  function seasonalIndices(seriesList) {
    const sum = new Array(12).fill(0), cnt = new Array(12).fill(0);
    seriesList.forEach(({ y, weeks }) => {
      const mean = y.reduce((a, b) => a + b, 0) / (y.length || 1);
      if (!(mean > 0)) return;
      y.forEach((v, i) => { const m = weekMonth(weeks[i]); sum[m] += v / mean; cnt[m]++; });
    });
    if (cnt.some(c => c === 0)) return null;
    let idx = sum.map((s, m) => s / cnt[m]);
    const avg = idx.reduce((a, b) => a + b, 0) / 12;
    idx = idx.map(v => v / avg);
    // lisciatura leggera (media mobile circolare 1-4-1) per non inseguire il rumore
    const sm = idx.map((v, m) => (idx[(m + 11) % 12] + 4 * v + idx[(m + 1) % 12]) / 6);
    const a2 = sm.reduce((a, b) => a + b, 0) / 12;
    return sm.map(v => Math.max(0.15, v / a2));
  }

  /* Holt con trend smorzato; parametri scelti sull'errore a un passo */
  function holtDamped(y) {
    let best = null;
    const n = y.length;
    for (const a of [0.08, 0.15, 0.25, 0.4]) for (const b of [0, 0.03, 0.08]) {
      const phi = 0.9;
      let l = y.slice(0, Math.min(8, n)).reduce((s, v) => s + v, 0) / Math.min(8, n), t = 0, sse = 0, k = 0;
      for (let i = 0; i < n; i++) {
        const f = l + phi * t; const e = y[i] - f;
        if (i >= 4) { sse += e * e; k++; }
        const nl = a * y[i] + (1 - a) * (l + phi * t);
        t = b * (nl - l) + (1 - b) * phi * t; l = nl;
      }
      const mse = k ? sse / k : Infinity;
      if (!best || mse < best.mse) best = { a, b, phi, l, t, mse };
    }
    return best;
  }
  /* Croston-SBA per i prodotti che vendono a singhiozzo */
  function crostonSBA(y, alpha) {
    alpha = alpha || 0.1;
    let z = null, p = null, q = 1, sse = 0, k = 0;
    for (let i = 0; i < y.length; i++) {
      if (z != null) { const f = (1 - alpha / 2) * z / p; sse += (y[i] - f) ** 2; k++; }
      if (y[i] > 0) {
        if (z == null) { z = y[i]; p = q; } else { z = alpha * y[i] + (1 - alpha) * z; p = alpha * q + (1 - alpha) * p; }
        q = 1;
      } else q++;
    }
    if (z == null) return { rate: 0, mse: 0 };
    return { rate: (1 - alpha / 2) * z / p, mse: k ? sse / k : 0 };
  }

  /* Previsione di un prodotto. Restituisce la funzione expected(from,to) in pezzi. */
  function fitProduct(y, weeks, catIdx) {
    const n = y.length;
    const total = y.reduce((a, b) => a + b, 0);
    let season = catIdx || null;
    // indici propri del prodotto solo con almeno un anno e abbastanza vendite, mescolati con quelli della categoria
    if (n >= 52 && total >= 30) {
      const own = seasonalIndices([{ y: y.slice(-104), weeks: weeks.slice(-104) }]);
      if (own) {
        // senza categoria di riferimento ci si fida di più del prodotto stesso
        const w = catIdx ? Math.min(0.7, total / 400) : Math.min(1, total / 150);
        season = own.map((v, m) => w * v + (1 - w) * (catIdx ? catIdx[m] : 1));
      }
    }
    const S = m => (season ? season[m] : 1);
    const ds = y.map((v, i) => v / S(weekMonth(weeks[i])));
    const zeros = y.filter(v => v === 0).length / (n || 1);
    let model, rate, trend = 0, phi = 0.9, mse;
    if (total === 0) { model = 'nessuna vendita'; rate = 0; mse = 0; }
    else if (zeros > 0.45) { const c = crostonSBA(ds); model = 'intermittente'; rate = c.rate; mse = c.mse; }
    else {
      const h = holtDamped(ds); model = season ? 'stagionale' : 'regolare'; trend = h.t; phi = h.phi; mse = h.mse;
      // livello: 80% dal rapporto vendite/stagione dell'ultimo anno (stabile, pesa di più le settimane
      // di alta stagione, meno rumorose), 20% dal modello di Holt (segue i cambiamenti recenti).
      // Scelto sulla prova di accuratezza: vedi test/accuratezza.test.js
      const k = Math.min(52, n); let sy = 0, ss = 0;
      for (let i = n - k; i < n; i++) { sy += y[i]; ss += S(weekMonth(weeks[i])); }
      rate = ss > 0 ? 0.2 * h.l + 0.8 * sy / ss : h.l;
    }
    // il trend smorzato non porta la domanda sotto zero
    const sigma = Math.sqrt(Math.max(mse || 0, 0));
    const lastWeek = weeks[n - 1];
    const seen = [];
    const weekly = h => (seen[h] !== undefined ? seen[h] : (seen[h] = weekAt(h)));
    function weekAt(h) { // h = 1 per la prossima settimana
      const ws = addDays(lastWeek, 7 * h);
      let damp = 0; for (let j = 1; j <= h; j++) damp += Math.pow(phi, j);
      // il trend può spostare il livello al massimo del 50%: evita previsioni a zero (o esplosive) per un calo passeggero
      const tr = Math.max(-0.5 * rate, Math.min(0.5 * rate, trend * damp));
      return Math.max(0, rate + tr) * S(weekMonth(ws));
    }
    /* pezzi attesi tra 'from' (incluso) e 'to' (escluso) */
    function expected(from, to) {
      if (!to || to <= from) return 0;
      let tot = 0; let d = from;
      while (d < to) {
        const ws = weekStart(d); const we = addDays(ws, 7);
        const end = to < we ? to : we;
        const h = Math.max(1, Math.round(diffDays(lastWeek, ws) / 7));
        tot += weekly(h) * diffDays(d, end) / 7;
        d = end;
      }
      return tot;
    }
    function variance(from, to) { const wks = Math.max(0, diffDays(from, to) / 7); return wks * sigma * sigma; }
    return { model, rate, trend, season, sigma, weekly, expected, variance, zeros, total };
  }

  /* backtest: ultime 'hold' settimane fuori, WAPE su quelle */
  /* origins: quante finestre successive di 'hold' settimane provare (più finestre = misura più stabile) */
  function backtest(y, weeks, catIdx, hold, origins) {
    hold = hold || 8; origins = origins || 1;
    let err = 0, act = 0, fc = 0, absErr = 0, noise = 0, done = 0; const wf = [], wa = [];
    for (let o = 0; o < origins; o++) {
      const cut = y.length - hold - o * hold;
      if (cut < 16) break;
      const fit = fitProduct(y.slice(0, cut), weeks.slice(0, cut), catIdx);
      let a8 = 0, f8 = 0;
      for (let h = 1; h <= hold; h++) { const a = y[cut + h - 1], f = fit.weekly(h); err += Math.abs(a - f); a8 += a; f8 += f; }
      act += a8; fc += f8; absErr += Math.abs(f8 - a8); noise += poissonMAD(f8); done++; wf.push(f8); wa.push(a8);
    }
    if (!done || act <= 0) return null;
    return { wape: err / act, cumErr: absErr / act, fc, act, absErr, noise, windows: done, wf, wa };
  }

  /* E|X - mu| per X ~ Poisson(mu): 2 e^-mu mu^(k+1) / k!, k = floor(mu) */
  function poissonMAD(mu) {
    if (!(mu > 0)) return 0;
    if (mu > 200) return Math.sqrt(2 * mu / Math.PI);
    const k = Math.floor(mu); let lf = 0; for (let i = 2; i <= k; i++) lf += Math.log(i);
    return 2 * Math.exp(-mu + (k + 1) * Math.log(mu) - lf);
  }

  const normalCdf = x => { // Abramowitz-Stegun
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  };

  /* ================= analisi completa del magazzino ================= */
  const DEFAULTS = {
    plan: 'pro',                 // base | plus | pro
    horizonDays: 180,            // finestra degli avvisi
    returnMinDays: 90,           // il fornitore accetta il reso se mancano almeno N giorni
    returnCredit: 1,             // quota del costo resa in nota di credito
    leadTimeDays: 2,             // consegna del grossista
    reviewDays: 7,               // ogni quanto si fa l'ordine
    serviceZ: 1.28,              // livello di servizio ~90%
    disposalCostPerUnit: 0.6,    // smaltimento con certificato
    commission: { base: 0.15, plus: 0.15, pro: 0.15 },
    staleDays: 90,
    suppliers: {}                // { nome: { returnMinDays, returns:false } }
  };

  /* previsione e prova di ogni prodotto si rifanno solo se cambiano le sue vendite, la settimana o la stagionalità */
  const fitCache = new WeakMap();
  function fitCached(sales, y, weeks, cat, catKey, test) {
    const key = sales && weeks[weeks.length - 1] + '|' + test + '|' + catKey + '|' + y.join();
    const hit = sales && fitCache.get(sales);
    if (hit && hit.key === key) return hit;
    const v = { key, fit: fitProduct(y, weeks, cat), bt: test ? backtest(y, weeks, cat, 8, 4) : null };
    if (sales) fitCache.set(sales, v);
    return v;
  }

  function analyze(state, opts) {
    const cfg = Object.assign({}, DEFAULTS, state.settings || {}, opts || {});
    const today = cfg.today || todayISO();
    const endWeek = weekStart(today);
    const N = 104;
    const products = state.products || {};
    const lots = (state.lots || []).filter(l => l.qty > 0);
    const sales = state.sales || {};
    const lotsOf = {}; lots.forEach(l => { (lotsOf[l.code] = lotsOf[l.code] || []).push(l); });
    const codes = Array.from(new Set(Object.keys(products).concat(lots.map(l => l.code))));
    const series = {};
    codes.forEach(c => { series[c] = weeklySeries(sales[c], endWeek, N); });
    // indici per categoria, solo con almeno un anno di storico
    const byCat = {};
    codes.forEach(c => { const p = products[c]; if (!p) return; if (historyWeeks(sales[c], endWeek) >= 52) (byCat[p.cat] = byCat[p.cat] || []).push(series[c]); });
    const catIdx = {};
    Object.keys(byCat).forEach(k => { catIdx[k] = byCat[k].length >= 1 ? seasonalIndices(byCat[k]) : null; });

    const catKey = {}; Object.keys(catIdx).forEach(k => { catKey[k] = catIdx[k] ? catIdx[k].join() : ''; });

    const prodOut = {};
    codes.forEach(c => {
      const p = products[c] || { code: c, name: 'Prodotto ' + c, cat: 'Da classificare', price: 0, cost: 0 };
      const hw = historyWeeks(sales[c], endWeek);
      const n = Math.min(N, Math.max(hw, 8));
      const y = series[c].y.slice(-n), weeks = series[c].weeks.slice(-n);
      const { fit, bt } = fitCached(sales[c], y, weeks, catIdx[p.cat] || null, catKey[p.cat] || '', hw >= 30);
      const ls = lotsOf[c] || [];
      const stock = ls.reduce((s, l) => s + l.qty, 0);
      // vendibili: né scaduti né richiamati. Solo questi coprono la domanda
      const sellable = ls.filter(l => !l.recalled && (!l.exp || l.exp >= today)).reduce((s, l) => s + l.qty, 0);
      const last52 = series[c].y.slice(-52).reduce((a, b) => a + b, 0);
      const annual = hw >= 52 ? last52 : (hw > 0 ? last52 * 52 / Math.min(52, hw) : 0);
      const daily = fit.expected(today, addDays(today, 28)) / 28;
      const lastSale = (() => { const ks = Object.keys(sales[c] || {}).filter(k => sales[c][k] > 0 && k < endWeek).sort(); return ks.length ? ks[ks.length - 1] : null; })();
      const coverDays = daily > 0 ? sellable / daily : (sellable > 0 ? Infinity : 0);
      const rotation = stock > 0 ? annual / stock : null;
      let speed;
      if (stock > 0 && (!lastSale || diffDays(lastSale, today) > cfg.staleDays)) speed = 'ferma';
      else if (coverDays <= 30) speed = 'veloce';
      else if (coverDays <= 90) speed = 'media';
      else speed = 'lenta';
      const wape = bt ? bt.wape : null, cumErr = bt ? bt.cumErr : null; const backt = bt;
      prodOut[c] = { code: c, product: p, fit, stock, sellable, annual, daily, coverDays, rotation, speed, lastSale, historyWeeks: hw, wape, cumErr, bt: backt,
        next12: Array.from({ length: 12 }, (_, i) => fit.weekly(Math.round(diffDays(weeks[weeks.length - 1], addDays(endWeek, 7 * i)) / 7))),
        past: { y: series[c].y.slice(-52), weeks: series[c].weeks.slice(-52) } };
    });

    /* rischio per lotto: la domanda prevista consuma prima i lotti che scadono prima (FEFO) */
    const lotOut = [];
    codes.forEach(c => {
      const P = prodOut[c]; const ls = (lotsOf[c] || []).slice().sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
      let used = 0, cum = 0;
      ls.forEach(l => {
        const days = l.exp ? diffDays(today, l.exp) : null;
        const D = l.exp ? (days > 0 ? P.fit.expected(today, l.exp) : 0) : Infinity;
        const out = l.recalled || (days != null && days < 0); // richiamato o scaduto: non si vende e non toglie domanda agli altri lotti
        const sellable = out ? 0 : Math.max(0, Math.min(l.qty, D - used));
        if (!out) { used += sellable; cum += l.qty; }
        const unsold = days == null ? 0 : Math.max(0, l.qty - sellable);
        let prob = 0;
        if (days != null) {
          if (days <= 0 || out) prob = 1;
          else { const sd = Math.sqrt(Math.max(1e-9, D + P.fit.variance(today, l.exp))); prob = 1 - normalCdf((D - cum + 0.5) / sd); }
        }
        lotOut.push({ lot: l, code: c, product: P.product, days, expectedSold: Math.min(l.qty, sellable), unsold: Math.round(unsold * 10) / 10,
          unsoldUnits: Math.max(0, Math.ceil(unsold - 0.25)), prob: Math.max(0, Math.min(1, prob)), value: l.qty * (P.product.cost || 0), riskValue: Math.max(0, Math.ceil(unsold - 0.25)) * (P.product.cost || 0) });
      });
    });

    const alerts = [];
    lotOut.forEach(r => { const a = lotAlert(r, prodOut[r.code], cfg, today); if (a) alerts.push(a); });
    Object.values(prodOut).forEach(P => {
      if (P.sellable > 0 && P.speed === 'ferma') alerts.push({ id: 'F-' + P.code, kind: 'ferma', level: 'medio', code: P.code, product: P.product,
        title: P.product.name + ' è fermo', text: 'Nessuna vendita ' + (P.lastSale ? 'dal ' + fmtIT(P.lastSale) : 'registrata') + ': ' + P.sellable + ' pz a magazzino. Non riordinare e valuta un’esposizione migliore' + (lotsOf[P.code].some(l => marketable(P.product, l, today)) ? ' o il Marketplace' : '') + '.', value: P.sellable * (P.product.cost || 0), action: 'non_riordinare' });
    });
    const reorder = cfg.plan === 'pro' ? reorderSuggestions(prodOut, lotOut, cfg, today) : [];
    reorder.filter(r => r.urgent).forEach(r => alerts.push({ id: 'R-' + r.code, kind: 'riordino', level: 'medio', code: r.code, product: r.product,
      title: 'Riordina ' + r.product.name, text: 'Copertura ' + (isFinite(r.coverDays) ? Math.round(r.coverDays) + ' giorni' : '—') + ': ordina ' + r.qty + ' pz per le prossime ' + Math.round((cfg.leadTimeDays + cfg.reviewDays)) + ' giornate di vendita.', value: r.qty * (r.product.cost || 0), action: 'riordina', qty: r.qty }));
    const rank = { critico: 0, alto: 1, medio: 2, info: 3 };
    alerts.sort((a, b) => rank[a.level] - rank[b.level] || (b.value || 0) - (a.value || 0));

    /* numeri della panoramica */
    const totalValue = lotOut.reduce((s, r) => s + r.value, 0);
    const within = d => lotOut.filter(r => r.days != null && r.days >= 0 && r.days <= d).reduce((s, r) => s + r.value, 0);
    const expired = lotOut.filter(r => r.days != null && r.days < 0);
    const byMonth = {}; // valore che raggiunge la scadenza, mese per mese (prossimi 12)
    lotOut.forEach(r => { if (!r.lot.exp) return; const k = r.lot.exp.slice(0, 7); if (r.days < 0 || r.days > 366) return; byMonth[k] = (byMonth[k] || 0) + r.value; });
    const byCatValue = {}; lotOut.forEach(r => { byCatValue[r.product.cat] = (byCatValue[r.product.cat] || 0) + r.value; });
    /* Accuratezza misurata su dati già noti: si nascondono le ultime 8 settimane, si prevede e si confronta.
       Prodotto per prodotto (quello che usano gli avvisi), per fascia di rotazione e sul totale della farmacia.
       "Massimo possibile": quella che si avrebbe conoscendo la domanda vera; il resto è casualità dei singoli acquisti. */
    const accs = Object.values(prodOut).filter(p => p.bt && p.annual >= 12);
    const acc = list => { const a = list.reduce((s, p) => s + p.bt.act, 0); if (!a) return null;
      const e = list.reduce((s, p) => s + p.bt.absErr, 0), nz = list.reduce((s, p) => s + p.bt.noise, 0);
      return { accuracy: Math.max(0, 1 - e / a), ceiling: Math.max(0, 1 - nz / a), products: list.length, units: a }; };
    const accAll = acc(accs);
    const band = p => p.annual / 52 >= 3 ? 'alta' : p.annual / 52 >= 1 ? 'media' : 'bassa';
    const accByBand = {}; ['alta', 'media', 'bassa'].forEach(b => { const r = acc(accs.filter(p => band(p) === b)); if (r) accByBand[b] = r; });
    // categoria e totale: somma per finestra, così gli errori di finestre diverse non si compensano
    const totA = accs.reduce((s, p) => s + p.bt.act, 0);
    const groupAcc = keyOf => { const g = {}; accs.forEach(p => p.bt.wa.forEach((a, w) => { const k = keyOf(p) + '|' + w; g[k] = g[k] || { a: 0, f: 0 }; g[k].a += a; g[k].f += p.bt.wf[w]; }));
      const e = Object.values(g).reduce((s, c) => s + Math.abs(c.f - c.a), 0); return totA ? Math.max(0, 1 - e / totA) : null; };
    const accuracyDetail = accAll && { product: accAll, byBand: accByBand, category: groupAcc(p => p.product.cat), total: groupAcc(() => 'tutto'), windows: 4, weeks: 8 };
    const wapeAvg = accAll ? 1 - accAll.accuracy : null;
    const weeklyWape = accs.length ? accs.reduce((s, p) => s + Math.min(1.5, p.wape) * p.annual, 0) / accs.reduce((s, p) => s + p.annual, 0) : null;
    const summary = {
      today, totalValue, units: lotOut.reduce((s, r) => s + r.lot.qty, 0), lots: lotOut.length, products: Object.values(prodOut).filter(p => p.stock > 0).length,
      at30: within(30), at90: within(90), at180: within(180),
      expiredValue: expired.reduce((s, r) => s + r.value, 0), expiredUnits: expired.reduce((s, r) => s + r.lot.qty, 0),
      riskValue: lotOut.filter(r => r.days != null && r.days <= cfg.horizonDays).reduce((s, r) => s + r.riskValue, 0),
      recoverable: alerts.reduce((s, a) => s + (a.recover || 0), 0),
      byMonth, byCatValue, forecastAccuracy: wapeAvg == null ? null : Math.max(0, 1 - wapeAvg), accuracyDetail, weeklyWape, catSeason: catIdx
    };
    return { cfg, today, products: prodOut, lots: lotOut, alerts, reorder, summary };
  }

  /* ================= azione più conveniente per un lotto ================= */
  function discountFor(days) { return days > 120 ? 0.2 : days > 60 ? 0.3 : days > 30 ? 0.4 : 0.5; }
  /* aumento delle vendite al banco con lo sconto (ipotesi da tarare nel pilot): +250% per ogni 100% di sconto */
  const BANCO_LIFT = 2.5;

  function options(r, P, cfg, today) {
    const p = r.product, u = r.unsoldUnits, days = r.days, cost = p.cost || 0, price = p.price || 0;
    const sup = (p.supplier && cfg.suppliers && cfg.suppliers[p.supplier]) || {};
    const retMin = sup.returnMinDays != null ? sup.returnMinDays : cfg.returnMinDays;
    const canReturn = sup.returns !== false && days != null && days >= retMin;
    const comm = cfg.commission[cfg.plan] != null ? cfg.commission[cfg.plan] : 0.15;
    const out = [];
    if (u <= 0) return out;
    if (canReturn) out.push({ action: 'reso', label: 'Reso al fornitore', recover: u * cost * cfg.returnCredit, qty: u,
      until: addDays(r.lot.exp, -retMin), why: 'Il reso è ancora possibile fino al ' + fmtIT(addDays(r.lot.exp, -retMin)) + '.' });
    if (marketable(p, r.lot, today) && price > 0) {
      const d = discountFor(days); const pr = Math.max(0.5, round2(Math.floor(price * (1 - d) * 10) / 10 - 0.01));
      const pSell = Math.min(0.9, 0.3 + d * 0.8 + Math.min(days, 180) / 180 * 0.2);
      out.push({ action: 'marketplace', label: 'Metti sul Marketplace', recover: u * pSell * pr * (1 - comm), qty: u, price: pr, discount: d, pSell,
        why: 'Prezzo riservato ' + eur(pr) + ' (−' + Math.round(d * 100) + '%), ritiro al banco. Commissione ' + Math.round(comm * 100) + '%.' });
    }
    if (days > 0 && price > 0 && p.cat !== 'Farmaci con ricetta') {
      const d = Math.min(0.4, discountFor(days)); const base = P.fit.expected(today, r.lot.exp);
      const extra = Math.min(u, base * BANCO_LIFT * d);
      out.push({ action: 'sconto_banco', label: 'Sconto al banco', recover: extra * price * (1 - d), qty: u, discount: d, extraSold: extra,
        why: 'Con −' + Math.round(d * 100) + '% ne vendi circa ' + Math.round(extra * 10) / 10 + ' in più prima della data.' });
    }
    if (cfg.plan === 'pro' && DONATION_OK.has(p.cat) && days >= 1 && days <= 60) out.push({ action: 'donazione', label: 'Dona (Legge 166/2016)', recover: u * cfg.disposalCostPerUnit, qty: u,
      why: 'Eviti lo smaltimento; la cessione gratuita non conta come ricavo ai fini IVA e imposte (verifica col commercialista).' });
    return out.filter(o => o.recover >= 0.5).sort((a, b) => b.recover - a.recover);
  }

  function lotAlert(r, P, cfg, today) {
    const p = r.product, l = r.lot, name = p.name, val = r.value;
    const base = { id: 'A-' + l.id, code: r.code, product: p, lotId: l.id, lot: l.lot, exp: l.exp, qty: l.qty, days: r.days, expectedSold: r.expectedSold, unsold: r.unsoldUnits, prob: r.prob };
    if (l.recalled) return Object.assign(base, { kind: 'richiamo', level: 'critico', title: 'Lotto richiamato: ' + name, value: val, action: 'richiamo',
      text: 'Lotto ' + l.lot + ' richiamato: togli dalla vendita i ' + l.qty + ' pz e segui le istruzioni del fornitore.' });
    if (r.days == null) return Object.assign(base, { kind: 'dato', level: 'info', title: 'Scadenza mancante: ' + name, value: val, action: 'completa', text: 'Lotto ' + l.lot + ' senza scadenza nel gestionale: inseriscila per includerlo nei controlli.' });
    if (r.days < 0) {
      const fasciaA = p.cat === 'Farmaci con ricetta';
      return Object.assign(base, { kind: 'scaduto', level: 'critico', title: 'Scaduto: ' + name, value: val, action: fasciaA ? 'assinde' : 'smaltimento',
        text: l.qty + ' pz del lotto ' + l.lot + ' scaduti il ' + fmtIT(l.exp) + '. ' + (fasciaA ? 'Separali per il ritiro Assinde.' : 'Togli dallo scaffale e smaltisci con certificato.') });
    }
    if (r.days > cfg.horizonDays) return null;
    if (r.unsoldUnits <= 0 && r.prob < 0.35) return null; // si vende da solo in tempo
    const u = Math.max(r.unsoldUnits, r.prob >= 0.35 ? 1 : 0);
    const opts = options(Object.assign({}, r, { unsoldUnits: u }), P, cfg, today);
    const best = opts[0];
    // se in media si vende tutto ma il margine è stretto, l'avviso scende di un livello
    const level = r.unsoldUnits === 0 ? (r.days <= 30 ? 'alto' : 'medio') : r.days <= 30 ? 'critico' : r.days <= 90 ? 'alto' : 'medio';
    const sold = Math.round(r.expectedSold * 10) / 10;
    let text = l.qty + (l.qty === 1 ? ' pz scade il ' : ' pz scadono il ') + fmtIT(l.exp) + ' (' + r.days + ' gg). In base a vendite, stagione e rotazione ne vendi circa ' + fmtN(sold) + ' entro la data';
    if (!best) {
      text += ': restano ' + u + ' pz a rischio.';
      return Object.assign(base, { kind: 'scadenza', level, title: name, value: u * (p.cost || 0), riskValue: u * (p.cost || 0), action: 'monitora', options: [], text });
    }
    const act = cfg.plan === 'base' ? null : best;
    if (act) {
      text += '. ';
      if (act.action === 'reso') text += 'Rendi ' + u + ' pz al fornitore entro il ' + fmtIT(act.until) + '.';
      else if (act.action === 'marketplace') text += 'Metti ' + u + ' pz sul Marketplace a ' + eur(act.price) + ' (−' + Math.round(act.discount * 100) + '%).';
      else if (act.action === 'sconto_banco') text += 'Sconto al banco del ' + Math.round(act.discount * 100) + '% sui ' + u + ' pz in eccesso.';
      else if (act.action === 'donazione') text += 'Dona ' + u + ' pz a un ente (Legge 166/2016).';
    } else text += ': restano ' + u + ' pz a rischio. Il piano Plus indica l’azione più conveniente.';
    return Object.assign(base, { kind: 'scadenza', level, title: name, value: u * (p.cost || 0), riskValue: u * (p.cost || 0), action: act ? act.action : 'monitora', best: act, options: cfg.plan === 'base' ? [] : opts,
      recover: act ? act.recover : 0, text, unsold: u });
  }

  /* ================= riordino (piano Pro) ================= */
  function reorderSuggestions(prodOut, lotOut, cfg, today) {
    const out = [];
    Object.values(prodOut).forEach(P => {
      if (P.speed === 'ferma' || P.annual < 4 || P.product.cat === 'Farmaci con ricetta') return;
      const hor = cfg.leadTimeDays + cfg.reviewDays;
      const to = addDays(today, Math.ceil(hor));
      const mu = P.fit.expected(today, to);
      const sd = Math.sqrt(mu + P.fit.variance(today, to));
      // pezzi che saranno ancora vendibili (non scaduti) alla fine del periodo
      const usable = lotOut.filter(r => r.code === P.code && !r.lot.recalled && (r.days == null || r.days > hor)).reduce((s, r) => s + r.lot.qty, 0);
      const target = mu + cfg.serviceZ * sd;
      let qty = Math.ceil(target - usable);
      if (qty <= 0) return;
      // non comprare più di quanto si vende in 6 mesi: evita di creare nuove scadenze
      const cap = Math.ceil(P.fit.expected(today, addDays(today, 180)));
      qty = Math.min(qty, Math.max(1, cap));
      out.push({ code: P.code, product: P.product, qty, coverDays: P.coverDays, expected: mu, urgent: P.coverDays < cfg.leadTimeDays + 3, value: qty * (P.product.cost || 0) });
    });
    return out.sort((a, b) => a.coverDays - b.coverDays);
  }

  /* ================= ponte con il Marketplace ================= */
  /* Offerta nel formato letto da marketplace.html (chiave clessi-sw-offers) */
  function toMarketOffer(item, shopId) {
    const p = item.product, l = item.lot;
    const [y, m] = l.exp.split('-');
    return { id: 'sw-' + l.id, p: 'sw-' + item.code, s: shopId || 's1', data: m + '/' + y, exp: l.exp, full: p.price, price: item.price, qty: item.qty, lot: l.lot,
      extra: 1, sw: 1, rev: item.rev || 1, paused: !!item.paused,
      prod: { n: p.name, c: MARKET_CAT[p.cat] || 'integratori', info: [['Codice', p.ean || p.minsan || item.code], ['Dalla farmacia', 'Prodotto pubblicato dal Software Clessi, collegato al magazzino del negozio.']] } };
  }
  const MARKET_CAT = { Integratori: 'integratori', Dermocosmesi: 'cosmesi', Infanzia: 'infanzia', Igiene: 'igiene', 'Dispositivi medici': 'dispositivi', Erboristeria: 'erboristeria', 'Alimenti speciali': 'alimenti', Sport: 'integratori' };

  /* applica gli ordini del Marketplace al magazzino: i ritirati scalano lotto e diventano vendite */
  function applyMarketOrders(state, bizOrders, today) {
    state.mkDone = state.mkDone || {};
    const changes = [];
    (bizOrders || []).forEach(o => {
      if (o.state !== 'ritirato' || state.mkDone[o.id]) return;
      (o.items || []).forEach(it => {
        if (!String(it.o).startsWith('sw-')) return;
        const lotId = String(it.o).slice(3);
        const l = (state.lots || []).find(x => x.id === lotId);
        if (!l) return;
        const q = Math.min(l.qty, it.q);
        l.qty -= q;
        const w = weekStart(today || todayISO());
        state.sales = state.sales || {};
        (state.sales[l.code] = state.sales[l.code] || {})[w] = (state.sales[l.code][w] || 0) + q;
        const off = (state.offers || {})[lotId]; if (off) off.sold = (off.sold || 0) + q;
        changes.push({ order: o.id, lotId, qty: q, total: o.items.length === 1 && o.total != null ? o.total : null });
      });
      state.mkDone[o.id] = today || todayISO();
    });
    return changes;
  }

  /* ================= dati di esempio ================= */
  /* generatore pseudo-casuale con seme: gli esempi sono sempre uguali */
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function poisson(lam, r) { if (lam <= 0) return 0; if (lam > 30) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(r))); let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r()); }
  /* stagionalità tipiche (gen..dic) */
  const SEAS = {
    estate: [0.3, 0.3, 0.5, 0.9, 1.4, 2.2, 2.6, 2.2, 0.9, 0.4, 0.2, 0.2],
    inverno: [1.8, 1.7, 1.2, 0.8, 0.5, 0.4, 0.4, 0.4, 0.7, 1.2, 1.6, 1.9],
    primavera: [0.6, 0.8, 1.6, 2.2, 1.8, 1.0, 0.6, 0.5, 0.8, 0.9, 0.7, 0.6],
    piatta: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    caldo: [0.7, 0.7, 0.8, 1, 1.2, 1.4, 1.5, 1.3, 1.0, 0.9, 0.8, 0.8]
  };
  function sampleData(today, opts) {
    opts = opts || {};
    today = today || todayISO();
    const r = rng(20261208);
    const P = [
      // nome, categoria, prezzo, costo, vendite/settimana, stagionalità, fornitore, ean
      ['Crema solare SPF 50+ Velia 200 ml', 'Dermocosmesi', 24.9, 14.2, 3.2, 'estate', 'Unifarm', '8033001000011'],
      ['Spray solare bambini SPF 50 Velia', 'Infanzia', 19.9, 11.5, 1.6, 'estate', 'Unifarm', '8033001000028'],
      ['Doposole lenitivo Velia 150 ml', 'Dermocosmesi', 14.5, 8.1, 1.2, 'estate', 'Unifarm', '8033001000035'],
      ['Magnesio + B6 Velia 60 compresse', 'Integratori', 18.9, 10.4, 4.5, 'caldo', 'Alliance Healthcare', '8033001000042'],
      ['Sali minerali Potassio e Magnesio 20 bustine', 'Integratori', 15.9, 8.9, 3.8, 'estate', 'Alliance Healthcare', '8033001000059'],
      ['Vitamina C 1000 Velia 30 compresse', 'Integratori', 12.9, 6.9, 3.5, 'inverno', 'Comifar', '8033001000066'],
      ['Propoli spray gola 30 ml', 'Erboristeria', 11.9, 6.3, 2.8, 'inverno', 'Comifar', '8033001000073'],
      ['Echinacea estratto fluido 50 ml', 'Erboristeria', 13.5, 7.2, 1.4, 'inverno', 'Comifar', '8033001000080'],
      ['Fermenti lattici Velia 10 flaconcini', 'Integratori', 16.9, 9.3, 3.1, 'piatta', 'Alliance Healthcare', '8033001000097'],
      ['Omega 3 Velia 60 perle', 'Integratori', 22.9, 12.6, 1.7, 'piatta', 'Comifar', '8033001000103'],
      ['Antistaminico naturale Ribes nigrum 50 ml', 'Erboristeria', 14.9, 8.0, 1.5, 'primavera', 'Comifar', '8033001000110'],
      ['Collirio lubrificante monodose 20 fl', 'Dispositivi medici', 9.9, 5.4, 2.2, 'primavera', 'Alliance Healthcare', '8033001000127'],
      ['Crema viso idratante Velia 50 ml', 'Dermocosmesi', 24.0, 13.1, 1.3, 'piatta', 'Unifarm', '8033001000134'],
      ['Siero viso vitamina C 30 ml', 'Dermocosmesi', 32.0, 17.8, 0.5, 'piatta', 'Unifarm', '8033001000141'],
      ['Latte di crescita Velia 2 800 g', 'Infanzia', 21.9, 15.9, 1.8, 'piatta', 'Comifar', '8033001000158'],
      ['Omogeneizzato frutta mista 4x100 g', 'Infanzia', 4.9, 3.1, 4.0, 'piatta', 'Comifar', '8033001000165'],
      ['Pasta lenitiva cambio pannolino 100 ml', 'Infanzia', 9.5, 5.2, 1.9, 'piatta', 'Comifar', '8033001000172'],
      ['Proteine whey cacao 900 g', 'Sport', 42.9, 27.5, 0.9, 'primavera', 'Alliance Healthcare', '8033001000189'],
      ['Barrette proteiche 12 pz', 'Sport', 24.0, 14.4, 0.6, 'piatta', 'Alliance Healthcare', '8033001000196'],
      ['Collutorio clorexidina 0,2% 200 ml', 'Igiene', 8.9, 4.6, 2.4, 'piatta', 'Comifar', '8033001000202'],
      ['Detergente intimo lenitivo 250 ml', 'Igiene', 7.9, 3.9, 2.1, 'piatta', 'Comifar', '8033001000219'],
      ['Test di gravidanza digitale', 'Dispositivi medici', 14.9, 8.4, 0.8, 'piatta', 'Alliance Healthcare', '8033001000226'],
      ['Tisana drenante 20 filtri', 'Erboristeria', 6.9, 3.4, 0.9, 'primavera', 'Comifar', '8033001000233'],
      ['Estratto di camomilla Velia 30 ml', 'Erboristeria', 12.5, 6.6, 0.35, 'piatta', 'Comifar', '8033001000240'],
      ['Gallette senza glutine 150 g', 'Alimenti speciali', 3.9, 2.3, 1.2, 'piatta', 'Comifar', '8033001000257'],
      ['Paracetamolo 500 mg 20 compresse', 'Farmaci da banco', 5.5, 3.2, 6.0, 'inverno', 'Alliance Healthcare', ''],
      ['Ibuprofene 200 mg 12 compresse', 'Farmaci da banco', 7.9, 4.4, 4.2, 'inverno', 'Alliance Healthcare', ''],
      ['Antinfluenzale granulato 10 bustine', 'Farmaci da banco', 10.9, 6.3, 2.5, 'inverno', 'Comifar', ''],
      ['Amoxicillina 1 g 12 compresse', 'Farmaci con ricetta', 9.8, 6.9, 2.0, 'inverno', 'Comifar', ''],
      ['Antipertensivo 10 mg 28 compresse', 'Farmaci con ricetta', 7.2, 5.1, 3.0, 'piatta', 'Comifar', ''],
      ['Shampoo antiforfora 200 ml', 'Dermocosmesi', 13.9, 7.5, 0.0, 'piatta', 'Unifarm', '8033001000264']
    ];
    const products = {}, lots = [], sales = {};
    const end = weekStart(today);
    P.forEach((x, i) => {
      const [name, cat, price, cost, rate, seas, supplier, ean0] = x;
      const minsan = (cat.startsWith('Farmaci') ? '0' : '9') + String(30000000 + i * 1371).slice(0, 8);
      const code = ean0 || minsan;
      products[code] = { code, ean: ean0, minsan, name, cat, price, cost, supplier, fascia: cat === 'Farmaci con ricetta' ? 'A' : cat === 'Farmaci da banco' ? 'C' : null };
      const s = SEAS[seas]; const growth = 1 + (r() - 0.5) * 0.3;
      sales[code] = {};
      for (let w = 104; w >= 1; w--) {
        const ws = addDays(end, -7 * w); const m = weekMonth(ws);
        const t = (104 - w) / 104;
        const lam = rate * s[m] * (1 + (growth - 1) * t);
        const q = poisson(lam, r);
        if (q > 0) sales[code][ws] = q;
      }
      // lotti: uno più vecchio e uno più nuovo, con qualche caso critico costruito apposta
      const nl = rate >= 2 ? 2 : 1;
      for (let k = 0; k < nl; k++) {
        const daysOut = k === 0 ? Math.round(15 + r() * 200) : Math.round(220 + r() * 420);
        const qty = Math.max(1, Math.round(rate * (2 + r() * 6) * (seas === 'estate' && k === 0 ? 2.5 : 1)));
        const exp = addDays(today, daysOut);
        const lot = (name.replace(/[^A-Z]/g, '').slice(0, 2) || 'LT') + String(2400 + Math.floor(r() * 600)) + String.fromCharCode(65 + Math.floor(r() * 26));
        lots.push({ id: 'L' + hash(code + '|' + lot + '|' + exp), code, lot, exp, qty, recalled: false });
      }
    });
    // casi esemplari
    const pick = n => Object.values(products).find(p => p.name.startsWith(n)).code;
    const addLot = (n, lot, d, q, extra) => { const code = pick(n), exp = addDays(today, d); lots.push(Object.assign({ id: 'L' + hash(code + '|' + lot + '|' + exp), code, lot, exp, qty: q, recalled: false }, extra || {})); };
    addLot('Crema solare SPF', 'L24C19', 8, 4);             // estivo che scade in inverno: non si vende
    addLot('Spray solare bambini', 'SB2311', 70, 6);
    addLot('Fermenti lattici', 'L24C02', -6, 3);           // già scaduto
    addLot('Siero viso', 'SV0412', 45, 5);
    addLot('Proteine whey', 'WH2411', 95, 4);
    addLot('Estratto di camomilla', 'CM0930', 120, 6);
    addLot('Collirio lubrificante', 'CL2207', 160, 3, { recalled: true });
    addLot('Amoxicillina', 'AM5521', -12, 2);
    addLot('Latte di crescita', 'L24E11', 75, 3);
    addLot('Shampoo antiforfora', 'SH1188', 210, 4);
    if (opts.large) addCatalog(products, lots, sales, today, end, r);
    return { v: 1, sample: true, shop: { name: 'Farmacia Verde Prati', city: 'Roma', id: 's1', email: '' }, products, lots, sales, offers: {}, mkDone: {},
      source: { kind: 'esempio', at: today, label: 'Dati di esempio' }, settings: {} };
  }

  /* Catalogo più ampio per le presentazioni: prodotti di marchi inventati, quasi tutti senza problemi,
     come in una farmacia vera dove solo una parte dei lotti è a rischio. */
  const CATALOG = {
    Integratori: ['estate|Sali minerali effervescenti 14 bustine|9.9', 'piatta|Multivitaminico adulti 30 cpr|14.5', 'inverno|Vitamina D3 gocce 10 ml|11.9', 'piatta|Ferro e acido folico 30 cpr|13.9', 'piatta|Melatonina 1 mg 60 cpr|9.5', 'piatta|Fermenti lattici bambini 8 fl|12.9', 'inverno|Zinco e vitamina C 20 cpr|10.9', 'caldo|Integratore capelli e unghie 60 cps|24.9', 'primavera|Drenante gambe 30 cpr|17.5', 'piatta|Coenzima Q10 30 cps|22.9', 'piatta|Lattoferrina 30 cps|19.9', 'piatta|Integratore memoria 30 cpr|21.5', 'inverno|Pappa reale 10 fl|15.9', 'piatta|Omega 3 bambini 30 perle|16.5', 'piatta|Integratore vie urinarie 14 bust|18.9', 'piatta|Magnesio supremo 150 g|16.9', 'inverno|Sciroppo tosse naturale 150 ml|10.9', 'piatta|Collagene 30 bustine|29.9'],
    Dermocosmesi: ['estate|Crema solare viso SPF 50 50 ml|19.9', 'estate|Latte solare SPF 30 200 ml|17.9', 'estate|Spray solare SPF 50 150 ml|21.5', 'estate|Autoabbronzante 100 ml|16.5', 'piatta|Detergente viso delicato 200 ml|12.5', 'piatta|Acqua micellare 400 ml|11.9', 'piatta|Contorno occhi 15 ml|24.9', 'inverno|Crema mani riparatrice 50 ml|7.9', 'inverno|Stick labbra protettivo|5.5', 'piatta|Siero acido ialuronico 30 ml|27.9', 'piatta|Crema notte rigenerante 50 ml|29.5', 'piatta|Shampoo delicato 250 ml|9.9', 'primavera|Crema anticellulite 200 ml|23.9', 'piatta|Deodorante 48h 50 ml|7.5'],
    Infanzia: ['piatta|Latte di crescita 3 800 g|19.9', 'piatta|Biscotti prima infanzia 360 g|4.9', 'piatta|Crema pannolino 100 ml|8.9', 'piatta|Bagnetto neonato 500 ml|9.5', 'estate|Crema solare bambini SPF 50+ 100 ml|18.9', 'piatta|Salviette detergenti 72 pz|3.9', 'piatta|Omogeneizzato carne 2x80 g|3.5', 'inverno|Soluzione fisiologica 20 fl|6.9', 'piatta|Pastina prima infanzia 320 g|2.9'],
    Igiene: ['piatta|Dentifricio gengive 75 ml|6.5', 'piatta|Spazzolino morbido|3.9', 'piatta|Filo interdentale 50 m|4.5', 'piatta|Bagnoschiuma pH 5.5 500 ml|7.9', 'caldo|Gel igienizzante mani 80 ml|3.5', 'piatta|Assorbenti notte 10 pz|4.9', 'piatta|Detergente intimo 200 ml|6.9'],
    'Dispositivi medici': ['inverno|Spray nasale acqua di mare 100 ml|9.9', 'piatta|Cerotti assortiti 40 pz|4.9', 'primavera|Gocce oculari antiallergiche 10 ml|11.5', 'piatta|Garze sterili 10x10 25 pz|3.9', 'inverno|Termometro digitale|9.9', 'piatta|Test glicemia 25 strisce|19.9', 'piatta|Calza riposante 70 den|24.9', 'piatta|Lavanda vaginale 4 fl|8.9'],
    Erboristeria: ['primavera|Tisana depurativa 20 filtri|5.9', 'inverno|Tisana calmante 20 filtri|5.5', 'piatta|Valeriana 30 cpr|9.9', 'inverno|Miele di manuka 250 g|29.9', 'piatta|Olio essenziale lavanda 10 ml|8.5', 'primavera|Carciofo e tarassaco 60 cpr|12.9', 'inverno|Caramelle balsamiche 60 g|3.9'],
    'Alimenti speciali': ['piatta|Pasta senza glutine 400 g|3.5', 'piatta|Pane senza glutine 300 g|4.2', 'piatta|Biscotti senza glutine 250 g|4.5', 'piatta|Cracker senza glutine 200 g|3.9'],
    Sport: ['estate|Integratore idrosalino 500 g|19.9', 'piatta|Creatina 300 g|22.9', 'primavera|Barretta energetica 40 g|2.5', 'piatta|Aminoacidi ramificati 90 cpr|24.5'],
    'Farmaci da banco': ['inverno|Antinfiammatorio 400 mg 12 cpr|8.9', 'inverno|Decongestionante nasale 15 ml|7.5', 'piatta|Antiacido 20 cpr|6.9', 'piatta|Antidiarroico 12 cps|7.9', 'primavera|Antistaminico 10 cpr|9.5', 'piatta|Lassativo 20 cpr|8.5', 'estate|Gel punture insetti 20 ml|8.9', 'inverno|Pastiglie gola 24 pz|6.5'],
    'Farmaci con ricetta': ['piatta|Statina 20 mg 30 cpr|6.8', 'piatta|Inibitore di pompa 20 mg 28 cpr|5.9', 'piatta|Metformina 500 mg 50 cpr|3.9', 'inverno|Antibiotico 875 mg 12 cpr|8.9', 'piatta|Levotiroxina 50 mcg 50 cpr|3.2', 'piatta|Beta bloccante 25 mg 28 cpr|4.5']
  };
  const SUPPLIERS = ['Alliance Healthcare', 'Comifar', 'Unifarm', 'So.Farma.Morra'];
  function addCatalog(products, lots, sales, today, end, r) {
    let i = 0;
    Object.keys(CATALOG).forEach(cat => CATALOG[cat].forEach(line => {
      const [seas, name, price] = line.split('|'); i++;
      const drug = cat.startsWith('Farmaci');
      const code = drug ? '0' + String(20000000 + i * 7919).slice(0, 8) : '80330020' + String(10000 + i * 37).slice(-5);
      const p = +price, cost = round2(p * (drug ? 0.7 : 0.58 + r() * 0.1));
      products[code] = { code, ean: drug ? '' : code, minsan: drug ? code : '9' + String(40000000 + i * 613).slice(0, 8), name: name + (drug ? '' : ' Velia'), cat, price: p, cost, supplier: SUPPLIERS[i % 4], fascia: cat === 'Farmaci con ricetta' ? 'A' : cat === 'Farmaci da banco' ? 'C' : null };
      // vendite: i prodotti economici girano di più
      const rate = Math.max(0.25, (drug ? 5 : 3.2) * Math.pow(10 / p, 0.6) * (0.4 + r() * 1.2));
      const s = SEAS[seas]; sales[code] = {};
      for (let w = 104; w >= 1; w--) { const ws = addDays(end, -7 * w); const q = poisson(rate * s[weekMonth(ws)], r); if (q > 0) sales[code][ws] = q; }
      // lotti: quasi sempre dimensionati sulle vendite, con scadenze lontane
      const nl = rate > 2 ? 2 : 1;
      for (let k = 0; k < nl; k++) {
        const d = Math.round(k === 0 ? 120 + r() * 360 : 300 + r() * 500);
        const qty = Math.max(2, Math.round(rate * (3 + r() * 8)));
        const lot = name.replace(/[^A-Z]/g, '').slice(0, 2).padEnd(2, 'X') + String(2400 + Math.floor(r() * 600)) + String.fromCharCode(65 + Math.floor(r() * 26));
        const exp = addDays(today, d);
        lots.push({ id: 'L' + hash(code + '|' + lot + '|' + exp), code, lot, exp, qty, recalled: false });
      }
    }));
  }

  /* ================= utilità ================= */
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).toUpperCase(); }
  const round2 = v => Math.round(v * 100) / 100;
  const fmtN = v => String(Math.round(v * 10) / 10).replace('.', ',');
  const eur = v => (Math.round((v || 0) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' €';

  /* testo del riepilogo avvisi (per email o messaggio) */
  function digest(result, shopName, max) {
    const a = result.alerts.filter(x => x.level === 'critico' || x.level === 'alto').slice(0, max || 15);
    const s = result.summary;
    const lines = ['Clessi · ' + (shopName || 'Il tuo negozio') + ' · ' + fmtIT(result.today), '',
      'Valore a rischio entro 30 giorni: ' + eur(s.at30) + ' · entro 90: ' + eur(s.at90) + ' · scaduto: ' + eur(s.expiredValue), '',
      a.length ? 'Da fare oggi:' : 'Oggi nessun lotto urgente.'];
    a.forEach((x, i) => lines.push((i + 1) + '. ' + x.title + (x.lot ? ' · lotto ' + x.lot : '') + '\n   ' + x.text));
    return lines.join('\n');
  }

  return {
    // date
    iso, toD, addDays, diffDays, weekStart, weekMonth, todayISO, fmtIT, lastDay,
    // lettura
    parseNumber, parseDate, parseCSV, detectMapping, detectKind, findHeaderRow, FIELDS, PRESETS,
    importInventory, importSales, unifyCodes, mergeSales, cleanEan, cleanMinsan, marketable, MARKET_MIN_DAYS, MARKET_MAX_DAYS, importFromLettore, fetchFromApi, normCategory, CATEGORIES, MARKET_OK, isDrug,
    // previsione e analisi
    weeklySeries, seasonalIndices, holtDamped, crostonSBA, fitProduct, backtest, analyze, options, reorderSuggestions, DEFAULTS, discountFor,
    // marketplace
    toMarketOffer, applyMarketOrders, MARKET_CAT,
    // altro
    sampleData, digest, eur, fmtN, hash, round2, rng, poisson, SEAS
  };
});

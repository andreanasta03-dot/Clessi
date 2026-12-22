/* Casi reali che non devono più rompersi: farmaci, codici, lotti non vendibili, magazzini grandi. */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../clessi-core.js');
const T = '2026-12-22', END = C.weekStart(T);
const daily = (perWeek, weeks = 60) => { const s = {}; for (let w = 1; w <= weeks; w++) s[C.addDays(END, -7 * w)] = perWeek; return s; };
const X = { code: 'X', name: 'X', cat: 'Integratori', price: 10, cost: 6 };
const lot = (id, d, qty, extra) => Object.assign({ id, code: 'X', lot: id, exp: d == null ? null : C.addDays(T, d), qty }, extra);
const run = (lots, sales = daily(7), settings = {}) => C.analyze({ products: { X }, lots, sales: { X: sales }, settings }, { today: T });

test('un farmaco non viene mai scambiato per un prodotto da Marketplace', () => {
  for (const [cat, fascia, code] of [['Dermatologia', 'C', ''], ['Dermatologia', null, '033656012'], ['', '', '033656012'], ['Integratori', 'A', ''], ['Varie', 'C', ''], ['Dermatologia', 'C-bis', ''], ['Vitamine', 'SOP', ''], ['', 'Cnn', ''], ['Dermocosmesi', 'H', '']])
    assert.ok(C.isDrug(C.normCategory(cat, fascia, code)), [cat, fascia, code] + ' → ' + C.normCategory(cat, fascia, code));
  assert.equal(C.normCategory('Dermatologia', null, '103456012'), 'Veterinaria');
});

test('categoria non riconosciuta: da classificare, fuori dal Marketplace', () => {
  for (const c of ['', 'Varie', 'Parafarmaco', 'Parafarmaci']) assert.equal(C.normCategory(c, '', ''), 'Da classificare');
  assert.ok(!C.MARKET_OK.has('Da classificare'));
  assert.equal(C.normCategory('Integratori', '', '912345678'), 'Integratori');
});

test('minsan: Excel toglie lo zero iniziale, qualche gestionale aggiunge la A', () => {
  assert.equal(C.cleanMinsan('33656012'), '033656012');
  assert.equal(C.cleanMinsan(33656012), '033656012');
  assert.equal(C.cleanMinsan('A033656012'), '033656012');
  assert.equal(C.cleanMinsan('96385074'), '96385074'); // EAN-8 valido
  const r = C.importInventory([[33656012, 'Dermatologia', 'L1', '31/03/2027', 2]], { minsan: 0, cat: 1, lot: 2, exp: 3, qty: 4 });
  assert.equal(r.lots[0].code, '033656012'); assert.ok(C.isDrug(r.products['033656012'].cat));
});

test('EAN rovinato da Excel (8,03E+12) o fittizio: vale il minsan, altrimenti la riga è segnalata', () => {
  const map = { ean: 0, minsan: 1, lot: 2, exp: 3, qty: 4 };
  const r = C.importInventory([['8,033E+12', '912345678', 'A', '31/03/2027', '1'], ['0', '912345679', 'B', '31/03/2027', '1'], ['8,033E+12', '', 'C', '31/03/2027', '1']], map);
  assert.deepEqual(r.lots.map(l => l.code), ['912345678', '912345679']);
  assert.equal(r.warnings.filter(w => /codice/.test(w)).length, 1);
});

test('i numeri di Excel restano numeri', () => {
  const r = C.importInventory([['8033001000011', 'L', '31/03/2027', 4, 5.5, 3.125]], { ean: 0, lot: 1, exp: 2, qty: 3, price: 4, cost: 5 });
  assert.equal(r.products['8033001000011'].cost, 3.125);
});

test('vendite per minsan e giacenze per EAN parlano dello stesso prodotto, in qualsiasi ordine', () => {
  const inv = C.importInventory([['8033001000011', '912345678', 'L', '31/03/2027', 4]], { ean: 0, minsan: 1, lot: 2, exp: 3, qty: 4 });
  const st = { products: { '912345678': { code: '912345678', name: 'P' } , ...inv.products }, lots: inv.lots, sales: { '912345678': { '2026-12-07': 3, '2026-12-14': 1 }, '8033001000011': { '2026-12-14': 2 } } };
  C.unifyCodes(st);
  assert.deepEqual(st.sales, { '8033001000011': { '2026-12-07': 3, '2026-12-14': 2 } });
  assert.deepEqual(Object.keys(st.products), ['8033001000011']);
  C.unifyCodes(st); assert.equal(st.sales['8033001000011']['2026-12-07'], 3);
});

test('connettore: vendite solo per minsan', async () => {
  const f = async u => ({ ok: true, json: async () => u.includes('giacenze') ? { items: [{ ean: '8033001000011', minsan: '912345678', lotto: 'A', scadenza: '2027-05-31', giacenza: 3 }] } : { items: [{ minsan: '912345678', data: '2026-12-01', quantita: 2 }] } });
  const r = await C.fetchFromApi({ url: 'https://a.it' }, f);
  const st = { products: r.inventory.products, lots: r.inventory.lots, sales: r.sales.sales }; C.unifyCodes(st);
  assert.equal(st.sales['8033001000011']['2026-11-30'], 2);
});

test('lotti richiamati e scaduti non si vendono: niente domanda, copertura e riordino', () => {
  const a = run([lot('RIC', 20, 200, { recalled: true }), lot('SCAD', -3, 200), lot('OK', 40, 10)]);
  const ok = a.lots.find(l => l.lot.id === 'OK');
  assert.equal(ok.unsoldUnits, 0); assert.ok(ok.prob < 0.05, 'prob ' + ok.prob);
  assert.ok(a.products.X.coverDays > 8 && a.products.X.coverDays < 12, 'copertura ' + a.products.X.coverDays);
  const b = run([lot('RIC', 200, 200, { recalled: true })]);
  assert.ok(b.reorder.some(r => r.code === 'X'), 'va riordinato: i pezzi richiamati non contano');
});

test('la giacenza senza scadenza conta per il riordino', () => {
  assert.equal(run([lot('N', null, 100)]).reorder.length, 0);
});

test('Marketplace solo da 30 giorni a 6 mesi, come nei termini e sul server', () => {
  const has = d => run([lot('a', d, 50)], {}, { plan: 'plus', suppliers: {} }).alerts.find(x => x.lotId === 'a').options.some(o => o.action === 'marketplace');
  assert.ok(!has(29)); assert.ok(has(30)); assert.ok(has(175));
  assert.ok(C.marketable(X, lot('a', 30, 1), T)); assert.ok(!C.marketable(X, lot('a', 183, 1), T)); assert.ok(!C.marketable(X, lot('a', 60, 1, { recalled: true }), T));
  assert.ok(!C.marketable({ ...X, cat: 'Farmaci da banco' }, lot('a', 60, 1), T));
});

test('resi dei clienti: una settimana negativa non manda in tilt la previsione', () => {
  const s = daily(3); s[C.addDays(END, -7)] = -5;
  const p = run([lot('a', 100, 5)], s).products.X;
  assert.ok(p.fit.rate > 0 && isFinite(p.daily)); assert.ok(p.past.y.every(v => v >= 0));
});

test('settimane di confine: un file che parte a metà settimana non cancella pezzi già noti', () => {
  const st = { X: { '2026-11-30': 9, '2026-12-07': 9 } };
  C.mergeSales(st, { sales: { X: { '2026-11-30': 2, '2026-12-07': 5 } }, from: '2026-12-03', to: '2026-12-13' });
  assert.deepEqual(st.X, { '2026-11-30': 9, '2026-12-07': 5 });
});

test('magazzino da 6.000 prodotti: analisi in pochi secondi, ricalcolo quasi immediato', () => {
  const products = {}, lots = [], sales = {}, r = C.rng(3);
  for (let i = 0; i < 6000; i++) { const c = String(8030000000000 + i); products[c] = { code: c, name: 'P' + i, cat: 'Integratori', price: 10, cost: 6 }; lots.push({ id: 'L' + i, code: c, lot: 'A', exp: C.addDays(T, 30 + i % 400), qty: 5 });
    sales[c] = {}; const k = 0.2 + r() * 3; for (let w = 1; w <= 104; w++) { const q = C.poisson(k, r); if (q) sales[c][C.addDays(END, -7 * w)] = q; } }
  const st = { products, lots, sales, settings: {} };
  const cpu = f => { const a = process.cpuUsage(); f(); const b = process.cpuUsage(a); return Math.round((b.user + b.system) / 1000); }; // tempo di calcolo: non dipende da cos'altro fa il computer
  const first = cpu(() => C.analyze(st, { today: T }));
  const again = cpu(() => C.analyze(st, { today: T }));
  console.log('6.000 prodotti: prima analisi ' + first + ' ms, successive ' + again + ' ms');
  assert.ok(first < 8000, 'prima ' + first); assert.ok(again < 1500, 'dopo ' + again);
});

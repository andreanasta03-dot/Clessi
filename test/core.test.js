const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../clessi-core.js');

test('date dai file italiani', () => {
  assert.equal(C.parseDate('03/2027'), '2027-03-31');
  assert.equal(C.parseDate('02/27'), '2027-02-28');
  assert.equal(C.parseDate('16/12/2026'), '2026-12-16');
  assert.equal(C.parseDate('2026-12-16'), '2026-12-16');
  assert.equal(C.parseDate('20271130'), '2027-11-30');
  assert.equal(C.parseDate(46372), '2026-12-16'); // seriale Excel
  assert.equal(C.parseDate('31/02/2027'), null);
  assert.equal(C.parseDate('ciao'), null);
});

test('numeri italiani', () => {
  assert.equal(C.parseNumber('1.234,56 €'), 1234.56);
  assert.equal(C.parseNumber('12,90'), 12.9);
  assert.equal(C.parseNumber('1.234'), 1234);
  assert.equal(C.parseNumber('3'), 3);
  assert.equal(C.parseNumber(''), null);
});

test('CSV con punto e virgola, virgolette e intestazione in seconda riga', () => {
  const rows = C.parseCSV('Esportazione giacenze del 08/12/2026\nCod. Minsan;Descrizione;Lotto;Data scadenza;Giacenza;Prezzo vendita;Costo medio;Reparto\n900123456;"Crema ""viso"" 50 ml";L1;03/2027;4;24,00;13,10;Cosmetici\n900123456;"Crema ""viso"" 50 ml";L2;12/2027;2;24,00;13,10;Cosmetici\n');
  const h = C.findHeaderRow(rows);
  assert.equal(h, 1);
  const map = C.detectMapping(rows[h]);
  assert.equal(map.minsan, 0); assert.equal(map.name, 1); assert.equal(map.lot, 2); assert.equal(map.exp, 3); assert.equal(map.qty, 4); assert.equal(map.price, 5); assert.equal(map.cost, 6); assert.equal(map.cat, 7);
  assert.equal(C.detectKind(map), 'magazzino');
  const inv = C.importInventory(rows.slice(h + 1), map);
  assert.equal(inv.lots.length, 2);
  const p = inv.products['900123456'];
  assert.equal(p.name, 'Crema "viso" 50 ml'); assert.equal(p.cat, 'Dermocosmesi'); assert.equal(p.price, 24);
  assert.equal(inv.lots[0].exp, '2027-03-31');
});

test('file delle vendite: aggregato per settimana', () => {
  const rows = C.parseCSV('Data vendita,EAN,Quantità venduta\n07/12/2026,800,2\n08/12/2026,800,1\n01/12/2026,800,5\n');
  const map = C.detectMapping(rows[0]);
  assert.equal(C.detectKind(map), 'vendite');
  const s = C.importSales(rows.slice(1), map);
  assert.deepEqual(s.sales['800'], { '2026-12-07': 3, '2026-11-30': 5 });
});

test('categorie: niente farmaci sul marketplace', () => {
  assert.equal(C.normCategory('Etico', 'A'), 'Farmaci con ricetta');
  assert.equal(C.normCategory('SOP'), 'Farmaci da banco');
  assert.equal(C.normCategory('Integratori alimentari'), 'Integratori');
  assert.ok(!C.MARKET_OK.has('Farmaci da banco'));
});

test('stagionalità: la previsione segue l’estate', () => {
  const r = C.rng(1), end = C.weekStart('2026-12-07'), y = [], weeks = [];
  for (let w = 104; w >= 1; w--) { const ws = C.addDays(end, -7 * w); weeks.push(ws); y.push(C.poisson(5 * C.SEAS.estate[C.weekMonth(ws)], r)); }
  const fit = C.fitProduct(y, weeks, null);
  const winter = fit.expected('2027-01-04', '2027-02-01'), summer = fit.expected('2027-07-05', '2027-08-02');
  assert.ok(summer > winter * 4, `estate ${summer} inverno ${winter}`);
  // il dato vero di luglio è ~ 5*2.6*4 = 52 pezzi in 4 settimane
  assert.ok(summer > 35 && summer < 75, 'luglio ' + summer);
});

test('backtest: errore contenuto su serie regolare', () => {
  const r = C.rng(7), end = C.weekStart('2026-12-07'), y = [], weeks = [];
  for (let w = 104; w >= 1; w--) { const ws = C.addDays(end, -7 * w); weeks.push(ws); y.push(C.poisson(20 * C.SEAS.inverno[C.weekMonth(ws)], r)); }
  const bt = C.backtest(y, weeks, null, 8);
  assert.ok(bt.wape < 0.35, 'WAPE ' + bt.wape);
  assert.ok(bt.cumErr < 0.2, 'cum ' + bt.cumErr);
});

test('prodotto intermittente usa Croston', () => {
  const end = C.weekStart('2026-12-07'), y = [], weeks = [];
  for (let w = 60; w >= 1; w--) { weeks.push(C.addDays(end, -7 * w)); y.push(w % 4 === 0 ? 2 : 0); }
  const fit = C.fitProduct(y, weeks, null);
  assert.equal(fit.model, 'intermittente');
  assert.ok(Math.abs(fit.rate - 0.5) < 0.15, 'rate ' + fit.rate);
});

test('FEFO: la domanda consuma prima il lotto che scade prima', () => {
  const today = '2026-12-08';
  const sales = {}; const end = C.weekStart(today);
  for (let w = 1; w <= 60; w++) (sales.X = sales.X || {})[C.addDays(end, -7 * w)] = 7; // 1 pezzo al giorno
  const st = { products: { X: { code: 'X', name: 'Prodotto X', cat: 'Integratori', price: 10, cost: 6 } },
    lots: [{ id: 'a', code: 'X', lot: 'A', exp: C.addDays(today, 10), qty: 30 }, { id: 'b', code: 'X', lot: 'B', exp: C.addDays(today, 100), qty: 30 }],
    sales, settings: { plan: 'pro' } };
  const res = C.analyze(st, { today });
  const a = res.lots.find(l => l.lot.id === 'a'), b = res.lots.find(l => l.lot.id === 'b');
  assert.ok(a.unsoldUnits >= 18 && a.unsoldUnits <= 22, 'A invenduti ' + a.unsoldUnits);
  assert.equal(b.unsoldUnits, 0);
  const al = res.alerts.find(x => x.lotId === 'a');
  assert.equal(al.level, 'critico');
  assert.ok(['marketplace', 'sconto_banco', 'donazione'].includes(al.action), al.action);
});

test('azioni: reso se ancora possibile, nessun marketplace per i farmaci', () => {
  const today = '2026-12-08';
  const mk = (cat, d) => C.analyze({ products: { Y: { code: 'Y', name: 'Y', cat, price: 20, cost: 12 } }, lots: [{ id: 'y', code: 'Y', lot: 'Y1', exp: C.addDays(today, d), qty: 10 }], sales: {}, settings: { plan: 'plus' } }, { today });
  const r1 = mk('Integratori', 150); const a1 = r1.alerts.find(a => a.lotId === 'y');
  assert.equal(a1.action, 'reso');
  const r2 = mk('Farmaci da banco', 40); const a2 = r2.alerts.find(a => a.lotId === 'y');
  assert.ok(!a2.options.some(o => o.action === 'marketplace'));
  const r3 = mk('Integratori', 40); const a3 = r3.alerts.find(a => a.lotId === 'y');
  assert.equal(a3.action, 'marketplace');
  // piano Base: avviso senza azione suggerita
  const r4 = C.analyze({ products: { Y: { code: 'Y', name: 'Y', cat: 'Integratori', price: 20, cost: 12 } }, lots: [{ id: 'y', code: 'Y', lot: 'Y1', exp: C.addDays(today, 40), qty: 10 }], sales: {}, settings: { plan: 'base' } }, { today });
  assert.equal(r4.alerts[0].action, 'monitora');
});

test('dati di esempio: analisi completa coerente', () => {
  const today = '2026-12-08';
  const st = C.sampleData(today);
  const res = C.analyze(st, { today });
  assert.ok(res.summary.totalValue > 1000);
  assert.ok(res.alerts.some(a => a.kind === 'scaduto'));
  assert.ok(res.alerts.some(a => a.kind === 'richiamo'));
  assert.ok(res.alerts.some(a => a.kind === 'ferma'));
  assert.ok(res.alerts.some(a => a.action === 'marketplace'));
  assert.ok(res.summary.forecastAccuracy > 0.6, 'accuratezza ' + res.summary.forecastAccuracy);
  const solare = Object.values(res.products).find(p => p.product.name.startsWith('Crema solare'));
  assert.ok(solare.fit.expected('2027-07-05', '2027-08-02') > 3 * solare.fit.expected('2027-01-04', '2027-02-01'));
  assert.ok(C.digest(res, 'Farmacia').includes('Da fare oggi'));
});

test('ordini del marketplace ritirati scalano il magazzino una sola volta', () => {
  const st = { lots: [{ id: 'z', code: 'Z', lot: 'Z1', exp: '2027-03-31', qty: 5 }], sales: {}, offers: { z: { qty: 3 } } };
  const orders = [{ id: 'C-1', state: 'ritirato', items: [{ o: 'sw-z', q: 2 }] }, { id: 'C-2', state: 'prenotato', items: [{ o: 'sw-z', q: 1 }] }];
  C.applyMarketOrders(st, orders, '2026-12-08');
  C.applyMarketOrders(st, orders, '2026-12-08');
  assert.equal(st.lots[0].qty, 3);
  assert.equal(st.sales.Z['2026-12-07'], 2);
});

test('connettore API', async () => {
  const fake = async url => ({ ok: true, json: async () => url.includes('giacenze')
    ? { items: [{ ean: '111', descrizione: 'Prodotto', lotto: 'A', scadenza: '2027-05-31', giacenza: 3, prezzo: 10, costo: 6, categoria: 'Integratori' }] }
    : { items: [{ ean: '111', data: '2026-12-01', quantita: 2 }] } });
  const r = await C.fetchFromApi({ url: 'https://gestionale.esempio.it/api', token: 't' }, fake);
  assert.equal(r.inventory.lots.length, 1);
  assert.equal(r.sales.sales['111']['2026-11-30'], 2);
  await assert.rejects(C.fetchFromApi({ url: 'http://insicuro.it' }, fake));
});

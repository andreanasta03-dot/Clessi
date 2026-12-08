/* Prova di accuratezza su prodotti con domanda vera nota (Poisson, stagionalità tipiche di farmacia,
   da 0,35 a 6 pezzi a settimana). Confronta il modello con il "massimo possibile":
   l'errore che resterebbe anche conoscendo la domanda vera. */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../clessi-core.js');

const end = C.weekStart('2026-12-07');
const RATES = [0.35, 0.6, 0.9, 1.3, 1.6, 1.9, 2.2, 2.5, 3.0, 3.5, 4.0, 4.5, 6.0];
const SK = ['estate', 'inverno', 'primavera', 'piatta', 'caldo'];
const CAT = ['Dermocosmesi', 'Erboristeria', 'Dispositivi medici', 'Igiene', 'Integratori'];

function world(seed, reps, H) {
  const r = C.rng(seed), out = [];
  for (let rep = 0; rep < reps; rep++) RATES.forEach((rate, i) => {
    const s = C.SEAS[SK[i % 5]], g = 1 + (r() - .5) * .3;
    const lam = ws => { const t = (C.diffDays(C.addDays(end, -728), ws) / 7) / 104; return rate * s[C.weekMonth(ws)] * (1 + (g - 1) * t); };
    const y = [], weeks = [];
    for (let w = 104; w >= 1; w--) { const ws = C.addDays(end, -7 * w); weeks.push(ws); y.push(C.poisson(lam(ws), r)); }
    let mu = 0, fut = 0; for (let h = 0; h < H; h++) { const l = lam(C.addDays(end, 7 * h)); mu += l; fut += C.poisson(l, r); }
    out.push({ code: 'P' + rep + '-' + i, cat: CAT[i % 5], y, weeks, mu, fut, lam, r });
  });
  return out;
}

test('quantità per prodotto: entro 4 punti dal massimo possibile (8 e 26 settimane)', () => {
  for (const H of [8, 26]) {
    const W = world(11, 12, H);
    // indici di categoria come li calcola analyze()
    const cat = {}; CAT.forEach(k => { cat[k] = C.seasonalIndices(W.filter(p => p.cat === k).map(p => ({ y: p.y, weeks: p.weeks }))); });
    let eM = 0, eO = 0, a = 0;
    W.forEach(p => { const f = C.fitProduct(p.y, p.weeks, cat[p.cat]).expected(end, C.addDays(end, 7 * H)); eM += Math.abs(f - p.fut); eO += Math.abs(p.mu - p.fut); a += p.fut; });
    const model = 1 - eM / a, max = 1 - eO / a;
    assert.ok(max - model < 0.04, `H=${H}: modello ${(model * 100).toFixed(1)}%, massimo ${(max * 100).toFixed(1)}%`);
  }
});

test('lotto a rischio sì/no: almeno 87% di decisioni giuste e 90% dei lotti a rischio trovati', () => {
  const r = C.rng(5); let ok = 0, n = 0, tp = 0, fn = 0;
  for (let rep = 0; rep < 12; rep++) {
    const W = world(100 + rep, 1, 26);
    const st = { products: {}, lots: [], sales: {}, settings: { plan: 'pro' } };
    W.forEach(p => {
      st.products[p.code] = { code: p.code, name: p.code, cat: p.cat, price: 10, cost: 6 };
      st.sales[p.code] = {}; p.weeks.forEach((w, i) => { if (p.y[i]) st.sales[p.code][w] = p.y[i]; });
      p.wk = 3 + Math.floor(r() * 24); let mu = 0; for (let h = 0; h < p.wk; h++) mu += p.lam(C.addDays(end, 7 * h));
      st.lots.push({ id: p.code + 'L', code: p.code, lot: 'L', exp: C.addDays(end, 7 * p.wk), qty: Math.max(1, Math.round(mu * (0.4 + r() * 2.1))) });
    });
    const res = C.analyze(st, { today: end });
    res.lots.forEach(L => { const p = W.find(x => x.code === L.code); let sold = 0; for (let h = 0; h < p.wk; h++) sold += C.poisson(p.lam(C.addDays(end, 7 * h)), r);
      const truth = L.lot.qty - sold > 0, pred = L.unsoldUnits > 0; n++; if (truth === pred) ok++; if (truth && pred) tp++; if (truth && !pred) fn++; });
  }
  assert.ok(ok / n >= 0.87, 'decisioni giuste ' + (ok / n * 100).toFixed(1) + '%');
  assert.ok(tp / (tp + fn) >= 0.9, 'lotti a rischio trovati ' + (tp / (tp + fn) * 100).toFixed(1) + '%');
});

test('accuratezza mostrata nell’app: per prodotto, categoria e totale, con massimo possibile', () => {
  const t = '2026-12-08'; const d = C.analyze(C.sampleData(t), { today: t }).summary.accuracyDetail;
  assert.ok(d.product.accuracy > 0.7 && d.product.accuracy <= d.product.ceiling + 0.05);
  assert.ok(d.category > d.product.accuracy && d.total >= d.category - 0.02);
  assert.ok(d.total > 0.9, 'totale ' + d.total);
});

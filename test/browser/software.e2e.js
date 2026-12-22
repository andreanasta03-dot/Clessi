/* Prova il Software in un browser vero, come lo userebbe una farmacia.
   Uso: node test/browser/software.e2e.js   (serve il pacchetto playwright con chromium) */
const { chromium } = (() => { try { return require('playwright'); } catch (e) { return require('playwright-core'); } })();
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const XLSX = require('../../vendor/xlsx.full.min.js'), C = require('../../clessi-core.js');
const ROOT = path.join(__dirname, '../..'), T = C.todayISO(), END = C.weekStart(T), IT = d => C.fmtIT(C.addDays(T, d));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html'; fs.readFile(p, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(e ? '' : b); }); });
const xlsx = rows => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Copertina']]), 'Info'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Dati'); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }); };
const serial = d => Math.round((C.toD(C.addDays(T, d)) - Date.UTC(1899, 11, 30)) / 864e5);

(async () => {
  await new Promise(ok => server.listen(0, ok)); const base = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}); let failed = 0;
  const session = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, timezoneId: 'Europe/Rome', locale: 'it-IT', serviceWorkers: 'block', acceptDownloads: true, ...opts });
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => m.type() === 'error' && p.errs.push(m.text()));
    p.setDefaultTimeout(15000); p.open = async (h = '') => { await p.goto(base + 'index.html' + h); await p.waitForSelector('.main'); }; await p.open();
    p.go = v => p.click(`.nav[data-v="${v}"]`); p.file = (name, buffer) => p.setInputFiles('#file', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });
    p.toast = t => p.waitForFunction(x => { const e = document.getElementById('toast'); return !e.hidden && e.textContent.includes(x); }, t);
    p.imp = async (n, b) => { await p.go('collegamenti'); await p.file(n, b); await p.click('[data-a="doImp"]'); await p.toast('Importato'); };
    return p;
  };
  const INV = [['Giacenze'], ['Minsan', 'EAN', 'Descrizione', 'Reparto', 'Fascia', 'Lotto', 'Scadenza', 'Giacenza', 'Prezzo vendita', 'Costo medio'],
    [912345678, 8033001000011, 'Crema prova', 'Cosmetico', '', 'CR1', serial(60), 40, 20, 3.125],
    [33656012, '', 'Farmaco prova', 'Dermatologia', '', 'FA1', serial(60), 10, 9.9, 6],
    [912345679, 8033001000028, 'Misterioso', 'Varie', '', 'MI1', serial(60), 5, 12, 6]];
  const SALES = [['Data vendita', 'Minsan', 'Quantità']]; for (let d = 1; d <= 420; d += 7) SALES.push([serial(-d), 912345678, 2]);

  const tests = {
    async 'giro completo: Excel, vendite per minsan, ricarica della pagina'() {
      const p = await session(); await p.imp('giacenze.xlsx', xlsx(INV)); await p.imp('vendite.xlsx', xlsx(SALES));
      await p.reload(); await p.waitForSelector('.main');
      const st = await p.evaluate(() => ({ lots: ST.lots, products: ST.products, sales: Object.fromEntries(Object.entries(ST.sales).map(([k, v]) => [k, Object.values(v).reduce((a, b) => a + b, 0)])), sample: ST.sample }));
      assert.equal(st.sample, false); assert.equal(st.lots.length, 3); assert.equal(st.lots[0].exp, C.addDays(T, 60));
      assert.equal(st.products['8033001000011'].cost, 3.125); assert.equal(st.products['8033001000011'].cat, 'Dermocosmesi');
      assert.deepEqual(st.sales, { '8033001000011': 120 });
      await p.go('magazzino'); assert.equal(await p.locator('[data-a="pub"]').count(), 1, 'solo la crema può andare sul Marketplace');
      return p;
    },
    async 'categoria scelta a mano: resta dopo un nuovo file e apre il Marketplace'() {
      const p = await session(); await p.imp('g.xlsx', xlsx(INV)); await p.go('magazzino'); await p.click('[data-a="showNoCat"]'); await p.click('[data-a="prod"]');
      await p.selectOption('.modal [data-i="prodCat"]', 'Integratori'); await p.keyboard.press('Escape'); await p.imp('g.xlsx', xlsx(INV));
      assert.equal(await p.evaluate(() => ST.products['8033001000028'].cat), 'Integratori'); return p;
    },
    async 'vetrina: controlli sul prezzo, prenotazione, ritiro con codice, incasso'() {
      const p = await session(); await p.imp('g.xlsx', xlsx(INV)); await p.go('magazzino'); await p.click('[data-a="pub"]');
      await p.fill('#p-q', '3'); await p.fill('#p-p', '25'); await p.click('[data-a="doPub"]'); await p.toast('più basso');
      assert.equal(await p.inputValue('#p-p'), '25', 'il modulo non si svuota'); await p.waitForTimeout(3900); assert.equal(await p.inputValue('#p-p'), '25', 'nemmeno quando sparisce il messaggio');
      await p.fill('#p-p', '10'); await p.click('[data-a="doPub"]'); await p.toast('In vetrina');
      await p.go('marketplace'); await p.click('[data-a="simOrder"]'); await p.toast('Nuova prenotazione'); const code = await p.evaluate(() => mkOrders()[0].code);
      await p.click('[data-a="pickup"]'); await p.fill('#pk', 'AAAA-AAAA'); await p.click('[data-a="doPickup"]'); await p.waitForSelector('text=Codice non valido');
      await p.fill('#pk', code.toLowerCase()); await p.keyboard.press('Enter'); await p.toast('Ritiro confermato');
      const r = await p.evaluate(() => ({ q: ST.lots.find(l => l.lot === 'CR1').qty, rec: ST.log.at(-1).recovered, av: offerAvail(Object.keys(ST.offers)[0]), sw: JSON.parse(localStorage.getItem('clessi-sw-offers')).offers[0].qty }));
      assert.deepEqual(r, { q: 39, rec: 8.5, av: 2, sw: 2 }); return p;
    },
    async 'offerta tolta da sola se la giacenza sparisce o il lotto è richiamato'() {
      const p = await session(); await p.imp('g.xlsx', xlsx(INV)); await p.go('magazzino'); await p.click('[data-a="pub"]'); await p.fill('#p-q', '30'); await p.click('[data-a="doPub"]'); await p.toast('In vetrina');
      const less = structuredClone(INV); less[2][7] = 4; await p.imp('g.xlsx', xlsx(less));
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('clessi-sw-offers')).offers[0].qty), 4);
      const rec = structuredClone(less); rec[1].push('Richiamato'); rec[2].push('si'); await p.imp('g.xlsx', xlsx(rec));
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('clessi-sw-offers')).offers.length), 0);
      await p.go('avvisi'); await p.waitForSelector('text=Lotto richiamato: Crema prova'); return p;
    },
    async 'esporta e ripristina i dati (senza la chiave del gestionale)'() {
      const p = await session(); await p.imp('g.xlsx', xlsx(INV)); await p.go('collegamenti'); await p.fill('[data-i="apiUrl"]', 'https://ponte.esempio.it'); await p.fill('[data-i="apiToken"]', 'segreta'); await p.keyboard.press('Tab');
      await p.go('impostazioni'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-a="backup"]')]); const buf = fs.readFileSync(await d.path()); assert.ok(!buf.includes('segreta'));
      const q = await session(); await q.go('impostazioni'); await q.setInputFiles('#restore', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await q.toast('non è un’esportazione');
      await q.setInputFiles('#restore', { name: 'c.json', mimeType: 'application/json', buffer: buf }); await q.click('[data-a="doRestore"]'); await q.toast('ripristinati'); await q.reload(); await q.waitForSelector('.main');
      assert.equal(await q.evaluate(() => ST.lots.length), 3); p.errs.push(...q.errs); return p;
    },
    async 'collegamento diretto: aggiorna, e una risposta vuota non cancella nulla'() {
      const p = await session(); let items = [{ ean: '8033001000011', descrizione: 'Da API', lotto: 'A', scadenza: C.addDays(T, 90), giacenza: 7, prezzo: 10, costo: 5, categoria: 'Integratori' }];
      await p.route('https://ponte.esempio.it/**', r => r.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { items: r.request().url().includes('giacenze') ? items : [] } }));
      await p.go('collegamenti'); await p.fill('[data-i="apiUrl"]', 'https://ponte.esempio.it'); await p.keyboard.press('Tab'); await p.click('[data-a="apiSync"]'); await p.waitForFunction(() => ST.lots.length === 1);
      items = []; await p.click('[data-a="apiSync"]'); await p.waitForSelector('text=non ha mandato nessuna giacenza'); assert.equal(await p.evaluate(() => ST.lots.length), 1); return p;
    },
    async 'dati salvati dalla versione precedente: si ritrovano'() {
      const p = await session(); await p.evaluate(async () => { const s = structuredClone(ST); s.sample = false; s.shop.name = 'Farmacia Vecchia'; localStorage.setItem(KEY, JSON.stringify(s)); (await DB.open()).transaction('kv', 'readwrite').objectStore('kv').clear(); });
      await p.reload(); await p.waitForSelector('h1:has-text("Farmacia Vecchia")'); return p;
    },
    async 'magazzino da 6.000 prodotti e due anni di vendite: si salva e resta veloce'() {
      const p = await session(); const g = ['EAN;Descrizione;Reparto;Lotto;Scadenza;Giacenza;PVP;Costo'], v = ['Data;EAN;Quantità']; const r = C.rng(5);
      for (let i = 0; i < 6000; i++) { const c = 8030000000000 + i; g.push(`${c};Prodotto ${i};Integratori;L${i};${IT(20 + i % 500)};${1 + i % 9};10,00;6,00`); const k = .2 + r() * 2; for (let w = 1; w <= 104; w++) { const q = C.poisson(k, r); if (q) v.push(`${C.fmtIT(C.addDays(END, -7 * w))};${c};${q}`); } }
      await p.imp('g.csv', g.join('\n')); let t = Date.now(); await p.imp('v.csv', v.join('\n')); console.log('   ' + (v.length - 1).toLocaleString('it-IT') + ' righe di vendita importate e analizzate in ' + (Date.now() - t) + ' ms');
      await p.waitForTimeout(800); await p.reload(); await p.waitForSelector('.main'); assert.equal(await p.evaluate(() => Object.keys(ST.sales).length), 6000);
      await p.go('magazzino'); t = Date.now(); await p.click('[data-i="q"]'); await p.keyboard.type('Prodotto 4321'); await p.waitForFunction(() => document.querySelectorAll('.tbl tbody tr').length === 1); const ms = Date.now() - t; console.log('   ricerca: ' + ms + ' ms'); assert.ok(ms < 4000);
      assert.equal(await p.inputValue('[data-i="q"]'), 'Prodotto 4321'); return p;
    },
    async 'tutte le sezioni: nessun errore e nessuno sbordo, su computer e telefono'() {
      const p = await session(); for (const [w, h] of [[1280, 850], [768, 1024], [390, 844], [360, 740]]) { await p.setViewportSize({ width: w, height: h });
        for (const v of ['panoramica', 'magazzino', 'avvisi', 'previsioni', 'marketplace', 'collegamenti', 'impostazioni']) { await p.go(v); const o = await p.evaluate(() => { const W = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= W) return null; return Array.from(document.querySelectorAll('.main *')).filter(e => e.getBoundingClientRect().right > W + 1 && !e.closest('.tscroll,.scrollx')).slice(0, 3).map(e => e.outerHTML.slice(0, 110)); }); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${v}_${w}.png`, fullPage: true }); assert.equal(o, null, v + ' ' + w + ': ' + o); } }
      return p;
    },
    async 'piani, avvisi e riordino'() {
      const p = await session(); await p.go('avvisi'); const n = await p.locator('.alert').count(); await p.click('[data-a="snooze"] >> nth=0'); await p.toast('7 giorni'); assert.equal(await p.locator('.alert').count(), n - 1);
      await p.go('previsioni'); await p.click('[data-a="addOrder"] >> nth=0'); await p.toast('Aggiunto'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-a="exportOrder"]')]);
      assert.equal(fs.readFileSync(await d.path(), 'utf8').trim().split('\n').length, 2); await p.click('[data-a="delOrder"]'); await p.toast('Tolto');
      await p.go('impostazioni'); for (const k of ['base', 'plus', 'pro']) { await p.click(`[data-a="plan"][data-v="${k}"]`); await p.toast('Piano'); }
      await p.go('panoramica'); await p.click('[data-a="digest"]'); assert.ok((await p.getAttribute('.modal a[href^="mailto"]', 'href')).length < 2000); return p;
    }
  };
  const only = process.argv[2];
  await Promise.all(Object.entries(tests).filter(([n]) => !only || n.includes(only)).map(async ([n, f]) => { try { const p = await f(); assert.deepEqual(p.errs, []); console.log('ok   ' + n); await p.context().close(); } catch (e) { failed++; console.log('NO   ' + n + '\n     ' + String(e.message).split('\n').slice(0, 8).join('\n     ')); } }));
  await browser.close(); server.close(); console.log(failed ? failed + ' prove fallite' : 'Tutte le prove del Software sono passate.'); process.exit(failed ? 1 : 0);
})();

// Clessi: funziona offline. Cambiare VERSION a ogni nuova pubblicazione.
const VERSION='clessi-3.1.0';
const SHELL=['./','index.html','lettore.html','software.html','software-demo.html','demo.html','clessi-core.js','marketplace.html','marketplace/','marketplace/index.html','marketplace/manifest.webmanifest','marketplace/icon-192.png','marketplace/icon-512.png','marketplace/apple-touch-icon.png','marketplace/favicon-32.png','manifest.webmanifest','zxing.min.js','vendor/xlsx.full.min.js','vendor/qrcode.min.js','icon-192.png','icon-512.png','icon.svg','apple-touch-icon.png','favicon-32.png','img/crema.png','img/magnesio.png','img/proteine.png','img/camomilla.png'];
self.addEventListener('install',e=>{ e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
const ROOT=new URL('./',self.location).pathname;
const PAGES=[[/\/marketplace\/(index\.html)?$/,'marketplace/index.html'],[/\/marketplace\.html$/,'marketplace.html'],[/\/lettore\.html$/,'lettore.html'],[/\/software-demo\.html$/,'software-demo.html'],[/\/demo\.html$/,'demo.html'],[/\/software\.html$/,'software.html']];
self.addEventListener('fetch',e=>{
  const r=e.request, u=new URL(r.url);
  if(r.method!=='GET'||u.hostname==='api.anthropic.com') return;
  if(r.mode==='navigate'){ const m=PAGES.find(([re])=>re.test(u.pathname)); // altre sezioni del sito (area farmacia, pagine legali): non toccano la copia del Software
    const page=m?m[1]:(u.pathname===ROOT||u.pathname===ROOT+'index.html')?'index.html':null; if(!page) return;
    e.respondWith(fetch(r).then(res=>{ if(res.ok){ const c=res.clone(); caches.open(VERSION).then(x=>x.put(page,c)); } return res; }).catch(()=>caches.match(page))); return; }
  if(u.origin===location.origin&&/^(gestione|legal)\//.test(u.pathname.slice(ROOT.length))) return;
  if(u.origin===location.origin){ e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{ if(res.ok){ const c=res.clone(); caches.open(VERSION).then(x=>x.put(r,c)); } return res; }))); return; }
  if(/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)||u.hostname==='cdnjs.cloudflare.com'){ e.respondWith(caches.open(VERSION).then(x=>x.match(r).then(m=>{ const net=fetch(r).then(res=>{ x.put(r,res.clone()); return res; }).catch(()=>m); return m||net; }))); }
});

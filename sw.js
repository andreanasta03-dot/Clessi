// Clessi: funziona offline. Cambiare VERSION a ogni nuova pubblicazione.
const VERSION='clessi-3.0.0';
const SHELL=['./','index.html','lettore.html','marketplace.html','software.html','software-demo.html','demo.html','clessi-core.js','manifest.webmanifest','zxing.min.js','icon-192.png','icon-512.png','icon.svg','apple-touch-icon.png','favicon-32.png','img/crema.png','img/magnesio.png','img/proteine.png','img/camomilla.png'];
self.addEventListener('install',e=>{ e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch',e=>{
  const r=e.request, u=new URL(r.url);
  if(r.method!=='GET'||u.hostname==='api.anthropic.com') return;
  if(r.mode==='navigate'){ const page=/marketplace\.html$/.test(u.pathname)?'marketplace.html':/lettore\.html$/.test(u.pathname)?'lettore.html':/software-demo\.html$/.test(u.pathname)?'software-demo.html':/demo\.html$/.test(u.pathname)?'demo.html':/software\.html$/.test(u.pathname)?'software.html':'index.html';
    e.respondWith(fetch(r).then(res=>{ if(res.ok){ const c=res.clone(); caches.open(VERSION).then(x=>x.put(page,c)); } return res; }).catch(()=>caches.match(page))); return; }
  if(u.origin===location.origin){ e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{ const c=res.clone(); caches.open(VERSION).then(x=>x.put(r,c)); return res; }))); return; }
  if(/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)||u.hostname==='cdnjs.cloudflare.com'){ e.respondWith(caches.open(VERSION).then(x=>x.match(r).then(m=>{ const net=fetch(r).then(res=>{ x.put(r,res.clone()); return res; }).catch(()=>m); return m||net; }))); }
});

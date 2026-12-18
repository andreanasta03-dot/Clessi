// Genera software-demo.html (app del Software per le presentazioni) da index.html, cioè dal Software.
// Uso: node scripts/build-software-demo.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const tag = '<script src="clessi-core.js"></script>';
if (!src.includes(tag)) throw new Error('index.html: manca ' + tag);
const out = src.replace(tag, '<script>window.CLESSI_DEMO = true;</script>\n' + tag)
  .replace(/<meta name="claude:search" content="[^"]*">/, '<meta name="claude:search" content="Dashboard dimostrativa di un software per farmacie: magazzino per lotto, scadenze, previsione della domanda, avvisi con l\'azione consigliata e ordini di un marketplace. Farmacia di esempio con dati inventati, da mostrare in presentazione. Barra laterale verde bosco, grafici e tabelle.">');
fs.writeFileSync(path.join(root, 'software-demo.html'), out);
console.log('software-demo.html aggiornato');

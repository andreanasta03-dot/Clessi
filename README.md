# Clessi

Piattaforma per vendere, a prezzo ridotto e con ritiro in negozio, i prodotti di farmacia vicini alla scadenza.

| Parte | Cartella | Per chi |
|---|---|---|
| Server: database, regole, pagamenti Stripe, scadenze automatiche | `supabase/` | — |
| Area farmacia (import dal gestionale, scadenze, vetrina, ordini, ritiro QR, incassi) e Pannello Clessi | `web/` | farmacie, Clessi |
| App clienti iOS/Android (offerte, mappa, prenotazione e pagamento, QR) | `app/` | clienti |
| Bozze di privacy e termini | `legal/` | tutti |

**Come metterla online: [docs/MESSA-ONLINE.md](docs/MESSA-ONLINE.md).**

---

## Lettore (prototipo PWA)

App installabile (PWA) per farmacie, parafarmacie e negozi di integratori: legge EAN, DataMatrix GS1 e minsan con la fotocamera (o con il lettore a pistola), tiene il magazzino per lotti e suggerisce cosa fare dei prodotti in scadenza.

- `index.html` – Lettore: Oggi, Magazzino, Scansiona (carico, controllo, ritiro), Report, ricevimento merce, confronto con il file del gestionale, esportazione Excel/CSV.
- `marketplace/` – Marketplace, app a sé (nome, icona e installazione propri) su `/Clessi/marketplace/`; legge i lotti del Lettore salvati sullo stesso dispositivo. `marketplace.html` rimanda lì.
- I dati restano nel browser (`localStorage`). Alla prima apertura il Lettore riprende i lotti salvati dalla versione precedente; altrimenti parte con dati di esempio, che si tolgono da «Inizia col tuo».

- Pubblicata con GitHub Pages dalla radice del branch `main`.
- A ogni nuova versione aggiornare `VERSION` in `sw.js`, così i telefoni scaricano l'aggiornamento.
- La chiave API per la lettura di lotto e scadenza si inserisce nell'app (Impostazioni) e resta sul dispositivo: non va mai messa in questo repository.

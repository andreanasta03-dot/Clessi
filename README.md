# Clessi – Lettore

App installabile (PWA) per farmacie, parafarmacie e negozi di integratori: legge EAN, DataMatrix GS1 e minsan con la fotocamera (o con il lettore a pistola), tiene il magazzino per lotti e suggerisce cosa fare dei prodotti in scadenza.

- `index.html` – Lettore: Oggi, Magazzino, Scansiona (carico, controllo, ritiro), Report, ricevimento merce, confronto con il file del gestionale, esportazione Excel/CSV.
- `marketplace.html` – Marketplace: legge i lotti del Lettore salvati sullo stesso dispositivo.
- I dati restano nel browser (`localStorage`). Alla prima apertura il Lettore riprende i lotti salvati dalla versione precedente; altrimenti parte con dati di esempio, che si tolgono da «Inizia col tuo».

- Pubblicata con GitHub Pages dalla radice del branch `main`.
- A ogni nuova versione aggiornare `VERSION` in `sw.js`, così i telefoni scaricano l'aggiornamento.
- La chiave API per la lettura di lotto e scadenza si inserisce nell'app (Impostazioni) e resta sul dispositivo: non va mai messa in questo repository.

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

## Web app (PWA): Software, Lettore e Marketplace

Web app installabile (PWA) per farmacie, parafarmacie e negozi di integratori. Si apre sul **Software Clessi**; dalla barra laterale si passa al **Lettore** e al **Marketplace**.

- `index.html` – **Software Clessi** per le attività (B2B), la pagina principale. Si collega al gestionale (file Excel/CSV, Lettore Clessi o collegamento diretto, vedi [`docs/CONNETTORE.md`](docs/CONNETTORE.md)), vede tutto il magazzino per lotto con le scadenze, **prevede la domanda** (storico vendite, stagionalità di prodotto e categoria, rotazione, trend) e manda **avvisi mirati** con l'azione più conveniente per ogni lotto: reso al fornitore, sconto al banco, Marketplace, donazione (L. 166/2016), smaltimento o Assinde. Pubblica i lotti sul Marketplace e gestisce gli ordini (pronto, ritiro con codice, annullamento); i ritiri scalano la giacenza. Piani Base (gratuito) / Plus / Pro, riordino suggerito nel Pro.
- `lettore.html` – **Lettore**: legge EAN, DataMatrix GS1 e minsan con la fotocamera (o con il lettore a pistola), tiene il magazzino per lotti, confronto con il file del gestionale, esportazione Excel/CSV. Il Software ne importa i lotti.
- `marketplace/` – **Marketplace**, app a sé (nome, icona e installazione propri) su `/Clessi/marketplace/`; legge i lotti del Lettore e le offerte pubblicate dal Software salvati sullo stesso dispositivo. `marketplace.html` rimanda lì.
- `software-demo.html` – **Software Clessi da mostrare alle farmacie**: la stessa dashboard con una farmacia d'esempio grande (116 prodotti), data fissa al 4 dicembre, ordini del Marketplace già in corso e il pulsante «Ricomincia la demo». Non salva nulla nel browser. Si rigenera con `node scripts/build-software-demo.js` dopo ogni modifica a `index.html`.
- `demo.html` – **Pagina per le farmacie**: demo guidata in 5 passi, numeri del questionario, piani e invito al pilot.
- `software.html` – vecchio indirizzo del Software: porta a `index.html`.
- `clessi-core.js` – motore senza interfaccia (lettura file, previsione, rischio per lotto, avvisi, riordino, ponte Marketplace). Funziona nel browser e in Node.

## Come lavora la previsione

1. Vendite aggregate per settimana (fino a 104 settimane).
2. Indici stagionali mensili per categoria e per prodotto (questi ultimi solo con almeno un anno di vendite, mescolati con quelli di categoria).
3. Livello e trend smorzato (Holt) sulla serie destagionalizzata; Croston-SBA per i prodotti che vendono a singhiozzo.
4. La domanda prevista consuma prima i lotti che scadono prima (FEFO): per ogni lotto si stimano i pezzi venduti entro la data, quelli che restano e la probabilità che restino.
5. Per i pezzi a rischio si confrontano le azioni possibili per valore recuperato e si sceglie la migliore. Sul Marketplace niente farmaci (codice AIC, fascia o reparto), niente lotti richiamati, scadenza tra 30 giorni e 6 mesi, come nei termini e sul server. I prodotti con categoria non riconosciuta restano «Da classificare» e fuori dal Marketplace finché la farmacia non la sceglie.

L'accuratezza mostrata nell'app è misurata su dati già noti: si nascondono 8 settimane alla volta (4 finestre) e si confronta la previsione con il venduto vero, per singolo prodotto, per categoria e sul totale della farmacia. Accanto c'è il **massimo possibile**: l'accuratezza che si avrebbe conoscendo la domanda vera, perché i singoli acquisti hanno una parte di caso che nessun modello può prevedere.

Prove su domanda nota (`test/accuratezza.test.js`), volumi tipici di farmacia (da 0,35 a 6 pezzi a settimana):

| Cosa si prevede | Clessi | Massimo possibile |
|---|---|---|
| Pezzi per prodotto, 8 settimane | ~79% | ~82% |
| Pezzi per prodotto, 26 settimane | ~87% | ~90% |
| Lotto che avanzerà sì/no | ~89% | ~91% |
| Per categoria / totale farmacia (dati di esempio) | ~90% / ~97% | — |

Il 90% per singolo prodotto si supera solo con prodotti che vendono parecchi pezzi a settimana, oppure con orizzonti lunghi.

## Sviluppo

- Test del motore: `node --test test/*.test.js`
- Prova nel browser, come la userebbe una farmacia (file Excel, vendite, vetrina, ritiro, ripristino, 6.000 prodotti): `node test/browser/software.e2e.js` (serve `playwright`)
- `vendor/`: lettore Excel (SheetJS 0.18.5) e codici QR (qrcodejs), nel sito così funzionano anche senza internet.
- I dati restano nel browser: quelli del Software in IndexedDB (`clessi-software`; un magazzino vero supera i 5 MB di `localStorage`), il resto in `localStorage` (`clessi-sw-offers`, `clessi-mk`, `clessi-lettore-v4`). Da Impostazioni si esportano e si ripristinano da file. Alla prima apertura il Software parte con dati di esempio, tolti al primo file caricato.
- Pubblicata con GitHub Pages dalla radice del branch `main`.
- A ogni nuova versione aggiornare `VERSION` in `sw.js`, così i telefoni scaricano l'aggiornamento.
- La chiave API per la lettura di lotto e scadenza si inserisce nell'app (Impostazioni) e resta sul dispositivo: non va mai messa in questo repository.

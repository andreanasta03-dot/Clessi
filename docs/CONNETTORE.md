# Connettore gestionale → Software Clessi

Il Software Clessi legge dal gestionale della farmacia **giacenze per lotto con scadenza** e **storico vendite**.
Ci sono tre strade, dalla più semplice alla più automatica.

| Strada | Come funziona | Quando |
|---|---|---|
| **File esportato** | Esportazione Excel/CSV dal gestionale, caricata in *Gestionale → Carica file*. Colonne riconosciute da sole (anche con righe di titolo sopra l'intestazione). | Subito, pilot 2027 |
| **Lettore Clessi** | Lotti e scadenze letti con la fotocamera (`lettore.html`) sullo stesso dispositivo. | Dove il gestionale non registra lotto e scadenza |
| **Collegamento diretto** | API REST qui sotto, esposta dalla software house o da un piccolo "ponte" installato sul server della farmacia, che legge il database del gestionale. Sincronizzazione automatica. | Dal 2028, con le software house |

## Tracciati dei file

Colonne riconosciute (maiuscole, accenti e punteggiatura non contano). Tracciati di esempio scaricabili dall'app.

**Giacenze** (obbligatori: codice, quantità, scadenza)

| Campo | Nomi di colonna accettati (esempi) |
|---|---|
| Codice | `EAN`, `Codice a barre`, `Minsan`, `AIC`, `Cod. Minsan`, `Codice prodotto` |
| Descrizione | `Descrizione`, `Prodotto`, `Denominazione` |
| Lotto | `Lotto`, `N. lotto`, `Batch` |
| Scadenza | `Scadenza`, `Data scadenza`, `Scad.` — formati `16/12/2026`, `12/2026`, `12/26`, `2026-12-16`, `20261216`, data Excel. Senza giorno vale l'ultimo del mese. |
| Quantità | `Giacenza`, `Esistenza`, `Quantità`, `Qta`, `Pezzi` |
| Prezzo / costo | `Prezzo vendita`, `Prezzo pubblico`, `PVP` / `Costo medio`, `Prezzo acquisto`, `CMP` (formato italiano `1.234,56 €`) |
| Categoria, fascia, fornitore | `Reparto`, `Categoria`, `Classe` / `Fascia` (A, C, SOP, OTC) / `Fornitore`, `Grossista` |

**Vendite** (obbligatori: data, codice, quantità) — una riga per scontrino o per giorno; vengono sommate per settimana.
Meglio 24 mesi: con almeno un anno di storico la previsione impara la stagionalità.

I preset "CGM Wingesfar" e "Winfarm Evolution" aggiungono i nomi di colonna tipici di quelle esportazioni:
**vanno verificati sui file reali delle farmacie del pilot.**

## API del collegamento diretto

Autenticazione: `Authorization: Bearer <chiave>`. Solo HTTPS (http consentito solo verso `localhost`).
Il ponte deve permettere CORS dall'origine dell'app.

### `GET /v1/giacenze`

```json
{ "items": [
  { "ean": "8033001000011", "minsan": "987654321", "descrizione": "Crema solare SPF 50+ 200 ml",
    "lotto": "L24C19", "scadenza": "2027-03-31", "giacenza": 4,
    "prezzo": 24.90, "costo": 14.20, "categoria": "Dermocosmesi", "fascia": null,
    "fornitore": "Unifarm", "richiamato": false }
] }
```

### `GET /v1/vendite?dal=YYYY-MM-DD`

```json
{ "items": [ { "ean": "8033001000011", "data": "2026-12-02", "quantita": 1 } ] }
```

`ean` può essere sostituito da `minsan`; se le giacenze hanno tutti e due i codici, le vendite si abbinano anche con il solo minsan. Una risposta senza giacenze non cancella i dati già presenti. Le giacenze ricevute sostituiscono quelle in Clessi (il gestionale resta la fonte);
le settimane di vendita ricevute sostituiscono quelle già presenti.

## Cosa resta da fare per la versione in cloud

La versione attuale gira nel browser e salva i dati lì (IndexedDB). Per l'uso reale servono:

- backend in UE (database, utenti per farmacia, catene con più punti vendita);
- sincronizzazione notturna lato server e invio degli avvisi via email/SMS/push anche a computer spento;
- accordi con le software house (CGM, Winfarm) o il ponte locale per il collegamento diretto;
- pagamenti Stripe e ordini del Marketplace su API condivise al posto di `localStorage`.

Il motore (`clessi-core.js`) non dipende dal browser: si può riusare così com'è in un backend Node.

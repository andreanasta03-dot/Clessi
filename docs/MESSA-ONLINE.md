# Clessi · guida di messa online

Questa guida porta Clessi da codice nel repository a servizio reale: farmacie che caricano il magazzino, clienti che prenotano dall'app, pagamenti veri.
Segui i passi in ordine. Dove serve una scelta tua (nomi, prezzi, dati societari) è indicato **[DA DECIDERE]**.

---

## 0. Come è fatto Clessi

```
 Gestionale della farmacia ──(file .xlsx/.csv)──▶  AREA FARMACIA (web/)  ──┐
                                                    scadenze, vetrina,      │
                                                    ordini, ritiro QR       │
                                                                            ▼
 APP CLIENTI (app/)  ◀──────────────────────────▶  SERVER (supabase/)  ◀──▶ STRIPE
 offerte, mappa, prenota, QR                        database + regole        carta bloccata alla
                                                    funzioni server          prenotazione, addebito
                                                    pianificazioni           al ritiro, versamento
                                                                             settimanale ai negozi
```

| Cartella | Cosa contiene | Dove gira |
|---|---|---|
| `supabase/migrations/` | Database: tabelle, regole d'accesso, logica di ordini e magazzino | Supabase |
| `supabase/functions/` | Funzioni server: pagamento, ritiro, annullo, webhook Stripe, scadenze automatiche, eliminazione account | Supabase Edge Functions |
| `supabase/schedules.sql` | Controllo ogni 5 minuti delle prenotazioni scadute | Supabase (pg_cron) |
| `web/` | Area farmacia + Pannello Clessi | GitHub Pages (`/Clessi/gestione/`) |
| `app/` | App clienti iOS e Android | App Store, Google Play (build con Expo EAS) |
| `legal/` | Bozze di privacy e termini | GitHub Pages (`/Clessi/legal/`) |
| `index.html`, `marketplace/` | Lettore e prototipo del marketplace (app separate) | GitHub Pages |

### Regole già scritte nel database (non aggirabili dalle app)
- In vetrina solo prodotti **non medicinali** (codici minsan 0xxxxxxxx esclusi in automatico) con scadenza **tra 30 giorni e 6 mesi**; fuori finestra escono da soli.
- Prezzo Clessi sempre **sotto il prezzo pieno**; storico prezzi e prezzo più basso a 30 giorni (direttiva Omnibus).
- **Mai venduti più pezzi di quelli liberi**: i pezzi prenotati restano riservati anche se una nuova importazione dal gestionale ne segna di meno (con avviso al negozio).
- Pagamento: carta **bloccata** alla prenotazione, **addebitata solo al ritiro**; se non ritira entro **48 ore** l'importo viene sbloccato in automatico. Pagamento da completare entro 30 minuti. Massimo 5 prenotazioni aperte per cliente.
- Commissione Clessi **15%** (modificabile dal Pannello Clessi → Regole, anche per singolo negozio).

---

## 1. Account da creare (tutti a nome della società)

| Servizio | A cosa serve | Costo indicativo |
|---|---|---|
| **Supabase** (supabase.com) | Database, accessi, funzioni server | Gratis per iniziare; piano Pro 25 $/mese consigliato in produzione (backup giornalieri, niente pausa) |
| **Stripe** (stripe.com) | Pagamenti e versamenti ai negozi (Connect) | Nessun canone; ~1,5% + 0,25 € a transazione con carte europee + costi Connect per account attivo |
| **Expo** (expo.dev) | Compilare e pubblicare l'app | Gratis (piano free con code di build) |
| **Apple Developer Program** | Pubblicare su App Store | 99 $/anno; serve il **D-U-N-S** della società |
| **Google Play Console** | Pubblicare su Google Play | 25 $ una tantum; verifica dell'organizzazione |
| **Google Cloud** | Chiave Mappe per Android | Gratis entro le quote |
| **Servizio email** (es. Resend, Brevo, Postmark) | Email di conferma account con il tuo dominio | Gratis fino a qualche migliaio/mese |
| **Dominio** (es. clessi.it) | Email professionali, sito, link nelle app | ~10–20 €/anno |

> Le chiavi segrete (Stripe `sk_…`, Supabase `service_role`/secret, `CRON_SECRET`) **non vanno mai** nel repository né nelle app: si inseriscono solo nei pannelli indicati sotto.

---

## 2. Server (Supabase)

### 2.1 Crea il progetto
1. supabase.com → New project. Nome `clessi`, regione **Central EU (Frankfurt)** (dati in UE), password del database lunga (salvala nel tuo gestore password).
2. Project Settings → API: annota **Project URL**, chiave **anon / publishable** (pubblica) e chiave **service_role / secret** (segreta).

### 2.2 Carica il database
Sul tuo computer (serve Node.js, una volta sola):
```bash
npx supabase login
cd Clessi
npx supabase link --project-ref ID-PROGETTO      # l'ID è nell'URL: https://ID-PROGETTO.supabase.co
npx supabase db push                               # applica le 3 migrazioni di supabase/migrations
```

### 2.3 Accessi ed email
Authentication → URL Configuration:
- **Site URL**: `https://andreanasta03-dot.github.io/Clessi/gestione/`
- **Redirect URLs**: `https://andreanasta03-dot.github.io/Clessi/gestione/`, `clessi://auth`, `http://localhost:5173`

Authentication → Emails:
- **SMTP Settings**: collega il servizio email (il server email di prova di Supabase manda pochissime email l'ora: non basta in produzione). Mittente es. `noreply@clessi.it`.
- **Templates**: traduci in italiano almeno "Confirm signup" e "Reset password".

Authentication → Providers → Email: lascia attiva la conferma dell'email.

### 2.4 Diventa amministratore
Registrati dall'area farmacia (passo 5) con la tua email, conferma, poi in SQL Editor:
```sql
update public.profiles set is_admin = true
 where id = (select id from auth.users where email = 'LA-TUA-EMAIL');
```
Da quel momento vedi il **Pannello Clessi** (approvazione negozi, catalogo, errori di pagamento, regole).

---

## 3. Pagamenti (Stripe Connect)

### 3.1 Account Stripe della piattaforma
1. Crea l'account Stripe della società e completa l'attivazione (dati società, IBAN, documento).
2. **Connect** → Get started → piattaforma/marketplace; tipo di account dei negozi: **Express**; paese **Italia**.
3. Connect → Settings → **Branding**: nome Clessi, logo, colori (li vedono i farmacisti nella procedura guidata).
4. Lavora prima in **modalità test** (interruttore "Test mode"): tutto il percorso si prova con carte di prova (`4242 4242 4242 4242`, qualsiasi data futura e CVC).

### 3.2 Chiavi
Developers → API keys: **Publishable key** (`pk_test_…`, pubblica, va nell'app) e **Secret key** (`sk_test_…`, segreta, va solo nelle funzioni server).

### 3.3 Webhook (due endpoint)
Developers → Webhooks → Add endpoint, URL per entrambi:
`https://ID-PROGETTO.supabase.co/functions/v1/stripe-webhook`

| Endpoint | "Listen to" | Eventi |
|---|---|---|
| 1 | **Events on your account** | `payment_intent.amount_capturable_updated`, `payment_intent.payment_failed`, `payment_intent.canceled` |
| 2 | **Events on Connected accounts** | `account.updated` |

Di ognuno copia il **Signing secret** (`whsec_…`): il primo è `STRIPE_WEBHOOK_SECRET`, il secondo `STRIPE_CONNECT_WEBHOOK_SECRET`.

---

## 4. Funzioni server e pianificazioni

### 4.1 Segreti delle funzioni
Inventa un `CRON_SECRET` lungo (es. `openssl rand -hex 32`), poi:
```bash
npx supabase secrets set \
  STRIPE_SECRET_KEY=sk_test_... \
  STRIPE_PUBLISHABLE_KEY=pk_test_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  STRIPE_CONNECT_WEBHOOK_SECRET=whsec_... \
  ALLOWED_ORIGINS=https://andreanasta03-dot.github.io,http://localhost:5173 \
  CRON_SECRET=IL-TUO-SEGRETO
```
(`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` le fornisce Supabase da solo.)

### 4.2 Pubblica le funzioni
```bash
npx supabase functions deploy
```
Pubblica: `checkout`, `cancel-order`, `mark-ready`, `collect-order`, `stripe-webhook`, `stripe-connect`, `expire-orders`, `delete-account`.

### 4.3 Pianificazioni
SQL Editor:
```sql
select vault.create_secret('https://ID-PROGETTO.supabase.co', 'project_url');
select vault.create_secret('IL-TUO-SEGRETO', 'cron_secret');   -- lo stesso CRON_SECRET
```
poi incolla ed esegui tutto `supabase/schedules.sql`. Database → Cron mostra i due job (`clessi-expire-orders` ogni 5 minuti, `clessi-cleanup` ogni notte).

---

## 5. Area farmacia e Pannello Clessi (web)

Si pubblica da sola su GitHub Pages con il workflow `.github/workflows/pages.yml`, una volta che il codice è su `main`:
1. GitHub → repository → Settings → **Pages** → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions → scheda **Variables** → aggiungi:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = chiave anon/publishable (è pubblica per natura: i dati li protegge il database)
3. Actions → "Pubblica sito" → Run workflow.

Indirizzi:
- Area farmacia: `https://andreanasta03-dot.github.io/Clessi/gestione/`
- Lettore e prototipo del marketplace restano dove sono: `/Clessi/` e `/Clessi/marketplace/`
- Bozze legali: `/Clessi/legal/privacy.html`, `/Clessi/legal/termini.html`

Per provarla sul tuo computer: `cd web && cp .env.example .env` (inserisci i valori) `&& npm install && npm run dev` → http://localhost:5173

### Cosa fa una farmacia (da spiegare in onboarding)
1. **Registra il tuo negozio** → crea account, conferma email, inserisce ragione sociale, P. IVA, indirizzo, orari, accetta le condizioni.
2. **Importa dal gestionale**: esporta dal proprio gestionale il magazzino per lotto e scadenza (Excel o CSV) e lo trascina nella pagina. Le colonne (EAN/minsan, descrizione, lotto, scadenza, giacenza, prezzo, reparto) vengono riconosciute da sole; date tipo `31/03/2027`, `03/2027`, `20270331` e prezzi `12,90 €` sono letti correttamente. "Il file è tutto il magazzino" azzera i lotti venduti al banco. Da fare a fine giornata.
3. **Scadenze**: panoramica per fasce (scaduti, entro 30 giorni, 1–6 mesi, oltre) con valore economico, ricerca, esportazione CSV.
4. **Impostazioni → Attiva i pagamenti** (solo titolare): procedura guidata Stripe con documento e IBAN.
5. **Vetrina**: prezzi consigliati in base alla scadenza, pubblicazione singola o in blocco, pausa, cambio prezzo.
6. **Ordini**: "Pronto per il ritiro" (il cliente riceve una notifica) o annullo.
7. **Ritiro al banco**: legge il QR con la fotocamera (Chrome/Android) o si scrive il codice → **Conferma consegna** = addebito della carta.
8. **Incassi**: venduto, commissione e netto mese per mese; link alla dashboard Stripe per versamenti.

### Cosa fai tu nel Pannello Clessi
- **Negozi**: verifica P. IVA (VIES / registro imprese) e, per le farmacie, l'iscrizione all'elenco del Ministero della Salute; poi **Approva**. Se l'indirizzo non è stato trovato sulla mappa inserisci le coordinate.
- **Catalogo**: i nomi arrivano dai gestionali (spesso abbreviati): correggili, aggiungi marca, categoria e immagine; segna i medicinali sfuggiti.
- **Errori pagamento**: casi in cui Stripe non ha risposto durante uno sblocco; si sistemano dalla dashboard Stripe.
- **Regole**: commissione, finestra di scadenza, ore per il ritiro.

---

## 6. App clienti (App Store e Google Play)

### 6.1 Prepara
1. Crea l'account Expo, poi sul tuo computer:
   ```bash
   cd app
   npm install
   npx eas-cli@latest login
   npx eas-cli@latest init          # crea il progetto Expo e ti dà l'EAS_PROJECT_ID
   ```
2. Variabili per le build (expo.dev → progetto → Environment variables, ambiente *production* e *preview*):
   | Nome | Valore |
   |---|---|
   | `EXPO_PUBLIC_SUPABASE_URL` | Project URL |
   | `EXPO_PUBLIC_SUPABASE_ANON_KEY` | chiave anon/publishable |
   | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_test_…` (poi `pk_live_…`) |
   | `EXPO_PUBLIC_TERMS_URL` / `EXPO_PUBLIC_PRIVACY_URL` | link alle pagine legali definitive |
   | `EAS_PROJECT_ID` | dal passo 1 (serve anche alle notifiche) |
   | `IOS_BUNDLE_ID` / `ANDROID_PACKAGE` | es. `it.clessi.app` **[DA DECIDERE, non si cambia più dopo la pubblicazione]** |
   | `EXPO_PUBLIC_APPLE_MERCHANT_ID` | es. `merchant.it.clessi` (Apple Pay) |
   | `GOOGLE_MAPS_ANDROID_KEY` | chiave "Maps SDK for Android" da Google Cloud, limitata al pacchetto Android |
3. **Icone**: sostituisci `app/assets/icon.png` (1024×1024), `splash-icon.png` e le tre `android-icon-*.png` con la grafica Clessi.
4. **Apple Pay** (facoltativo): Apple Developer → Identifiers → Merchant IDs → crea l'ID; poi in Stripe → Settings → Payment methods → Apple Pay → carica il certificato richiesto.
5. **Notifiche**: per iOS EAS crea le credenziali push da solo alla prima build; per Android carica in expo.dev la chiave FCM (progetto Firebase → Service account) seguendo le istruzioni nella pagina Credentials.

### 6.2 Prova sul telefono
L'app usa moduli nativi (pagamenti, mappe), quindi non gira in Expo Go: serve una *development build*.
```bash
npx eas-cli@latest build --profile development --platform android   # installi l'apk dal link
npx expo start                                                     # e la apri sul telefono
```
Per iPhone: `--platform ios` (serve l'account Apple Developer; i dispositivi si registrano con `eas device:create`).

### 6.3 Pubblica
```bash
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --platform ios
npx eas-cli@latest submit --platform android
```
Nelle schede degli store servono: descrizione, screenshot, **link privacy**, categoria (Shopping), classificazione per età, e per Apple le "Privacy Nutrition Labels" (email, nome, telefono, cronologia acquisti, posizione approssimativa, identificativo dispositivo per notifiche; pagamenti gestiti da Stripe). Per Google Play compila "Sicurezza dei dati" con le stesse informazioni. L'eliminazione dell'account è già presente nell'app (Profilo → Elimina account), come richiesto da entrambi gli store.

Prodotti fisici ritirati in negozio: Apple e Google **consentono** il pagamento con Stripe (non serve il loro sistema di acquisti in-app).

---

## 7. Prova completa prima di aprire (in modalità test)

- [ ] Registrazione di una farmacia di prova dall'area farmacia; approvazione dal Pannello Clessi.
- [ ] "Attiva i pagamenti" con i dati di prova Stripe (in test Stripe accetta dati fittizi) → stato "Pagamenti attivi".
- [ ] Importazione di un file reale esportato dal gestionale di una farmacia pilota: colonne riconosciute, scadenze corrette.
- [ ] Pubblicazione di 3–4 prodotti in vetrina.
- [ ] Da app: registrazione cliente, ricerca, prenotazione con carta `4242…` → l'ordine passa a "Prenotato" in pochi secondi (webhook ok).
- [ ] Farmacia: "Pronto per il ritiro" → arriva la notifica sul telefono.
- [ ] Ritiro con QR → in Stripe il pagamento risulta catturato, commissione 15% sulla piattaforma, il resto sul conto del negozio.
- [ ] Prenotazione annullata dal cliente → in Stripe il pagamento risulta "Canceled".
- [ ] Prenotazione lasciata scadere (per la prova abbassa "Ore per il ritiro" a 1 dal Pannello → Regole) → stato "Scaduto" e importo sbloccato.
- [ ] Carta rifiutata `4000 0000 0000 0002` → nessun ordine bloccato.
- [ ] Eliminazione account cliente.

Poi passa a **live**: in Stripe disattiva Test mode, rifai i due webhook live e aggiorna `STRIPE_*` con le chiavi live (`supabase secrets set …` + `supabase functions deploy`) e `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` con `pk_live_…`. I negozi rifanno "Attiva i pagamenti" in live.

---

## 8. Aspetti legali e fiscali (da verificare con commercialista e legale)

- **Società** che gestisce Clessi, con codice ATECO adatto all'intermediazione online; P. IVA indicata nell'app e nel sito.
- **Contratto con i negozi** (condizioni per le attività): commissione, chi è il venditore (il negozio), responsabilità sui prodotti, regole vetrina, tempi di versamento, **nomina a responsabile del trattamento** dei dati dei clienti (art. 28 GDPR).
- **Commissioni**: Clessi fattura ai negozi la commissione (Stripe la trattiene già; la fattura mensile si fa a parte). Il negozio emette lo scontrino/documento commerciale della vendita al ritiro.
- **Privacy e termini per i clienti**: completare le bozze in `legal/` (titolare, contatti, recesso/garanzia), farle verificare, pubblicarle.
- **Prodotti**: nessun medicinale (né SOP/OTC) è vendibile — la vendita online di SOP richiederebbe l'autorizzazione e il logo ministeriale. Il sistema li blocca, ma il controllo del catalogo dal Pannello resta importante.
- **Prezzi**: indicazione del prezzo pieno e del prezzo più basso a 30 giorni (Omnibus) già gestita.

---

## 9. Stato dei controlli

| Parte | Verificato | Come |
|---|---|---|
| Database e regole | ✅ | 62 controlli automatici (`supabase/tests/database_test.sql`) su PostgreSQL: finestra 30–182 giorni, medicinali, prezzi, pezzi mai oltre il disponibile, annulli, scadenze, permessi tra cliente/negozio/Clessi |
| Lettura file del gestionale | ✅ | 41 test (`web/src/lib/importParser.test.ts`): formati di data, prezzi, codici minsan/EAN, intestazioni, righe doppie |
| Area farmacia | ✅ parziale | compila senza errori, la pagina di accesso si apre nel browser; le pagine con dati vanno provate con il progetto Supabase reale |
| Funzioni server | ✅ parziale | controllo dei tipi con Deno; **mai eseguite contro Stripe** (servono le tue chiavi): vanno provate con la lista del passo 7 |
| App clienti | ✅ parziale | controllo dei tipi e impacchettamento completo per Android e iOS; **non ancora provata su un telefono** (serve la development build del passo 6.2) |

I controlli automatici girano su GitHub a ogni modifica (`.github/workflows/ci.yml`).

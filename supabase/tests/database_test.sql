-- Test del database Clessi: percorso completo farmacia → vetrina → cliente → ritiro,
-- più i controlli di sicurezza. Si esegue con run_local.sh su un database di prova.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'TEST FALLITO: %', msg; end if; raise notice 'ok  %', msg; end $$;
create function pg_temp.fails(q text, pattern text, msg text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ilike '%' || pattern || '%' then raise notice 'ok  %', msg; return; end if;
    raise exception 'TEST FALLITO: % (errore diverso: %)', msg, sqlerrm;
  end;
  raise exception 'TEST FALLITO: % (nessun errore)', msg;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;
set client_min_messages = notice;

-- Utenti di prova
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'titolare@farmacia.test', '{"full_name":"Mario Rossi","terms_accepted":true}'),
 ('00000000-0000-0000-0000-00000000000b', 'altro@negozio.test',     '{"full_name":"Luca Bianchi","terms_accepted":true}'),
 ('00000000-0000-0000-0000-00000000000c', 'giulia@cliente.test',    '{"full_name":"Giulia","terms_accepted":true}'),
 ('00000000-0000-0000-0000-00000000000d', 'admin@clessi.test',      '{"full_name":"Admin","terms_accepted":true}'),
 ('00000000-0000-0000-0000-00000000000e', 'senza@termini.test',     '{"full_name":"Pippo"}');
update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-00000000000d';
select pg_temp.ok((select count(*) from public.profiles) = 5, 'profilo creato alla registrazione');

-- ---------------- Titolare: registra la farmacia ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.fails($$select public.register_business('farmacia','Farmacia Prova Snc','Farmacia Prova','01234567890','Mario Rossi','Via Roma 1','Roma','00100','RM','Lun–Sab 9–19',null,null,41.9,12.46,true)$$,
  'Partita IVA non valida', 'partita IVA sbagliata rifiutata');
select pg_temp.fails($$select public.register_business('farmacia','Farmacia Prova Snc','Farmacia Prova','01234567897','Mario Rossi','Via Roma 1','Roma','00100','RM','x',null,null,41.9,12.46,false)$$,
  'condizioni', 'senza accettare le condizioni non si registra');
create temp table ids as select public.register_business('farmacia','Farmacia Prova Snc','Farmacia Prova','01234567897','Mario Rossi','Via Roma 1','Roma','00100','RM','Lun–Sab 9–19',null,null,41.9,12.46,true) as b1;
grant select on ids to public;
select pg_temp.ok((select status from public.businesses) = 'pending', 'nuovo negozio in attesa di verifica');
select pg_temp.fails($$update public.businesses set status = 'approved'$$, 'permission denied', 'il negozio non si approva da solo');
select pg_temp.fails($$select public.admin_set_business_status((select b1 from ids), 'approved')$$, 'Solo Clessi', 'solo Clessi approva');
update public.businesses set pickup_hours = 'Lun–Ven 9–20';
select pg_temp.ok((select pickup_hours from public.businesses) = 'Lun–Ven 9–20', 'il titolare modifica gli orari');

-- ---------------- Clessi approva, Stripe attivo ----------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select public.admin_set_business_status((select b1 from ids), 'approved', null);
reset role;
set role service_role;
select public.service_set_stripe_account((select b1 from ids), 'acct_test_1');
select public.service_update_stripe_status('acct_test_1', true, true);
reset role;
select pg_temp.ok((select status = 'approved' and stripe_charges_enabled from public.businesses), 'negozio approvato e pagamenti attivi');

-- ---------------- Titolare: importa dal gestionale ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
create temp table imp as select public.import_lots((select b1 from ids), jsonb_build_array(
  jsonb_build_object('ean','8001234567890','name','Magnesio + B6 60 cpr','category','integratori','lot','L24B07','expiry',(current_date + 90)::text,'quantity',5,'price_cents',1290),
  jsonb_build_object('ean','012345678','name','Tachipirina 500','lot','T1','expiry',(current_date + 90)::text,'quantity',10,'price_cents',500),
  jsonb_build_object('ean','8001234567891','name','Crema viso','category','cosmesi','lot','C1','expiry',(current_date + 10)::text,'quantity',2,'price_cents',2400),
  jsonb_build_object('ean','8001234567892','name','Senza scadenza','lot','X','quantity',2),
  jsonb_build_object('ean','8001234567893','name','Shampoo','category','igiene','lot','S1','expiry',(current_date + 400)::text,'quantity',3,'price_cents',900)
), 'magazzino.csv', 'Gestionale di prova', null, 'delta') as r;
grant select on imp to public;
select pg_temp.ok((select (r->>'rows_imported')::int = 4 and (r->>'rows_skipped')::int = 1 from imp), 'import: 4 righe buone, 1 scartata con il motivo');
select pg_temp.ok((select is_medicine from public.products where ean = '012345678'), 'il codice minsan è riconosciuto come medicinale');
select pg_temp.ok((select lots from public.expiry_overview((select b1 from ids)) where bucket = 'da_1_a_6_mesi') = 2, 'panoramica: 2 lotti tra 1 e 6 mesi');
select pg_temp.ok((select lots from public.expiry_overview((select b1 from ids)) where bucket = 'entro_30_giorni') = 1, 'panoramica: 1 lotto entro 30 giorni');

-- ---------------- Vetrina ----------------
select pg_temp.fails($$select public.publish_lot((select l.id from public.lots l join public.products p on p.id = l.product_id where p.ean = '012345678'), 300)$$, 'medicinali', 'i medicinali non vanno in vetrina');
select pg_temp.fails($$select public.publish_lot((select l.id from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567891'), 1000)$$, 'troppo vicina', 'scadenza sotto i 30 giorni rifiutata');
select pg_temp.fails($$select public.publish_lot((select l.id from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567893'), 500)$$, 'troppo lontana', 'scadenza oltre i 6 mesi rifiutata');
select pg_temp.fails($$select public.publish_lot((select l.id from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567890'), 1290)$$, 'sotto il prezzo pieno', 'prezzo riservato deve essere più basso');
create temp table off as select public.publish_lot((select l.id from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567890'), 990) as o1;
grant select on off to public;
select pg_temp.ok((select lowest_30d_cents from public.offers) = 1290, 'Omnibus: prezzo più basso 30 giorni registrato');
select pg_temp.fails($$update public.lots set quantity = 999$$, 'permission denied', 'la giacenza non si cambia a mano');

-- ---------------- Visitatore senza account ----------------
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select pg_temp.ok((select count(*) from public.search_offers(41.9, 12.46, 10)) = 1, 'il visitatore trova 1 offerta vicina');
select pg_temp.ok((select available from public.search_offers(41.9, 12.46, 10)) = 5, 'pezzi disponibili: 5');
select pg_temp.ok((select count(*) from public.search_offers(45.46, 9.19, 10)) = 0, 'a Milano nessuna offerta (troppo lontano)');
select pg_temp.ok((select count(*) from public.search_offers(null, null, 10, null, 'magnesio')) = 1, 'ricerca per nome');
select pg_temp.ok((select count(*) from public.lots) = 0, 'il visitatore non vede il magazzino');
select pg_temp.ok((select count(*) from public.businesses) = 0, 'il visitatore non vede i dati riservati del negozio');
select pg_temp.ok((select offers from public.public_businesses()) = 1, 'elenco negozi con numero di offerte');
select pg_temp.fails($$select public.create_order('[{"offer_id":"00000000-0000-0000-0000-000000000000","quantity":1}]')$$, 'Accedi', 'serve un account per prenotare');

-- ---------------- Altro negozio: non vede e non tocca ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select pg_temp.ok((select count(*) from public.lots) = 0, 'un altro negozio non vede questo magazzino');
select pg_temp.fails($$select public.publish_lot((select l.id from public.lots l limit 1), 100)$$, 'non trovato', 'un altro negozio non pubblica');
select pg_temp.fails($$select public.import_lots((select b1 from ids), '[]'::jsonb)$$, 'Non fai parte', 'un altro negozio non importa');

-- ---------------- Cliente: prenota ----------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select pg_temp.fails(format($$select public.create_order('[{"offer_id":"%s","quantity":1}]')$$, (select o1 from off)), 'termini', 'senza termini accettati non si prenota');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select pg_temp.fails(format($$select public.create_order('[{"offer_id":"%s","quantity":6}]')$$, (select o1 from off)), 'solo 5', 'non si prenotano più pezzi di quelli disponibili');
create temp table o as select public.create_order(format('[{"offer_id":"%s","quantity":2}]', (select o1 from off))::jsonb) as r;
grant select on o to public;
select pg_temp.ok((select (r->>'total_cents')::int = 1980 and (r->>'commission_cents')::int = 238 from o), 'totale 19,80 € e commissione 12% = 2,38 €');
select pg_temp.ok((select available from public.search_offers(41.9, 12.46, 10)) = 3, 'dopo la prenotazione restano 3 pezzi');
select pg_temp.ok((select count(*) from public.orders) = 1, 'il cliente vede il suo ordine');
select pg_temp.fails($$update public.orders set status = 'collected'$$, 'permission denied', 'il cliente non cambia lo stato da solo');
select pg_temp.fails($$select public.service_payment_held('pi_x')$$, 'permission denied', 'il cliente non conferma pagamenti');
select pg_temp.fails(format($$select public.release_order('%s', 'cancelled', 'customer', 'x')$$, (select r->>'order_id' from o)), 'permission denied', 'la funzione interna di rilascio non è richiamabile');

-- ---------------- Stripe conferma il blocco sulla carta ----------------
reset role; set role service_role;
select public.service_attach_payment_intent((select (r->>'order_id')::uuid from o), 'pi_test_1');
select public.service_payment_held('pi_test_1');
reset role;
select pg_temp.ok((select status = 'reserved' and pickup_deadline > now() + interval '47 hours' from public.orders), 'ordine prenotato, ritiro entro 48 ore');

-- ---------------- Farmacia: prepara e consegna ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.ok((select count(*) from public.orders) = 1, 'la farmacia vede l''ordine');
select public.mark_ready((select (r->>'order_id')::uuid from o));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select pg_temp.fails(format($$select public.lookup_pickup('%s')$$, (select r->>'pickup_code' from o)), 'non valido', 'un altro negozio non può ritirare il codice');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.ok((select (public.lookup_pickup('CLESSI:' || replace(r->>'pickup_code', '-', ''))->>'payment_intent') = 'pi_test_1' from o), 'codice dal QR riconosciuto');
reset role; set role service_role;
select public.service_complete_pickup((select (r->>'order_id')::uuid from o));
reset role;
select pg_temp.ok((select quantity = 3 and reserved = 0 from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567890'), 'dopo il ritiro: 3 in magazzino, 0 bloccati');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.ok((select net_cents from public.business_earnings((select b1 from ids))) = 1742, 'incasso netto del mese: 17,42 €');
select pg_temp.fails(format($$select public.lookup_pickup('%s')$$, (select r->>'pickup_code' from o)), 'già ritirato', 'lo stesso codice non si usa due volte');

-- ---------------- Esaurito, annullamento, scadenza ----------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
create temp table o2 as select public.create_order(format('[{"offer_id":"%s","quantity":3}]', (select o1 from off))::jsonb) as r;
grant select on o2 to public;
reset role;
select pg_temp.ok((select status from public.offers) = 'sold_out', 'tutti i pezzi prenotati: offerta esaurita');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select pg_temp.ok((select count(*) from public.search_offers(41.9, 12.46, 10)) = 0, 'l''offerta esaurita sparisce dalla ricerca');
select pg_temp.ok((select public.cancel_order((r->>'order_id')::uuid, 'Ho cambiato idea') = '' from o2), 'il cliente annulla');
reset role;
select pg_temp.ok((select status from public.offers) = 'active' and (select reserved from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567890') = 0, 'annullato: pezzi liberati, offerta di nuovo attiva');

set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
create temp table o3 as select public.create_order(format('[{"offer_id":"%s","quantity":1}]', (select o1 from off))::jsonb) as r;
grant select on o3 to public;
reset role;
update public.orders set stripe_payment_intent_id = 'pi_test_3', status = 'reserved', pickup_deadline = now() - interval '1 minute' where id = (select (r->>'order_id')::uuid from o3);
set role service_role;
select pg_temp.ok((select payment_intent from public.service_expire_due()) = 'pi_test_3', 'ritiro non fatto in 48 ore: ordine scaduto, pagamento da sbloccare');
reset role;
select pg_temp.ok((select status from public.orders where id = (select (r->>'order_id')::uuid from o3)) = 'expired', 'stato: scaduto');

-- ---------------- Nuova importazione con meno pezzi di quelli prenotati ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
create temp table o4 as select public.create_order(format('[{"offer_id":"%s","quantity":2}]', (select o1 from off))::jsonb) as r;
grant select on o4 to public;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
create temp table imp2 as select public.import_lots((select b1 from ids), jsonb_build_array(
  jsonb_build_object('ean','8001234567890','lot','L24B07','expiry',(current_date + 90)::text,'quantity',1)), 'oggi.csv', null, null, 'snapshot') as r;
grant select on imp2 to public;
select pg_temp.ok((select jsonb_array_length(r->'warnings') = 1 from imp2), 'avviso: in magazzino meno pezzi di quelli prenotati');
reset role;
select pg_temp.ok((select quantity = 2 from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567890'), 'i pezzi prenotati restano garantiti');
select pg_temp.ok((select quantity = 0 from public.lots l join public.products p on p.id = l.product_id where p.ean = '8001234567893'), 'snapshot: il lotto non più nel file va a zero');

-- ---------------- Il lotto esce dalla finestra ----------------
update public.lots set expiry_date = current_date + 20 from public.products p where p.id = product_id and p.ean = '8001234567890';
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select pg_temp.ok((select public.cancel_order((r->>'order_id')::uuid) is not null from o4), 'annullare funziona anche se il lotto è ormai sotto i 30 giorni');
reset role;
select pg_temp.ok((select status from public.offers) = 'withdrawn', 'e l''offerta esce dalla vetrina da sola');

-- ---------------- Sicurezza dei profili ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select pg_temp.fails($$update public.profiles set is_admin = true where id = auth.uid()$$, 'permission denied', 'nessuno si nomina amministratore');
select pg_temp.fails($$select public.admin_stats()$$, 'Solo Clessi', 'i numeri della piattaforma solo a Clessi');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select pg_temp.ok((select (public.admin_stats()->>'orders_collected_30d')::int = 1), 'Clessi vede i numeri della piattaforma');
reset role;
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'service\_%' or p.proname in ('release_order','new_pickup_code'))), 'nessuna funzione di servizio richiamabile dalle app');

-- ---------------- Area farmacia: gruppo di lavoro ----------------
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.ok((select count(*) >= 1 and bool_or(role = 'owner') from public.business_team((select b1 from ids))), 'il titolare vede il gruppo di lavoro');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select pg_temp.ok((select count(*) = 0 from public.business_team((select b1 from ids))), 'un cliente non vede il personale del negozio');
select pg_temp.fails($$select public.admin_clear_stripe_error(gen_random_uuid())$$, 'Solo Clessi', 'solo Clessi chiude gli errori Stripe');
reset role;

-- =====================================================================
-- Clessi · logica e regole di accesso
--
-- Le operazioni che toccano soldi o magazzino passano solo da queste funzioni:
-- le app non possono scrivere direttamente ordini o quantità.
-- Le funzioni "service" sono chiamate solo dalle funzioni server (Edge Functions)
-- con la chiave di servizio, mai dalle app.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Negozi
-- ---------------------------------------------------------------------
create or replace function public.register_business(
  p_kind public.business_kind, p_legal_name text, p_display_name text, p_vat text, p_owner_name text,
  p_address text, p_city text, p_postal_code text, p_province text, p_pickup_hours text,
  p_email text default null, p_phone text default null, p_lat double precision default null, p_lng double precision default null,
  p_terms_accepted boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'Serve un account' using errcode = '42501'; end if;
  if not coalesce(p_terms_accepted, false) then raise exception 'Serve accettare le condizioni per le attività'; end if;
  if not public.vat_ok(p_vat) then raise exception 'Partita IVA non valida'; end if;
  insert into public.businesses (kind, legal_name, display_name, vat_number, owner_name, address, city, postal_code, province,
                                 pickup_hours, email, phone, lat, lng, terms_accepted_at)
  values (p_kind, trim(p_legal_name), trim(p_display_name), p_vat, trim(p_owner_name), trim(p_address), trim(p_city), p_postal_code, p_province,
          coalesce(nullif(trim(p_pickup_hours), ''), 'Lun–Sab 8:30–19:30'), p_email, p_phone, p_lat, p_lng, now())
  returning id into b;
  insert into public.business_members (business_id, user_id, role) values (b, auth.uid(), 'owner');
  return b;
end $$;

-- Aggiungere un collega (deve avere già un account)
create or replace function public.add_member(p_business uuid, p_email text, p_role public.member_role default 'staff')
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if not (public.is_owner(p_business) or public.is_admin()) then raise exception 'Solo il titolare può aggiungere colleghi' using errcode = '42501'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'Nessun account con questa email: chiedi al collega di registrarsi prima'; end if;
  insert into public.business_members (business_id, user_id, role) values (p_business, u, p_role)
  on conflict (business_id, user_id) do update set role = excluded.role;
end $$;

create or replace function public.admin_set_business_status(p_business uuid, p_status public.business_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo Clessi' using errcode = '42501'; end if;
  update public.businesses set status = p_status, status_note = p_note,
         approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end
   where id = p_business;
  if p_status <> 'approved' then
    update public.offers set status = 'paused' where business_id = p_business and status in ('active','sold_out');
  end if;
end $$;

-- Stripe (solo funzioni server)
create or replace function public.service_set_stripe_account(p_business uuid, p_account text)
returns void language sql security definer set search_path = public as $$
  update public.businesses set stripe_account_id = p_account where id = p_business;
$$;
create or replace function public.service_update_stripe_status(p_account text, p_charges boolean, p_payouts boolean)
returns void language sql security definer set search_path = public as $$
  update public.businesses set stripe_charges_enabled = p_charges, stripe_payouts_enabled = p_payouts where stripe_account_id = p_account;
$$;

-- ---------------------------------------------------------------------
-- Importazione dal gestionale
-- p_rows: [{ean, name, category?, lot?, expiry:'YYYY-MM-DD', precision:'day'|'month', quantity, price_cents?, cost_cents?}]
-- p_mode: 'delta' aggiorna solo le righe del file; 'snapshot' considera il file l'intero magazzino
--         e azzera (tranne i pezzi prenotati) i lotti che non compaiono più.
-- ---------------------------------------------------------------------
create or replace function public.import_lots(
  p_business uuid, p_rows jsonb, p_file_name text default null, p_source text default null,
  p_column_map jsonb default null, p_mode text default 'delta')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  imp uuid; r jsonb; n int := 0; ok int := 0; v_skipped jsonb := '[]'::jsonb; v_warn jsonb := '[]'::jsonb;
  v_ean text; v_name text; v_cat public.category; v_exp date; v_prec public.expiry_precision; v_qty int;
  v_price int; v_cost int; v_lot text; pid uuid; lid uuid; v_res int; is_med boolean;
begin
  if not (public.is_member(p_business) or public.is_admin()) then raise exception 'Non fai parte di questo negozio' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Formato non valido'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'File troppo grande: massimo 20.000 righe per volta'; end if;
  if p_mode not in ('delta','snapshot') then raise exception 'Modalità non valida'; end if;

  insert into public.imports (business_id, file_name, source_system, column_map, mode, created_by)
  values (p_business, p_file_name, p_source, p_column_map, p_mode, auth.uid()) returning id into imp;

  for r in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    begin
      v_ean := regexp_replace(coalesce(r->>'ean', ''), '\D', '', 'g');
      v_name := nullif(trim(coalesce(r->>'name', '')), '');
      v_lot := upper(trim(coalesce(r->>'lot', '')));
      v_qty := floor((r->>'quantity')::numeric)::int;
      v_exp := (r->>'expiry')::date;
      v_prec := coalesce(nullif(r->>'precision', ''), 'day')::public.expiry_precision;
      v_price := nullif(r->>'price_cents', '')::int;
      v_cost := nullif(r->>'cost_cents', '')::int;
      v_cat := nullif(lower(r->>'category'), '')::public.category;
      if v_ean !~ '^[0-9]{8,14}$' then raise exception 'codice EAN/minsan non valido'; end if;
      if v_exp is null then raise exception 'scadenza mancante'; end if;
      if v_qty is null or v_qty < 0 then raise exception 'quantità non valida'; end if;
      if v_price is not null and v_price <= 0 then v_price := null; end if;
      -- I codici minsan/AIC (9 cifre che iniziano con 0) sono medicinali
      is_med := coalesce(v_cat = 'medicinale', false) or v_ean ~ '^0[0-9]{8}$';

      insert into public.products (ean, name, category, is_medicine, source)
      values (v_ean, coalesce(v_name, 'Prodotto ' || v_ean), case when is_med then 'medicinale' else v_cat end, is_med, 'gestionale')
      on conflict (ean) do update set
        name = case when public.products.reviewed then public.products.name else coalesce(excluded.name, public.products.name) end,
        category = case when public.products.reviewed then public.products.category else coalesce(excluded.category, public.products.category) end,
        is_medicine = public.products.is_medicine or excluded.is_medicine
      returning id into pid;

      select id, reserved into lid, v_res from public.lots
       where business_id = p_business and product_id = pid and lot_code = v_lot and expiry_date = v_exp for update;
      if lid is null then
        insert into public.lots (business_id, product_id, lot_code, expiry_date, expiry_precision, quantity, list_price_cents, cost_cents, import_id)
        values (p_business, pid, v_lot, v_exp, v_prec, v_qty, v_price, v_cost, imp);
      else
        if v_qty < v_res then
          v_warn := v_warn || jsonb_build_object('row', n, 'ean', v_ean, 'lot', v_lot,
            'msg', format('in magazzino %s pezzi ma %s sono prenotati online: controlla prima di vendere al banco', v_qty, v_res));
        end if;
        update public.lots set quantity = greatest(v_qty, v_res), expiry_precision = v_prec,
               list_price_cents = coalesce(v_price, list_price_cents), cost_cents = coalesce(v_cost, cost_cents),
               import_id = imp, last_seen_at = now()
         where id = lid;
      end if;
      ok := ok + 1;
    exception when others then
      if jsonb_array_length(v_skipped) < 200 then
        v_skipped := v_skipped || jsonb_build_object('row', n, 'ean', r->>'ean', 'msg', sqlerrm);
      end if;
    end;
  end loop;

  if p_mode = 'snapshot' and ok > 0 then
    update public.lots set quantity = reserved, last_seen_at = last_seen_at
     where business_id = p_business and (import_id is distinct from imp) and quantity > reserved;
  end if;

  update public.imports set rows_total = n, rows_imported = ok, rows_skipped = n - ok, skipped = v_skipped where id = imp;
  return jsonb_build_object('import_id', imp, 'rows_total', n, 'rows_imported', ok, 'rows_skipped', n - ok,
                            'skipped', v_skipped, 'warnings', v_warn);
end $$;

-- Panoramica scadenze per il negozio: valore a prezzo pieno (o di costo se manca)
create or replace function public.expiry_overview(p_business uuid)
returns table (bucket text, lots int, pieces int, value_cents bigint)
language sql stable security definer set search_path = public as $$
  with s as (select window_min_days mn, window_max_days mx from public.settings),
  l as (
    select l.*, (l.expiry_date - current_date) as d, p.is_medicine
      from public.lots l join public.products p on p.id = l.product_id
     where l.business_id = p_business and l.quantity > 0
       and (public.is_member(p_business) or public.is_admin()))
  select b.bucket, count(l.id)::int, coalesce(sum(l.quantity), 0)::int,
         coalesce(sum(l.quantity::bigint * coalesce(l.list_price_cents, l.cost_cents, 0)), 0)
    from (values (1,'scaduti'),(2,'entro_30_giorni'),(3,'da_1_a_6_mesi'),(4,'oltre_6_mesi')) b(ord, bucket)
    cross join s
    left join l on case
      when l.d < 0 then 1 when l.d < s.mn then 2 when l.d <= s.mx then 3 else 4 end = b.ord
   group by b.ord, b.bucket order by b.ord
$$;

-- ---------------------------------------------------------------------
-- Vetrina
-- ---------------------------------------------------------------------
create or replace function public.publish_lot(p_lot uuid, p_price_cents int, p_full_price_cents int default null, p_max_quantity int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.lots; o uuid; v_full int;
begin
  select * into l from public.lots where id = p_lot;
  if l.id is null or not (public.is_member(l.business_id) or public.is_admin()) then raise exception 'Lotto non trovato' using errcode = '42501'; end if;
  v_full := coalesce(p_full_price_cents, l.list_price_cents);
  if v_full is null then raise exception 'Manca il prezzo pieno: indicalo per pubblicare'; end if;
  if p_price_cents is null or p_price_cents >= v_full then raise exception 'Il prezzo riservato deve essere sotto il prezzo pieno'; end if;
  insert into public.offers (business_id, lot_id, product_id, price_cents, full_price_cents, max_quantity, status)
  values (l.business_id, l.id, l.product_id, p_price_cents, v_full, p_max_quantity, 'active')
  on conflict (lot_id) do update set price_cents = excluded.price_cents, full_price_cents = excluded.full_price_cents,
     max_quantity = excluded.max_quantity, status = 'active', published_at = now()
  returning id into o;
  return o;
end $$;

-- Ogni notte: fuori dalla vetrina i lotti entrati negli ultimi 30 giorni
create or replace function public.service_withdraw_out_of_window()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.offers o set status = 'withdrawn'
    from public.lots l, public.settings s
   where l.id = o.lot_id and o.status in ('active','sold_out','paused')
     and (l.expiry_date - current_date) < s.window_min_days;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Ricerca per i clienti (anche senza account)
-- ---------------------------------------------------------------------
create or replace function public.search_offers(
  p_lat double precision default null, p_lng double precision default null, p_radius_km double precision default 25,
  p_category public.category default null, p_q text default null, p_business uuid default null,
  p_ids uuid[] default null, p_limit int default 50, p_offset int default 0)
returns table (
  offer_id uuid, product_id uuid, ean text, name text, brand text, category public.category, image_url text, info jsonb,
  lot_code text, expiry_date date, expiry_precision public.expiry_precision,
  price_cents int, full_price_cents int, lowest_30d_cents int, available int,
  business_id uuid, business_name text, business_kind public.business_kind, address text, city text,
  lat double precision, lng double precision, pickup_hours text, distance_km double precision)
language sql stable security definer set search_path = public as $$
  select o.id, p.id, p.ean, p.name, p.brand, p.category, p.image_url, p.info,
         l.lot_code, l.expiry_date, l.expiry_precision,
         o.price_cents, o.full_price_cents, o.lowest_30d_cents,
         least(l.quantity - l.reserved, coalesce(o.max_quantity, 2147483647)),
         b.id, b.display_name, b.kind, b.address, b.city, b.lat, b.lng, b.pickup_hours,
         case when p_lat is null or b.lat is null then null else
           6371 * 2 * asin(sqrt(power(sin(radians(b.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(b.lat)) * power(sin(radians(b.lng - p_lng) / 2), 2))) end as dist
    from public.offers o
    join public.lots l on l.id = o.lot_id
    join public.products p on p.id = o.product_id
    join public.businesses b on b.id = o.business_id
    cross join public.settings s
   where o.status = 'active' and b.status = 'approved' and b.stripe_charges_enabled
     and not p.is_medicine
     and (l.expiry_date - current_date) between s.window_min_days and s.window_max_days
     and l.quantity - l.reserved > 0
     and (p_category is null or p.category = p_category)
     and (p_business is null or b.id = p_business)
     and (p_ids is null or o.id = any(p_ids))
     and (p_q is null or trim(p_q) = '' or
          (p.name || ' ' || coalesce(p.brand,'') || ' ' || b.display_name) ilike '%' || trim(p_q) || '%')
     and (p_lat is null or b.lat is null or
          6371 * 2 * asin(sqrt(power(sin(radians(b.lat - p_lat) / 2), 2) +
            cos(radians(p_lat)) * cos(radians(b.lat)) * power(sin(radians(b.lng - p_lng) / 2), 2))) <= p_radius_km)
   order by dist nulls last, l.expiry_date
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
$$;

create or replace function public.public_businesses(p_lat double precision default null, p_lng double precision default null, p_radius_km double precision default 25)
returns table (business_id uuid, name text, kind public.business_kind, address text, city text, lat double precision, lng double precision,
               pickup_hours text, offers int, distance_km double precision)
language sql stable security definer set search_path = public as $$
  select b.id, b.display_name, b.kind, b.address, b.city, b.lat, b.lng, b.pickup_hours,
         (select count(*)::int from public.search_offers(null, null, 25, null, null, b.id, null, 200, 0)),
         case when p_lat is null or b.lat is null then null else
           6371 * 2 * asin(sqrt(power(sin(radians(b.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(b.lat)) * power(sin(radians(b.lng - p_lng) / 2), 2))) end as dist
    from public.businesses b
   where b.status = 'approved' and b.stripe_charges_enabled
   order by dist nulls last
$$;

-- ---------------------------------------------------------------------
-- Ordini
-- ---------------------------------------------------------------------

-- 1) Il cliente crea l'ordine: i pezzi vengono bloccati subito (R3).
--    p_items: [{offer_id, quantity}] — tutti dello stesso negozio.
--    Restituisce i dati per creare il pagamento con Stripe.
create or replace function public.create_order(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  st public.settings; it jsonb; o public.offers; l public.lots; p public.products; b public.businesses;
  bid uuid; ord uuid; tot int := 0; q int; avail int; code text; cname text; bps int; n int := 0;
begin
  if auth.uid() is null then raise exception 'Accedi per prenotare' using errcode = '42501'; end if;
  if (select terms_accepted_at from public.profiles where id = auth.uid()) is null then
    raise exception 'Accetta termini e informativa privacy per prenotare';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 20 then
    raise exception 'Carrello non valido';
  end if;
  select * into st from public.settings;
  -- un cliente non può tenere bloccati troppi ordini insieme
  if (select count(*) from public.orders where customer_id = auth.uid() and status in ('pending_payment','reserved','ready')) >= 5 then
    raise exception 'Hai già 5 prenotazioni aperte: ritirale o annullale prima di farne altre';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into o from public.offers where id = (it->>'offer_id')::uuid;
    if o.id is null or o.status <> 'active' then raise exception 'Un prodotto non è più disponibile'; end if;
    if bid is null then bid := o.business_id; elsif bid <> o.business_id then raise exception 'Un ordine può contenere prodotti di un solo negozio'; end if;
  end loop;
  select * into b from public.businesses where id = bid;
  if b.status <> 'approved' or not b.stripe_charges_enabled then raise exception 'Questo negozio al momento non accetta prenotazioni'; end if;
  bps := coalesce(b.commission_bps, st.commission_bps);
  select nullif(trim(full_name), '') into cname from public.profiles where id = auth.uid();

  code := public.new_pickup_code();
  insert into public.orders (pickup_code, customer_id, customer_name, business_id, total_cents, commission_cents, payment_deadline)
  values (code, auth.uid(), coalesce(cname, 'Cliente'), bid, 1, 0, now() + make_interval(mins => st.payment_timeout_minutes))
  returning id into ord;

  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'quantity')::int;
    if q is null or q < 1 or q > 20 then raise exception 'Quantità non valida'; end if;
    select * into o from public.offers where id = (it->>'offer_id')::uuid;
    select * into l from public.lots where id = o.lot_id for update;   -- blocca il lotto: niente doppie vendite
    select * into p from public.products where id = l.product_id;
    if p.is_medicine then raise exception 'I medicinali non sono in vendita'; end if;
    if (l.expiry_date - current_date) not between st.window_min_days and st.window_max_days then
      raise exception '% non è più prenotabile', p.name;
    end if;
    avail := least(l.quantity - l.reserved, coalesce(o.max_quantity, 2147483647));
    if q > avail then raise exception 'Di % sono rimasti solo % pezzi', p.name, greatest(avail, 0); end if;
    update public.lots set reserved = reserved + q where id = l.id;
    insert into public.order_items (order_id, offer_id, lot_id, product_id, product_name, lot_code, expiry_date, quantity, unit_price_cents, full_price_cents)
    values (ord, o.id, l.id, p.id, p.name, l.lot_code, l.expiry_date, q, o.price_cents, o.full_price_cents);
    tot := tot + q * o.price_cents; n := n + 1;
  end loop;

  update public.orders set total_cents = tot, commission_cents = round(tot * bps / 10000.0) where id = ord;
  return jsonb_build_object('order_id', ord, 'pickup_code', code, 'total_cents', tot,
    'commission_cents', round(tot * bps / 10000.0)::int, 'stripe_account_id', b.stripe_account_id, 'business_name', b.display_name);
end $$;

create or replace function public.service_attach_payment_intent(p_order uuid, p_pi text)
returns void language sql security definer set search_path = public as $$
  update public.orders set stripe_payment_intent_id = p_pi where id = p_order and status = 'pending_payment';
$$;

-- 2) Stripe conferma che l'importo è bloccato sulla carta: parte il tempo di ritiro (R5)
create or replace function public.service_payment_held(p_pi text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ord uuid;
begin
  update public.orders set status = 'reserved', reserved_at = now(),
         pickup_deadline = now() + make_interval(hours => (select hold_hours from public.settings))
   where stripe_payment_intent_id = p_pi and status = 'pending_payment'
  returning id into ord;
  return ord;
end $$;

-- Libera i pezzi bloccati di un ordine (uso interno)
create or replace function public.release_order(p_order uuid, p_status public.order_status, p_by text, p_reason text)
returns text language plpgsql security definer set search_path = public as $$
declare pi text; it record;
begin
  update public.orders set status = p_status, cancelled_at = now(), cancelled_by = p_by, cancel_reason = p_reason
   where id = p_order and status in ('pending_payment','reserved','ready')
  returning stripe_payment_intent_id into pi;
  if not found then return null; end if;
  for it in select lot_id, sum(quantity) q from public.order_items where order_id = p_order group by lot_id loop
    update public.lots set reserved = greatest(reserved - it.q, 0) where id = it.lot_id;
  end loop;
  return coalesce(pi, '');
end $$;
revoke all on function public.release_order(uuid, public.order_status, text, text) from public, anon, authenticated;

-- Se la creazione del pagamento fallisce subito, l'ordine si annulla e i pezzi tornano liberi
create or replace function public.service_release_order(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.release_order(p_order, 'payment_failed', 'system', p_reason); end $$;

-- Dati per le notifiche: a chi mandarle
create or replace function public.service_order_contacts(p_order uuid)
returns table (customer_id uuid, push_token text, business_name text, pickup_code text, pickup_deadline timestamptz)
language sql stable security definer set search_path = public as $$
  select o.customer_id, t.token, b.display_name, o.pickup_code, o.pickup_deadline
    from public.orders o join public.businesses b on b.id = o.business_id
    left join public.push_tokens t on t.user_id = o.customer_id
   where o.id = p_order
$$;

-- Prima di eliminare un account: annulla le prenotazioni aperte
create or replace function public.service_cancel_open_orders(p_user uuid)
returns table (order_id uuid, payment_intent text)
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in select id, stripe_payment_intent_id pi from public.orders
            where customer_id = p_user and status in ('pending_payment','reserved','ready') loop
    perform public.release_order(o.id, 'cancelled', 'customer', 'Account eliminato');
    order_id := o.id; payment_intent := o.pi; return next;
  end loop;
end $$;

create or replace function public.service_payment_failed(p_pi text)
returns void language plpgsql security definer set search_path = public as $$
declare ord uuid;
begin
  select id into ord from public.orders where stripe_payment_intent_id = p_pi and status = 'pending_payment';
  if ord is not null then perform public.release_order(ord, 'payment_failed', 'system', 'Pagamento non riuscito'); end if;
end $$;

-- 3) Annullamento: cliente (suo ordine), negozio (suoi ordini) o Clessi.
--    Restituisce il pagamento Stripe da sbloccare.
create or replace function public.cancel_order(p_order uuid, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders; who text;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null then raise exception 'Ordine non trovato'; end if;
  if o.customer_id = auth.uid() then who := 'customer';
  elsif public.is_member(o.business_id) then who := 'business';
  elsif public.is_admin() then who := 'admin';
  else raise exception 'Ordine non trovato' using errcode = '42501'; end if;
  if o.status not in ('pending_payment','reserved','ready') then raise exception 'Questo ordine non si può più annullare'; end if;
  return public.release_order(p_order, 'cancelled', who, p_reason);
end $$;

-- 4) Il negozio prepara il prodotto
create or replace function public.mark_ready(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null or not (public.is_member(o.business_id) or public.is_admin()) then raise exception 'Ordine non trovato' using errcode = '42501'; end if;
  if o.status <> 'reserved' then raise exception 'L''ordine non è in attesa di preparazione'; end if;
  update public.orders set status = 'ready', ready_at = now() where id = p_order;
end $$;

-- 5) Ritiro al banco: il negozio legge il QR o scrive il codice.
--    Questa funzione controlla soltanto; l'addebito lo fa la funzione server, poi chiama service_complete_pickup.
create or replace function public.lookup_pickup(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; c text := upper(regexp_replace(coalesce(p_code,''), '^CLESSI:', '', 'i'));
begin
  if length(c) = 8 then c := substr(c, 1, 4) || '-' || substr(c, 5, 4); end if;
  select * into o from public.orders where pickup_code = c;
  if o.id is null or not (public.is_member(o.business_id) or public.is_admin()) then
    raise exception 'Codice non valido per questo negozio';
  end if;
  if o.status = 'collected' then raise exception 'Ordine già ritirato il %', to_char(o.collected_at at time zone 'Europe/Rome', 'DD/MM HH24:MI'); end if;
  if o.status not in ('reserved','ready') then raise exception 'Ordine non ritirabile (stato: %)', o.status; end if;
  return jsonb_build_object('order_id', o.id, 'number', o.number, 'customer_name', o.customer_name, 'total_cents', o.total_cents,
    'payment_intent', o.stripe_payment_intent_id, 'business_id', o.business_id,
    'items', (select jsonb_agg(jsonb_build_object('name', product_name, 'lot', lot_code, 'quantity', quantity)) from public.order_items where order_id = o.id));
end $$;

create or replace function public.service_complete_pickup(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare it record;
begin
  update public.orders set status = 'collected', collected_at = now() where id = p_order and status in ('reserved','ready');
  if not found then raise exception 'Ordine non ritirabile'; end if;
  for it in select lot_id, sum(quantity) q from public.order_items where order_id = p_order group by lot_id loop
    update public.lots set reserved = greatest(reserved - it.q, 0), quantity = greatest(quantity - it.q, 0) where id = it.lot_id;
  end loop;
end $$;

-- 6) Ogni pochi minuti: pagamenti mai completati e ritiri scaduti (R5).
--    Restituisce i pagamenti Stripe da sbloccare.
create or replace function public.service_expire_due()
returns table (order_id uuid, payment_intent text)
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in select id, stripe_payment_intent_id pi from public.orders
            where (status = 'pending_payment' and payment_deadline < now())
               or (status in ('reserved','ready') and pickup_deadline < now())
            for update skip locked loop
    perform public.release_order(o.id, 'expired', 'system', 'Non ritirato in tempo');
    order_id := o.id; payment_intent := o.pi; return next;
  end loop;
end $$;

create or replace function public.service_set_stripe_error(p_order uuid, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.orders set stripe_sync_error = p_error where id = p_order;
$$;

-- Incassi del negozio, mese per mese
create or replace function public.business_earnings(p_business uuid)
returns table (month date, orders int, gross_cents bigint, commission_cents bigint, net_cents bigint)
language sql stable security definer set search_path = public as $$
  select date_trunc('month', collected_at at time zone 'Europe/Rome')::date, count(*)::int,
         sum(total_cents)::bigint, sum(commission_cents)::bigint, sum(total_cents - commission_cents)::bigint
    from public.orders
   where business_id = p_business and status = 'collected'
     and (public.is_member(p_business) or public.is_admin())
   group by 1 order by 1 desc
$$;

-- Numeri per il pannello Clessi
create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo Clessi' using errcode = '42501'; end if;
  return jsonb_build_object(
    'businesses_pending', (select count(*) from public.businesses where status = 'pending'),
    'businesses_approved', (select count(*) from public.businesses where status = 'approved'),
    'offers_active', (select count(*) from public.offers where status = 'active'),
    'orders_open', (select count(*) from public.orders where status in ('reserved','ready')),
    'orders_collected_30d', (select count(*) from public.orders where status = 'collected' and collected_at > now() - interval '30 days'),
    'gmv_30d_cents', (select coalesce(sum(total_cents),0) from public.orders where status = 'collected' and collected_at > now() - interval '30 days'),
    'commission_30d_cents', (select coalesce(sum(commission_cents),0) from public.orders where status = 'collected' and collected_at > now() - interval '30 days'),
    'stripe_errors', (select count(*) from public.orders where stripe_sync_error is not null),
    'customers', (select count(*) from public.profiles));
end $$;

-- =====================================================================
-- Regole di accesso (Row Level Security)
-- =====================================================================
alter table public.settings enable row level security;
alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.products enable row level security;
alter table public.imports enable row level security;
alter table public.lots enable row level security;
alter table public.offers enable row level security;
alter table public.offer_price_history enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.favorites enable row level security;
alter table public.push_tokens enable row level security;
alter table public.stripe_events enable row level security;

create policy settings_read on public.settings for select using (true);
create policy settings_admin on public.settings for update using (public.is_admin());

create policy profiles_self on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_self_upd on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- nessuno diventa amministratore da solo
create or replace function public.guard_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin is distinct from old.is_admin and not (public.is_admin() or current_user in ('service_role','postgres','supabase_admin')) then
    raise exception 'Non consentito' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger t_profile_guard before update on public.profiles for each row execute function public.guard_profile();

-- I dati completi del negozio li vedono i suoi membri e Clessi; i clienti usano search_offers/public_businesses
create policy businesses_members on public.businesses for select using (public.is_member(id) or public.is_admin());
create policy businesses_update on public.businesses for update using (public.is_owner(id) or public.is_admin());
create policy businesses_admin_del on public.businesses for delete using (public.is_admin());

create policy members_read on public.business_members for select using (user_id = auth.uid() or public.is_member(business_id) or public.is_admin());
create policy members_owner_del on public.business_members for delete using ((public.is_owner(business_id) and user_id <> auth.uid()) or public.is_admin());

create policy products_read on public.products for select using (true);
create policy products_admin on public.products for all using (public.is_admin()) with check (public.is_admin());

create policy imports_members on public.imports for select using (public.is_member(business_id) or public.is_admin());

create policy lots_members on public.lots for select using (public.is_member(business_id) or public.is_admin());
create policy lots_members_upd on public.lots for update using (public.is_member(business_id) or public.is_admin());

create policy offers_members on public.offers for select using (public.is_member(business_id) or public.is_admin());
create policy offers_members_upd on public.offers for update using (public.is_member(business_id) or public.is_admin())
  with check (public.is_member(business_id) or public.is_admin());
create policy offers_members_del on public.offers for delete using (public.is_member(business_id) or public.is_admin());

create policy price_history_members on public.offer_price_history for select
  using (exists (select 1 from public.offers o where o.id = offer_id and (public.is_member(o.business_id) or public.is_admin())));

create policy orders_read on public.orders for select using (customer_id = auth.uid() or public.is_member(business_id) or public.is_admin());
create policy order_items_read on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = auth.uid() or public.is_member(o.business_id) or public.is_admin())));
create policy order_events_read on public.order_events for select
  using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = auth.uid() or public.is_member(o.business_id) or public.is_admin())));

create policy favorites_own on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_own on public.push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- stripe_events: nessuna regola = accessibile solo dal server

-- Le colonne dei lotti che contano per il magazzino non si cambiano a mano dalle app
revoke update on public.lots from anon, authenticated;
grant update (list_price_cents, cost_cents) on public.lots to authenticated;
revoke update on public.offers from anon, authenticated;
grant update (price_cents, full_price_cents, max_quantity, status) on public.offers to authenticated;
revoke update on public.businesses from anon, authenticated;
grant update (display_name, email, phone, address, city, postal_code, province, lat, lng, pickup_hours, opening_hours, owner_name, legal_name)
  on public.businesses to authenticated;
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone, marketing_consent, analytics_consent, terms_accepted_at) on public.profiles to authenticated;
-- solo Clessi modifica lo stato dei negozi (dalla funzione admin_set_business_status)
-- Ordini, importazioni e storico si scrivono solo dalle funzioni qui sopra
revoke insert, update, delete on public.orders, public.order_items, public.order_events, public.imports,
  public.offer_price_history, public.stripe_events, public.business_members from anon, authenticated;
revoke insert, delete on public.lots, public.offers, public.businesses, public.profiles, public.settings from anon, authenticated;
revoke update on public.settings from anon;
grant delete on public.offers, public.business_members to authenticated;   -- ritirare un'offerta, togliere un collega (con le regole sopra)
revoke all on public.stripe_events from anon, authenticated;

-- Le funzioni "service_" le può chiamare solo il server
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'service\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
revoke all on function public.new_pickup_code() from public, anon, authenticated;
-- funzioni dei trigger: non servono alle app
revoke all on function public.guard_business_update(), public.guard_product(), public.guard_offer(), public.guard_profile(),
  public.log_offer_price(), public.sync_offer_from_lot(), public.log_order_event(), public.on_auth_user_created() from public, anon, authenticated;

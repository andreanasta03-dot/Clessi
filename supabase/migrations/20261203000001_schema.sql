-- =====================================================================
-- Clessi · schema del database (Supabase / PostgreSQL 15+)
--
-- Chi vende è il negozio (farmacia, parafarmacia, negozio di integratori).
-- Clessi è l'intermediario: mostra le offerte, incassa con Stripe Connect
-- e trattiene la commissione. I medicinali non sono mai in vendita.
--
-- Regole di prodotto (valgono ovunque, anche se un'app sbaglia):
--   R1  in vetrina solo lotti tra 30 e 182 giorni dalla scadenza
--   R2  mai medicinali
--   R3  mai più pezzi di quelli liberi nel lotto
--   R4  prezzo riservato sempre sotto il prezzo pieno
--   R5  prenotazione valida 48 ore, poi scade e l'importo si sblocca
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipi
-- ---------------------------------------------------------------------
create type public.category as enum (
  'integratori','cosmesi','dispositivi','infanzia','igiene','alimenti','erboristeria','veterinaria','medicinale');
create type public.business_kind as enum ('farmacia','parafarmacia','integratori','erboristeria');
create type public.business_status as enum ('pending','approved','suspended','rejected');
create type public.member_role as enum ('owner','staff');
create type public.offer_status as enum ('active','paused','sold_out','withdrawn');
create type public.order_status as enum ('pending_payment','reserved','ready','collected','cancelled','expired','payment_failed');
create type public.expiry_precision as enum ('day','month');

-- ---------------------------------------------------------------------
-- Impostazioni della piattaforma (una riga)
-- ---------------------------------------------------------------------
create table public.settings (
  id boolean primary key default true check (id),
  commission_bps int not null default 1200 check (commission_bps between 0 and 5000),  -- 1200 = 12%
  window_min_days int not null default 30,
  window_max_days int not null default 182,
  hold_hours int not null default 48,
  payment_timeout_minutes int not null default 30
);
insert into public.settings default values;

-- ---------------------------------------------------------------------
-- Profili utente (clienti, personale dei negozi, amministratori Clessi)
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  is_admin boolean not null default false,
  marketing_consent boolean not null default false,
  analytics_consent boolean not null default false,
  terms_accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Negozi
-- ---------------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  kind public.business_kind not null,
  legal_name text not null check (length(trim(legal_name)) > 1),
  display_name text not null check (length(trim(display_name)) > 1),
  vat_number text not null check (vat_number ~ '^[0-9]{11}$'),
  owner_name text not null,
  email text,
  phone text,
  address text not null,
  city text not null,
  postal_code text,
  province text,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  pickup_hours text not null default 'Lun–Sab 8:30–19:30',
  opening_hours jsonb,                         -- es. {"mon":[["08:30","19:30"]], ...}
  status public.business_status not null default 'pending',
  status_note text,
  approved_at timestamptz,
  stripe_account_id text unique,
  stripe_charges_enabled boolean not null default false,
  stripe_payouts_enabled boolean not null default false,
  commission_bps int check (commission_bps between 0 and 5000),   -- se vuota vale quella della piattaforma
  terms_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index businesses_vat_address on public.businesses (vat_number, lower(address));

create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index business_members_user on public.business_members(user_id);

-- ---------------------------------------------------------------------
-- Catalogo prodotti (condiviso tra i negozi, chiave EAN)
-- ---------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  ean text not null unique check (ean ~ '^[0-9]{8,14}$'),
  name text not null,
  brand text,
  category public.category,
  is_medicine boolean not null default false,
  image_url text,
  info jsonb not null default '[]'::jsonb,     -- [["Ingredienti","..."],["Modo d'uso","..."]]
  source text not null default 'gestionale' check (source in ('gestionale','catalogo','manuale')),
  reviewed boolean not null default false,     -- controllato da Clessi
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_name_fts on public.products using gin (to_tsvector('italian', name || ' ' || coalesce(brand,'')));

-- ---------------------------------------------------------------------
-- Importazioni dal gestionale e lotti in magazzino
-- ---------------------------------------------------------------------
create table public.imports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  file_name text,
  source_system text,                          -- nome del gestionale, se noto
  column_map jsonb,                            -- quale colonna del file è quale dato
  mode text not null default 'snapshot' check (mode in ('snapshot','delta')),
  rows_total int not null default 0,
  rows_imported int not null default 0,
  rows_skipped int not null default 0,
  skipped jsonb not null default '[]'::jsonb,  -- righe scartate con il motivo (max 200)
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index imports_business on public.imports(business_id, created_at desc);

create table public.lots (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id),
  lot_code text not null default '',           -- '' quando il gestionale non ha il lotto
  expiry_date date not null,                   -- con solo mese e anno: il primo del mese (prudente)
  expiry_precision public.expiry_precision not null default 'day',
  quantity int not null check (quantity >= 0),
  reserved int not null default 0 check (reserved >= 0),   -- pezzi bloccati da ordini aperti
  list_price_cents int check (list_price_cents > 0),
  cost_cents int check (cost_cents >= 0),
  import_id uuid references public.imports(id) on delete set null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, product_id, lot_code, expiry_date),
  check (reserved <= quantity)
);
create index lots_business_expiry on public.lots(business_id, expiry_date);

-- ---------------------------------------------------------------------
-- Offerte in vetrina (una per lotto)
-- ---------------------------------------------------------------------
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  lot_id uuid not null unique references public.lots(id) on delete cascade,
  product_id uuid not null references public.products(id),
  price_cents int not null check (price_cents > 0),
  full_price_cents int not null check (full_price_cents > 0),
  lowest_30d_cents int,                        -- Omnibus: prezzo più basso degli ultimi 30 giorni
  max_quantity int check (max_quantity > 0),   -- facoltativo: quanti pezzi del lotto mettere in vetrina
  status public.offer_status not null default 'active',
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (price_cents < full_price_cents)       -- R4
);
create index offers_business on public.offers(business_id, status);

create table public.offer_price_history (
  id bigserial primary key,
  offer_id uuid not null references public.offers(id) on delete cascade,
  price_cents int not null,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Ordini
-- ---------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigserial unique,                     -- numero leggibile: C-1001
  pickup_code text not null unique,            -- es. K7QM-4R2T, nel QR
  customer_id uuid references auth.users(id) on delete set null,
  customer_name text,                          -- copia per il negozio (resta anche se l'account si elimina)
  business_id uuid not null references public.businesses(id),
  status public.order_status not null default 'pending_payment',
  total_cents int not null check (total_cents > 0),
  commission_cents int not null check (commission_cents >= 0),
  currency text not null default 'eur',
  stripe_payment_intent_id text unique,
  payment_deadline timestamptz not null,       -- entro quando completare il pagamento
  pickup_deadline timestamptz,                 -- entro quando ritirare (dopo il blocco della carta)
  reserved_at timestamptz,
  ready_at timestamptz,
  collected_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text check (cancelled_by in ('customer','business','admin','system')),
  cancel_reason text,
  stripe_sync_error text,                      -- se Stripe non ha risposto: da riprovare dal pannello Clessi
  created_at timestamptz not null default now()
);
create index orders_customer on public.orders(customer_id, created_at desc);
create index orders_business on public.orders(business_id, status, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  offer_id uuid references public.offers(id) on delete set null,
  lot_id uuid not null references public.lots(id),
  product_id uuid not null references public.products(id),
  product_name text not null,
  lot_code text not null,
  expiry_date date not null,
  quantity int not null check (quantity > 0),
  unit_price_cents int not null check (unit_price_cents > 0),
  full_price_cents int not null
);
create index order_items_order on public.order_items(order_id);

create table public.order_events (
  id bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  status public.order_status not null,
  actor uuid,
  note text,
  at timestamptz not null default now()
);

create table public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  offer_id uuid not null references public.offers(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, offer_id)
);

create table public.push_tokens (
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  platform text,
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);

-- Eventi Stripe già elaborati (i webhook possono arrivare due volte)
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Funzioni di aiuto
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.business_members where business_id = b and user_id = auth.uid())
$$;

create or replace function public.is_owner(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.business_members where business_id = b and user_id = auth.uid() and role = 'owner')
$$;

create or replace function public.vat_ok(v text) returns boolean
language plpgsql immutable as $$
declare s int := 0; d int; i int;
begin
  if v !~ '^[0-9]{11}$' then return false; end if;
  for i in 1..10 loop
    d := substr(v, i, 1)::int;
    if i % 2 = 0 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d;
  end loop;
  return (10 - s % 10) % 10 = substr(v, 11, 1)::int;
end $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger t_businesses_updated before update on public.businesses for each row execute function public.touch_updated_at();
create trigger t_products_updated before update on public.products for each row execute function public.touch_updated_at();
create trigger t_lots_updated before update on public.lots for each row execute function public.touch_updated_at();
create trigger t_offers_updated before update on public.offers for each row execute function public.touch_updated_at();

-- Profilo creato in automatico alla registrazione
create or replace function public.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, terms_accepted_at, marketing_consent)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          case when (new.raw_user_meta_data->>'terms_accepted')::boolean then now() end,
          coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean, false))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger t_auth_user_created after insert on auth.users for each row execute function public.on_auth_user_created();

-- Un negozio non può modificare da solo stato, Stripe o commissione
create or replace function public.guard_business_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() or current_user in ('service_role','postgres','supabase_admin') then return new; end if;
  if new.status is distinct from old.status or new.approved_at is distinct from old.approved_at
     or new.stripe_account_id is distinct from old.stripe_account_id
     or new.stripe_charges_enabled is distinct from old.stripe_charges_enabled
     or new.stripe_payouts_enabled is distinct from old.stripe_payouts_enabled
     or new.commission_bps is distinct from old.commission_bps
     or new.vat_number is distinct from old.vat_number then
    raise exception 'Questi dati li modifica solo Clessi' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger t_business_guard before update on public.businesses for each row execute function public.guard_business_update();

-- Prodotti: i medicinali non diventano mai offerte; il nome resta quello del catalogo se già controllato
create or replace function public.guard_product() returns trigger language plpgsql as $$
begin
  if new.category = 'medicinale' then new.is_medicine := true; end if;
  return new;
end $$;
create trigger t_product_guard before insert or update on public.products for each row execute function public.guard_product();

-- Regole R1–R4 su ogni offerta, anche se scritta direttamente
create or replace function public.guard_offer() returns trigger
language plpgsql security definer set search_path = public as $$
declare l public.lots; p public.products; st public.settings; days int;
begin
  select * into l from public.lots where id = new.lot_id;
  select * into p from public.products where id = l.product_id;
  select * into st from public.settings;
  if l.business_id <> new.business_id then raise exception 'Il lotto non è di questo negozio'; end if;
  new.product_id := l.product_id;
  if p.is_medicine then raise exception 'I medicinali non si possono mettere in vetrina' using errcode = 'P0001'; end if;
  if new.status in ('active','sold_out') then
    days := l.expiry_date - current_date;
    if days < st.window_min_days or days > st.window_max_days then
      -- chi la pubblica o la riattiva riceve un errore chiaro;
      -- un aggiornamento automatico (ordine annullato, nuova importazione) la toglie dalla vetrina
      if tg_op = 'INSERT' or old.status not in ('active','sold_out') or new.price_cents <> old.price_cents then
        if days < st.window_min_days then raise exception 'Scadenza troppo vicina: servono almeno % giorni', st.window_min_days using errcode = 'P0001'; end if;
        raise exception 'Scadenza troppo lontana: in vetrina vanno i prodotti fino a 6 mesi' using errcode = 'P0001';
      end if;
      new.status := 'withdrawn';
    elsif l.quantity - l.reserved <= 0 then new.status := 'sold_out';
    elsif new.status = 'sold_out' then new.status := 'active';
    end if;
  end if;
  if tg_op = 'INSERT' or new.price_cents <> old.price_cents then
    -- Omnibus: prezzo più basso degli ultimi 30 giorni (o il prezzo pieno se non ci sono stati sconti)
    new.lowest_30d_cents := least(new.full_price_cents, coalesce(
      (select min(h.price_cents) from public.offer_price_history h where h.offer_id = new.id and h.at > now() - interval '30 days'),
      new.full_price_cents));
  end if;
  return new;
end $$;
create trigger t_offer_guard before insert or update on public.offers for each row execute function public.guard_offer();

create or replace function public.log_offer_price() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.price_cents <> old.price_cents then
    insert into public.offer_price_history (offer_id, price_cents) values (new.id, new.price_cents);
  end if;
  return new;
end $$;
create trigger t_offer_price after insert or update on public.offers for each row execute function public.log_offer_price();

-- Se il lotto cambia (nuova importazione) l'offerta si aggiorna: esaurita o di nuovo disponibile
create or replace function public.sync_offer_from_lot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- guard_offer ricalcola lo stato: esaurita, di nuovo disponibile o fuori finestra
  update public.offers set status = status where lot_id = new.id and status in ('active','sold_out');
  return new;
end $$;
create trigger t_lot_sync after update of quantity, reserved on public.lots for each row execute function public.sync_offer_from_lot();

create or replace function public.new_pickup_code() returns text language plpgsql as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int; b bytea;
begin
  loop
    b := gen_random_bytes(8); c := '';
    for i in 0..7 loop
      c := c || substr(a, (get_byte(b, i) % 32) + 1, 1);
      if i = 3 then c := c || '-'; end if;
    end loop;
    exit when not exists(select 1 from public.orders where pickup_code = c);
  end loop;
  return c;
end $$;

create or replace function public.log_order_event() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    insert into public.order_events (order_id, status, actor) values (new.id, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger t_order_event after insert or update on public.orders for each row execute function public.log_order_event();

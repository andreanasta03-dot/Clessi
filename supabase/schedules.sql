-- Pianificazione automatica (da eseguire UNA volta nel SQL Editor di Supabase,
-- dopo aver pubblicato le funzioni e salvato i due segreti qui sotto nel Vault).
--
-- 1) Nel SQL Editor:
--    select vault.create_secret('https://<ID-PROGETTO>.supabase.co', 'project_url');
--    select vault.create_secret('<lo stesso valore di CRON_SECRET>', 'cron_secret');
-- 2) Poi esegui questo file.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Ogni 5 minuti: prenotazioni scadute (importo sbloccato) e offerte fuori finestra
select cron.schedule('clessi-expire-orders', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/expire-orders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb)
$$);

-- Ogni notte alle 3: pulizia degli eventi Stripe più vecchi di 90 giorni
select cron.schedule('clessi-cleanup', '0 3 * * *', $$
  delete from public.stripe_events where received_at < now() - interval '90 days'
$$);

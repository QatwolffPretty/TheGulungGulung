-- Run AFTER deploying Edge Function. Replace placeholders in SQL editor; never commit real values.
create extension if not exists pg_cron;
create extension if not exists pg_net;
-- Supabase Vault is available in hosted projects. Use a random secret of >=32 bytes.
select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co/functions/v1/notify-order','tgg_notify_url');
select vault.create_secret('REPLACE_WITH_YOUR_RANDOM_WEBHOOK_SECRET','tgg_notify_secret');
-- Retry pending notifications every minute. Same secret as TGG_NOTIFY_SECRET in Edge Functions.
select cron.schedule('tgg-notify-retry','* * * * *',$$
 select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='tgg_notify_url' limit 1),
   headers := jsonb_build_object('Content-Type','application/json','x-tgg-secret',(select decrypted_secret from vault.decrypted_secrets where name='tgg_notify_secret' limit 1)),
   body := '{}'::jsonb,
   timeout_milliseconds := 20000
 );
$$);

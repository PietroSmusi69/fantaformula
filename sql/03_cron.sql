create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
create or replace function ff.schedule_site(site text, secret_value text) returns void language plpgsql security invoker as $$
declare sid uuid;
begin
 select id into sid from vault.secrets where name='ff_job';
 if sid is null then perform vault.create_secret(secret_value,'ff_job');
 else perform vault.update_secret(sid,secret_value); end if;
 perform cron.schedule('ff-sync','*/30 * * * *',format($task$
   select net.http_post(url:=%L, headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='ff_job')),body:='{}'::jsonb,timeout_milliseconds:=100000);
 $task$,site||'/api/cron'));
 update ff.league set scheduled=true;
end $$;
revoke all on function ff.schedule_site(text,text) from public,anon,authenticated;

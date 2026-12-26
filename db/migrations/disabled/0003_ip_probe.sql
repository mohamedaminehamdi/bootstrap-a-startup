-- THROWAWAY probe, DISABLED: files in db/migrations/disabled/ are never applied (not by the dev shim; check the Gen 3
-- tooling too, docs/DEPLOY.md "Client-IP probe"). Owner: deploy prep. Run once on the PREVIEW backend, then drop it with
-- 0004_drop_ip_probe.sql. Never leave it live.
-- Question it settles (STATUS.md): can SQL behind the Gen 3 Data API see the client IP? PostgREST would pass the request
-- headers as the setting request.headers (JSON, lower-case names). Only a hop the CDN adds can be trusted: the client can
-- send its own X-Forwarded-For first entry.
-- Admin token only. Returns header NAMES and the IP-like headers only, never the other values (apikey, cookies).

create function private.ip_probe(p_admin_token text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  raw text := current_setting('request.headers', true);
  h jsonb;
begin
  if not private.is_admin(p_admin_token) then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  begin
    h := nullif(raw, '')::jsonb;
  exception when others then
    h := null;
  end;
  if jsonb_typeof(h) is distinct from 'object' then h := null; end if;
  return jsonb_build_object(
    'headersSetting', case when raw is null then 'missing' when h is null then 'not-json' else 'json' end,
    'headerNames', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(h) k), '[]'),
    'ipHeaders', coalesce((select jsonb_object_agg(lower(key), value) from jsonb_each_text(h)
      where lower(key) in ('x-forwarded-for', 'x-real-ip', 'forwarded', 'true-client-ip', 'cloudfront-viewer-address',
                           'x-amzn-remote-ip', 'x-client-ip')), '{}'),
    'requestSettings', coalesce((select jsonb_agg(name order by name) from pg_catalog.pg_settings where name like 'request.%'), '[]'),
    'connectionAddr', host(inet_client_addr())
  );
end $$;

create function public.ip_probe(p_admin_token text) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.ip_probe(p_admin_token) $$;

revoke all on function private.ip_probe(text) from public;
revoke all on function public.ip_probe(text) from public;
grant execute on function private.ip_probe(text) to anon;
grant execute on function public.ip_probe(text) to anon;

-- 0001_init: schemas, settings and ping. Owner: server builder (architect wrote this version); add 0002+ for pages,
-- forecasts, visits, signups, reports and the RPCs in src/contracts/api.ts.
-- Runs on Amplify Gen 3 (Postgres 17, roles anon/authenticated already exist) and on PGlite in dev (the shim creates the roles).
-- Pattern for every RPC (aws-amplify skill, backend-auth-grants-rls.md):
--   public.<fn>  security invoker, set search_path = '', just calls private.<fn>   -> served at /rest/rpc/<fn>
--   private.<fn> security definer, set search_path = '', every name schema-qualified -> not served
--   revoke all ... from public; grant execute on both to anon. anon gets NO table grants. RLS on every table, no policies.
-- Never put a secret in a migration: the repo is public.

create schema if not exists private;
grant usage on schema private to anon;

-- New functions are executable by PUBLIC by default in Postgres; each function grants exactly instead.
alter default privileges revoke execute on functions from public;

create table private.settings (
  key   text primary key,
  value jsonb not null
);
alter table private.settings enable row level security;
-- admin_token_hash is set by hand once per environment, never here:
--   insert into private.settings values ('admin_token_hash', to_jsonb(encode(sha256(convert_to('<token>', 'UTF8')), 'hex')));
insert into private.settings (key, value) values ('publishing_enabled', 'true');

create function private.ping() returns jsonb
  language sql security definer set search_path = ''
as $$ select jsonb_build_object('ok', true, 'now', to_jsonb(clock_timestamp())) $$;

create function public.ping() returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.ping() $$;

revoke all on function private.ping() from public;
revoke all on function public.ping() from public;
grant execute on function private.ping() to anon;
grant execute on function public.ping() to anon;

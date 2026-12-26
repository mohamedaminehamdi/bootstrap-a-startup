-- Drops the throwaway client-IP probe (0003_ip_probe.sql). Owner: deploy prep. Steps: docs/DEPLOY.md "Client-IP probe".
drop function if exists public.ip_probe(text);
drop function if exists private.ip_probe(text);

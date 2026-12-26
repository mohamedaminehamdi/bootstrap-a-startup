-- 0002_pages: published test pages, frozen forecasts, visits, sign-ups, reports, and every RPC in src/contracts/api.ts.
-- Owner: server builder. Numbers mirror RULES in src/contracts/api.ts; db/rpc.test.ts checks the behaviour against them.
-- Pattern (see 0001): public.<fn> security invoker -> private.<fn> security definer; search_path ''; anon gets execute on
-- those two only; tables live in schema private (never served), RLS on, no policies, no grants.
-- Every function here writes or may write, so all stay VOLATILE: the Data API runs a POST to a stable function read-only.
-- Client IP: the Gen 3 docs (backend-data-api*.md, 21 Dec 2026) do not say request headers reach SQL. PostgREST exposes
-- current_setting('request.headers', true), but x-forwarded-for there is client-settable, so no per-IP rule is built on it.
-- The defence is the approval gate, the caps below and the server-timed 5 s rule (amendment fix 6).

insert into private.settings (key, value) values
  ('stranger_publish_until', '"2027-01-14T08:00:00Z"'),
  ('showcase_latest_end', '"2027-02-13T07:59:59Z"');

-- ---------- tables ----------

create table private.forecasts (
  id uuid primary key default gen_random_uuid(),
  draft jsonb not null,
  frozen_at timestamptz not null default clock_timestamp()
);

create table private.pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  title text not null,
  showcase boolean not null,
  template_version integer not null,
  copy_a jsonb not null,
  copy_b jsonb not null,
  fp_a text not null,
  fp_b text not null,
  forecast_id uuid not null unique references private.forecasts (id),
  owner_token_hash text not null,
  salt text not null,
  published_at timestamptz not null default clock_timestamp(),
  approved_at timestamptz,
  expires_at timestamptz,
  taken_down_at timestamptz,
  hidden boolean not null default false,
  needs_review boolean not null default false,
  reviewed_at timestamptz
);
create index pages_published_at on private.pages (published_at);

-- One row per visitor per page: the first view fixes the variant (sticky) and the source.
create table private.visitors (
  page_id uuid not null references private.pages (id) on delete cascade,
  visitor_id text not null,
  variant text not null check (variant in ('A', 'B')),
  source text not null,
  first_at timestamptz not null default now(),
  flagged boolean not null,
  voided boolean not null default false,
  primary key (page_id, visitor_id)
);
create index visitors_page_time on private.visitors (page_id, first_at);

-- email_hash = sha256(page salt || lower(trim(email))), set to null when the page ends. Never a plain email.
create table private.signups (
  id bigint generated always as identity primary key,
  page_id uuid not null references private.pages (id) on delete cascade,
  visitor_id text not null,
  variant text check (variant in ('A', 'B')),
  source text,
  email_hash text,
  at timestamptz not null default now(),
  counted boolean not null,
  voided boolean not null default false,
  unique (page_id, email_hash)
);
create index signups_page_time on private.signups (page_id, at);

create table private.reports (
  page_id uuid not null references private.pages (id) on delete cascade,
  visitor_id text not null,
  reason text not null,
  details text not null,
  at timestamptz not null default now(),
  primary key (page_id, visitor_id)
);

alter table private.forecasts enable row level security;
alter table private.pages enable row level security;
alter table private.visitors enable row level security;
alter table private.signups enable row level security;
alter table private.reports enable row level security;

-- ---------- immutability: no code path may change a frozen forecast, or a page's copy after publishing ----------

create function private.forbid_change() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if tg_table_name = 'forecasts' then
    raise exception using errcode = 'P0001', message = 'not-allowed', detail = 'A frozen forecast cannot be changed.';
  end if;
  if new.copy_a is distinct from old.copy_a or new.copy_b is distinct from old.copy_b
     or new.fp_a is distinct from old.fp_a or new.fp_b is distinct from old.fp_b
     or new.forecast_id is distinct from old.forecast_id or new.template_version is distinct from old.template_version
     or new.showcase is distinct from old.showcase or new.slug is distinct from old.slug then
    raise exception using errcode = 'P0001', message = 'not-allowed', detail = 'A frozen forecast and published copy cannot be changed.';
  end if;
  return new;
end $$;
create trigger forecasts_frozen before update on private.forecasts for each row execute function private.forbid_change();
create trigger pages_copy_frozen before update on private.pages for each row execute function private.forbid_change();

-- ---------- helpers (called only from the security definer functions below; anon cannot execute them) ----------

create function private.fail(code text, detail text default '') returns void
  language plpgsql set search_path = ''
as $$ begin raise exception using errcode = 'P0001', message = code, detail = detail; end $$;

create function private.iso(t timestamptz) returns text
  language sql stable set search_path = ''
as $$ select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

create function private.setting(k text) returns jsonb
  language sql stable set search_path = ''
as $$ select value from private.settings where key = k $$;

create function private.sha(s text) returns text
  language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(s, 'UTF8')), 'hex') $$;

/** 64 hex characters from two v4 UUIDs (gen_random_uuid uses the strong RNG): 244 random bits, no extension needed. */
create function private.token() returns text
  language sql volatile set search_path = ''
as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

create function private.is_admin(tok text) returns boolean
  language sql stable set search_path = ''
as $$ select tok is not null and private.setting('admin_token_hash') = to_jsonb(private.sha(tok)) $$;

-- Mirrors TEXT_RULES in src/contracts/template.ts, same order and messages (\b is \y in Postgres). DENY_SAMPLES test both.
create function private.text_problem(s text) returns text
  language sql immutable set search_path = ''
as $$
  select case
    when s ~ '[\u0001-\u001f\u007f]' then 'Use one line of plain text.'
    when s ~* '[<>]|&[a-z#0-9]+;' then 'Markup is not allowed.'
    when s ~ '@' then 'Email addresses are not allowed.'
    when s ~* '(https?://|www\.|\y[a-z0-9-]+\.(com|net|org|io|ai|app|co|dev|xyz|me|ly|info|biz|shop)\y)' then 'Links are not allowed.'
    when s ~* '\y(dot|d0t)\s*(com|net|org|io|ai|app|co)\y|[[(]\s*(\.|dot)\s*[])]' then 'Links are not allowed.'
    when s ~ '(\d[\s().-]?){7,}' then 'Long runs of digits are not allowed.'
    when s ~* '\y(password|passcode|log ?in|sign ?in|wallet|seed phrase|private key|verify (your )?account|bank (details|account)|card number|cvv|ssn|social security)\y'
      then 'This wording is not allowed on test pages.'
    when s ~* '\y(validated|proven|guaranteed?|risk[- ]free|number one|certified|official|world''?s (first|best|only)|the (first|only))\y|(^|\W)#1\y'
      then 'Claims like this are not allowed on test pages.'
  end
$$;

/** Trimmed text of a JSON string field, or fails with "<label>: <problem>". Caps mirror LIMITS. */
create function private.field(x jsonb, label text, lo integer, hi integer) returns text
  language plpgsql immutable set search_path = ''
as $$
declare
  v text;
  p text;
begin
  if jsonb_typeof(x) is distinct from 'string' then perform private.fail('invalid-copy', label || ': Fill this in as text.'); end if;
  v := btrim(x #>> '{}');
  p := case
    when char_length(v) < lo then format('Use at least %s characters.', lo)
    when char_length(v) > hi then format('Use at most %s characters.', hi)
    else private.text_problem(v)
  end;
  if p is not null then perform private.fail('invalid-copy', label || ': ' || p); end if;
  return v;
end $$;

/** Checks one page variant against the template rules and returns it rebuilt (trimmed, no extra keys). */
create function private.clean_copy(c jsonb, label text) returns jsonb
  language plpgsql immutable set search_path = ''
as $$
declare
  b jsonb := c -> 'benefits';
begin
  if jsonb_typeof(c) is distinct from 'object' or octet_length(c::text) > 16384 then
    perform private.fail('invalid-copy', label || ': The page copy is not in the expected shape.');
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(c) k) is distinct from
     array['audience', 'benefits', 'headline', 'price', 'productName', 'subhead'] then
    perform private.fail('invalid-copy', label || ': The page copy has missing or extra fields.');
  end if;
  if jsonb_typeof(b) is distinct from 'array' then perform private.fail('invalid-copy', label || '.benefits: Write exactly 3 benefits.'); end if;
  if jsonb_array_length(b) <> 3 then perform private.fail('invalid-copy', label || '.benefits: Write exactly 3 benefits.'); end if;
  return jsonb_build_object(
    'productName', private.field(c -> 'productName', label || '.productName', 2, 40),
    'headline', private.field(c -> 'headline', label || '.headline', 10, 90),
    'subhead', private.field(c -> 'subhead', label || '.subhead', 10, 200),
    'benefits', jsonb_build_array(
      private.field(b -> 0, label || '.benefits.0', 5, 120),
      private.field(b -> 1, label || '.benefits.1', 5, 120),
      private.field(b -> 2, label || '.benefits.2', 5, 120)),
    'audience', private.field(c -> 'audience', label || '.audience', 5, 120),
    'price', private.field(c -> 'price', label || '.price', 0, 40));
end $$;

/** The canonical fingerprint (skills/shared/fingerprint.mjs). Template id 'waitlist'. */
create function private.fingerprint(c jsonb, version integer) returns text
  language sql immutable set search_path = ''
as $$
  select private.sha(concat_ws(E'\n', 'waitlist', version::text, c ->> 'productName', c ->> 'headline', c ->> 'subhead',
    c -> 'benefits' ->> 0, c -> 'benefits' ->> 1, c -> 'benefits' ->> 2, c ->> 'audience', coalesce(c ->> 'price', '')))
$$;

/** A JSON number within [lo, hi] (whole numbers only when asked), else null. */
create function private.num(x jsonb, lo numeric, hi numeric, whole boolean default false) returns numeric
  language sql immutable set search_path = ''
as $$
  select case
    when jsonb_typeof(x) is distinct from 'number' then null
    when x::numeric < lo or x::numeric > hi then null
    when whole and x::numeric <> trunc(x::numeric) then null
    else x::numeric
  end
$$;

/** Checks the forecast draft (ForecastDraftSchema) and returns it rebuilt; its fingerprints must match the server's. */
create function private.clean_forecast(f jsonb, fp_a text, fp_b text) returns jsonb
  language plpgsql immutable set search_path = ''
as $$
declare
  r jsonb;
  reps jsonb := '[]';
  rates jsonb := '{}';
  v text;
  lo numeric; mid numeric; hi numeric;
  shown numeric; joined numeric;
begin
  if jsonb_typeof(f) is distinct from 'object' or octet_length(f::text) > 8192 then
    perform private.fail('bad-request', 'The forecast is not in the expected shape.');
  end if;
  if f -> 'fingerprints' ->> 'A' is distinct from fp_a or f -> 'fingerprints' ->> 'B' is distinct from fp_b then
    perform private.fail('fingerprint-mismatch', 'The forecast was made for different page copy. Run the forecast again.');
  end if;
  if jsonb_typeof(f -> 'model') is distinct from 'string' or char_length(btrim(f ->> 'model')) not between 1 and 80
     or private.num(f -> 'personaCount', 1, 100000, true) is null
     or private.num(f -> 'chanceBBeatsA', 0, 1) is null
     or private.num(f -> 'target', 0, 1) is null
     or coalesce(f ->> 'winner', '') not in ('A', 'B', 'none')
     or jsonb_typeof(f -> 'repeats') is distinct from 'array' then
    perform private.fail('bad-request', 'The forecast is not in the expected shape.');
  end if;
  if jsonb_array_length(f -> 'repeats') not between 1 and 5 then
    perform private.fail('bad-request', 'The forecast needs 1 to 5 repeats.');
  end if;
  for r in select jsonb_array_elements(f -> 'repeats') loop
    foreach v in array array['A', 'B'] loop
      shown := private.num(r -> v -> 'shown', 0, 100000, true);
      joined := private.num(r -> v -> 'joined', 0, 100000, true);
      if shown is null or joined is null then perform private.fail('bad-request', 'A forecast repeat is not in the expected shape.'); end if;
    end loop;
    reps := reps || jsonb_build_array(jsonb_build_object(
      'A', jsonb_build_object('shown', r -> 'A' -> 'shown', 'joined', r -> 'A' -> 'joined'),
      'B', jsonb_build_object('shown', r -> 'B' -> 'shown', 'joined', r -> 'B' -> 'joined')));
  end loop;
  foreach v in array array['A', 'B'] loop
    lo := private.num(f -> 'rates' -> v -> 'low', 0, 1);
    mid := private.num(f -> 'rates' -> v -> 'mid', 0, 1);
    hi := private.num(f -> 'rates' -> v -> 'high', 0, 1);
    if lo is null or mid is null or hi is null or lo > mid or mid > hi then
      perform private.fail('bad-request', 'A forecast range is not in the expected shape.');
    end if;
    rates := rates || jsonb_build_object(v, jsonb_build_object('low', lo, 'mid', mid, 'high', hi));
  end loop;
  return jsonb_build_object(
    'model', btrim(f ->> 'model'),
    'personaCount', f -> 'personaCount',
    'fingerprints', jsonb_build_object('A', fp_a, 'B', fp_b),
    'repeats', reps,
    'rates', rates,
    'chanceBBeatsA', f -> 'chanceBBeatsA',
    'winner', f -> 'winner',
    'target', f -> 'target');
end $$;

create function private.status(p private.pages) returns text
  language sql stable set search_path = ''
as $$
  select case
    when p.taken_down_at is not null then 'taken-down'
    when p.hidden then 'hidden'
    when p.approved_at is null then 'pending'
    when p.expires_at <= now() then 'ended'
    else 'live'
  end
$$;

create function private.ended_at(p private.pages) returns timestamptz
  language sql stable set search_path = ''
as $$ select coalesce(p.taken_down_at, case when p.expires_at <= now() then p.expires_at end) $$;

create function private.page(p_slug text) returns private.pages
  language sql stable set search_path = ''
as $$ select * from private.pages where slug = p_slug $$;

create function private.can_manage(p private.pages, tok text) returns boolean
  language sql stable set search_path = ''
as $$ select tok is not null and (p.owner_token_hash = private.sha(tok) or private.is_admin(tok)) $$;

/** Clean-up without cron: runs on publish, ping, stats and the admin list. */
create function private.sweep() returns void
  language plpgsql set search_path = ''
as $$
declare
  gone uuid[];
begin
  -- Pending pages nobody approved within RULES.pendingDays (7).
  with d as (
    delete from private.pages
    where approved_at is null and not showcase and published_at < now() - interval '7 days'
    returning forecast_id)
  select array_agg(forecast_id) into gone from d;
  delete from private.forecasts where id = any (gone);
  -- Ended pages keep their counts, never their email hashes (amendment fix 4).
  update private.signups s set email_hash = null
  from private.pages p
  where s.page_id = p.id and s.email_hash is not null and (p.taken_down_at is not null or p.expires_at <= now());
end $$;

/** Aggregates only: never emails or hashes. Shape = PageStatsSchema. */
create function private.stats(p private.pages) returns jsonb
  language sql stable set search_path = ''
as $$
  with v as (select * from private.visitors where page_id = p.id),
       s as (select * from private.signups where page_id = p.id),
       hits as (
         select source, variant, (first_at at time zone 'UTC')::date as day, 1 as views, 0 as signups from v where not flagged and not voided
         union all
         select source, variant, (at at time zone 'UTC')::date, 0, 1 from s where counted and not voided),
       by_variant as (select variant, sum(views) as views, sum(signups) as signups from hits group by variant),
       by_source as (select source, variant, sum(views) as views, sum(signups) as signups from hits group by source, variant),
       by_day as (select day, variant, sum(views) as views, sum(signups) as signups from hits group by day, variant)
  select jsonb_build_object(
    'slug', p.slug,
    'status', private.status(p),
    'showcase', p.showcase,
    'title', p.title,
    'publishedAt', private.iso(p.published_at),
    'approvedAt', private.iso(p.approved_at),
    'expiresAt', private.iso(p.expires_at),
    'endedAt', private.iso(private.ended_at(p)),
    'forecast', (select f.draft || jsonb_build_object('id', f.id, 'frozenAt', private.iso(f.frozen_at)) from private.forecasts f where f.id = p.forecast_id),
    'variants', jsonb_build_object(
      'A', (select jsonb_build_object('views', coalesce(sum(views), 0), 'signups', coalesce(sum(signups), 0)) from by_variant where variant = 'A'),
      'B', (select jsonb_build_object('views', coalesce(sum(views), 0), 'signups', coalesce(sum(signups), 0)) from by_variant where variant = 'B')),
    'bySource', (select coalesce(jsonb_agg(jsonb_build_object('source', source, 'variant', variant, 'views', views, 'signups', signups) order by source, variant), '[]') from by_source),
    'byDay', (select coalesce(jsonb_agg(jsonb_build_object('day', to_char(day, 'YYYY-MM-DD'), 'variant', variant, 'views', views, 'signups', signups) order by day, variant), '[]') from by_day),
    'flagged', jsonb_build_object(
      'views', (select count(*) from v where flagged and not voided),
      'signups', (select count(*) from s where not counted and not voided)),
    'voided', jsonb_build_object(
      'views', (select count(*) from v where voided),
      'signups', (select count(*) from s where voided)),
    'reports', (select count(*) from private.reports r where r.page_id = p.id))
$$;

-- ---------- RPCs (private twins) ----------

create function private.publish_page(p_title text, p_copy_a jsonb, p_copy_b jsonb, p_template_version integer, p_forecast jsonb,
  p_admin_token text, p_slug text, p_ends_at timestamptz) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  v_admin boolean := private.is_admin(p_admin_token);
  v_title text := btrim(p_title);
  v_a jsonb;
  v_b jsonb;
  v_draft jsonb;
  v_slug text;
  v_ends timestamptz;
  v_token text := private.token();
  f private.forecasts;
  p private.pages;
begin
  if private.setting('publishing_enabled') is distinct from 'true'::jsonb then
    perform private.fail('publishing-closed', 'Publishing is paused right now.');
  end if;
  if p_admin_token is not null and not v_admin then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  if not v_admin then
    if now() >= (private.setting('stranger_publish_until') #>> '{}')::timestamptz then
      perform private.fail('publishing-closed', 'New test pages are closed for this event.');
    end if;
    if p_slug is not null or p_ends_at is not null then
      perform private.fail('bad-request', 'Only the admin can pick a page address or an end date.');
    end if;
  end if;
  if v_title is null or char_length(v_title) not between 3 and 80 or v_title ~ '[\u0001-\u001f\u007f]' then
    perform private.fail('bad-request', 'title: Use 3 to 80 characters on one line.');
  end if;
  if p_template_version is distinct from 1 then
    perform private.fail('template-version', 'This page was made with an older page template. Reload and try again.');
  end if;
  v_a := private.clean_copy(p_copy_a, 'A');
  v_b := private.clean_copy(p_copy_b, 'B');
  v_draft := private.clean_forecast(p_forecast, private.fingerprint(v_a, 1), private.fingerprint(v_b, 1));

  perform pg_advisory_xact_lock(hashtextextended('publish_page', 0)); -- ponytail: one global lock; fine at 60 publishes an hour
  perform private.sweep();
  if not v_admin then
    if (select count(*) from private.pages where published_at > now() - interval '1 hour') >= 60 then
      perform private.fail('rate-limited', 'Too many test pages were published in the last hour. Try again later.');
    end if;
    if (select count(*) from private.pages
        where not showcase and taken_down_at is null and (approved_at is null or expires_at > now())) >= 20 then
      perform private.fail('cap-reached', 'The most test pages we can run at once are already running. Try again in a few days.');
    end if;
    v_slug := substr(private.token(), 1, 10);
  else
    v_slug := coalesce(p_slug, substr(private.token(), 1, 10));
    if v_slug !~ '^[a-z0-9-]{3,40}$' then perform private.fail('bad-request', 'slug: Use 3 to 40 lowercase letters, digits or dashes.'); end if;
    if exists (select 1 from private.pages x where x.slug = v_slug) then perform private.fail('bad-request', 'slug: That address is taken.'); end if;
    v_ends := coalesce(p_ends_at, now() + interval '14 days');
    if v_ends <= now() or v_ends > (private.setting('showcase_latest_end') #>> '{}')::timestamptz then
      perform private.fail('bad-request', 'ends_at: Pick an end date after now and no later than 12 Feb 2027.');
    end if;
  end if;

  -- The forecast is frozen first, by the server clock, and no function ever updates it (trigger forecasts_frozen).
  insert into private.forecasts (draft, frozen_at) values (v_draft, clock_timestamp()) returning * into f;
  insert into private.pages (slug, title, showcase, template_version, copy_a, copy_b, fp_a, fp_b, forecast_id,
    owner_token_hash, salt, published_at, approved_at, expires_at)
  values (v_slug, v_title, v_admin, 1, v_a, v_b, v_draft -> 'fingerprints' ->> 'A', v_draft -> 'fingerprints' ->> 'B', f.id,
    private.sha(v_token), private.token(), clock_timestamp(), case when v_admin then now() end, v_ends)
  returning * into p;

  return jsonb_build_object(
    'slug', p.slug,
    'status', case when v_admin then 'live' else 'pending' end,
    'ownerToken', v_token,
    'forecast', jsonb_build_object('id', f.id, 'frozenAt', private.iso(f.frozen_at)),
    'publishedAt', private.iso(p.published_at),
    'expiresAt', private.iso(p.expires_at));
end $$;

create function private.approve_page(p_admin_token text, p_slug text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages;
begin
  if not private.is_admin(p_admin_token) then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  p := private.page(p_slug);
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if private.status(p) = 'live' then
    return jsonb_build_object('slug', p.slug, 'status', 'live', 'expiresAt', private.iso(p.expires_at));
  end if;
  if private.status(p) <> 'pending' then perform private.fail('bad-request', 'Only a pending page can be approved.'); end if;
  update private.pages set approved_at = now(), expires_at = now() + interval '14 days' where id = p.id returning * into p;
  return jsonb_build_object('slug', p.slug, 'status', 'live', 'expiresAt', private.iso(p.expires_at));
end $$;

create function private.open_page(p_slug text, p_visitor_id text, p_source text, p_owner boolean) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages := private.page(p_slug);
  st text;
  v text;
  f private.forecasts;
begin
  if p_visitor_id is null or p_visitor_id !~ '^[A-Za-z0-9_-]{16,64}$' then perform private.fail('bad-request', 'Bad visitor id.'); end if;
  if p.id is null then return jsonb_build_object('status', 'unavailable'); end if;
  st := private.status(p);
  if st in ('ended', 'taken-down') then
    select * into f from private.forecasts where id = p.forecast_id;
    return jsonb_build_object('status', 'ended', 'endedAt', private.iso(private.ended_at(p)), 'final', case when st = 'ended' then
      jsonb_build_object(
        'title', p.title,
        'variants', private.stats(p) -> 'variants',
        'forecast', f.draft || jsonb_build_object('frozenAt', private.iso(f.frozen_at))) end);
  end if;
  if st <> 'live' then return jsonb_build_object('status', 'unavailable'); end if;

  if coalesce(p_owner, false) then
    v := case when random() < 0.5 then 'A' else 'B' end; -- the owner's device: shown, never counted
  else
    perform pg_advisory_xact_lock(hashtextextended(p.id::text, 0));
    select variant into v from private.visitors where page_id = p.id and visitor_id = p_visitor_id;
    if v is null then
      v := case when random() < 0.5 then 'A' else 'B' end;
      -- ponytail: 50,000 visitor rows per page is the storage ceiling (Basic pauses the backend at 1 GiB); past it, views are not stored
      if (select count(*) from (select 1 from private.visitors where page_id = p.id limit 50000) t) < 50000 then
        insert into private.visitors (page_id, visitor_id, variant, source, flagged)
        values (p.id, p_visitor_id, v,
          case when p_source ~ '^[a-z0-9-]{1,20}$' then p_source else 'direct' end,
          (select count(*) from private.visitors
           where page_id = p.id and not flagged and first_at > now() - interval '1 minute') >= 120);
      end if;
    end if;
  end if;
  return jsonb_build_object(
    'status', 'live',
    'variant', v,
    'copy', case when v = 'A' then p.copy_a else p.copy_b end,
    'fingerprint', case when v = 'A' then p.fp_a else p.fp_b end,
    'templateVersion', p.template_version,
    'expiresAt', private.iso(p.expires_at));
end $$;

create function private.join_waitlist(p_slug text, p_visitor_id text, p_email text, p_consent boolean, p_honeypot text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages := private.page(p_slug);
  v_email text := lower(btrim(p_email));
  v_hash text;
  vis private.visitors;
  v_counted boolean;
begin
  if p_visitor_id is null or p_visitor_id !~ '^[A-Za-z0-9_-]{16,64}$' then perform private.fail('bad-request', 'Bad visitor id.'); end if;
  if p_consent is not true then perform private.fail('bad-request', 'Tick the box to agree first.'); end if;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.fail('invalid-email', 'Check the email address.');
  end if;
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if private.status(p) <> 'live' then perform private.fail('not-live', 'This test is not taking sign-ups.'); end if;
  if coalesce(p_honeypot, '') <> '' then return jsonb_build_object('ok', true); end if; -- never tell a bot why

  perform pg_advisory_xact_lock(hashtextextended(p.id::text, 0));
  v_hash := private.sha(p.salt || v_email);
  if exists (select 1 from private.signups where page_id = p.id and email_hash = v_hash) then return jsonb_build_object('ok', true); end if;
  -- ponytail: 2,000 rows per page is the storage ceiling; RULES.signupsPerPage (500) is what counts
  if (select count(*) from private.signups where page_id = p.id) >= 2000 then return jsonb_build_object('ok', true); end if;

  select * into vis from private.visitors where page_id = p.id and visitor_id = p_visitor_id;
  -- Counts only after this visitor's own counted view, at least RULES.joinMinSeconds (5) earlier by the server clock,
  -- within RULES.signupsPerPagePerMinute (20) and RULES.signupsPerPage (500). Anything else is stored as flagged.
  v_counted := vis.page_id is not null and not vis.flagged and not vis.voided and vis.first_at <= now() - interval '5 seconds'
    and (select count(*) from private.signups where page_id = p.id and counted and at > now() - interval '1 minute') < 20
    and (select count(*) from private.signups where page_id = p.id and counted) < 500;
  insert into private.signups (page_id, visitor_id, variant, source, email_hash, counted)
  values (p.id, p_visitor_id, vis.variant, vis.source, v_hash, v_counted);
  return jsonb_build_object('ok', true);
end $$;

create function private.page_stats(p_slug text, p_token text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages := private.page(p_slug);
begin
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if not private.can_manage(p, p_token) then perform private.fail('not-allowed', 'This stats link is not valid.'); end if;
  perform private.sweep();
  return private.stats(p);
end $$;

create function private.take_down_page(p_slug text, p_token text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages := private.page(p_slug);
begin
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if not private.can_manage(p, p_token) then perform private.fail('not-allowed', 'This link cannot take the page down.'); end if;
  update private.pages set taken_down_at = coalesce(taken_down_at, now()) where id = p.id returning * into p;
  update private.signups set email_hash = null where page_id = p.id;
  return jsonb_build_object('slug', p.slug, 'status', 'taken-down', 'endedAt', private.iso(p.taken_down_at));
end $$;

create function private.report_page(p_slug text, p_visitor_id text, p_reason text, p_details text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages := private.page(p_slug);
  st text;
begin
  if p_visitor_id is null or p_visitor_id !~ '^[A-Za-z0-9_-]{16,64}$' then perform private.fail('bad-request', 'Bad visitor id.'); end if;
  if p_reason is null or p_reason not in ('scam-or-phishing', 'hateful-or-harmful', 'illegal', 'impersonation', 'spam', 'other') then
    perform private.fail('bad-request', 'Pick a reason.');
  end if;
  if char_length(coalesce(p_details, '')) > 500 then perform private.fail('bad-request', 'Use at most 500 characters.'); end if;
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  st := private.status(p);
  if st in ('ended', 'taken-down') then perform private.fail('not-live', 'This test has ended.'); end if;
  if st = 'pending' then perform private.fail('not-found', 'No page at that address.'); end if;

  perform pg_advisory_xact_lock(hashtextextended(p.id::text, 0));
  -- ponytail: 200 report rows per page is the storage ceiling; a page that gets that many is long hidden
  if (select count(*) from private.reports where page_id = p.id) < 200 then
    insert into private.reports (page_id, visitor_id, reason, details)
    values (p.id, p_visitor_id, p_reason, btrim(coalesce(p_details, '')))
    on conflict (page_id, visitor_id) do nothing;
  end if;
  -- RULES.reportsToHide (3) distinct visitors since the last admin review: hide a stranger page, flag a showcase page.
  if (select count(*) from private.reports where page_id = p.id and at > coalesce(p.reviewed_at, '-infinity')) >= 3 then
    update private.pages set needs_review = true, hidden = hidden or not showcase where id = p.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function private.admin_void_window(p_admin_token text, p_slug text, p_from timestamptz, p_to timestamptz) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages;
  nv bigint;
  ns bigint;
begin
  if not private.is_admin(p_admin_token) then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  p := private.page(p_slug);
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if p_from is null or p_to is null or p_from >= p_to then perform private.fail('bad-request', 'The window must start before it ends.'); end if;
  with u as (update private.visitors set voided = true where page_id = p.id and first_at >= p_from and first_at < p_to returning 1)
  select count(*) into nv from u;
  with u as (update private.signups set voided = true where page_id = p.id and at >= p_from and at < p_to returning 1)
  select count(*) into ns from u;
  return jsonb_build_object('voided', jsonb_build_object('views', nv, 'signups', ns));
end $$;

create function private.admin_hide_page(p_admin_token text, p_slug text, p_hidden boolean) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
declare
  p private.pages;
begin
  if not private.is_admin(p_admin_token) then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  p := private.page(p_slug);
  if p.id is null then perform private.fail('not-found', 'No page at that address.'); end if;
  if p_hidden is null then perform private.fail('bad-request', 'Say hide or show.'); end if;
  update private.pages
  set hidden = p_hidden,
      needs_review = case when p_hidden then needs_review else false end,
      reviewed_at = case when p_hidden then reviewed_at else now() end
  where id = p.id returning * into p;
  return jsonb_build_object('slug', p.slug, 'status', private.status(p));
end $$;

create function private.admin_list_pages(p_admin_token text) returns jsonb
  language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_admin_token) then perform private.fail('not-allowed', 'That admin token is wrong.'); end if;
  perform private.sweep();
  return jsonb_build_object('pages', (
    select coalesce(jsonb_agg(private.stats(p) || jsonb_build_object('copy', jsonb_build_object('A', p.copy_a, 'B', p.copy_b))
      order by p.needs_review desc, p.approved_at is null desc, p.published_at desc), '[]')
    from private.pages p));
end $$;

create or replace function private.ping() returns jsonb
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.sweep();
  return jsonb_build_object('ok', true, 'now', private.iso(clock_timestamp()));
end $$;

-- ---------- public wrappers: served at /rest/rpc/<fn>; defaults here are what the Data API resolves ----------

create function public.publish_page(p_title text, p_copy_a jsonb, p_copy_b jsonb, p_template_version integer, p_forecast jsonb,
  p_admin_token text default null, p_slug text default null, p_ends_at timestamptz default null) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.publish_page(p_title, p_copy_a, p_copy_b, p_template_version, p_forecast, p_admin_token, p_slug, p_ends_at) $$;

create function public.approve_page(p_admin_token text, p_slug text) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.approve_page(p_admin_token, p_slug) $$;

create function public.open_page(p_slug text, p_visitor_id text, p_source text default 'direct', p_owner boolean default false) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.open_page(p_slug, p_visitor_id, p_source, p_owner) $$;

create function public.join_waitlist(p_slug text, p_visitor_id text, p_email text, p_consent boolean, p_honeypot text default '') returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.join_waitlist(p_slug, p_visitor_id, p_email, p_consent, p_honeypot) $$;

create function public.page_stats(p_slug text, p_token text) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.page_stats(p_slug, p_token) $$;

create function public.take_down_page(p_slug text, p_token text) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.take_down_page(p_slug, p_token) $$;

create function public.report_page(p_slug text, p_visitor_id text, p_reason text, p_details text default '') returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.report_page(p_slug, p_visitor_id, p_reason, p_details) $$;

create function public.admin_void_window(p_admin_token text, p_slug text, p_from timestamptz, p_to timestamptz) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.admin_void_window(p_admin_token, p_slug, p_from, p_to) $$;

create function public.admin_hide_page(p_admin_token text, p_slug text, p_hidden boolean) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.admin_hide_page(p_admin_token, p_slug, p_hidden) $$;

create function public.admin_list_pages(p_admin_token text) returns jsonb
  language sql security invoker set search_path = ''
as $$ select private.admin_list_pages(p_admin_token) $$;

-- ---------- grants: nothing for PUBLIC; anon may execute the RPC pairs and nothing else ----------

-- (0001's default-privileges revoke already covers the public wrappers; schema public is left alone for Amplify's own objects.)
revoke all on all functions in schema private from public;
revoke all on all tables in schema private from public, anon, authenticated;

grant execute on function
  private.publish_page(text, jsonb, jsonb, integer, jsonb, text, text, timestamptz),
  public.publish_page(text, jsonb, jsonb, integer, jsonb, text, text, timestamptz),
  private.approve_page(text, text), public.approve_page(text, text),
  private.open_page(text, text, text, boolean), public.open_page(text, text, text, boolean),
  private.join_waitlist(text, text, text, boolean, text), public.join_waitlist(text, text, text, boolean, text),
  private.page_stats(text, text), public.page_stats(text, text),
  private.take_down_page(text, text), public.take_down_page(text, text),
  private.report_page(text, text, text, text), public.report_page(text, text, text, text),
  private.admin_void_window(text, text, timestamptz, timestamptz), public.admin_void_window(text, text, timestamptz, timestamptz),
  private.admin_hide_page(text, text, boolean), public.admin_hide_page(text, text, boolean),
  private.admin_list_pages(text), public.admin_list_pages(text),
  private.ping(), public.ping()
to anon;

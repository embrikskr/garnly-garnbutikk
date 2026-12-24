-- Kobling av garn (markedsplass trinn 1, del 1. Oppgave fra Halvor 23.12.2026).
--
-- Varer synken ikke koblet, med et forslag når Garnly har fargen. Edge Function `match-suggest` fyller tabellen om
-- natten. Den kobler ingenting: først når et menneske svarer ja på admin.garnly.no, lages aliaset (product_aliases, 007)
-- som sync-store alt bruker. Bryteren stores.match_review er AV for alle, og uten den kan ingen svare ja.
--
-- Bare service role når tabellen. Kan kjøres flere ganger. Rører ingen rader som finnes.

alter table public.stores add column if not exists match_review boolean not null default false;

create table if not exists public.match_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  -- Kassesystemets egen id, samme som product_aliases.external_id.
  external_id text not null,
  name text not null default '',
  ean text,
  qty integer not null default 0,
  kind text not null check (kind in ('forslag', 'farge_mangler', 'garn', 'ikke_garn', 'usikker')),
  group_label text not null,
  product_id uuid references public.products (id) on delete set null,
  via text,
  score numeric,
  -- Fargen finnes i Garnlys Shopify, men er ikke åpnet for salg.
  is_draft boolean not null default false,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  decision text check (decision in ('ja', 'nei', 'garn', 'ikke_garn')),
  decided_by text,
  decided_at timestamptz,
  unique (store_id, external_id),
  constraint match_items_besluttet check ((decision is null) = (decided_at is null) and (decision is null) = (decided_by is null))
);
create index if not exists match_items_apne on public.match_items (kind, group_label) where decision is null;

alter table public.match_items enable row level security;
revoke all on public.match_items from public, anon, authenticated;
grant select, insert, update on public.match_items to service_role;

-- Lagrer nattens varer for én butikk. Et svar et menneske har gitt, blir stående, med ett unntak: et nei gjelder den
-- fargen det ble sagt nei til, så et nytt forslag må svares på på nytt.
create or replace function public.save_match_items(p_store uuid, p_items jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_antall integer;
begin
  insert into match_items as m (store_id, external_id, name, ean, qty, kind, group_label, product_id, via, score, is_draft)
  select p_store, x.external_id, coalesce(x.name, ''), x.ean, coalesce(x.qty, 0), x.kind, x.group_label, x.product_id, x.via, x.score,
         coalesce(x.is_draft, false)
    from jsonb_to_recordset(p_items) as x (external_id text, name text, ean text, qty integer, kind text, group_label text,
                                           product_id uuid, via text, score numeric, is_draft boolean)
  on conflict (store_id, external_id) do update set
    name = excluded.name, ean = excluded.ean, qty = excluded.qty, kind = excluded.kind, group_label = excluded.group_label,
    product_id = excluded.product_id, via = excluded.via, score = excluded.score, is_draft = excluded.is_draft, last_seen = now(),
    decision = case when m.decision = 'nei' and excluded.product_id is distinct from m.product_id then null else m.decision end,
    decided_by = case when m.decision = 'nei' and excluded.product_id is distinct from m.product_id then null else m.decided_by end,
    decided_at = case when m.decision = 'nei' and excluded.product_id is distinct from m.product_id then null else m.decided_at end;
  get diagnostics v_antall = row_count;
  return v_antall;
end $$;

-- Ja på forslag. p_ids og p_products hører sammen: fargen må være den samme som personen så. Alt i ett, eller ingenting.
create or replace function public.accept_matches(p_ids uuid[], p_products uuid[], p_actor text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_antall integer;
begin
  if coalesce(p_actor, '') = '' then raise exception 'Mangler hvem som svarte'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) <> cardinality(p_products) then raise exception 'Ingen forslag valgt'; end if;
  perform 1 from match_items where id = any (p_ids) for update;
  if exists (select 1 from match_items m join stores s on s.id = m.store_id where m.id = any (p_ids) and not s.match_review) then
    raise exception 'Kobling er ikke slått på for butikken';
  end if;
  update match_items m set decision = 'ja', decided_by = p_actor, decided_at = now()
    from unnest(p_ids, p_products) as v (id, product_id)
   where m.id = v.id and m.product_id = v.product_id and m.kind = 'forslag' and m.decision is null;
  get diagnostics v_antall = row_count;
  if v_antall <> cardinality(p_ids) then raise exception 'Forslagene er endret. Last siden på nytt.'; end if;
  insert into product_aliases (store_id, external_id, product_id, note)
    select m.store_id, m.external_id, m.product_id, 'garnkobling: ' || m.id from match_items m where m.id = any (p_ids)
    on conflict (store_id, external_id) do update set product_id = excluded.product_id, note = excluded.note;
  return v_antall;
end $$;

-- Alt siden i admin trenger, i ett kall (PostgREST gir høyst 1000 rader). Bare det som var med i butikkens siste kjøring.
create or replace function public.match_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  with siste as (select store_id, max(last_seen) as sett from match_items group by store_id),
  apne as (
    select m.*, coalesce(m.decision, m.kind) as slag
      from match_items m join siste s on s.store_id = m.store_id and m.last_seen > s.sett - interval '1 hour'
     where m.decision is distinct from 'ja'
  )
  select jsonb_build_object(
    'butikker', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'navn', s.name, 'pa', s.match_review, 'sett', x.sett) order by s.name), '[]')
                   from stores s join siste x on x.store_id = s.id),
    'forslag', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'butikk', m.store_id, 'navn', m.name, 'ean', m.ean, 'antall', m.qty,
                         'gruppe', m.group_label, 'farge_id', m.product_id, 'farge', p.name, 'farge_ean', p.ean, 'via', m.via, 'sikkerhet', m.score)
                         order by m.group_label, m.name), '[]')
                  from apne m join products p on p.id = m.product_id where m.kind = 'forslag' and m.decision is null),
    'grupper', (select coalesce(jsonb_agg(to_jsonb(g) order by g.pa_lager desc, g.antall desc), '[]') from (
                  select slag, kind, group_label as gruppe, store_id as butikk, count(*) as antall, count(*) filter (where qty > 0) as pa_lager,
                         count(*) filter (where is_draft) as utkast, (array_agg(name order by qty desc, name))[1:3] as eksempler
                    from apne where slag not in ('forslag') group by 1, 2, 3, 4) g),
    'svart', (select coalesce(jsonb_agg(to_jsonb(d) order by d.tid desc), '[]') from (
                  select m.id, m.store_id as butikk, m.name as navn, m.decision as svar, m.decided_by as av, m.decided_at as tid, p.name as farge
                    from match_items m left join products p on p.id = m.product_id
                   where m.kind = 'forslag' and m.decision is not null order by m.decided_at desc limit 200) d))
$$;

revoke all on function public.match_overview() from public, anon, authenticated;
revoke all on function public.save_match_items(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.accept_matches(uuid[], uuid[], text) from public, anon, authenticated;
grant execute on function public.match_overview() to service_role;
grant execute on function public.save_match_items(uuid, jsonb) to service_role;
grant execute on function public.accept_matches(uuid[], uuid[], text) to service_role;

-- Hver natt kl. 02:20 UTC, mellom to synker og før sync-products. Ett kall per butikk: alle i ett kall går ut på tid.
select cron.schedule('match-suggest', '20 2 * * *',
  $$ select call_edge_function('match-suggest', jsonb_build_object('store_id', id)) from stores where active $$);

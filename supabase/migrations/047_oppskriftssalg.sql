-- Oppskriftssalg i butikken (Garnkilden, 03.12.2026).
--
-- Garnkilden har lov til å selge Milottés oppskrifter i butikken og skal føre hvor mange de
-- selger. Fanen «Oppskrifter» i panelet viser oppskriftene med +1 / −1 og hvor mange som er solgt
-- denne måneden. Dette er en telling, ikke oppgjør: ingen beløp, og ingenting går inn i
-- settlement_ledger.
--
-- Butikken skriver bare gjennom log_pattern_sale (security definer), som sjekker at brukeren hører
-- til butikken, at butikken har lov til å selge oppskriften, og at −1 ikke gir under null.
-- Loggen er bare tillegg: en feiltrykk rettes med −1, ingenting slettes.

-- Butikker som selger oppskrifter fra en utgiver. Garnkilden: Milotté.
alter table stores add column if not exists pattern_publishers text[] not null default '{}';
comment on column stores.pattern_publishers is
  'Utgivere butikken selger oppskrifter fra i butikken og fører i panelet (fanen Oppskrifter).';

create table if not exists patterns (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  publisher   text not null,
  sort_order  int not null default 100,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (publisher, name)
);
comment on table patterns is 'Oppskrifter butikkene fører salg av i panelet. Rekkefølgen: sort_order, så navn.';

create table if not exists pattern_sales (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references stores(id),
  pattern_id  uuid not null references patterns(id),
  qty         int not null check (qty in (1, -1)),
  sold_at     timestamptz not null default now(),
  created_by  uuid,
  created_by_email text
);
create index if not exists pattern_sales_store_time on pattern_sales (store_id, sold_at);
comment on table pattern_sales is 'Ett trykk per rad: +1 solgt, −1 rettet feiltrykk. Slettes aldri.';

alter table patterns enable row level security;
alter table pattern_sales enable row level security;
revoke all on patterns, pattern_sales from anon, authenticated;
grant select on patterns to authenticated;
grant select on pattern_sales to authenticated;

create policy patterns_read on patterns for select to authenticated using (true);
create policy pattern_sales_read on pattern_sales for select to authenticated
  using (is_garnly_admin() or store_id in (select current_store_ids()));

-- Oversikten for én butikk og én måned (norsk tid): per oppskrift solgt i måneden, måneden før,
-- hittil i året (til og med måneden) og når det sist ble trykket +1.
create or replace function pattern_sales_overview(p_store uuid, p_month date)
returns table (pattern_id uuid, name text, sort_order int, solgt_maned bigint, solgt_forrige bigint, solgt_aar bigint, sist_solgt timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with g as (
    select (date_trunc('month', p_month::timestamp) at time zone 'Europe/Oslo') as fra,
           ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Europe/Oslo') as til,
           ((date_trunc('month', p_month::timestamp) - interval '1 month') at time zone 'Europe/Oslo') as forrige,
           (date_trunc('year', p_month::timestamp) at time zone 'Europe/Oslo') as aar
  ),
  butikk as (
    select s.id, s.pattern_publishers from stores s
    where s.id = p_store and (is_garnly_admin() or s.id in (select current_store_ids()))
  )
  select p.id, p.name, p.sort_order,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.fra and ps.sold_at < g.til), 0)::bigint,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.forrige and ps.sold_at < g.fra), 0)::bigint,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.aar and ps.sold_at < g.til), 0)::bigint,
    max(ps.sold_at) filter (where ps.qty > 0 and ps.sold_at < g.til)
  from butikk b
  cross join g
  join patterns p on p.publisher = any(b.pattern_publishers) and p.active
  left join pattern_sales ps on ps.pattern_id = p.id and ps.store_id = b.id
  group by p.id, p.name, p.sort_order
  order by p.sort_order, p.name;
$$;
revoke execute on function pattern_sales_overview(uuid, date) from public, anon;
grant execute on function pattern_sales_overview(uuid, date) to authenticated;

-- +1 eller −1 for butikken. Returnerer hvor mange som nå står solgt denne måneden.
create or replace function log_pattern_sale(p_store uuid, p_pattern uuid, p_qty int)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
  v_fra timestamptz := date_trunc('month', now() at time zone 'Europe/Oslo') at time zone 'Europe/Oslo';
  v_na bigint;
  v_epost text;
begin
  if p_qty not in (1, -1) then
    raise exception 'Bare +1 eller −1';
  end if;
  if not (p_store in (select current_store_ids()) or is_garnly_admin()) then
    raise exception 'Brukeren hører ikke til butikken';
  end if;
  select exists (
    select 1 from stores s join patterns p on p.publisher = any(s.pattern_publishers) and p.active
    where s.id = p_store and p.id = p_pattern
  ) into v_ok;
  if not v_ok then
    raise exception 'Butikken fører ikke denne oppskriften';
  end if;

  -- Ett trykk om gangen per butikk og oppskrift, så to trykk samtidig ikke gir under null.
  perform pg_advisory_xact_lock(hashtext(p_store::text || p_pattern::text));
  select coalesce(sum(qty), 0) into v_na from pattern_sales
  where store_id = p_store and pattern_id = p_pattern and sold_at >= v_fra;
  if p_qty = -1 and v_na <= 0 then
    raise exception 'Ingen solgt denne måneden å trekke fra';
  end if;

  select email into v_epost from auth.users where id = auth.uid();
  insert into pattern_sales (store_id, pattern_id, qty, created_by, created_by_email)
  values (p_store, p_pattern, p_qty, auth.uid(), v_epost);
  return v_na + p_qty;
end;
$$;
revoke execute on function log_pattern_sale(uuid, uuid, int) from public, anon;
grant execute on function log_pattern_sale(uuid, uuid, int) to authenticated;

-- Milottés oppskrifter (milotte.no 03.12.2026), uten TheaM-samarbeidene (Embrik).
-- Jolie Poncho først, så Støl Sweater; resten alfabetisk.
insert into patterns (name, publisher, sort_order) values
  ('Jolie Poncho', 'Milotté', 1),
  ('Støl Sweater', 'Milotté', 2),
  ('Alma Cardi', 'Milotté', 100), ('Betty Headscarf', 'Milotté', 100), ('Betty Scarf', 'Milotté', 100),
  ('Betty Slipover', 'Milotté', 100), ('Bloomlet Poncho', 'Milotté', 100), ('Carla Cardi', 'Milotté', 100),
  ('Carla Poncho', 'Milotté', 100), ('Carla Tee', 'Milotté', 100), ('City Stroll Pouch', 'Milotté', 100),
  ('Elle Tee', 'Milotté', 100), ('Jolie Scarf', 'Milotté', 100), ('Jolie Sweater', 'Milotté', 100),
  ('Juni Sweater', 'Milotté', 100), ('Leftover Guardian', 'Milotté', 100), ('Leftover lovelies', 'Milotté', 100),
  ('Marie Cardi', 'Milotté', 100), ('Marie Sweater', 'Milotté', 100), ('Milotté Cardi', 'Milotté', 100),
  ('Milotté Headover', 'Milotté', 100), ('Milotté Scarf', 'Milotté', 100), ('Pippa Top', 'Milotté', 100),
  ('Tilla Sweater', 'Milotté', 100), ('Winter bundle – Milotté Scarf and Headover', 'Milotté', 100)
on conflict (publisher, name) do nothing;

update stores set pattern_publishers = array['Milotté'] where slug = 'garnkilden';

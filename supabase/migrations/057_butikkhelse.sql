-- Helse per butikk (markedsplass trinn 1, del 3. Oppgave fra Halvor 23.12.2026).
--
-- 1) Tallene bak grønn, gul og rød per butikk, til admin.garnly.no. Dommen felles der (web/lib/butikkhelse.ts).
-- 2) En butikk med for gammelt lager får ikke nye tilbud. Bryteren stores.pause_when_stale er AV for alle.
--
-- Grensene ligger i én rad i store_health_limits og kan endres uten ny utlegging. De er FORSLAG til Halvor har godkjent dem.
-- Kan kjøres flere ganger. Bygger på 056.

alter table public.stores add column if not exists pause_when_stale boolean not null default false;

create table if not exists public.store_health_limits (
  id              boolean primary key default true check (id),
  -- Lageret hentes hvert kvarter på dagen, men bare hver time fra kl. 22 til 08. Med 60 minutter ble alle røde hver natt.
  stale_day_min   int not null default 60,
  stale_night_min int not null default 130,
  sync_errors     int not null default 3,
  -- Under så mange hendelser sier en prosent ingenting.
  min_volume      int not null default 20,
  empty_yellow    numeric not null default 0.02,
  empty_red       numeric not null default 0.05,
  expired_yellow  numeric not null default 0.10,
  expired_red     numeric not null default 0.25,
  late_yellow     numeric not null default 0.05,
  late_red        numeric not null default 0.15,
  -- Sendt for sent = etter så mange hverdager fra butikken godtok.
  ship_workdays   int not null default 2
);
insert into public.store_health_limits (id) values (true) on conflict (id) do nothing;
alter table public.store_health_limits enable row level security;
revoke all on public.store_health_limits from public, anon, authenticated;

-- Når kassa sist ble lest uten feil. stores.last_sync_at duger ikke: den settes når synken starter, også når den feiler.
create or replace function public.store_stock_read_at(p_store uuid)
returns timestamptz language sql stable set search_path = public as $$
  select started_at from sync_runs where store_id = p_store and status = 'ok' order by started_at desc limit 1
$$;

-- Grensen som gjelder nå. Natten varer til 08:30, for kl. 08 er den siste nattsynken opptil en time gammel.
create or replace function public.stale_limit_min(p_now timestamptz default now())
returns int language sql stable set search_path = public as $$
  select case when (p_now at time zone 'Europe/Oslo')::time >= time '22:00' or (p_now at time zone 'Europe/Oslo')::time < time '08:30'
              then stale_night_min else stale_day_min end
    from store_health_limits
$$;

-- Aldri lest = for gammelt.
create or replace function public.store_stock_is_stale(p_store uuid)
returns boolean language sql stable set search_path = public as $$
  select coalesce(store_stock_read_at(p_store) < now() - make_interval(mins => stale_limit_min()), true)
$$;

-- Som 056, og en butikk med bryteren på og for gammelt lager er ikke med.
create or replace function public.store_coverage(p_line_items jsonb, p_country text)
returns table (store_id uuid, product_id uuid)
language sql stable set search_path = public as $$
  with lines as (
    select product_id, qty, sum(qty) over (partition by product_id) as total
    from (select (li->>'product_id')::uuid as product_id, (li->>'qty')::int as qty from jsonb_array_elements(p_line_items) li) x
  )
  select i.store_id, i.product_id
  from inventory i
  join lines l on l.product_id = i.product_id
  join stores s on s.id = i.store_id and s.active = true
    and store_ships_to(p_country, s.country, s.ship_countries)
  left join v_yarn_held h on h.store_id = i.store_id and h.product_id = i.product_id
  where case when s.hold_yarn then i.qty - coalesce(h.qty, 0) >= l.total else i.qty >= l.qty end
    and not (s.pause_when_stale and store_stock_is_stale(s.id));
$$;

create or replace function public.qualified_stores(p_line_items jsonb, p_country text)
returns table (store_id uuid)
language sql stable set search_path = public as $$
  with lines as (
    select product_id, qty, sum(qty) over (partition by product_id) as total
    from (select (li->>'product_id')::uuid as product_id, (li->>'qty')::int as qty from jsonb_array_elements(p_line_items) li) x
  ),
  n as (select count(*) as cnt from lines),
  ok as (
    select i.store_id
    from inventory i
    join lines l on l.product_id = i.product_id
    join stores s on s.id = i.store_id
    left join v_yarn_held h on h.store_id = i.store_id and h.product_id = i.product_id
    where case when s.hold_yarn then i.qty - coalesce(h.qty, 0) >= l.total else i.qty >= l.qty end
    group by i.store_id
    having count(*) = (select cnt from n)
  )
  select s.id
  from stores s
  join ok on ok.store_id = s.id
  where s.active = true
    and store_ships_to(p_country, s.country, s.ship_countries)
    and not (s.pause_when_stale and store_stock_is_stale(s.id))
  order by
    coalesce(s.last_assigned_at, timestamp 'epoch')
      + least(s.timeout_streak, 3) * interval '24 hours' asc,
    s.created_at asc;
$$;

-- Ett tall per ting, siste 30 dager. Testordrer telles ikke.
create or replace function public.store_health()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'grenser', (select to_jsonb(l) - 'id' from store_health_limits l),
    'grense_min', stale_limit_min(),
    'butikker', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'navn', s.name, 'stopp', s.pause_when_stale,
      'gammelt', store_stock_is_stale(s.id),
      'min_siden_synk', floor(extract(epoch from now() - store_stock_read_at(s.id)) / 60)::int,
      'feil_paa_rad', (select count(*) from sync_runs r where r.store_id = s.id and r.status = 'error'
                         and r.started_at > coalesce(store_stock_read_at(s.id), '-infinity')),
      'tilbud', t.tilbud, 'tomt', t.tomt, 'utlopt', t.utlopt,
      'sendt', g.sendt, 'for_sent', g.for_sent, 'uten_sporing', g.uten_sporing
    ) order by s.name)
    from stores s
    cross join lateral (
      -- Bare tilbud butikken har fått og som er avgjort. Et vanlig nei er lov og gir ikke utslag, men teller i nevneren.
      select count(*) as tilbud,
             count(*) filter (where o.status = 'declined_stock') as tomt,
             count(*) filter (where o.status = 'expired') as utlopt
        from offers o
        join routing_groups rg on rg.id = o.routing_group_id
        join routing_orders ro on ro.id = rg.routing_order_id
       where o.store_id = s.id and o.offered_at > now() - interval '30 days' and not ro.is_test
         and o.status in ('accepted', 'declined', 'declined_stock', 'expired')
    ) t
    cross join lateral (
      select count(*) as sendt,
             count(*) filter (where rg.tracking_number is null) as uten_sporing,
             count(*) filter (where (
               select count(*) from generate_series((rg.assigned_at at time zone 'Europe/Oslo')::date + 1,
                                                    (rg.fulfilled_at at time zone 'Europe/Oslo')::date, interval '1 day') d
                where extract(isodow from d) < 6
             ) > (select ship_workdays from store_health_limits)) as for_sent
        from routing_groups rg
        join routing_orders ro on ro.id = rg.routing_order_id
       where rg.assigned_store_id = s.id and rg.status = 'fulfilled' and rg.fulfilled_at > now() - interval '30 days' and not ro.is_test
    ) g
    where s.active), '[]'))
$$;

revoke all on function public.store_stock_read_at(uuid) from public, anon, authenticated;
revoke all on function public.stale_limit_min(timestamptz) from public, anon, authenticated;
revoke all on function public.store_stock_is_stale(uuid) from public, anon, authenticated;
revoke all on function public.store_health() from public, anon, authenticated;
revoke all on function public.store_coverage(jsonb, text) from public, anon, authenticated;
revoke all on function public.qualified_stores(jsonb, text) from public, anon, authenticated;
grant select on public.store_health_limits to service_role;
grant execute on function public.store_stock_read_at(uuid) to service_role;
grant execute on function public.stale_limit_min(timestamptz) to service_role;
grant execute on function public.store_stock_is_stale(uuid) to service_role;
grant execute on function public.store_health() to service_role;
grant execute on function public.store_coverage(jsonb, text) to service_role;
grant execute on function public.qualified_stores(jsonb, text) to service_role;

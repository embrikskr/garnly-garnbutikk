-- KreStoffer selger i EU-landene i sin fraktliste (byggeplan §15c, Embrik 01.12.2026).
--
-- En butikk kan sende til flere land enn sitt eget: `stores.ship_countries`. Bare land innenfor
-- samme tollområde står der – Garnly sender aldri over tollgrensen. `stores.country` er fortsatt
-- butikkens eget land. Rutingen (store_coverage, qualified_stores) og «manglet» (log_missed_lines)
-- tar med butikker som sender til leveringslandet.
--
-- Utenfor Norge deles ingen ordre; det står i order-intake og offers.ts (kanDeles i routing.ts).
-- Ingen DROP her.

alter table stores add column if not exists ship_countries text[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stores_ship_countries_iso2') then
    alter table stores add constraint stores_ship_countries_iso2
      check (array_to_string(ship_countries, ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$');
  end if;
end $$;
comment on column stores.ship_countries is
  'Land butikken sender til i tillegg til sitt eget (ISO2). Bare innenfor samme tollområde. Byggeplan §15c.';

-- Sender butikken til landet?
create or replace function store_ships_to(p_country text, p_store_country text, p_ship_countries text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(upper(p_country), 'NO') = p_store_country
      or coalesce(upper(p_country), 'NO') = any(coalesce(p_ship_countries, '{}'));
$$;
revoke execute on function store_ships_to(text, text, text[]) from public, anon, authenticated;
grant execute on function store_ships_to(text, text, text[]) to service_role;

create or replace function store_coverage(p_line_items jsonb, p_country text)
returns table (store_id uuid, product_id uuid)
language sql
stable
set search_path = public
as $$
  with lines as (
    select (li->>'product_id')::uuid as product_id, (li->>'qty')::int as qty
    from jsonb_array_elements(p_line_items) li
  )
  select i.store_id, i.product_id
  from inventory i
  join lines l on l.product_id = i.product_id and i.qty >= l.qty
  join stores s on s.id = i.store_id and s.active = true
    and store_ships_to(p_country, s.country, s.ship_countries);
$$;

create or replace function qualified_stores(p_line_items jsonb, p_country text)
returns table (store_id uuid)
language sql
stable
set search_path = public
as $$
  with lines as (
    select (li->>'product_id')::uuid as product_id, (li->>'qty')::int as qty
    from jsonb_array_elements(p_line_items) li
  ),
  n as (select count(*) as cnt from lines),
  ok as (
    select i.store_id
    from inventory i
    join lines l on l.product_id = i.product_id and i.qty >= l.qty
    group by i.store_id
    having count(*) = (select cnt from n)
  )
  select s.id
  from stores s
  join ok on ok.store_id = s.id
  where s.active = true
    and store_ships_to(p_country, s.country, s.ship_countries)
  order by
    coalesce(s.last_assigned_at, timestamp 'epoch')
      + least(s.timeout_streak, 3) * interval '24 hours' asc,
    s.created_at asc;
$$;

revoke execute on function store_coverage(jsonb, text)   from public, anon, authenticated;
revoke execute on function qualified_stores(jsonb, text) from public, anon, authenticated;
grant execute on function store_coverage(jsonb, text)   to service_role;
grant execute on function qualified_stores(jsonb, text) to service_role;

-- «Manglet» teller butikker som sender til ordrens land.
create or replace function log_missed_lines()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test boolean;
  v_land text;
begin
  select is_test, coalesce(ship_country, 'NO') into v_test, v_land from routing_orders where id = new.routing_order_id;
  if coalesce(v_test, false) then
    return new;
  end if;
  insert into missed_lines (routing_order_id, store_id, product_id, qty_wanted, qty_had)
  select new.routing_order_id, s.id, p.id, (li->>'qty')::int, coalesce(i.qty, 0)
  from jsonb_array_elements(coalesce(new.line_items, '[]'::jsonb)) li
  join products p on p.id::text = li->>'product_id'
  cross join stores s
  left join inventory i on i.store_id = s.id and i.product_id = p.id
  where s.active
    and store_ships_to(v_land, s.country, s.ship_countries)
    and coalesce((li->>'qty')::int, 0) > 0
    and coalesce(i.qty, 0) < (li->>'qty')::int
  on conflict (routing_order_id, store_id, product_id) do nothing;
  return new;
end;
$$;
revoke execute on function log_missed_lines() from public, anon, authenticated;

-- KreStoffer (Odense): EU-landene i fraktlista 01.12.2026. Butikken er fortsatt ikke aktiv.
update stores set ship_countries = array['AT','BE','DE','ES','FI','FR','IE','LU','NL','SE']
where slug = 'krestoffer';

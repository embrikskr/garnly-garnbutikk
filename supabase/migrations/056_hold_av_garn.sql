-- Holde av nøster (markedsplass trinn 1, del 2. Oppgave fra Halvor 23.12.2026).
--
-- Lageret i `inventory` er kassetallet fra siste synk. Garn butikken har fått tilbud om eller sagt ja til, men ikke sendt,
-- sto fortsatt som ledig der, så samme siste nøste kunne loves bort to ganger. Nå trekkes det fra når ordrer fordeles.
--
-- Det finnes ingen egen reservasjonstabell: det som er holdt av, leses av tilbudene og ordrene selv. Da slippes det av seg
-- selv når butikken sier nei, fristen går ut, ordren kanselleres eller synken har fått med seg salget, og det kan aldri bli
-- stående en reservasjon ingen eier.
--
-- Bryteren stores.hold_yarn er AV for alle. For en butikk der den er av, regner store_coverage og qualified_stores som før.
-- Kan kjøres flere ganger. Rører ingen rader som finnes.

alter table public.stores add column if not exists hold_yarn boolean not null default false;

create or replace view public.v_yarn_held as
select x.store_id, x.product_id, sum(x.qty)::int as qty
from (
  -- Tilbud ute hos butikken. 'accepted' med: gruppa blir 'assigned' et øyeblikk etter at tilbudet er godtatt.
  select o.store_id, (li ->> 'product_id')::uuid as product_id, (li ->> 'qty')::int as qty
  from offers o
  join routing_groups g on g.id = o.routing_group_id and g.status = 'routing'
  cross join lateral jsonb_array_elements(g.line_items) li
  where o.status in ('offered', 'accepted')
  union all
  select g.assigned_store_id, (li ->> 'product_id')::uuid, (li ->> 'qty')::int
  from routing_groups g
  join stores s on s.id = g.assigned_store_id
  cross join lateral jsonb_array_elements(g.line_items) li
  left join inventory i on i.store_id = g.assigned_store_id and i.product_id = (li ->> 'product_id')::uuid
  where case
    -- Skal pakkes. Har butikken alt slått det ut i kassa, har synken lagt det til igjen (016), så det holdes av likevel.
    -- Egen Shopify: ordren ligger der (041), så neste synk har alt trukket den fra. Holdes bare av fram til den.
    when g.status = 'assigned' then s.pos_system <> 'shopify' or g.assigned_at > i.synced_at - interval '5 minutes'
    -- Sendt etter siste synk: kassetallet vårt har det fortsatt med. Fem minutter fordi synken bruker tid på å lese kassa.
    when g.status = 'fulfilled' then g.fulfilled_at > i.synced_at - interval '5 minutes'
    else false
  end
) x
join stores s on s.id = x.store_id and s.hold_yarn
where x.product_id is not null and x.qty > 0
group by 1, 2;

alter view public.v_yarn_held set (security_invoker = on);
revoke all on public.v_yarn_held from public, anon, authenticated;
grant select on public.v_yarn_held to service_role;

-- Som 045, med to forskjeller for butikker med bryteren på: det som er holdt av, trekkes fra, og står samme farge på to
-- linjer i ordren, må butikken ha nok til begge.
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
  where case when s.hold_yarn then i.qty - coalesce(h.qty, 0) >= l.total else i.qty >= l.qty end;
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
  order by
    coalesce(s.last_assigned_at, timestamp 'epoch')
      + least(s.timeout_streak, 3) * interval '24 hours' asc,
    s.created_at asc;
$$;

-- Sender tilbudet hvis garnet fortsatt er ledig, ellers false. To ordrer på samme siste nøste kommer hit samtidig: låsen på
-- butikken gjør at den andre venter, og ser at den første har holdt det av. Alle linjene eller ingen.
create or replace function public.offer_if_free(p_offer uuid, p_token_hash text, p_deadline timestamptz, p_sequence int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_store uuid;
  v_lines jsonb;
begin
  select o.store_id, g.line_items into v_store, v_lines
    from offers o join routing_groups g on g.id = o.routing_group_id where o.id = p_offer;
  if v_store is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('hold_yarn:' || v_store, 0));
  if exists (
    select 1
      from (select (li->>'product_id')::uuid as product_id, sum((li->>'qty')::int) as qty
              from jsonb_array_elements(v_lines) li group by 1) l
      left join inventory i on i.store_id = v_store and i.product_id = l.product_id
      left join v_yarn_held h on h.store_id = v_store and h.product_id = l.product_id
     where coalesce(i.qty, 0) - coalesce(h.qty, 0) < l.qty
  ) then
    return false;
  end if;
  update offers set status = 'offered', token_hash = p_token_hash, offered_at = now(), deadline_at = p_deadline, sequence_no = p_sequence
   where id = p_offer and status = 'pending';
  return found;
end $$;

-- Bryteren og det som er holdt av nå, til admin.garnly.no.
create or replace function public.yarn_hold_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'navn', s.name, 'pa', s.hold_yarn,
    'garn', (select coalesce(jsonb_agg(jsonb_build_object('navn', p.name, 'antall', h.qty, 'lager', coalesce(i.qty, 0)) order by p.name), '[]')
               from v_yarn_held h join products p on p.id = h.product_id
               left join inventory i on i.store_id = h.store_id and i.product_id = h.product_id
              where h.store_id = s.id)
  ) order by s.name), '[]') from stores s where s.active
$$;

revoke all on function public.store_coverage(jsonb, text) from public, anon, authenticated;
revoke all on function public.qualified_stores(jsonb, text) from public, anon, authenticated;
revoke all on function public.offer_if_free(uuid, text, timestamptz, int) from public, anon, authenticated;
revoke all on function public.yarn_hold_overview() from public, anon, authenticated;
grant execute on function public.store_coverage(jsonb, text) to service_role;
grant execute on function public.qualified_stores(jsonb, text) to service_role;
grant execute on function public.offer_if_free(uuid, text, timestamptz, int) to service_role;
grant execute on function public.yarn_hold_overview() to service_role;

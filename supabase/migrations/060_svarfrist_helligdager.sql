-- Svarfristen står stille når butikken har stengt (oppgave fra Halvor 25.12.2026).
--
-- #1110 kom 23.12.2026 kl. 22.11, og fristen gikk ut julaften kl. 15. Fristen teller åpningstid, men kjente ikke helligdagene.
-- Reglene ligger i _shared/routing.ts (svarfrist, nyFristTil, planMedStengte). Her er bare det de leser og skriver.
--
-- Bryteren stores.holiday_deadlines er AV for alle og styrer alt det nye. For en butikk der den er av, er fristen som før.
-- Kan kjøres flere ganger. Rører ingen rader som finnes, og ingen frister som alt er ute.

alter table public.stores add column if not exists holiday_deadlines boolean not null default false;
-- Ferie og sykdom: første og siste dag butikken har stengt. Begge eller ingen.
alter table public.stores add column if not exists closed_from date;
alter table public.stores add column if not exists closed_to date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_closed_range' and conrelid = 'public.stores'::regclass) then
    alter table public.stores add constraint stores_closed_range
      check ((closed_from is null) = (closed_to is null) and (closed_from is null or closed_to >= closed_from));
  end if;
end $$;

-- Hvorfor fristen er flyttet, vist på ordren. Null når den ikke er det.
alter table public.offers add column if not exists deadline_note text;
-- Når butikken fikk en ny frist av seg selv, fordi den forrige gikk ut og ingen andre hadde garnet. Bare én gang per ordre.
alter table public.offers add column if not exists extended_at timestamptz;

-- Som 008 og 025, med deadline_note til slutt.
create or replace view public.v_panel_queue as
select
  o.id as offer_id, o.store_id, o.status as offer_status, o.offered_at, o.deadline_at, o.sequence_no,
  g.id as group_id, g.group_no, g.line_items,
  ro.shopify_order_name as order_name, ro.created_at as order_created_at,
  ro.customer->>'zip' as ship_zip, ro.customer->>'city' as ship_city,
  o.deadline_note
from offers o
join routing_groups g on g.id = o.routing_group_id
join routing_orders ro on ro.id = g.routing_order_id
where o.status = 'offered' and g.status = 'routing' and o.store_id in (select current_store_ids());

create or replace view public.v_admin_orders as
select
  g.id as group_id, ro.id as order_id, ro.shopify_order_id, ro.shopify_order_name as order_name, ro.is_test,
  ro.created_at as order_created_at, g.status as group_status, g.assigned_store_id as store_id, s.name as store_name,
  g.assigned_at, g.fulfilled_at, g.pos_deducted_at, g.transferred_at, g.tracking_number, g.tracking_url, g.carrier, g.ship_error,
  g.line_items, ro.customer->>'name' as kunde,
  (select min(o.deadline_at) from offers o where o.routing_group_id = g.id and o.status = 'offered') as deadline_at,
  (select s3.name from offers o join stores s3 on s3.id = o.store_id
    where o.routing_group_id = g.id and o.status = 'offered' order by o.sequence_no desc limit 1) as tilbudt_butikk,
  (select o.deadline_note from offers o
    where o.routing_group_id = g.id and o.status = 'offered' order by o.deadline_at limit 1) as deadline_note
from routing_groups g
join routing_orders ro on ro.id = g.routing_order_id
left join stores s on s.id = g.assigned_store_id
where g.status <> 'resplit' and g.status <> 'archived' and is_garnly_admin();

revoke all on public.v_panel_queue, public.v_admin_orders from public, anon, authenticated;
grant select on public.v_panel_queue, public.v_admin_orders to authenticated;

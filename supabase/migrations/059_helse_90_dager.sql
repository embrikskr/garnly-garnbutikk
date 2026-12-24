-- Helse per butikk: 90 dager, og minst to hendelser for gult og tre for rødt (Halvor 24.12.2026 på oppgave fc3c3462).
--
-- Med 30 dager har de fleste butikkene for få ordrer til at en prosent sier noe, og én sen pakke skal ikke gi farge.
-- Tallene står i store_health_limits og kan endres der. Dommen felles i web/lib/butikkhelse.ts i garnlyno.
-- Kan kjøres flere ganger. Bygger på 057.

alter table public.store_health_limits add column if not exists days int not null default 90;
alter table public.store_health_limits add column if not exists min_events_yellow int not null default 2;
alter table public.store_health_limits add column if not exists min_events_red int not null default 3;

-- Ett tall per ting, siste `days` dager. Testordrer telles ikke.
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
       where o.store_id = s.id and o.offered_at > now() - make_interval(days => (select days from store_health_limits)) and not ro.is_test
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
       where rg.assigned_store_id = s.id and rg.status = 'fulfilled' and rg.fulfilled_at > now() - make_interval(days => (select days from store_health_limits)) and not ro.is_test
    ) g
    where s.active), '[]'))
$$;

revoke all on function public.store_health() from public, anon, authenticated;
grant execute on function public.store_health() to service_role;

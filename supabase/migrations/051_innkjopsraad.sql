-- Innkjøpsråd til butikkene (22.12.2026).
--
-- Embrik: rådet skal være kort og henge sammen med det som faktisk selges: hva som er solgt i hele
-- Garnly, når det ble solgt, og ikke hvem som solgte det. Butikkens eget lager er bare med der det
-- sier noe om hva de bør bestille.
--
-- purchase_advice(p_store) gir alt fanen «Innkjøpsråd» i panelet viser, ferdig regnet:
--   uker   – nøster solgt per uke i hele Garnly, åtte uker, eldste først
--   garn   – de seks garnene som har solgt mest siste fire uker, med de samme åtte ukene og retning
--   farger – farger som selger, og som butikken har færre av enn det Garnly solgte siste fire uker
--
-- En «uke» er sju dager som slutter i dag, ikke en kalenderuke. Da er alle søylene like lange, og de
-- fire siste er nøyaktig «siste fire uker». Datoen er dagen kunden bestilte, norsk tid.
--
-- Volumet er lite, så to grenser hindrer at én stor ordre blir et råd: et garn «stiger» eller
-- «faller» bare med minst tre ordrer i den største av de to periodene og en endring på minst en
-- tredjedel ned eller halvparten opp, og en farge må være kjøpt i minst to ordrer og fem nøster.
--
-- Hvilken butikk som solgte hva, er aldri med. Lageret vises bare for en butikk brukeren selv hører
-- til (eller alle, for Garnly). Rører ingen rader, og kan kjøres flere ganger.
create or replace function purchase_advice(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  i_dag date := (now() at time zone 'Europe/Oslo')::date;
  svar jsonb;
begin
  if p_store is null
     or not coalesce(is_garnly_admin() or exists (select 1 from current_store_ids() c where c = p_store), false) then
    return null;
  end if;

  with salg as (
    select p.id as product_id,
           coalesce(p.brand, '') as merke,
           coalesce(p.yarn_name, p.name) as garn,
           p.color_code, p.color_name,
           g.routing_order_id as ordre,
           (li->>'qty')::int as antall,
           (i_dag - (ro.created_at at time zone 'Europe/Oslo')::date) / 7 as uke
    from routing_groups g
    join routing_orders ro on ro.id = g.routing_order_id
    cross join lateral jsonb_array_elements(g.line_items) li
    join products p on p.id::text = li->>'product_id'
    where g.status in ('assigned', 'fulfilled')
      and not ro.is_test
      and (ro.created_at at time zone 'Europe/Oslo')::date > i_dag - 56
  ),
  u as (select generate_series(7, 0, -1) as uke),
  per_uke as (
    select u.uke, coalesce(sum(s.antall), 0) as antall
    from u left join salg s on s.uke = u.uke
    group by u.uke
  ),
  per_garn as (
    select merke, garn,
           coalesce(sum(antall) filter (where uke < 4), 0) as naa,
           coalesce(sum(antall) filter (where uke >= 4), 0) as foer,
           count(distinct ordre) filter (where uke < 4) as ordrer_naa,
           count(distinct ordre) filter (where uke >= 4) as ordrer_foer
    from salg
    group by merke, garn
  ),
  topp_garn as (
    select *, row_number() over (order by naa desc, ordrer_naa desc, garn) as plass
    from per_garn
    where naa > 0
    order by plass
    limit 6
  ),
  per_farge as (
    select s.product_id, s.merke, s.garn, s.color_code, s.color_name,
           sum(s.antall) as solgt,
           count(distinct s.ordre) as ordrer,
           coalesce(max(i.qty), 0) as lager
    from salg s
    left join inventory i on i.store_id = p_store and i.product_id = s.product_id
    where s.uke < 4
    group by 1, 2, 3, 4, 5
  )
  select jsonb_build_object(
    'solgt', (select coalesce(sum(antall), 0) from per_uke where uke < 4),
    'solgt_foer', (select coalesce(sum(antall), 0) from per_uke where uke >= 4),
    'uker', (
      select jsonb_agg(jsonb_build_object(
        'fra', i_dag - uke * 7 - 6, 'til', i_dag - uke * 7, 'antall', antall) order by uke desc)
      from per_uke),
    'garn', coalesce((
      select jsonb_agg(jsonb_build_object(
        'merke', t.merke, 'garn', t.garn, 'solgt', t.naa, 'solgt_foer', t.foer,
        'retning', case
          when t.ordrer_naa >= 3 and t.naa >= t.foer * 1.5 then 'opp'
          when t.ordrer_foer >= 3 and t.naa * 3 <= t.foer * 2 then 'ned'
          else 'jevnt' end,
        'uker', (
          select jsonb_agg(coalesce(x.antall, 0) order by u.uke desc)
          from u left join lateral (
            select sum(s.antall) as antall from salg s
            where s.merke = t.merke and s.garn = t.garn and s.uke = u.uke) x on true)
        ) order by t.plass)
      from topp_garn t), '[]'::jsonb),
    'farger', coalesce((
      select jsonb_agg(jsonb_build_object(
        'garn', f.garn, 'merke', f.merke,
        'farge', nullif(trim(concat_ws(' ', f.color_code, f.color_name)), ''),
        'solgt', f.solgt, 'lager', f.lager) order by f.solgt desc, f.garn, f.color_code)
      from (
        select * from per_farge
        where ordrer >= 2 and solgt >= 5 and lager < solgt
        order by solgt desc, garn, color_code
        limit 10) f), '[]'::jsonb)
  ) into svar;
  return svar;
end;
$$;

revoke execute on function purchase_advice(uuid) from public, anon;
grant execute on function purchase_advice(uuid) to authenticated, service_role;

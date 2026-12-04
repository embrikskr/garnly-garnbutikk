-- Oppskrifter for alle butikker, og oversikt per butikk for Garnly (Embrik 04.12.2026).
--
-- «Alle skal kunne selge de Milotté-oppskriftene»: alle butikker, også nye, fører Milotté.
-- Garnly ser hvor mange hver butikk har solgt (admin.garnly.no, og fanen «Garnly» i panelet).
-- Ingen DROP her.

alter table stores alter column pattern_publishers set default array['Milotté'];
update stores set pattern_publishers = array['Milotté']
where not ('Milotté' = any(pattern_publishers));

-- Solgt per butikk og oppskrift for én måned (norsk tid): måneden, måneden før og hittil i året.
-- Bare Garnly (is_garnly_admin(), sann for service role fra admin.garnly.no). Butikker med null
-- salg i året tas med, så det synes hvem som ikke fører.
create or replace function pattern_sales_by_store(p_month date)
returns table (store_id uuid, store_name text, pattern_id uuid, pattern_name text, publisher text, sort_order int,
               solgt_maned bigint, solgt_forrige bigint, solgt_aar bigint, sist_solgt timestamptz)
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
  )
  select s.id, s.name, p.id, p.name, p.publisher, p.sort_order,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.fra and ps.sold_at < g.til), 0)::bigint,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.forrige and ps.sold_at < g.fra), 0)::bigint,
    coalesce(sum(ps.qty) filter (where ps.sold_at >= g.aar and ps.sold_at < g.til), 0)::bigint,
    max(ps.sold_at) filter (where ps.qty > 0 and ps.sold_at < g.til)
  from stores s
  cross join g
  join patterns p on p.publisher = any(s.pattern_publishers) and p.active
  left join pattern_sales ps on ps.pattern_id = p.id and ps.store_id = s.id
  where is_garnly_admin()
  group by s.id, s.name, p.id, p.name, p.publisher, p.sort_order
  order by s.name, p.sort_order, p.name;
$$;
revoke execute on function pattern_sales_by_store(date) from public, anon;
grant execute on function pattern_sales_by_store(date) to authenticated, service_role;

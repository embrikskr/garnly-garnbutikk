-- 053: Fraktfakturaen føres i oppgjøret av seg selv (Embrik 22.12.2026: «de tidligere frakt har vi sånn, men videre
-- skal den gjøre det av seg selv»).
--
--   · Gjelder sendinger fra og med desember 2026. Oktober og november står med 70 kr per ordre og rettes aldri;
--     fakturaene for dem er bare til oversikt.
--   · Når måneden er over og fakturaen er lest inn, føres forskjellen i neste avregning som ikke er laget. Hver faktura
--     føres én gang, og en avregning som er laget, endres aldri.
--   · Er noe uklart (ukjent butikk, to fakturaer for samme måned, ingen ordre, uvanlig beløp, eller angret for hånd),
--     stopper fakturaen og vises på admin.garnly.no med grunnen. En person kan da godkjenne den.
--
-- Kjøres i Garnly-garnbutikk etter 052. Kan kjøres flere ganger. Endrer ingen rader og fører ingenting når den kjøres.

alter table freight_invoices add column if not exists held_at timestamptz;
comment on column freight_invoices.held_at is 'Satt når noen har angret fakturaen: da føres den ikke av seg selv igjen.';

-- Første måned der fakturaen gjelder i stedet for satsen.
create or replace function freight_auto_from()
returns date language sql immutable set search_path = public
as $$ select date '2026-12-01' $$;

-- Som i 052, men måneder før desember 2026 kan ikke føres, og satsene trekkes bare fra én gang per butikk og måned.
create or replace function freight_invoice_overview()
returns table (
  id uuid, supplier text, invoice_no text, invoice_date date, due_date date, recipient text,
  store_id uuid, butikk text, kind text, maned date, freight_ex_vat numeric, fees_ex_vat numeric,
  sum_ex_vat numeric, vat numeric, total numeric, parcels int, lines jsonb,
  ordrer int, satser numeric, forskjell numeric, justering numeric,
  kan_tas_med boolean, applied_at timestamptz, applied_by text, periode date, avregning_nr text
)
language sql
stable
set search_path = public
as $$
  with f as (
    select i.*, date_trunc('month', i.invoice_date)::date as m, s.name as butikk, s.is_seller,
           100 - s.commission_pct as pct,
           case when s.vat_registered then 25 else 0 end as mva
    from freight_invoices i left join stores s on s.id = i.store_id
  ), r as (
    select f.*, coalesce(l.ordrer, 0) as ordrer, coalesce(l.satser, 0) as satser,
           f.sum_ex_vat - coalesce(l.satser, 0) as diff
    from f
    -- Er en annen faktura for samme butikk og måned alt ført, har den brukt opp satsene, og denne kommer i tillegg.
    left join lateral (
      select exists (
        select 1 from freight_invoices o
        where o.id <> f.id and o.kind = 'frakt' and o.store_id = f.store_id and o.applied_at is not null
          and date_trunc('month', o.invoice_date)::date = f.m
          and (f.applied_at is null or o.applied_at < f.applied_at)) as ja
    ) brukt on true
    left join lateral (
      select count(*)::int as ordrer, sum(x.fraktkostnad) as satser
      from settlement_ledger x
      where x.store_id = f.store_id and x.art = 'salg'
        and x.dato >= f.m and x.dato < (f.m + interval '1 month')::date
    ) l on f.kind = 'frakt' and not brukt.ja
  )
  select r.id, r.supplier, r.invoice_no, r.invoice_date, r.due_date, r.recipient, r.store_id, r.butikk, r.kind, r.m,
         r.freight_ex_vat, r.fees_ex_vat, r.sum_ex_vat, r.vat, r.total, r.parcels, r.lines,
         case when b.ja then r.ordrer end,
         case when b.ja then r.satser end,
         case when b.ja then r.diff end,
         case when not b.ja then null
              when r.applied_at is not null then coalesce(a.amount_inc_vat, 0)
              else -round(round(r.diff * r.pct / 100, 2) * (100 + r.mva) / 100, 2) end,
         b.ja and r.applied_at is null and r.m >= freight_auto_from() and (now() at time zone 'Europe/Oslo')::date >= (r.m + interval '1 month')::date,
         r.applied_at, r.applied_by, p.periode, st.number
  from r
  cross join lateral (select r.kind = 'frakt' and r.store_id is not null and not coalesce(r.is_seller, false) as ja) b
  left join settlement_adjustments a on a.id = r.adjustment_id
  left join lateral (select l.periode from settlement_ledger l where l.adjustment_id = r.adjustment_id limit 1) p on r.adjustment_id is not null
  left join settlement_statements st
         on st.store_id = r.store_id and st.annullert_at is null and r.adjustment_id = any (st.adjustment_ids)
  order by r.invoice_date desc, r.butikk nulls last, r.invoice_no;
$$;

-- Hvor hver faktura står. grunn er teksten som vises når den er stoppet.
create or replace function freight_invoice_status()
returns table (id uuid, tilstand text, grunn text)
language sql
stable
set search_path = public
as $$
  select o.id,
         case when o.kind <> 'frakt' or coalesce(s.is_seller, false) then 'utenfor'
              when o.applied_at is not null then 'fort'
              when o.maned < freight_auto_from() then 'fast_sats'
              when g.grunn is not null then 'stoppet'
              when not o.kan_tas_med then 'venter'
              else 'klar' end,
         case when o.kind = 'frakt' and not coalesce(s.is_seller, false) and o.applied_at is null
                   and o.maned >= freight_auto_from() then g.grunn end
  from freight_invoice_overview() o
  join freight_invoices f on f.id = o.id
  left join stores s on s.id = o.store_id
  cross join lateral (
    select case
      when o.store_id is null then 'Fant ikke butikken fakturaen gjelder.'
      when f.held_at is not null then 'Den er tatt ut av oppgjøret for hånd.'
      when exists (
        select 1 from freight_invoices x
        where x.id <> o.id and x.kind = 'frakt' and x.store_id = o.store_id
          and date_trunc('month', x.invoice_date)::date = o.maned) then 'Butikken har mer enn én fraktfaktura for denne måneden.'
      -- Proteria daterer fakturaen siste dag i måneden den gjelder. En annen dato kan gjelde en annen måned.
      when extract(day from o.invoice_date) <= 20 then 'Fakturaen er ikke datert på slutten av måneden, så sjekk hvilken måned den gjelder.'
      -- Ordrene og beløpet vurderes først når måneden er over.
      when not o.kan_tas_med then null
      when o.ordrer = 0 then 'Butikken sendte ingen ordre denne måneden.'
      when o.sum_ex_vat <= 0 then 'Beløpet på fakturaen er ikke over null.'
      when abs(o.forskjell) > 500 and (o.sum_ex_vat > 2 * o.satser or o.sum_ex_vat * 2 < o.satser)
        then 'Beløpet er mye høyere eller lavere enn det som er trukket.'
    end as grunn
  ) g;
$$;

-- Fører alle fakturaene som er klare. Kjøres hver morgen og når noen henter fakturaer.
create or replace function apply_due_freight_invoices()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n int := 0;
begin
  if garnly_admin_actor() is null then
    raise exception 'Bare Garnly kan endre oppgjøret' using errcode = 'insufficient_privilege';
  end if;
  -- Én kjøring om gangen, så to samtidige ikke fører den samme fakturaen.
  perform pg_advisory_xact_lock(hashtext('freight_invoices_auto'));
  for r in select s.id from freight_invoice_status() s where s.tilstand = 'klar' loop
    begin
      perform apply_freight_invoice(r.id);
      update freight_invoices set applied_by = 'Av seg selv' where id = r.id;
      n := n + 1;
    exception when unique_violation then
      null; -- Ført av en person i mellomtiden.
    end;
  end loop;
  return n;
end $$;

-- Som i 052, men en faktura som angres, føres ikke av seg selv igjen.
create or replace function undo_freight_invoice(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by  text := garnly_admin_actor();
  v_row freight_invoices;
begin
  if v_by is null then
    raise exception 'Bare Garnly kan endre oppgjøret' using errcode = 'insufficient_privilege';
  end if;
  select * into v_row from freight_invoices f where f.id = p_id for update;
  if not found or v_row.applied_at is null then
    raise exception 'Fakturaen er ikke tatt med i oppgjøret.' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from settlement_statements s where s.annullert_at is null and v_row.adjustment_id = any (s.adjustment_ids)) then
    raise exception 'Justeringen står på en avregning. Angre avregningen først.' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from freight_invoices o
    where o.id <> p_id and o.kind = 'frakt' and o.store_id = v_row.store_id and o.applied_at > v_row.applied_at
      and date_trunc('month', o.invoice_date) = date_trunc('month', v_row.invoice_date)) then
    raise exception 'Det er ført en faktura til for samme måned. Angre den først.' using errcode = 'check_violation';
  end if;
  update freight_invoices set applied_at = null, applied_by = null, adjustment_id = null, held_at = now() where id = p_id;
  delete from settlement_adjustments where id = v_row.adjustment_id;
  insert into audit_log (entity, entity_id, event, payload)
  values ('store', v_row.store_id, 'freight_invoice_undone', jsonb_build_object('faktura', v_row.invoice_no, 'av', v_by));
end $$;

revoke execute on function freight_auto_from()          from public, anon, authenticated;
revoke execute on function freight_invoice_overview()   from public, anon, authenticated;
revoke execute on function freight_invoice_status()     from public, anon, authenticated;
revoke execute on function apply_due_freight_invoices() from public, anon, authenticated;
revoke execute on function undo_freight_invoice(uuid)   from public, anon, authenticated;
grant execute on function freight_auto_from()          to service_role;
grant execute on function freight_invoice_overview()   to service_role;
grant execute on function freight_invoice_status()     to service_role;
grant execute on function apply_due_freight_invoices() to service_role;
grant execute on function undo_freight_invoice(uuid)   to service_role;

notify pgrst, 'reload schema';

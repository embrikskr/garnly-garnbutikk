-- 052: Fraktfakturaene inn i oppgjøret, og avregningen sendt fra admin (22.12.2026)
--
-- Embrik: «hente fakturaene …, lese selskap (om det er Garnkilden eller andre) og sum, og legge
-- dette inn i oppgjøret så avregningen blir riktig», og avregningen skal kunne sendes derfra.
--
-- Fraktfakturaen kommer fra Proteria (Logistras partner for frakt), én per butikk per måned, noen
-- dager ut i neste måned. Fakturaen gjelder, med ALLE kostnadene på den, også gebyrer (Embrik 22.12.2026:
-- «bruk etter fakturaen. hvor mye det faktisk koster ink alle kost»). 1.–15. avregnes lenge før den
-- finnes, så til da trekkes 70 kr per ordre foreløpig. Når fakturaen er kommet, regnes forskjellen:
--
--   forskjell = hele fakturaen uten mva − satsene som er trukket for ordrene sendt i måneden
--   butikken bærer sin prosent (90 %) av forskjellen, med mva oppå hvis den er registrert
--
-- Var frakten dyrere enn satsene, trekkes butikken. Var den billigere, får den det tilbake. Det føres
-- som én justering på siste dag i måneden, og havner i den åpne perioden etter samme regel som
-- returene (settlement_period_for): 16.–siste hvis den ikke er avregnet, ellers den neste.
-- Gebyrene («manglende EDI-gebyr») står også for seg i fees_ex_vat, så de kan vises.
--
-- INGENTING føres av seg selv: admin leser fakturaene inn, og en person tar med justeringen.
--
-- Nytt:
--   • freight_invoices: fakturaene, uten kontonummer og KID. Bare service role.
--   • freight_invoice_overview(): fakturaene med satsene, forskjellen og det den blir for butikken.
--   • apply_freight_invoice / undo_freight_invoice: ta med justeringen, eller ta den bort igjen.
--   • stores.settlement_email: hvem avregningen sendes til.
--   • settlement_statements.mail_*: når, til hvem og av hvem avregningen ble sendt.
--
-- Trygg å kjøre flere ganger. Ingen DROP. Regneboka og avregningene som finnes, er urørt.

alter table stores add column if not exists settlement_email text;
comment on column stores.settlement_email is
  'Adressene avregningen sendes til, kommaseparert. Tom = admin foreslår dem fra forrige avregning.';

alter table settlement_statements
  add column if not exists mail_claimed_at timestamptz,
  add column if not exists mail_sent_at    timestamptz,
  add column if not exists mail_to         text,
  add column if not exists mail_by         text,
  add column if not exists mail_gmail_id   text,
  add column if not exists mail_error      text;
comment on column settlement_statements.mail_claimed_at is
  'Satt rett før e-posten sendes, så to samtidige trykk ikke gir butikken to e-poster.';
comment on column settlement_statements.mail_sent_at is 'Avregningen er sendt til butikken på e-post.';

-- De fire første ble sendt av Halvor for hånd (sett i postkassen 22.12.2026).
update settlement_statements set mail_sent_at = timestamptz '2026-11-11 22:11:40+00', mail_by = 'Halvor Skrindo (for hånd)'
 where number = 'SF-2026-01' and mail_sent_at is null;
update settlement_statements set mail_sent_at = timestamptz '2026-11-25 13:37:43+00', mail_by = 'Halvor Skrindo (for hånd)'
 where number = 'SF-2026-02' and mail_sent_at is null;
update settlement_statements set mail_sent_at = timestamptz '2026-11-25 13:41:03+00', mail_by = 'Halvor Skrindo (for hånd)'
 where number in ('GK-2026-01', 'GK-2026-02') and mail_sent_at is null;

create table if not exists freight_invoices (
  id              uuid primary key default gen_random_uuid(),
  supplier        text not null check (length(supplier) between 1 and 80),
  invoice_no      text not null check (length(invoice_no) between 1 and 40),
  invoice_date    date not null,
  due_date        date,
  -- Selskapet fakturaen gjelder, slik det står: «Strikkefryd AS». Null = hele Studio Ull AS.
  recipient       text,
  store_id        uuid references stores(id),
  -- frakt = sendinger for en butikk. annet = lisenser og lignende; er aldri med i oppgjøret.
  kind            text not null check (kind in ('frakt', 'annet')),
  freight_ex_vat  numeric(12,2) not null default 0,
  fees_ex_vat     numeric(12,2) not null default 0,
  sum_ex_vat      numeric(12,2) not null,
  vat             numeric(12,2) not null,
  total           numeric(12,2) not null,
  parcels         int,
  lines           jsonb not null default '[]'::jsonb,
  gmail_id        text,
  created_at      timestamptz not null default now(),
  -- Satt når en person har tatt fakturaen med i oppgjøret. adjustment_id er null når forskjellen var 0.
  applied_at      timestamptz,
  applied_by      text,
  adjustment_id   uuid references settlement_adjustments(id) on delete set null,
  unique (supplier, invoice_no)
);
comment on table freight_invoices is
  'Fakturaene for frakt, lest fra e-posten av admin.garnly.no. Bare service role.';
alter table freight_invoices enable row level security;
revoke all on freight_invoices from anon, authenticated;
grant select, insert, update on freight_invoices to service_role;

-- Fakturaene, nyeste først, med regnestykket for dem som gjelder en butikk.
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
    left join lateral (
      select count(*)::int as ordrer, sum(x.fraktkostnad) as satser
      from settlement_ledger x
      where x.store_id = f.store_id and x.art = 'salg'
        and x.dato >= f.m and x.dato < (f.m + interval '1 month')::date
    ) l on f.kind = 'frakt'
  )
  select r.id, r.supplier, r.invoice_no, r.invoice_date, r.due_date, r.recipient, r.store_id, r.butikk, r.kind, r.m,
         r.freight_ex_vat, r.fees_ex_vat, r.sum_ex_vat, r.vat, r.total, r.parcels, r.lines,
         case when b.ja then r.ordrer end,
         case when b.ja then r.satser end,
         case when b.ja then r.diff end,
         case when not b.ja then null
              when r.applied_at is not null then coalesce(a.amount_inc_vat, 0)
              else -round(round(r.diff * r.pct / 100, 2) * (100 + r.mva) / 100, 2) end,
         b.ja and r.applied_at is null and (now() at time zone 'Europe/Oslo')::date >= (r.m + interval '1 month')::date,
         r.applied_at, r.applied_by, p.periode, st.number
  from r
  cross join lateral (select r.kind = 'frakt' and r.store_id is not null and not coalesce(r.is_seller, false) as ja) b
  left join settlement_adjustments a on a.id = r.adjustment_id
  left join lateral (select l.periode from settlement_ledger l where l.adjustment_id = r.adjustment_id limit 1) p on r.adjustment_id is not null
  left join settlement_statements st
         on st.store_id = r.store_id and st.annullert_at is null and r.adjustment_id = any (st.adjustment_ids)
  order by r.invoice_date desc, r.butikk nulls last, r.invoice_no;
$$;

-- Ta med forskjellen i oppgjøret.
create or replace function apply_freight_invoice(p_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by  text := garnly_admin_actor();
  o     record;
  v_adj uuid;
begin
  if v_by is null then
    raise exception 'Bare Garnly kan endre oppgjøret' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from freight_invoices f where f.id = p_id for update;
  if not found then raise exception 'Fant ikke fakturaen.' using errcode = 'no_data_found'; end if;
  select * into o from freight_invoice_overview() x where x.id = p_id;
  if o.applied_at is not null then
    raise exception 'Fakturaen er alt tatt med i oppgjøret.' using errcode = 'unique_violation';
  end if;
  if not coalesce(o.kan_tas_med, false) then
    raise exception 'Fakturaen kan ikke tas med: den må gjelde frakt for en norsk butikk, i en måned som er over.'
      using errcode = 'check_violation';
  end if;

  if o.justering <> 0 then
    insert into settlement_adjustments (store_id, amount_inc_vat, reason, occurred_at, kind)
    values (o.store_id, o.justering,
      format('Frakt %s etter faktura %s fra %s: %s kr med alle kostnader for %s pakker, mot %s kr trukket foreløpig for %s ordre (uten mva)',
             to_char(o.maned, 'MM.YYYY'), o.invoice_no, o.supplier,
             replace(o.sum_ex_vat::text, '.', ','), coalesce(o.parcels::text, 'ukjent antall'),
             replace(o.satser::text, '.', ','), o.ordrer),
      ((o.maned + interval '1 month' - interval '1 day') + interval '12 hours') at time zone 'Europe/Oslo', 'manual')
    returning id into v_adj;
  end if;
  update freight_invoices set applied_at = now(), applied_by = v_by, adjustment_id = v_adj where id = p_id;
  insert into audit_log (entity, entity_id, event, payload)
  values ('store', o.store_id, 'freight_invoice_applied',
          jsonb_build_object('faktura', o.invoice_no, 'maned', o.maned, 'frakt', o.sum_ex_vat, 'satser', o.satser,
                             'justering', o.justering, 'av', v_by));
  return o.justering;
end $$;

-- Ta den bort igjen. Går bare så lenge justeringen ikke står på en avregning.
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
  update freight_invoices set applied_at = null, applied_by = null, adjustment_id = null where id = p_id;
  delete from settlement_adjustments where id = v_row.adjustment_id;
  insert into audit_log (entity, entity_id, event, payload)
  values ('store', v_row.store_id, 'freight_invoice_undone', jsonb_build_object('faktura', v_row.invoice_no, 'av', v_by));
end $$;

revoke execute on function freight_invoice_overview()  from public, anon, authenticated;
revoke execute on function apply_freight_invoice(uuid) from public, anon, authenticated;
revoke execute on function undo_freight_invoice(uuid)  from public, anon, authenticated;
grant execute on function freight_invoice_overview()  to service_role;
grant execute on function apply_freight_invoice(uuid) to service_role;
grant execute on function undo_freight_invoice(uuid)  to service_role;

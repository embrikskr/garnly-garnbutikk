-- Angrefunksjonen (oppgave fra Halvor 23.12.2026): kunden angrer kjøpet på nettsiden uten å logge inn.
--
-- Edge Function `angre` lagrer meldingen her gjennom register_withdrawal. Saken vises på ordren i admin.garnly.no
-- (Garnbutikk › Ordrer). Ingen penger betales tilbake herfra: det gjør et menneske i Shopify.
--
-- Bare service role når tabellen. Kan kjøres flere ganger. Rører ingen rader som finnes.

create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default now(),
  dedupe text not null unique,
  name text not null check (char_length(name) between 1 and 120),
  order_ref text not null check (char_length(order_ref) between 1 and 40),
  email text not null check (char_length(email) between 3 and 200),
  whole_order boolean not null,
  items text not null default '' check (char_length(items) <= 1000),
  locale text not null,
  domain text not null default '',
  -- Tom når nummeret og e-posten ikke hører til samme ordre: da står saken som «Må sjekkes».
  routing_order_id uuid references public.routing_orders (id) on delete set null,
  receipt_sent_at timestamptz,
  handled_at timestamptz,
  handled_by text,
  -- Bare til fartsgrensen. Nulles etter to døgn.
  ip_hash text,
  constraint withdrawals_varer check (whole_order or items <> ''),
  constraint withdrawals_behandlet check ((handled_at is null) = (handled_by is null))
);
create index if not exists withdrawals_order on public.withdrawals (routing_order_id);
create index if not exists withdrawals_apne on public.withdrawals (received_at) where handled_at is null;

alter table public.withdrawals enable row level security;
revoke all on public.withdrawals from public, anon, authenticated;
grant select, insert, update on public.withdrawals to service_role;

-- Lagrer meldingen, eller gir den som finnes. `ny` er false når samme melding kom før. `sperret` når noen sender for mye.
create or replace function public.register_withdrawal(
  p_dedupe text, p_name text, p_order_ref text, p_order_number text, p_email text, p_whole boolean, p_items text,
  p_locale text, p_domain text, p_ip_hash text)
returns table (id uuid, received_at timestamptz, order_name text, ny boolean, kvittert boolean, sperret boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_ordre record;
  v_rad public.withdrawals;
  v_ny boolean := false;
begin
  update withdrawals w set ip_hash = null where w.ip_hash is not null and w.received_at < now() - interval '2 days';

  select * into v_rad from withdrawals w where w.dedupe = p_dedupe;
  if not found then
    if (select count(*) from withdrawals w where w.ip_hash = p_ip_hash and w.received_at > now() - interval '1 hour') >= 10
       or (select count(*) from withdrawals w where w.email = p_email and w.received_at > now() - interval '1 day') >= 10 then
      return query select null::uuid, null::timestamptz, null::text, false, false, true;
      return;
    end if;
    select o.id into v_ordre from routing_orders o
      where p_order_number <> '' and regexp_replace(o.shopify_order_name, '\D', '', 'g') = p_order_number
        and lower(coalesce(nullif(o.raw_order->>'email', ''), o.customer->>'email')) = p_email
      order by o.created_at desc limit 1;
    insert into withdrawals (dedupe, name, order_ref, email, whole_order, items, locale, domain, routing_order_id, ip_hash)
      values (p_dedupe, p_name, p_order_ref, p_email, p_whole, p_items, p_locale, p_domain, v_ordre.id, p_ip_hash)
      on conflict (dedupe) do nothing returning * into v_rad;
    v_ny := found;
    if not v_ny then select * into v_rad from withdrawals w where w.dedupe = p_dedupe; end if;
  end if;
  return query select v_rad.id, v_rad.received_at,
    (select o.shopify_order_name from routing_orders o where o.id = v_rad.routing_order_id), v_ny, v_rad.receipt_sent_at is not null, false;
end $$;

revoke all on function public.register_withdrawal(text, text, text, text, text, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_withdrawal(text, text, text, text, text, boolean, text, text, text, text) to service_role;

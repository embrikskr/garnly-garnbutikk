-- Garn fra en partnerbutikks nettbutikk inn i Garnlys Shopify (byggeplan §15d, Embrik 09.12.2026).
--
-- import-partner-yarn lager produktene og lagrer her hvilken av butikkens varianter hver ny
-- Garnly-variant kom fra. Etter sync-products blir koblingene til product_aliases
-- (`v:<variant-id>`), så lageret matcher selv der butikken mangler EAN. Ingen DROP her.

create table if not exists partner_imports (
  store_id            uuid not null references stores(id),
  external_id         text not null,          -- butikkens nøkkel, «v:<variant-id>» som i product_aliases
  shopify_product_id  text not null,
  shopify_variant_id  text,
  ean                 text,
  dkk                 numeric(12,2),          -- butikkens pris da produktet ble laget
  created_at          timestamptz not null default now(),
  primary key (store_id, external_id)
);
comment on table partner_imports is
  'Varianter laget i Garnlys Shopify fra en partnerbutikks nettbutikk (§15d). Blir product_aliases etter sync-products.';

alter table partner_imports enable row level security;
revoke all on partner_imports from anon, authenticated;

-- Koblingene til product_aliases når sync-products har laget products-radene. Kan kjøres flere ganger.
create or replace function link_partner_imports()
returns integer
language sql
security definer
set search_path = public
as $$
  with ny as (
    insert into product_aliases (store_id, external_id, product_id, note)
    select pi.store_id, pi.external_id, p.id, 'import-partner-yarn (§15d)'
    from partner_imports pi
    join products p on p.shopify_variant_id = pi.shopify_variant_id
    on conflict (store_id, external_id) do nothing
    returning 1
  )
  select count(*)::int from ny;
$$;
revoke execute on function link_partner_imports() from public, anon, authenticated;

-- Kunden betaler i én valuta, butikken gjøres opp i en annen (byggeplan §15c, 01.12.2026).
--
-- En tysk kunde betaler EUR, KreStoffer fører og gjøres opp i DKK. partner_order.ts lager ordren hos
-- butikken med kundens beløp som presentment og DKK som shopMoney, omregnet med ECB-kursen fra dagen
-- ordren lages. Regneboka (042–044) er uendret: `presentment_currency`, `gross_presentment` og
-- `shipping_presentment` er nå beløpene i butikkens oppgjørsvaluta. For danske kunder er det det
-- samme som før (DKK, kurs 1). Kundens valuta og beløp står ved siden av, og refusjoner regnes om
-- med samme kurs (refund_sync.ts).

alter table routing_groups
  add column if not exists customer_currency     text,
  add column if not exists customer_gross        numeric(12,2),
  add column if not exists customer_shipping     numeric(12,2),
  add column if not exists fx_rate_to_settlement numeric(14,6);

comment on column routing_groups.customer_currency is 'Valutaen kunden betalte i (EUR, SEK, DKK). Satt av partner_order.ts.';
comment on column routing_groups.customer_gross is 'Varene i gruppa inkl. moms, i kundens valuta.';
comment on column routing_groups.customer_shipping is 'Frakten kunden betalte, i kundens valuta. Bare på gruppa som fikk frakten.';
comment on column routing_groups.fx_rate_to_settlement is
  'ECB-kurs fra kundens valuta til butikkens oppgjørsvaluta, fra dagen ordren ble laget hos butikken. 1 når de er like.';
comment on column routing_groups.presentment_currency is 'Butikkens oppgjørsvaluta for gruppa (DKK). Satt av partner_order.ts (042, 046).';
comment on column routing_groups.gross_presentment is 'Varene i gruppa inkl. moms i butikkens oppgjørsvaluta, slik ordren ble laget i butikkens Shopify (shopMoney).';
comment on column routing_groups.shipping_presentment is 'Frakten kunden betalte, i butikkens oppgjørsvaluta. Bare på gruppa som fikk frakten.';

-- De danske gruppene fra før: kunden betalte DKK, kurs 1.
update routing_groups
set customer_currency = presentment_currency,
    customer_gross = gross_presentment,
    customer_shipping = shipping_presentment,
    fx_rate_to_settlement = 1
where presentment_currency is not null and customer_currency is null;

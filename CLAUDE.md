# Garnly garnbutikk – instruksjoner til Claude Code

Dette repoet er backend for Garnlys felles nettbutikk for lokale garnbutikker. Les `docs/Garnly_Garnbutikk_Byggeplan_v1.md` før du gjør noe større. Den er sannheten for arkitektur og beslutninger; avvik skal først inn i planen, deretter i koden.

## Hva systemet gjør

1. **Lagersynk**: leser lager fra partnerbutikkenes kassesystemer (Duell, Mystore, WooCommerce, regneark, egen Shopify via Garnly-appen) hvert 15. minutt på dagtid og hver time mellom 22 og 08 (lokal tid, `_shared/schedule.ts`), matcher mot Garnlys produkter på EAN → alias (`product_aliases`) → SKU → navn → garnnavn + fargekode, og skriver antall til butikkens *location* i Garnlys Shopify (`fhxr10-gu.myshopify.com`).
2. **Ordreruting**: når en kunde betaler i Shopify, settes ordren på hold, og den tilbys én butikk om gangen (round-robin på `last_assigned_at`). Butikken svarer i **butikkpanelet** (`panel/`, garnly-butikkpanel.vercel.app) innen en frist: 5 timer åpningstid (`stores.offer_ttl_hours`, `business_hours`). Med `stores.holiday_deadlines` på står fristen stille på helligdager og når butikken har stengt, og den som ikke svarte, får én ny frist når ingen andre har garnet (060). Ved aksept flyttes fulfillment order til butikkens location.
3. **Sending**: butikken kan skrive ut etiketten mens ordren ligger i «Til pakking» (ikonet på kortet, `shipping-label` → `_shared/etikett.ts`): finnes ingen sending i Cargonizer, lages den der og da (med `transfer=false`), og **den meldes inn til PostNord før etiketten gis ut** (`overfoerGruppe`; feiler det, får butikken ingen etikett). Det ble endret 03.11.2026: Strikkefryd leverte inn pakker før de trykket knappen, og PostNord sendte dem i retur. Kortet viser «Etikett skrevet ut». Så trykker butikken **«Slått ut og klar til sending»**, og `ship-order` gjør resten (`_shared/ship.ts`): kassauttrekk → sendingen (den fra etiketten, ellers en ny – `_shared/sending.ts`: pakkeboks, eller vanlig hentested når det ikke finnes pakkeboks i nærheten eller pakken er over 10 kg; over 35 kg stopper den; vekt, SMS-varsling) → lagring av sporing → `fulfillmentCreate` i Shopify med sporing → **overføring til PostNord** (`transfer_sync.ts`, ikke for testordrer) → etikett til DirectPrint-skriver hvis Garnly har satt en opp for butikken (`stores.directprint_printer_id`) og den ikke alt er skrevet ut, ellers ingenting. Én sending per ordre: opprettelsen er låst per gruppe, og et kall som møter låsen venter og bruker samme sending. Kanselleres ordren før overføring, slettes den uoverførte sendingen i Cargonizer (`_shared/annullering.ts`, verifisert 04.10.2026); går ikke det, står den under «Trenger handling». Er etiketten skrevet ut, er sendingen overført og blir stående meldt inn uten pakke. Kortet forsvinner fra pakkelista med én gang, og ordren ligger under «Tidligere ordrer». Hvert steg tåler å kjøres på nytt. Kortet har etikett-ikonet og den ene knappen; feiler sendingen, sier kortet «Kontakt Garnly» og ordren havner i admin under «Trenger handling». **Butikkene har ikke Shopify-tilgang**, og CargonizerConnect overførte aldri sendingen til PostNord – derfor gjør Garnly begge deler selv. Testordrer overføres aldri. `transfer_sync.ts` er også backstop for sendinger som ikke ble overført; er ordren fulfillet med et annet fraktselskap enn PostNord, eller finnes det ingen Cargonizer-sending, merkes den «sendt manuelt» (`manually_shipped_at`) uten forsøk eller driftsvarsel.
4. **Butikkpanel** (nytt utseende og ny inndeling 23.12.2026, shopadmin.garnly.no): en side butikken har oppe på nettbrettet. Sanntid via Supabase Realtime på `offers`, innlogging med Supabase Auth, tilgang styrt av `store_users` + RLS. E-post per tilbud er AV som standard (`stores.notify_offers`). Fire sider, hver sin fil i `panel/`:
   - **Ordrer** (`ordrer.js`): Nye, Skal pakkes og Sendt, med ekte bilde av hver farge. «Pakk ordren» tar tre steg: finn garnet, sett på etiketten, slå ut i kassa («Slått ut og klar til sending» = `ship-order`). Etikett-ikonet på kortet virker som før. KreStoffers ordrer har ingen knapp: de sendes fra deres egen Shopify.
   - **Garn og plagg** (`garn.js`): «Bør ta inn» (det som selger i hele Garnly og butikken har for lite av), «Alle plagg» (om butikken har garnet til plaggene i appen), «Lageret» og «Vårt salg» (`sales_report_top` / `sales_report_missed`). **Rådene følger salget:** en farge ingen har kjøpt, gir aldri et råd (Embrik 23.12.2026), og ingenting kan bestilles herfra. Regnes i `_shared/yarn_sales.ts` og `_shared/strikk_dette.ts` med samme regler som admin.garnly.no › Garn og plagg (`web/lib/garnOgPlagg.ts` i garnlyno): endres de ett sted, må det andre følge med. `purchase_advice` (051) brukes ikke lenger av panelet.
   - **Oppskrifter** (`oppskrifter.js`): +1 / − per solgt oppskrift (`pattern_sales_overview`, `log_pattern_sale`, 047) for butikker med `stores.pattern_publishers`. Garnly ser antallet på admin.garnly.no. Bare telling, ingenting i oppgjøret.
   - **Oppgjør** (`oppgjor.js`): én periode om gangen. På dansk for butikken som er selger selv.

   Alt om garn kommer fra Edge Function **`store-yarn`** (bruker-JWT, bare lesing). Den leser bare lageret til den ene butikken: ingen butikk får se hva en annen har eller selger. Bildene hentes fra nettbutikkens `products.json`, ellers fra Shopify, og huskes en uke på nettbrettet; en treg bildehenting stopper aldri en ordre. Butikken styrer selv **automatisk godkjenning** (`stores.auto_accept`) via `store-settings`; endringene havner i `audit_log`.
5. **Oppgjør** (etter samarbeidsavtalen punkt 5, fra 18.11.2026, migrasjon 040): grunnlaget per ordre er varesalg + fraktinntekt − fraktkostnad (foreløpig 70 kr per ordre, `shipping_cost_ex_vat`, rettet mot hele fraktfakturaen når den er kommet, 052) − det faktiske betalingsgebyret (`routing_orders.payment_fee`), alt uten mva. Butikken får 100 − `commission_pct` prosent (90 %), avrundet per ordre, og Garnly resten. Butikkens andel for perioden får 25 % mva regnet på summen (`stores.vat_registered`), og returer trekkes fra. **To perioder i måneden, etter dagen ordren ble sendt** (`fulfilled_at`, norsk tid): 1.–15. avregnes innen den 20. og utbetales innen den 25.; 16.–siste innen den 5. og den 10. måneden etter. Ordrer som ikke er sendt, er ikke med, og testordrer telles aldri. Refusjoner fra Shopify (`refunds/create` → `order-refunded`, nattlig backstop) blir trekk i `settlement_adjustments`: butikkens andel av det refunderte varebeløpet uten mva, pluss mva. Alt leses fra én regnebok, `settlement_ledger`, gjennom `settlement_periods` / `settlement_period_detail` / `settlement_overview`. **Avregningen** (`settlement_statements`) lages av Garnly når perioden er over (`issue_settlement_statement`): tallene og linjene fryses, og den får neste nummer for butikken i året (SF-2026-02). Utbetalingen markeres på avregningen (`mark_settlement_paid`); begge kan angres, og raden slettes aldri. Det som kommer til en periode som alt er avregnet, havner i neste åpne periode. Betalingsgebyret hentes fra Shopify av `settlement-fees` (cron hver halvtime); en periode kan ikke avregnes før alle ordrene i den har det. **Fanen «Oppgjør» i panelet** viser én periode om gangen med avregningens kolonner; butikken ser seg selv. Avregning og utbetaling gjøres på admin.garnly.no (Garnbutikk › Oppgjør), som også skriver ut avregningen. `settlement_payouts` er utgått og tom. «Refundert» står fortsatt på ordren i Tidligere ordrer.
6. **Garnly-admin**: egen fane «Garnly» i panelet, bare for brukere i `garnly_admins` (egen tabell – en admin er ikke en butikk og har ingen rad i `store_users`). Viser «Trenger handling» (eskalerte grupper, tilbud med utløpt frist, og sendinger som stoppet hos butikken – med hvem som avslo og hvorfor, eller feilmeldingen), alle ordrer på tvers av butikker med filter, nøkkeltall og synkstatus per butikk. Handlinger via `admin-actions`: gi ordren til en butikk **uten lagersjekk** (butikken kan ha bestilt inn), eller prøv ruting på nytt mot dagens lager. Kansellering er bare en lenke til Shopify – refusjon gjøres av et menneske. Alle `v_admin_*`-view filtrerer på `is_garnly_admin()` og gir butikkbrukere null rader.
   **Flytter til admin.garnly.no (17.11.2026, Embrik: «vi admin trenger bare én innlogging, og et sted der all oversikt ligger»).** Fanen «Garnbutikk» der (app-repoet `garnlyno`, `web/app/admin/garnbutikk/`) viser det samme som «Garnly» her, pluss Salg og Oppgjør for alle butikker. Serveren der sjekker admin i appens innlogging og kaller denne basen med service role-nøkkelen og `x-garnly-actor` (navnet på den som trykket). Migrasjon 038 gjør `is_garnly_admin()` sann for service role, og lar `mark_settlement_paid` / `unmark_settlement_paid` hente navnet fra headeren (`garnly_admin_actor()`); `admin-actions` tar imot samme vei (`_shared/admin_bridge.ts`). Panelets egen admin-vei (JWT + `garnly_admins`) virker som før. **«Garnly»-fanen i panelet fjernes når admin.garnly.no er prøvd**; butikkene beholder panelet.
7. **Regler som aldri brytes**: aldri over tollgrensen – en ordre tilbys bare butikker som sender til leveringslandet (`stores.country` eller `stores.ship_countries`, bare innenfor samme tollområde; `routing_orders.ship_country`, 039/045; heller ikke «Gi ordren til butikk»). Utenfor Norge deles ingen ordre: én butikk har alt, ellers eskaleres den (byggeplan §15c). Hele antallet av én varelinje kommer fra samme butikk (garnparti). Hele ordren fra én butikk foretrekkes; kan splittes per varelinje hvis ingen har alt. Shopify kan dele ordren alt i kassen (flere fulfillment orders); `order-intake` ruter hver del. Kunden betaler 79 kr frakt per butikk: hver butikk har sin egen lokasjonsgruppe i fraktprofilen. Aktivt avslag straffes ikke; timeout gir 24 t nedvekting (maks 3).

## Stack

- Supabase (eget prosjekt `zesaeleooiptrpjzqhxe`, adskilt fra Garnly-appens prosjekt): Postgres + Edge Functions (Deno/TypeScript) + pg_cron.
- Shopify Admin GraphQL API 2025-07. Alle mutasjoner i `_shared/shopify.ts` er validert mot skjemaet.
- Ingen n8n. Ingen Airtable. Ingen regneark som kilde.

## Struktur

```
supabase/migrations/      001 schema, 002 cron, 003 exclude_from_sync, 004 inventory_activated,
                          005 pos_catalog, 006 cron pos-catalog, 007 product_aliases, 008 store_panel,
                          009 group_resplit, 010 oppgjor, 011 rls, 012 cron sync-products,
                          013 pos_deduction, 014 fulfillment fra Shopify,
                          015 group_fulfilled, 016 lager-avstemming, 017 cron reconcile,
                          018 testordrer, 019 cargonizer-etikett,
                          020 mark_pos_deducted fulfilled, 021 panel-historikk,
                          022 cargonizer-overføring, 023 panelsending,
                          024 kort forsvinner ved sending, 025 garnly-admin,
                          026 cron ops-digest, 027 directprint bare Garnly,
                          028 feilet sending til admin, 029 hentested + manuell sending,
                          030 view- og funksjonstilgang (anon ut),
                          031 oppgjør: refusjoner, utbetalinger, regnebok,
                          032 etikett i «Til pakking» + sletting ved kansellering,
                          033 svarfrist 5 timer, 034 view bare lesing,
                          035 shopify-partnerbutikk (pos_system 'shopify', unik shop_domain),
                          036 salgsrapport, «manglet» og oppgjør per måned, 037 mest solgt totalt,
                          038 admin fra admin.garnly.no, 039 ruting per land,
                          040 oppgjør etter avtalen (grunnlag uten mva, halvmåneder, avregninger, betalingsgebyr),
                          041 ordre i partnerbutikkens Shopify, 042 oppgjør for selgerbutikk (DKK),
                          043 valutagebyret deles, 044 fraktinntekt per butikk,
                          045 butikk sender til flere land (ship_countries), 046 kundevaluta og kurs,
                          047 oppskriftssalg (fanen «Oppskrifter»), 048 oppskrifter for alle butikker + oversikt per butikk,
                          049 partner_imports (garn fra KreStoffers nettbutikk, §15d)
                          052 fraktfakturaer og utsending av avregningen (051 er innkjøpsråd),
                          053 fraktfakturaene føres av seg selv fra desember 2026,
                          054 angrefunksjonen (withdrawals)
                          055 garnkobling (match_items, stores.match_review, forslag fra match-suggest)
                          056 holde av garn som er tilbudt eller solgt (stores.hold_yarn, v_yarn_held, offer_if_free)
                          057 helse per butikk (store_health, store_health_limits, stores.pause_when_stale)
                          058 butikken kobler til selv (store_connections, store_stock_files, nøkkel i Vault)
                          059 helse: siste 90 dager, minst to hendelser for gult og tre for rødt
                          060 svarfrist på helligdager og stengte dager (stores.holiday_deadlines, closed_from/to, offers.deadline_note)
                          050 moms i leveringslandet (selgerbutikk: momslinjer, provisjon av varene uten riktig moms)
                          051 innkjøpsråd til butikkene (fanen «Innkjøpsråd»)
supabase/seed/            product_aliases.sql (varer uten brukbar EAN, kjøres etter første sync-products)
panel/                    butikkpanelet (statisk side, Vercel med rot `panel/`).
                          garnly-butikkpanel.vercel.app – deployes av git push
supabase/functions/
  _shared/adapters/       PosAdapter-grensesnitt + duell.ts, mystore.ts, woocommerce.ts, csv.ts (regnearket butikken laster opp), shopify.ts (partnerbutikkens egen Shopify)
  _shared/shopify.ts      GraphQL-klient (inventory, fulfillment orders, webhooks)
  _shared/routing.ts      REN logikk: planGroups (splitt), deadlineWithinBusinessHours
  _shared/matching.ts     REN logikk: matchLines (EAN → alias → SKU → navn → garnnavn + fargekode)
  _shared/pages.ts        leser alle radene side for side (allRows), og butikkens alias (loadAliases)
  _shared/schedule.ts     REN logikk: når en butikk er due (nattintervall + grace)
  _shared/inventory.ts    REN logikk: salgbart antall (buffer + ventende kassauttrekk)
  _shared/fulfillment.ts  REN logikk: kobler Shopify-sendinger til grupper
  _shared/testorder.ts    REN logikk: er ordren en testordre (tag TEST / order.test)
  _shared/fulfillment_sync.ts  henter fulfilled_at fra Shopify (webhook + backstop)
  _shared/transfer_sync.ts     overfører Cargonizer-sendingen til transportøren (webhook + backstop), eller merker «sendt manuelt»
  _shared/ship.ts              «Slått ut og klar til sending»: uttrekk → sending → fulfillment → overføring → etikett
  _shared/sending.ts           sendingen i Cargonizer for én gruppe: finn eller lag (alltid transfer=false), låst per gruppe
  _shared/etikett.ts           etikett-ikonet: lager sendingen i «Til pakking», skriver ut eller gir PDF
  _shared/annullering.ts       kansellert ordre → slett uoverført sending, ellers «Trenger handling» (+ backstop)
  _shared/shipping/consignment.ts  REN logikk: consignment-XML, vekt, sporingsnummer, mobilnummer
  _shared/koble_til.ts    REN logikk: adressen, godkjenningslenken og svaret fra WooCommerce
  _shared/regneark.ts     REN logikk: leser CSV og .xlsx, og sier hvilke linjer som ikke kan leses
  _shared/match_suggest.ts REN logikk: forslag, «garn vi ikke har» eller «ikke garn» for ukoblede varer; navnekontroll av det som alt er koblet
  _shared/double_barcode.ts REN logikk: samme strekkode på to garn i kassa – bare det som heter det samme som fargen, teller
  _shared/lines.ts        REN logikk: varelinja butikken plukker fra (variant, EAN, SKU, garnpakkeinnhold)
  _shared/sent_from.ts    REN logikk: hvilken butikk hver pakke kommer fra, til e-posten med sporing
  _shared/strikk_dette.ts REN logikk: har butikken garnet til plaggene i appen
  _shared/yarn_sales.ts   REN logikk: hva som selger i Garnly, og hva butikken bør ha mer av
  _shared/settlement.ts   REN logikk: hvor mye refundert varebeløp som trekkes fra hvilken gruppe/butikk
  _shared/payment_fee.ts  REN logikk: betalingsgebyret for en ordre, lest av Shopifys transaksjoner
  _shared/vat.ts          REN logikk: momssats i leveringslandet (OSS) og momsen i en pris med moms
  _shared/refund_sync.ts  refusjon fra Shopify → settlement_adjustments (webhook + backstop), registrerer webhooken
  _shared/offers.ts       makeNextOffer, escalateGroup, refreshOrderStatus
  _shared/shopify_oauth.ts  REN logikk: Garnly-appen i partnerbutikkens Shopify (hmac, state, tilganger)
  _shared/partner_shop.ts   nøkler fra Garnly-appen i store_secrets, fornying, partnerGql mot butikkens Shopify
  _shared/partner_order.ts  partnerbutikk godtar → ordren lages i deres Shopify (betalt, kunden som kunde); sporingen hentes tilbake
  _shared/shipping/       cargonizer.ts (finn sending + hent etikett-PDF), bookShipment, shipmondo.ts
  sync-store/             cron: kassesystem → inventory → Shopify (+ metafelt garnly.stock_by_store)
  sync-products/          Shopify-varianter → products-tabellen (+ slår på inventory tracking)
  order-intake/           webhook orders/paid → hold → planGroups → offers
  offer-respond/          svar fra panelet (POST + bruker-JWT), engangslenke (GET) og internt kall
  timeout-sweeper/        cron hvert minutt
  order-cancelled/        webhook orders/cancelled; sletter uoverført sending (+ backstop-cron)
  order-refunded/         webhook refunds/create → trekk i oppgjøret; nattlig backstop (cron 04:50 UTC)
  settlement-fees/        cron hver halvtime + admin.garnly.no: betalingsgebyret per ordre fra Shopify → routing_orders.payment_fee
  fulfillment-webhook/    webhook fulfillments/create → fulfilled_at (CargonizerConnect fulfiller)
  pos-webhook/            Mystore products/update → trigger synk
  pos-catalog/            daglig cron: Duells product/list → pos_catalog (strekkoder)
  reconcile-inventory/    nattlig cron: leser on_hand fra Shopify og retter avvik
  shipping-label/         etikett-ikonet: lager sendingen i «Til pakking», PDF eller DirectPrint (bruker-JWT)
  ship-order/             panelknappen «Slått ut og klar til sending» (bruker-JWT)
  store-settings/         butikkens egen innstilling: auto-godkjenning (bruker-JWT)
  backfill-lines/         vedlikehold: etterfyller varelinjer med felt som kom til senere
  import-partner-yarn/    vedlikehold: garn fra KreStoffers nettbutikk inn i Garnlys Shopify (§15d, _shared/partner_import.ts)
  shopify-install/        Garnly-appen: installasjon og innlogging i partnerbutikkens egen Shopify
  admin-actions/          Garnly-admin: gi ordren til en butikk, prøv ruting på nytt (admin-JWT)
  store-yarn/             panelets «Garn og plagg», bildene av garnet og oppskriftene (bruker-JWT, bare lesing)
  angre/                  åpent mottak for angreskjemaet i nettbutikken → withdrawals + kvittering (`_shared/withdrawal.ts`)
  koble-til/              butikken kobler til WooCommerce eller regneark selv, fra lenken eller panelet (panel/koble-til.html)
  match-suggest/          hver natt: forslag til kobling for varer synken ikke kjente igjen → match_items. Kobler ingenting selv
  yarn-facts/             admin.garnly.no: garnfakta som mangler i Shopify, les og fyll tomme felt (_shared/yarn_facts.ts)
  ops-digest/             daglig cron kl. 08: e-post hvis noe står i «Trenger handling» (også feilede sendinger)
scripts/                  set-barcodes.ts, import-products.ts, backfill-store-inventory.ts, enable-tracking.ts
dashboard/                Next.js admin-dashboard (Vercel): oversikt, ordrer, umatchet, lager, synk
shopify-app/              Shopify Function: kassevalidering «ett parti fra én butikk» (§7)
shopify-partner-app/      Garnly-appen for utenlandske partnerbutikker med egen Shopify (én app per butikk, se README)
```

## Regler for arbeid i repoet

- **Ren logikk skal være testbar uten I/O.** Rutingsregler i `routing.ts`, matching i `matching.ts`. Ikke legg forretningslogikk i `index.ts`-filene.
- **Kjør `deno task check` og `deno task test` før hver commit.** CI kjører det samme.
- **Ny adapter** = én ny fil i `_shared/adapters/`, registrert i `index.ts`. Ingenting annet skal endres.
- **PostgREST gir høyst 1000 rader per kall, uten å si fra.** Kan en tabell passere 1000 rader, leses den med `allRows` (`_shared/pages.ts`) og `.order()` på nøkkelen. Uten fast rekkefølge kan en rad komme to ganger og en annen ikke i det hele tatt.
- **Hemmeligheter** ligger i `store_secrets`-tabellen (per butikk) eller i Edge Function secrets. Aldri i kode, aldri i `pos_config`.
- **Shopify-mutasjoner**: valider nye operasjoner mot skjemaet (Shopify MCP `validate_graphql_codeblocks` eller Shopify GraphiQL) før bruk.
- **Destruktive operasjoner mot Shopify** (arkivere produkter, slette locations, nullstille lager for alle) krever eksplisitt bekreftelse fra Embrik i samme melding.
- **Språk**: kode og identifikatorer på engelsk, kommentarer, meldinger til butikker og dokumentasjon på norsk.
- **Panelet skal aldri gjøre forretningslogikk.** Godta/avslå går via `offer-respond`, sending via `ship-order`. Serveren eier lagersjekk, Shopify-flytting, fraktbestilling og fulfillment. Panelet leser, viser og trykker.
- **Admin-tilgang sjekkes to steder.** Viewene filtrerer på `is_garnly_admin()`, men et endepunkt som *endrer* noe (`admin-actions`) må sjekke `garnly_admins` eksplisitt – et view som gir null rader skjuler data, men stopper ingen POST.
- **Butikkens innstillinger lagres via `store-settings`**, aldri rett på tabellen: panelet har ikke skriverett på `stores`, og endringer som auto-godkjenning skal i revisjonsloggen.
- **Fraktoppsett ligger i `stores`**, ikke i koden: `shipping_sender_id`, `shipping_transport_agreement`, `shipping_product`, `shipping_product_fallback`, `directprint_printer_id`. Skriveren settes bare av Garnly, aldri av butikken. Avtale-id-ene er ulike per butikk, og et transportørbytte skal ikke kreve ny utrulling.
- **Varelinjene skal kunne plukkes uten oppslag.** `line_items` lagrer variant, SKU, strekkode og garnpakkeinnhold ved ordremottak (`_shared/lines.ts`). Bildet lagres ikke på linja; panelet henter det på varianten (`store-yarn`). Nye felt der krever en kjøring av `backfill-lines` for ordrer som alt ligger i panelet.
- **Nye view og funksjoner i `public` er åpne for `anon` til du sier noe annet.** Supabase gir anon og authenticated tilgang til alt nytt der, og anon-nøkkelen står i `panel/config.js`. Et view er enten `security_invoker = true`, eller kjører som eier og filtrerer selv på `current_store_ids()` / `is_garnly_admin()` – og får `revoke all ... from anon, authenticated` uansett, deretter `grant select ... to authenticated` hvis panelet leser det. Aldri mer enn SELECT: Supabase gir authenticated *alle* rettigheter på nye view, et enkelt view over én tabell er automatisk oppdaterbart, og som eier går det forbi RLS (034: en butikkbruker kunne slette sin egen butikkrad gjennom v_panel_stats). En funksjon får `revoke execute ... from public, anon` (og `authenticated` hvis bare Edge Functions/cron kaller den) og `set search_path = public`. Se 030 og 034. Linteren flagger de sju panel/admin-viewene som «security definer» – det er bevisst.
- **Oppgjøret regnes i databasen, ett sted.** Grunnlaget, delingen og øreavrundingen per ordre står i `settlement_ledger`, summene og mva per periode i `settlement_period_totals`, og returene i triggeren på `settlement_adjustments` (040) – ikke i TypeScript, ikke i panelet, ikke i admin.garnly.no. De viser tallene; de summerer ingenting som noen betaler etter. En avregning er frosset når den er laget: endres noe etterpå, viser `avvik` forskjellen, og avregningen står. En avregning eller utbetaling angres ved å annullere (`annullert_at`) eller nulle markeringen, aldri ved å slette raden. Mva-satsen på varene står ett sted (`settlement_ex_vat`; for selgerbutikk tar den gruppas `vat_pct`, satsen i leveringslandet fra `_shared/vat.ts`, 050).
- **Supabase-koblingen (MCP) stopper SQL med DROP eller DELETE** til noen bekrefter i appen, og går ut på tid etter 60 s hvis ingen gjør det. Skriv migrasjoner uten dem når det går, eller be Embrik kjøre dem.
- **Ikke legg kundedata i panel-viewene** utover det butikken trenger for å pakke og sende. `routing_orders.raw_order` skal aldri eksponeres.
- **Ikke gjett på kassesystem-API-er.** Begge adaptere er verifisert mot ekte data (sept. 2026, Mystore-fargen 09.10.2026); feltnavn står i filhodene. Ved avvik: logg en rå eksempelrad og juster.
- **Sortimentet styres i Shopify.** Aldri opprett produkter i Shopify fra butikkdata. Nye produkter legges inn av Embrik/Halvor; `sync-products` plukker dem opp. Ett unntak (byggeplan §15d, 09.12.2026): garnet KreStoffer har, er lagt inn fra deres nettbutikk, med tag `kun-krestoffer`, bare synlig i Danmark/EU (markedet Norge har egen publikasjon uten dem).

## Status og åpne punkter

Se `docs/STATUS.md`. Oppdater den når noe blir avklart eller bygget.
**Skal du deploye eller ta over arbeidet: les `docs/OPPDRAG_CLAUDE_CODE.md` først.**
Den sier hvor vi står, hva som er endret, og i hvilken rekkefølge ting må gjøres.

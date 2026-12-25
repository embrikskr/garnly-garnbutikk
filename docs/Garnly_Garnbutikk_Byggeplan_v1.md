# Garnly – Garnbutikken: teknisk byggeplan

**Versjon 1.0 · 27. august 2026 · Utkast til Embrik og Halvor**
Bygger videre på `Garnly_Ordreruting_Teknisk_Oppsett.md` (v0.1) og `Garnly_Ordrefordeling_Logikk.md` (v0.2). Der denne planen avviker fra de to, gjelder denne.

---

## 0. Hva som er endret siden juli-dokumentene

| Tema | Juli 2026 | Nå |
|---|---|---|
| Orkestrering | n8n | **Supabase Edge Functions + pg_cron** (n8n utgår) |
| Database | Supabase/Postgres (evt. Airtable i fase 0) | **Eget Supabase-prosjekt for garnbutikken**, adskilt fra app-/oppskriftsdatabasen |
| Lagerkilde | Lager vedlikeholdes i Shopify per location | **Butikkenes kassesystemer er kilden.** Garnly leser Duell, Mystore m.fl. og skriver til Shopify |
| Hele ordren fra én butikk | Absolutt krav, ellers eskalering | **Foretrukket, ikke absolutt.** Ufravikelig regel: hele antallet av én varelinje fra samme butikk (garnparti). Ordren kan splittes per varelinje mellom butikker hvis ingen har alt |
| Frist for butikk | 60 min | **Noen timer** (konfigurerbar; 5 t i åpningstid fra 08.10.2026, var 3 t) |

Alt annet står: Garnly er merchant of record i én sentral Shopify, butikkene er locations, tilbud går sekvensielt til én butikk om gangen, round-robin på `last_assigned_at`, timeout gir nedvekting, avslag straffes ikke, kunden betaler frakt, Shipmondo (eller Cargonizer) via API.

---

## 1. Målbilde i én setning

Kunden handler i Garnlys Shopify. Hvert 15. minutt leser Garnly lageret i hver partnerbutikks kassesystem og speiler det inn på butikkens location i Shopify. Når en kunde betaler, finner Garnly butikken(e) som kan levere, tilbyr ordren én butikk om gangen med frist, og butikken som godtar får etikett og sender.

---

## 2. Arkitektur

```
Kassesystemer                    Garnly backend (Supabase, eget prosjekt)          Shopify (Garnly)
┌──────────┐  pull hvert 15 min  ┌─────────────────────────────────────┐          ┌──────────────┐
│ Duell    │ ──────────────────► │ sync-duell      ┐                   │ inventory │ Locations:   │
│ Mystore  │ ──────────────────► │ sync-mystore    ├─► inventory-tabell├─────────► │  Nøstet Mitt │
│ (neste)  │  webhook/pull       │ sync-<system>   ┘        │          │ SetQty    │  Garnkilden  │
└──────────┘                     │                          ▼          │          │  Strikkefryd │
                                 │   stores · products · inventory     │          │  …           │
                                 │   routing_orders · offers · audit   │ orders/  │              │
                                 │                          ▲          │ paid     │ Checkout +   │
                                 │ order-intake ◄───────────┼──────────┼───────── │ validering   │
                                 │ make-offer → varsel ─────┼─► e-post/SMS        │ (Function)   │
                                 │ offer-respond ◄──────────┼── butikk klikker    │              │
                                 │ timeout-sweeper (cron)   │          │ FO hold/ │              │
                                 │ ship (Shipmondo API) ────┼──────────┼─► move/  │              │
                                 └──────────────────────────┼──────────┘ release  └──────────────┘
                                                            ▼
                                                   Admin-dashboard (Next.js/Vercel)
```

**Prinsipp:** Shopify er butikken kunden ser og hovedboken for ordre og lager per location. Supabase er motoren og sannheten for ruting, tilbud, frister og synk-status. Kassesystemene er sannheten for fysisk lager.

---

## 3. Hvorfor eget Supabase-prosjekt

- Feil, brudd eller re-synk i garnbutikken rammer aldri brukere, oppskrifter eller designeroppgjør i app-prosjektet.
- Utviklere og partnere kan få tilgang til garnbutikk-prosjektet uten å komme nær persondata i appen.
- Ulike lastprofiler: appen er lese-tung med persondata, garnbutikken er skrive-tung med maskindata hvert 15. minutt.
- Kobling app → garnbutikk («hvem har garnet til denne oppskriften») løses som et lite lese-API eller lenke til Shopify-produktet. Enveis, lesende, ingen felles database.

Kostnad: to prosjekter på Pro-plan er 2 × 25 USD/mnd. Garnbutikken kan starte på gratisplan i pilot.

**Volum, for ordens skyld:** 5 000 produkter × 10 butikker = 50 000 lagerrader. En full synk skriver dette på sekunder. Postgres håndterer dette som en liten database.

---

## 4. Kassesystem-adaptere

Én adapter per system, felles grensesnitt. Adapteren har bare én jobb: returnere `[{ ean, sku, quantity }]` for én butikk.

```ts
interface PosAdapter {
  system: 'duell' | 'mystore' | ...;
  fetchStock(store: StoreConfig): Promise<Array<{ ean: string | null; sku: string | null; qty: number }>>;
}
```

### 4.1 Duell (verifisert mot Duells egen WooCommerce-integrasjon på GitHub)

| | |
|---|---|
| Base-URL | `https://api.kasseservice.no/v1/` |
| Innlogging | `POST getaccesstokens` med `client_number` + `client_token` (fra Duell Admin → System → Integrasjoner → API-oppsett) → Bearer-token. Token caches, fornyes ved 401 |
| Lager | `GET all/product/stock?department=<department_token>&length=<n>&start=<offset>&filter[view_on_webshop]=true` |
| Respons | `{ status, total_count, data: [ { product_number, department: [ { stock } ], … } ] }` |
| Produktoppslag | `GET product/list?filter[product_number]=…` (bruk for å hente strekkode/EAN og navn ved første synk) |
| Paginering | `start`/`length`, Duells eget plugin bruker pause på 0,5 s mellom sider |
| Full dokumentasjon | `https://api.kasseservice.no/docs` (bak captcha, må åpnes i nettleser) |

Merk: `department` er butikkens avdelings-token i Duell. Én Duell-konto kan ha flere avdelinger (= flere fysiske butikker). Hver avdeling blir én Garnly-`store` og én Shopify-location. **Må verifiseres:** hvilket felt som gir EAN i `all/product/stock` (om det mangler, hent fra `product/list` én gang og cache).

### 4.2 Mystore / Acendy API (verifisert mot API-blueprint)

| | |
|---|---|
| Base-URL | `https://api.mystore.no/shops/<butikknavn>/` |
| Innlogging | Personlig tilgangstoken (gyldig 10 år) fra `https://auth.mystore.no`, eller OAuth-app. Header `Authorization: Bearer …`, `Accept: application/vnd.api+json` |
| Lager | `GET products?page[size]=50&page[number]=n&fields[products]=sku,ean,quantity,updated_at` og `GET product-variants?page[size]=50…` (varianter har egne `quantity`, `sku`, `ean`) |
| Delta-synk | `filter[updated_at][path]=updated_at&filter[updated_at][value]=<siste synk>&filter[updated_at][operator]=gte` → bare endrede produkter |
| Webhooks | `products/update`, `products/create`, `products/delete` med HMAC-header `X-No-Mystore-Hmac-Sha256`. Bruk disse i tillegg til pull, da blir lageret nesten sanntid |
| Rate limit | 120 kall/min per token. 5 000 produkter à 50 per side = 100 kall = ca. 1 minutt |
| Dokumentasjon | `https://mystoreapi.docs.apiary.io/` |

Mystore Datakasse og nettbutikk deler samme produktbase, så `quantity` er butikkens reelle lager.

### 4.3 Neste systemer

Vanlige i norske garnbutikker: Front Systems, Tellix, Zettle, Shopify POS, Vipps/Softpay, PCKasse. Hvert nytt system = én ny fil `adapters/<system>.ts` på 100–200 linjer. Ingenting annet endres.

**Fallback for butikker uten API:** en `adapters/csv.ts` som leser en CSV butikken laster opp i dashboardet (EAN, antall). Bedre enn å vente på integrasjon.

---

## 5. Produktmatching (den viktigste datajobben)

Garnly har allerede 133 produkter i Shopify og en garndatabase (`Garn_database/`, Sandnes, Rauma m.fl.). Matching gjøres på **EAN/strekkode** på variantnivå (ett nøste i én farge = én EAN).

Tabell `products` i Supabase: `ean`, `shopify_variant_id`, `shopify_inventory_item_id`, `name`, `brand`, `color_code`. Shopify-varianten må ha `barcode` satt.

Regler:
1. Kassesystemets rad matches på EAN. Treff → skriv lager.
2. Ingen treff, men SKU/produktnummer matcher et kjent mønster (f.eks. Sandnes' varenummer) → foreslå kobling i dashboardet.
3. Ingen treff → rad i `unmatched_items` (butikk, ean, sku, navn, antall). Vises i dashboardet så noen kan koble eller opprette produktet i Shopify.

Butikkens lager for varer Garnly ikke selger ignoreres. Varer Garnly selger som butikken ikke har, får 0 på den locationen.

**Rekkefølgen i dag (`_shared/matching.ts`):** EAN → alias (`product_aliases`) → SKU → navn → **garnnavn +
fargekode** (fra 09.10.2026). Det siste steget er for butikker som ikke har EAN på alle farger
(Strikkefryd: Saga, Tilia, Pernilla …) og for farger der Shopify mangler EAN. Det kobler bare når
nøyaktig én variant har garnnavnet og koden, aldri mot en variant med en annen EAN enn butikkens,
og bare til merket kassa oppgir når merket er kjent (Alva finnes hos både Filcolana og Solberg).
Mystore gir fargen per variant (fargesett + fargeverdi); Duell har den i varenavnet.

**Samme strekkode på flere varer i kassa (`_shared/double_barcode.ts`, fra 25.12.2026):** bare varene som heter det
samme som fargen hos Garnly, teller. De andre har feil strekkode, og kobles som om de ikke hadde noen. Sier navnene
ingenting, eller peker alle på en annen farge, legges de sammen som før.

---

## 6. Lagersynk til Shopify

Edge Function `sync-store` kjøres av pg_cron hvert 15. minutt per aktiv butikk (forskjøvet, så ikke alle går samtidig):

1. Kall adapteren, få `[{ean, qty}]`.
2. Skriv til `inventory (store_id, product_id, qty, synced_at)` med upsert.
3. Beregn diff mot forrige synk. Kun endrede rader sendes til Shopify.
4. Shopify: `inventorySetQuantities` (GraphQL Admin API) med `name: "available"`, `reason: "correction"`, opptil 250 rader per kall, på `shopify_location_id` for butikken.
5. Oppdater `stores.last_sync_at`, `last_sync_status`, `last_sync_rows`. Feil → `sync_errors` og varsel til ops hvis 3 synker på rad feiler.

Første synk for en ny butikk er full. Deretter skrives bare endringer, så Shopify-kallene er få selv med mange produkter.

**Sikkerhetsbuffer:** valgfritt per butikk, `safety_stock` (f.eks. 1). Shopify får `qty - safety_stock` så butikksalg i mellomtiden ikke gir tomt hylle når nettordren kommer. Startverdi 0, justeres etter erfaring.

---

## 7. Kassevalidering i Shopify («ett parti fra én butikk»)

Shopify lar kunden kjøpe 7 nøster så lenge summen over alle locations er 7, og splitter gjerne 4 + 3. Det bryter partiregelen. Løsning: **Shopify Function – Cart and Checkout Validation** i en liten custom app.

- Synken skriver et metafelt på hver variant: `garnly.stock_by_store = {"<location_id>": qty, …}` (JSON). Oppdateres i samme kall som lageret.
- Funksjonen leser handlekurven og metafeltet per linje, og sjekker: *finnes minst én butikk som har hele antallet av denne linjen?* Nei → blokker med melding: «Vi har dessverre ikke 7 nøster av denne fargen fra samme parti akkurat nå. Prøv 5, eller velg en annen farge.»
- Funksjonen sjekker **ikke** at én butikk har hele kurven. Det er rutingens jobb (§8).

Det er den eneste koden som bor i Shopify. Fase 1 kan kjøre uten den (ordre uten kvalifisert butikk eskaleres manuelt), men den bør inn før nasjonal lansering.

---

## 8. Ordreruting

### 8.1 Trigger og hold
Shopify-webhook `orders/paid` → Edge Function `order-intake`. Verifiser HMAC. Idempotent på `shopify_order_id`. Sett `fulfillmentOrderHold` umiddelbart.

### 8.2 Kvalifisering
Fra `inventory` (ferskt fra siste synk): for hver varelinje, hvilke butikker har `qty >= antall`?

**Trinn 1 – hele ordren fra én butikk (foretrukket).**
`candidates = butikker som kvalifiserer for ALLE linjer`. Finnes minst én → én rutingsgruppe med hele ordren.

**Trinn 2 – splitt per varelinje (reserve).**
Ingen butikk har alt → del linjene i færrest mulig grupper (grådig: velg butikken som dekker flest gjenværende linjer, gjenta). Hver gruppe rutes uavhengig med egen tilbudsrunde. Shopify: `fulfillmentOrderSplit` per gruppe.

**Ingen butikk for en linje** (skal ikke skje med §7 på, men kan skje ved butikksalg i mellomtiden) → gruppen får status `escalated`, ops varsles.

### 8.3 Tilbud og round-robin (uendret fra juli)
Per gruppe: kandidater sorteres med spørringen fra `Garnly_Ordrefordeling_Logikk.md` §2 (`last_assigned_at` eldst først, `timeout_streak` × 24 t, `created_at` tiebreak). Tilbud til én butikk om gangen, `deadline_at = now + frist`. Ved aksept: `last_assigned_at = now()`, `assigned_count += 1`, `timeout_streak = 0`. En butikk som tar én gruppe i en splittet ordre teller som én tildeling.

### 8.4 Frist
Konfig `offer_ttl_hours` (5 fra 08.10.2026, startet på 3) og `business_hours` per butikk. Fristen løper kun i åpningstid; et tilbud sendt kl. 17 med stengt kl. 18 fortsetter kl. 10 neste dag. Kunden får uansett ordrebekreftelse med en gang og en forventet leveringstid som tar høyde for dette.

Fra 25.12.2026, bak bryteren `stores.holiday_deadlines` per butikk: fristen står også stille på søndager, helligdager i butikkens land, julaften, nyttårsaften og dagene butikken selv har stengt (`closed_from`–`closed_to`). Hvorfor den er flyttet, står i `offers.deadline_note`.

### 8.5 Aksept
`offer-respond` (signert engangs-token i lenken):
1. Sjekk at tilbudet fortsatt er `offered`.
2. **Re-verifiser lager live** via adapteren for den butikken (ikke fra cache). Ikke nok → tilbudet markeres `declined_stock`, neste butikk.
3. `fulfillmentOrderMove` til butikkens location, `fulfillmentOrderReleaseHold`.
4. Book frakt (§10), skriv tracking med `fulfillmentCreateV2`.
5. Status `assigned`, kvittering til butikken.

### 8.6 Avslag, timeout, kansellering
Som i juli-dokumentet: avslag → neste kandidat uten straff. `timeout-sweeper` (pg_cron hvert minutt) markerer utløpte tilbud, øker `timeout_streak`, går videre. `orders/cancelled` avbryter aktive tilbud. Tom kø → `escalated`. Med `holiday_deadlines` på får butikken som ikke svarte, først én ny frist neste åpne dag hvis den fortsatt har garnet, og en stengt butikk får ikke tilbud når åpne butikker har alt.

---

## 9. Varsling og partnerflate

**MVP:** e-post (Resend eller Postmark) + SMS (Twilio) med to lenker: Godta / Avslå. Landingssiden viser ordrelinjene, frist og en knapp. Ingen innlogging.

**Fase 2:** partnerside på Vercel med innlogging (Supabase Auth, magic link), åpne tilbud, historikk, egen fordeling og synk-status for egen butikk.

---

## 10. Frakt

Uendret beslutning: butikken sender, Garnly eier avtalen, kunden betaler frakt.

**Avklart 30.09.2026: Cargonizer (Logistra), booket av Garnly – ikke av CargonizerConnect.**
Fraktvalget som sto åpent fra juli er tatt, og med det også *hvem* som booker.

Veien dit gikk om et mellomsteg som ikke holdt. Først lot vi CargonizerConnect-appen i
Shopify lage sendingen og fulfille ordren, mens Garnly bare leste resultatet. Ekte ordre
#1004 viste to hull i det:

1. **Butikkene har ikke tilgang til Shopify-admin.** De kunne ikke trykke «Fulfill with
   CargonizerConnect», og ordren ble liggende til noen med admin-tilgang gjorde det for dem.
   Å gi hver butikk Shopify-tilgang er ikke et alternativ: da ser de alle butikkers ordrer.
2. **CargonizerConnect overfører ikke sendingen til transportøren.** Appen har bare
   innstilling for automatisk overføring på «Home Small main shipment», ikke på pakkeboks.
   Sendingen ble stående som «Usendt», PostNord fikk aldri EDI, og sporingsnummeret kunden
   fikk i Shopify var dødt.

Derfor gjør backenden det selv, fra butikkpanelet, på ett trykk («Slått ut og klar til
sending», se `_shared/ship.ts`):

1. kassauttrekket registreres (`mark_pos_deducted`, med butikkbrukerens egen JWT)
2. sendingen opprettes i Cargonizer: `POST /consignments.xml` med butikkens avsender-ID,
   butikkens transportavtale, produkt Parcel Locker (`postnord_mypack_small`), nærmeste
   pakkeboks fra `/service_partners.xml`, vekt fra varene, SMS-varsling, og `transfer=false`.
   Er etiketten alt skrevet ut fra «Til pakking», finnes sendingen og gjenbrukes (se under).
   Finnes ingen pakkeboks i nærheten, eller pakken er over 10 kg, går den til nærmeste
   hentested (`mypack`, `stores.shipping_product_fallback`). Over 35 kg, eller uten
   mobilnummer, stopper den med «Kontakt Garnly» (STATUS.md, 01.10.2026)
3. sendings-id, sendingsnummer, sporingsnummer og sporingslenke lagres
4. Shopify fulfilles med sporing (`fulfillmentCreate`, `notifyCustomer`)
5. sendingen overføres til PostNord (`POST /consignments/transfer.xml`, `transfer_sync.ts`),
   bortsett fra testordrer
6. etiketten skrives ut på butikkens DirectPrint-skriver hvis den ikke alt er skrevet ut

Hvert steg tåler å kjøres på nytt: før vi lager en sending leter vi etter en som finnes, og
før vi fulfiller spør vi Shopify om det gjenstår noe. Testordrer overføres aldri, så
ingenting går til transportøren.

**Endret 04.10.2026: etiketten kan skrives ut i «Til pakking».** Butikken teiper etiketten på
mens de pakker, ikke etterpå. Ikonet på kortet (`shipping-label`, `_shared/etikett.ts`) lager
sendingen hvis den ikke finnes – samme oppsett som over, alltid `transfer=false` – og skriver
den ut (DirectPrint) eller åpner PDF-en. Overføringen til PostNord skjer først i steg 5, når
pakken faktisk er slått ut. Én sending per ordre: opprettelsen er låst per gruppe
(`consignment_lock_at`), og et kall som møter låsen venter på den andre i stedet for å feile.
Oppslag på ordrenummer går aldri bakover i tid (`sokFra`): ordrenummer gjentar seg etter
butikkbyttet i september.

Kanselleres ordren mellom etikett og overføring, slettes den uoverførte sendingen
(`DELETE /consignments/<id>.xml` – udokumentert, men verifisert på #1010 04.10.2026: sendingen
forsvant fra søket). Bare sendinger Garnly vet hører til gruppen slettes: den lagrede, og de
`audit_log` sier vi laget. Går slettingen ikke, står ordren under «Trenger handling» med
beskjed om å slette den for hånd, og en backstop (cron hver halvtime) prøver igjen.

Transportavtale og produkt ligger per butikk i `stores` (`shipping_transport_agreement`,
`shipping_product`), ikke i koden: avtale-id-ene er ulike per butikk, og et transportørbytte
skal ikke kreve ny utrulling.

**Konsekvens som bør ses på:** produktet er det samme uansett hva kunden valgte i kassen.
Velger kunden hjemlevering, sendes pakken likevel til pakkeboks. Så lenge butikken bare
tilbyr én fraktmåte stemmer det, men fraktvalg i kassen må kobles til `shipping_product`
før flere alternativer slås på.

Adapter-mønsteret står (`shipping/cargonizer.ts`, `shipping/shipmondo.ts`), men Shipmondo er
ikke i bruk.

**Ny konsekvens av splitt (§8.2):** kunden betaler én frakt, men to etiketter bookes. Anbefaling: Garnly dekker den ekstra etiketten i pilot, og `split_rate` måles. Alternativ: trekkes fra provisjon på ordren. Policyvalg, ikke teknisk.

**Avgjort 21.11.2026 (Embrik):** helst én butikk; blir det flere, betaler kunden 79 kr frakt per butikk. Hver butikk har sin egen lokasjonsgruppe i fraktprofilen, så Shopify legger frakten sammen og deler ordren i kassen. `order-intake` ruter hver del. Senere: forslag i handlekurven om å bytte til lignende garn for å spare frakten.

### 10.1 Oppgjør med butikkene (01.10.2026)

Butikken får varebeløpet (inkl. mva, etter rabatt, uten frakt) minus `commission_pct`. Frakt
er Garnlys og er aldri med i butikkens oppgjør. Testordrer telles aldri. Provisjonen fryses på
gruppa når butikken får den (`routing_groups.commission_pct`), så en ny avtale ikke skriver om
måneder som er betalt.

Refusjoner kommer fra Shopify (`refunds/create` → `order-refunded`, med nattlig backstop) og
blir trekk i `settlement_adjustments`: minus refundert varebeløp × (100 − provisjon) / 100.
Refundert frakt trekkes ikke. Trekket gjøres opp i måneden refusjonen skjedde, eller i neste
ubetalte måned hvis den alt er markert som utbetalt (`settlement_payouts`).

Én regnebok (`settlement_ledger`) med én linje per ordre og per justering, provisjonen regnet
per linje. Måneder følger norsk tid. Detaljer i STATUS.md.

**Panelet viser ikke oppgjøret (08.10.2026).** Fanen «Oppgjør» er tatt bort for både butikker
og Garnly; regneboka, refusjonstrekkene og `settlement_*`-funksjonene står i databasen og
regnes som før. Hvordan butikkene skal se oppgjøret, bestemmes før det bygges inn igjen.

---

## 11. Datamodell (eget Supabase-prosjekt)

```sql
stores            id, name, pos_system, pos_config (jsonb, kryptert), shopify_location_id,
                  shipmondo_sender_id, contact_email, contact_phone, notify_channel,
                  business_hours (jsonb), offer_ttl_hours, safety_stock, auto_accept,
                  last_assigned_at, assigned_count, timeout_streak, weight, active,
                  last_sync_at, last_sync_status, created_at

products          id, ean, sku, name, brand, color_code,
                  shopify_product_id, shopify_variant_id, shopify_inventory_item_id, active

inventory         store_id, product_id, qty, qty_raw, synced_at   (PK store_id+product_id)

unmatched_items   id, store_id, ean, sku, name, qty, first_seen, resolved_product_id

routing_orders    id, shopify_order_id, shopify_fulfillment_order_id, status
                  (routing|assigned|partially_assigned|escalated|cancelled),
                  customer_geo, created_at

routing_groups    id, routing_order_id, line_items (jsonb), shopify_fulfillment_order_id,
                  status, assigned_store_id, assigned_at, tracking_number

offers            id, routing_group_id, store_id, sequence_no, status
                  (pending|offered|accepted|declined|declined_stock|expired),
                  token_hash, offered_at, deadline_at, responded_at

sync_runs         id, store_id, started_at, finished_at, rows, changed, status, error
audit_log         id, entity, entity_id, event, payload, created_at
```

`routing_groups` er nytt: én ordre kan ha flere grupper (splitt). Alt annet er fra juli-dokumentet.

---

## 12. Edge Functions (repo-struktur)

```
garnly-butikk/
├── supabase/
│   ├── migrations/          001_schema.sql, 002_cron.sql
│   └── functions/
│       ├── sync-store/      henter én butikk, skriver inventory + Shopify
│       ├── pos-webhook/     mottar Mystore-webhooks (HMAC), trigger delta-synk
│       ├── order-intake/    Shopify orders/paid → hold → kvalifisering → grupper → første tilbud
│       ├── make-offer/      neste kandidat, sender varsel
│       ├── offer-respond/   godta/avslå-lenker, re-verifisering, move/release, frakt
│       ├── timeout-sweeper/ cron hvert minutt
│       ├── order-cancelled/ Shopify orders/cancelled
│       └── _shared/         adapters/, shopify.ts, shipping/, notify.ts, routing.ts
├── shopify-app/             Validation Function (§7), Rust eller JS
├── dashboard/               Next.js: lager per butikk, unmatched, synk-status, ordrer, eskaleringer
└── .github/workflows/       deploy.yml: supabase db push + functions deploy
```

pg_cron: `sync-store` hvert 15. min per butikk (forskjøvet med `store.id`-hash), `timeout-sweeper` hvert minutt, `threshold-report` daglig.

Secrets (Supabase Vault / function secrets): Shopify Admin token, Duell client_number/token per butikk, Mystore-token per butikk, Shipmondo, Resend/Twilio. Aldri i repo.

---

## 13. Shopify-oppsett som må gjøres (manuelt + via API)

1. Opprett én location per partnerbutikk (navn, adresse). Deaktiver «Shop location» for online-ordre, eller bruk den som Garnlys eskaleringslager.
2. Sett `barcode` (EAN) på alle varianter. 133 produkter i dag; sjekk hvor mange som mangler.
3. Slå av automatisk fulfillment. Ordreruting skal styre alt.
4. Custom app med scopes: `read_orders, write_orders, read_products, write_products, read_inventory, write_inventory, write_merchant_managed_fulfillment_orders, read_locations, write_fulfillments`.
5. Webhooks: `orders/paid`, `orders/cancelled` → Edge Functions. (Ingen webhooks i dag.)
6. Fraktprofiler: én sats uavhengig av location (Garnly betaler forskjellen ved splitt).
7. Validation Function-app deployes (§7), fase 1b.

---

## 14. Utrulling i faser

| Fase | Innhold | Klar når |
|---|---|---|
| **0. Grunnmur** (uke 1) | Nytt Supabase-prosjekt, skjema, repo, GitHub Actions, Shopify custom app + locations, EAN på varianter | `sync-store` kan kjøres manuelt mot én butikk |
| **1. Lagersynk** (uke 1–2) | Duell- og Mystore-adaptere, matching, unmatched-liste, cron hvert 15. min, dashboard med lager per butikk | Begge butikker speiles i Shopify og dashboardet viser siste synk |
| **2. Ruting MVP** (uke 2–3) | order-intake, hold, kvalifisering trinn 1, tilbud på e-post/SMS, godta/avslå, timeout, move/release, eskalering | Én testordre går hele veien til «assigned» uten manuell inngripen |
| **3. Splitt + validering** (uke 3–4) | Trinn 2 (grupper), `fulfillmentOrderSplit`, Validation Function med metafelt | Testordre med to varer fra to butikker fungerer; 7 nøster uten parti blokkeres i kassen |
| **4. Frakt** (uke 4) | Shipmondo eller Cargonizer i aksept-steget, tracking til Shopify, etikett til butikk | Butikken får etikett automatisk ved aksept |
| **5. Pilot** (uke 5–6) | 2 butikker, ekte ordrer, lav trafikk. Mål: akseptrate, timeout-rate, split-rate, synk-avvik | 2 uker uten eskaleringer som skyldes systemet |
| **6. Skalering** | Nye adaptere etter hvert som butikker kommer, partnerside med innlogging, kapasitetsvekting | Ny butikk onboardes på under en dag |

Estimat for fase 0–4: 60–90 timer utvikling. Frakt-valget (§10) og EAN-dekningen i Shopify er de to tingene som kan forsinke.

---

## 15. Å avklare før bygging starter

1. **Duell:** hvilken avdeling (department-token) tilhører butikken, og gir `all/product/stock` EAN? (Åpne `api.kasseservice.no/docs` i nettleser, eller be support@duell.no om et eksempelsvar.)
2. **Mystore:** butikkens shop-navn (delen etter `/shops/`) og et personlig tilgangstoken med `read:products`.
3. **EAN i Shopify:** hvor mange av de 133 produktene/variantene har `barcode` satt?
4. **Frist:** 3 timer i åpningstid? Skal fristen løpe i helg?
5. **Splitt-frakt:** Garnly dekker, eller trekk i provisjon?
6. **Frakt-plattform:** Shipmondo eller Cargonizer (hang på Logistras svar i juli).
7. **Varsling:** e-post, SMS eller begge til butikkene?
8. **Safety stock:** 0 eller 1 nøste per variant per butikk i pilot?

---

## 15b. Utenlandske partnerbutikker (Danmark og EU, besluttet 02.11.2026, selger endret 18.11.2026)

Samme Garnly-butikk i Shopify, med egne markeder for Danmark og EU (Shopify Markets).

**Selger i Danmark er partnerbutikken, ikke Garnly (18.11.2026).** Embrik og Halvor: KreStoffer står
som selger, så Garnly slipper dansk moms. Garnly formidler salget og tar imot betalingen på vegne av
butikken. Halvor: «Hvem som mottar betalingen avgjør ikke hvem som er selger; det avgjør vilkårene og
kvitteringen. Det som må henge sammen er hvem pengene tilhører.» Det betyr:
- **Pengene** kommer inn hos Garnly (Shopify Payments deler ikke et kjøp mellom to selskaper, og
  Shopify Collective krever samme land/region). De tilhører butikken; Garnly holder dem til oppgjøret.
- **Vilkårene** for det danske markedet sier at varene selges av partnerbutikken, og at Garnly
  formidler og tar imot betalingen. Butikken har angrerett, reklamasjon og retur. Garnly skriver dem.
- **Kvitteringen** kommer fra butikken: ordren som lages i butikkens Shopify ved godkjenning, er
  kundens ordre hos selgeren (kunden som kunde, butikkens CVR og danske moms), og butikken sender
  ordrebekreftelsen. Garnlys egen bekreftelse i det danske markedet sier at ordren formidles, og at
  kvitteringen kommer fra butikken som tar den – ved betaling vet vi ikke hvilken butikk det blir.
- **Garnly tar ikke dansk moms** i sin Shopify for Danmark. Prisene vises med dansk moms, som
  butikken oppgir.
- **Oppgjøret:** hele beløpet kunden betalte (varer og frakt) er butikkens salg. Butikken får det
  minus Garnlys provisjon (`commission_pct` av varene), i DKK. Garnly fakturerer provisjonen til
  butikken. Refusjoner gjøres i Garnlys Shopify (pengene ligger der) og trekkes i oppgjøret som i Norge.
  Gebyret til Shopify Payments betaler Garnly, som i Norge (Embrik 18.11.2026). Blir marginen for
  liten, settes `commission_pct` opp for butikken i stedet for å trekke gebyret per ordre.
- Avklares med regnskapsfører: moms på provisjonen (tjeneste fra Norge til dansk virksomhet) og
  valutaen (Garnly får utbetalt i NOK, butikken skal ha DKK).

- **Aldri over tollgrensen:** norske kunder får varene fra norske butikker, EU-kunder fra EU-butikker
  (se 15c: KreStoffer sender til flere EU-land fra 01.12.2026).
  Varer skal bare vises som tilgjengelige i et marked når en butikk i det markedet har dem.
  **Rutingen er bygget og deployet 18.11.2026 (039):** `stores.country` (KreStoffer `DK`, resten `NO`),
  `routing_orders.ship_country` fra leveringsadressen, og `store_coverage` / `qualified_stores` tar
  landet. Uten leveringsadresse rutes ordren i Norge (`routingCountry` i routing.ts). «Gi ordren til
  butikk» nekter en butikk i et annet land, og offer-respond nekter å godta på tvers av land.
  Finnes ingen butikk i landet, eskaleres ordren som før – den går aldri over grensen.
  **Gjenstår her:** at kassa i Garnlys Shopify bare selger det danske butikker har til danske kunder.
- **Lager fra butikkens egen Shopify:** butikken installerer Garnly-appen (Dev Dashboard, custom
  distribution, én app per butikk; butikker kan ikke lage API-nøkler selv etter januar 2026).
  Innloggingen: `shopify-install`, `_shared/shopify_oauth.ts`, `_shared/partner_shop.ts`.
  Tilganger: read_products, read_inventory, read_locations, write_orders. Oppskrift:
  `shopify-partner-app/README.md`. **Bygget og deployet 02.11.2026.** Lagerlesingen (adapter
  `shopify`, «available» på butikkens nettlokasjon, API 2026-10) er bygget 11.11.2026.
  KreStoffer installerte appen 18.11.2026.
- **Lagertallene** (18.11.2026): KreStoffers tall er ikke eksakte. Varianter med «fortsett å selge
  når tomt» bestiller de inn med kort leveringstid, så Garnly selger dem som de selv gjør: de står
  med `pos_config.continue_selling_qty` (30) uansett tall. Øvrige følger «available», og alle har tak
  `pos_config.stock_cap` (30). Butikken godkjenner hver ordre selv.
- **Ved godkjenning** opprettes ordren i butikkens Shopify som betalt, med forbrukeren som kunde og
  leveringsadresse, varene og frakten. Lageret trekkes der, og butikken sender med sitt eget
  fraktoppsett. Sporingen hentes fra butikkens Shopify og legges på ordren i Garnly.
  **Bygget og deployet 18.11.2026** (`_shared/partner_order.ts`, 041): offer-respond lager ordren før
  godkjenningen lagres (feiler det, kan butikken trykke Godta igjen), med merket `garnly-<gruppe>` så
  den aldri lages to ganger. Priser i kundens valuta, frakt på første gruppe, butikkens Shopify sender
  ordrebekreftelsen (ikke for testordrer; `pos_config.send_receipt = false` slår den av).
  `pos_deducted_at` settes med en gang (lageret trekkes der). timeout-sweeper ser etter sporing hvert
  kvarter og fullfører i Garnlys Shopify med «sendt manuelt», så ingen Cargonizer-innmelding prøves.
  Panelet viser «Ordren ligger i Shopify-en deres som #…» i stedet for etikett og sendeknapp.
  Prøvd uten å lage ordre: variantene finnes på strekkode hos KreStoffer (partner-preview, ordreutkast).
  **Forutsetter en lokasjon for butikken i Garnlys Shopify** (`stores.shopify_location_id`), som for
  de norske – fulfillment orderen flyttes dit, og lageret synkes dit.
- **Frakt:** butikkens egen (i butikkens Shopify). Ingen Shipmondo/Cargonizer fra Garnly.
- **Gjenstår før første danske ordre:** lokasjon for KreStoffer i Garnlys Shopify og fraktprofiler som
  holder lokasjonene innenfor sitt land (norske sender bare til Norge, KreStoffer bare til Danmark),
  Markets i Garnlys Shopify, oppgjør i DKK med frakten til butikken, danske vilkår og
  ordrebekreftelse. Lagersynk, ruting per land og ordren i butikkens Shopify er gjort (18.11.2026).

### 15c. KreStoffer selger i EU-landene i sin fraktliste (besluttet 01.12.2026)

Embrik 01.12.2026: KreStoffer skal være selgeren for Garnly i resten av EU, siden de alt er i EU og
Garnly ikke er det. Gjelder landene i KreStoffers fraktliste som er i EUs tollunion: Østerrike,
Belgia, Tyskland, Spania, Finland, Frankrike, Irland, Luxembourg, Nederland og Sverige (i tillegg til
Danmark). Ikke Sveits, Færøyene, Grønland, Island, USA eller Brasil (utenfor tollunionen; Embrik
01.12.2026: «bare EU-landene»).

- **Tollgrensen står:** EU er ett tollområde, så en pakke fra Odense til Tyskland krysser ingen
  tollgrense. Regelen blir «en ordre tilbys bare butikker som sender til leveringslandet, og bare
  innenfor samme tollområde». Hver butikk har landene den sender til i `stores.ship_countries`
  (KreStoffer: DK + de ti). `stores.country` er fortsatt butikkens eget land.
- **Hele ordren fra KreStoffer utenfor Norge.** Utenfor Norge deles ingen ordre: har ikke én butikk
  alt, eskaleres hele ordren. Kunden kan bare kjøpe det KreStoffer har: i et marked der bare
  KreStoffers lokasjon har frakt, viser Shopify varer uten lager der som utsolgt (sjekket for
  Danmark 01.12.2026: Tilia som bare Strikkefryd har, er «ikke tilgjengelig» på /da-dk/).
- **Markeder:** ett marked per land (frakten er ulik per land), med lokal valuta (EUR, SEK), +2 %
  som i Danmark (valutagebyret), avrunding på, adresse `garnly.no/en-<land>/` på engelsk. Status
  utkast til KreStoffer sier ja.
- **Frakt:** vektbasert per land, bare KreStoffers lokasjon. Satsene er KreStoffers egne (fraktliste
  01.12.2026, DKK), omregnet med ECB-kursen, +3 % for valutagebyr og kurssving, og rundet opp til
  x,99 € / x9 kr. Trinnene er KreStoffers vektgrenser minus 100 g emballasje (Shopify veier bare
  varene). En vanlig Garnly-ordre veier 150 g (90 % under 350 g, 64 ordrer), så nesten alle havner
  i laveste trinn. Over 20 kg gis ingen frakt.
- **Valuta i ordren og oppgjøret:** ordren i KreStoffers Shopify lages i kundens valuta
  (presentment) med butikkens valuta (DKK) som shopMoney, omregnet med ECB-kursen fra dagen ordren
  lages. Kursen lagres på gruppa (`fx_rate_to_settlement`), og oppgjøret regnes i DKK som før:
  beløpene i `gross_presentment` / `shipping_presentment` er DKK, kundens valuta og beløp står ved
  siden av. Refusjoner regnes om med samme kurs. 1 % valutagebyr til butikken som i Danmark.
- **Moms:** KreStoffer er selger og må ta moms i kundens land (OSS i Danmark over 10 000 € i året).
  Garnly tar ikke moms. Avklares med KreStoffer og regnskapsfører, sammen med EUs
  rapporteringsplikt for plattformer (DAC7).
  **Bygget 10.12.2026 (050):** ordren i KreStoffers Shopify får momslinjer med satsen i leveringslandet
  (`_shared/vat.ts`: DK 25, DE 19, AT 20, BE 21, ES 21, FI 25,5, FR 20, IE 23, LU 17, NL 21, SE 25),
  regnet ut av prisen kunden betalte, på varene og frakten, i kundens valuta og DKK. Shopify regner ikke
  moms selv på ordrer laget med orderCreate, så uten dem viste kvitteringen og OSS-rapporten 0 i moms.
  Satsen lagres på gruppa (`vat_pct`), og provisjonen regnes av varene uten den momsen (før: alltid 25 %).
  Prisen kunden ser, er uendret; KreStoffer betaler momsen av den. Venter på at Alexander bekrefter OSS
  med satsen i kundens land.

### 15d. Garnet KreStoffer har, også merkene Garnly ikke hadde (besluttet 09.12.2026)

Embrik 09.12.2026: «i garnly kan vi egt ha alle garnmerker da. må ikke bare være de vi har nå. kan ta alt
garn.» KreStoffer har 94 garn med 2 859 farger i nettbutikken (produkttype «Garn», 09.12.2026). Av dem
matchet 848 Garnly. Resten er Drops, Hjertegarn, DMC, Lang Yarns, Katia (Concept by Katia), Lammy,
Strikkefeber, Permin/Rico Design og nye Sandnes-farger og -garn.

- **Unntak fra «sortimentet styres i Shopify, aldri produkter fra butikkdata»:** garnet KreStoffer
  har, legges inn i Garnlys Shopify ut fra KreStoffers nettbutikk. Bare garn (produkttype «Garn»), ikke
  kit, oppskrifter, tilbehør eller stoff. Broderigarn (DMC Mouliné) er utelatt. Andre butikker får ikke
  samme unntak uten en ny beslutning.
- **Bare i Danmark** (og EU når det åpner). Ingen norsk butikk har merkene, og KreStoffer sender ikke
  over tollgrensen, så i Norge ville de alltid stått utsolgt. Markedet Norge får en egen katalog med
  en publikasjon som har alle produktene, unntatt de som bare KreStoffer har (tag `kun-krestoffer`).
  Publikasjonen publiserer nye produkter av seg selv, så det Embrik og Halvor legger inn, vises i
  Norge som før. Får en norsk butikk et av merkene, fjernes taggen og produktet legges i publikasjonen.
- **Pris: KreStoffers egen** (Embrik 09.12.2026). Faste priser i prislista for Danmark (DKK), samme som
  på krestoffer.dk. Grunnprisen i NOK er DKK-prisen omregnet, og brukes ikke i noe aktivt marked.
- **Bilder: KreStoffers** (Embrik 09.12.2026: «bruk bildene men lag en egen tekst»). **Teksten er
  Garnlys egen**, i samme mønster som de andre garnene: kort beskrivelse og faktafeltene `garnly.*`
  (fiber, løpelengde, vekt, pinner, strikkefasthet, vask), med dansk oversettelse.
- **Kobling til lageret:** hver farge kobles til KreStoffers variant med `product_aliases`
  (`v:<variant-id>`), og får strekkoden når KreStoffer har en. Da matcher den selv om KreStoffer mangler
  EAN (Permin Bella har ingen hos dem).
- **Rutingen er uendret:** produktene har bare lager på KreStoffers lokasjon, så ordrene går til dem.

## 16. Kilder brukt i denne planen

- Duell: `https://www.duell.no/support/api-dokumentasjon/` og Duells egen WooCommerce-integrasjon `https://github.com/Kasseservice/woocommerce-3x` (endepunkter og feltnavn hentet derfra)
- Mystore/Acendy API v2: `https://mystoreapi.docs.apiary.io/` (blueprint lest 27.08.2026)
- Shopify Admin GraphQL: `inventorySetQuantities`, `fulfillmentOrderHold/Move/ReleaseHold/Split`, `fulfillmentCreateV2`, Cart and Checkout Validation Functions. Mutasjonsnavn må bekreftes mot gjeldende API-versjon før bygg (samme forbehold som i juli-dokumentet)
- Garnly-butikken i Shopify per 27.08.2026: 133 produkter, 13 samlinger, 1 location, 0 webhooks

*Utkast til vurdering. Parametere (15 min, 3 t frist, safety stock) er startverdier som justeres etter måling i pilot.*

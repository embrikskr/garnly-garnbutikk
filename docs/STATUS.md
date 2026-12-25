# Status – garnly-garnbutikk

Oppdatert: 2026-12-25

## Butikknavnet i e-posten med sporing (25.12.2026) – KODEN ER UTE, linjen i e-postmalen gjenstår
- Oppgave 80d3aa27 fra Halvor, bokstav E (ja 25.12). Fraktvilkårene lover at kunden får vite hvilken butikk som sender, men
  navnet sto ikke i noen e-post til norske kunder. Shopify har ingen variabel for det i e-postmalene.
- `ship-order` skriver «sporingsnummer=butikk|…» på ordre-metafeltet `garnly.sendt_fra` rett før `fulfillmentCreate`
  (`_shared/sent_from.ts`, `merkButikk` i `ship.ts`). E-posten finner sin egen pakke på sporingsnummeret, så en delt ordre
  viser riktig butikk i hver e-post. Feiler skrivingen, sendes pakken som før, og e-posten er uten linjen.
- Danske og EU-kunder får e-posten fra KreStoffer og er ikke med.
- Prøvd: fem tilfeller mot en etterlignet Shopify, og alle ni e-postmalene i LiquidJS. Ikke prøvd i Shopifys egen e-post.
- Ute 25.12.2026 kl. 17:30 norsk tid: `ship-order` v11, lest tilbake likt bygget, og den svarer. `write_orders` er på hos
  appen «Garnly ruting». Med samme utlegging fikk `ship-order` det de andre funksjonene alt hadde: en sending merker aldri en
  annen butikks del av ordren (`fulfillment.ts`).
- Gjenstår: et menneske limer linjen i `docs/epost/fraktbekreftelse_sendt_fra.liquid` inn i «Fraktbekreftelse» (API-et kan
  ikke endre den norske malen), så registreres de åtte oversettelsene på nytt, og så en testordre med to pakker fra to
  butikker, ikke en ekte kunde. Til linjen er limt inn, er e-posten nøyaktig som før.

## Samme strekkode på to garn i kassa (25.12.2026)
- Strikkefryd har strekkoden til Merinoull KlompeLOMPE 3064, 3837, 7271 og 9052 også på Tynn Merinoull, Line 9564 på Tynn
  Line 9564, og Vandre 08 på Vandre 20. KreStoffer har Kid-Silk 07 på 08. Synken la antallene sammen, så nettbutikken viste
  flere nøster enn butikken har (Merinoull 3064: 33, ekte 17).
- Rettet i `_shared/double_barcode.ts`, som `sync-store` og `match-suggest` bruker: har flere varer i kassa samme strekkode,
  teller bare de som heter det samme som fargen. De andre kobles som om de ikke hadde strekkode, aldri tilbake til samme
  farge. Sier navnene ingenting, eller peker alle på en annen farge, legges de sammen som før. Alias røres ikke.
- `sync-store` skriver i loggen hvilke varer det gjelder, og `match-suggest` svarer med `wrong_barcode` (lista med `names`).
- Den ekte rettelsen er at butikken retter strekkoden i kassa. Halvor har lista (oppgave fc3c3462).
- Prøvd: de ekte varene i alle tre kassene (Garnkilden ingen, Strikkefryd 8, KreStoffer 1), og `double_barcode_test.ts`.
- `sync-store` er ute 25.12 kl. 14:12 norsk tid. Etterpå endret bare de ventede fargene seg: åtte hos Strikkefryd, Kid-Silk 07
  hos KreStoffer (60 → 30) og ingen hos Garnkilden. Tallene i Shopify er de samme som i basen.

## Synken leste bare 1000 koblinger (25.12.2026)
- KreStoffer har 1463 alias (`product_aliases`). `sync-store` leste dem uten sider, og PostgREST gir høyst 1000 rader per
  kall. Fargene som bare har alias, og som falt utenfor, ble aldri koblet: 39 farger sto som utsolgt fra 09.12.2026, enda
  butikken har dem (Footprints, Glitter, Daisy, Crealino, Cotton 8/4 m.fl.). Samme natt koblet `match-suggest`, som leser i
  sider, 2342 varer hos KreStoffer, mot 2303 i synken. Hos Garnkilden og Strikkefryd er tallene like.
- Rettet: `_shared/pages.ts` (`allRows`, `loadAliases`) brukes i `sync-store`, `match-suggest` og `partner-preview`. Kan
  aliasene ikke leses, stopper synken og lageret står urørt; før ble fargene satt til 0.
- Alle oppslag side for side har nå fast rekkefølge, også kassekatalogen (Duell, Mystore) og `reconcile-inventory`. Uten den
  kom noen rader to ganger og andre ikke: derfor viste KreStoffer 411–427 «endrede» varer som ikke var endret, og alle ble
  skrevet til Shopify på nytt.
- Prøvd: den ekte `sync-store` mot lokal Postgres med 5470 farger og 1463 alias, tre synker etter hverandre (2300 av 2300
  koblet, ingenting endret i den andre og tredje), og med en feil på aliasene.
- Ute 25.12.2026 fra kl. 13:47 norsk tid: `sync-store`, `match-suggest`, `reconcile-inventory` og `partner-preview`. KreStoffer
  har 2341 koblet, og de 39 fargene er på lager i Shopify.

## Svarfristen på helligdager og når butikken har stengt (25.12.2026) – UTE, bryteren er av
- Oppgave 0e783851 fra Halvor. #1110 kom inn 23.12 kl. 22.11 og fikk frist julaften kl. 15, da butikken hadde stengt.
- Bryter per butikk, `stores.holiday_deadlines` (060), av for alle. Av betyr nøyaktig samme frist og ruting som før. Slås på
  når Halvor har sagt ja på oppgaven; bryteren og «Stengt fra» og «Stengt til» ligger på admin.garnly.no › Ordrer.
- På: fristen står stille på søndager, helligdager i landet butikken ligger i (`helligdag`, samme liste som regnearkene),
  julaften, nyttårsaften og dagene butikken selv har stengt. 5. juni regnes som stengt i Danmark; lista gjelder også
  regnearkene. Merknaden («Flyttet fordi det er jul.») ligger i `offers.deadline_note` og vises på kortet i panelet og i admin.
- Går fristen ut, og ingen andre har garnet, får samme butikk én ny frist fra neste åpne dag (`offers.extended_at`). Går den
  ut én gang til, stopper ordren under «Trenger handling» med «to ganger».
- En stengt butikk får ikke tilbudet når åpne butikker har garnet, alene eller sammen. Har bare den stengte garnet, får den
  tilbudet med frist når den åpner. Er det mer enn sju dager til, går ordren rett til «Trenger handling».
- Prøvd mot lokal Postgres med alle migrasjonene, de ekte funksjonene og egen klokke: 23.12 kl. 22, 31.12 kl. 18, vanlig
  tirsdag, ny frist, andre utløp, nei etter utløp, solgt garn, delt ordre, `hold_yarn` på, stengt butikk og begge viewene.
  Ikke prøvd med en testordre i Shopify.
- Ute 25.12.2026 kl. 16:12–16:28 norsk tid: 060 er KJØRT, og `order-intake` (v29), `offer-respond` (v41), `timeout-sweeper`
  (v34) og `admin-actions` (v9) er lagt ut og lest tilbake likt bygget. Bryteren er av for alle tre butikkene, og ordrene som
  lå ute, er uendret. `timeout-sweeper` svarer som før hvert minutt.
- Venter på Halvor (0e783851): ja til å slå på, og om julaften og nyttårsaften, 5. juni og sjudagersgrensen er riktige.

## Butikken kobler til selv (24.12.2026, markedsplass trinn 1, del 4)
- Garnly lager en lenke på admin.garnly.no › Garnbutikk › «Nye butikker» (14 dager, basen har bare en hash). Butikken åpner
  `panel/koble-til.html` og velger WooCommerce eller regneark. Ingen får e-post fra systemet.
- Butikken lages AVSLÅTT (`active = false`), med `pause_when_stale` på. Garnly må sette opp location, frakt, avtale og
  innlogging, og slå den på. Før det synkes den ikke og får ingen ordrer.
- WooCommerce godkjennes på butikkens egen side, bare lesing; nøkkel med mer enn lesing avvises. Nøkkelen ligger i Vault
  (`set_store_key` / `get_store_key`), ikke i `store_secrets`. En vare WooCommerce ikke teller, kommer aldri med.
- Regnearket ligger i `store_stock_files`. Er det eldre enn 24 timer, feiler synken, så det vises på helsekortet og nye ordrer
  stopper (`pos_config.max_age_hours`). Dager butikken har fast stengt (`stores.business_hours`), og helligdager
  i Norge og Danmark (`erHelligdag`), teller ikke, etter ønske fra Halvor 24.12.
- WooCommerce og regneark kobles bare på strekkode av seg selv. Resten blir forslag i «Koble garn».
- Prøvd: den ekte funksjonen mot lokal Postgres med alle migrasjonene og en ETTERLIGNET WooCommerce (feil nøkkel, avbrutt,
  brukt svar, omdirigering til intern adresse), og siden på mobil og nettbrett. Ikke prøvd mot en ekte WooCommerce-butikk.
- 058 er KJØRT, og `koble-til`, `sync-store` og `match-suggest` er ute 25.12.2026 (ja fra Embrik).
- Shopify for mange butikker: ikke bygget. Krever offentlig app med godkjenning, og kravet om Shopifys egen kasse (5.7.14)
  passer ikke med Garnlys kasse. Må avklares med Shopify; innsending venter på Halvors ja.

## Helse per butikk (24.12.2026, markedsplass trinn 1, del 3)
- `store_health()` (057) gir tallene per butikk til admin.garnly.no › Garnbutikk; dommen felles i `web/lib/butikkhelse.ts` der.
- `stores.pause_when_stale`, av for alle: på = butikken får ikke nye tilbud når kassa sist ble lest uten feil for over 60 min
  siden (130 min kl. 22–08:30, for da hentes lageret bare hver time). Admins «Gi ordren til butikk» går utenom.
- Har ingen annen butikk garnet, eskaleres ordren til «Trenger handling». Den prøves ikke på nytt av seg selv når lageret er
  ferskt igjen; det gjør et menneske med «Prøv ruting på nytt».
- Grensene ligger i `store_health_limits` og endres uten utlegging. De er forslag til Halvor har godkjent dem. «Sendt for sent»
  (over to hverdager) er vårt forslag; byggesettet sa ikke hva grensen var.
- Fra 059 (Halvor 24.12): siste 90 dager (`days`), minst to hendelser for gult og tre for rødt (`min_events_yellow`,
  `min_events_red`). 059 er KJØRT 24.12.
- 057 er KJØRT 24.12. Fordelingen av de 60 siste ordregruppene var lik før og etter, og alle tre butikkene var grønne. Prøvd i
  lokal Postgres: fersk, gammel, aldri lest, feil etter siste gode, nattgrensen og sommertid. Ikke prøvd med en testordre.

## Holde av nøster (24.12.2026, markedsplass trinn 1, del 2)
- Garn butikken har fått tilbud om eller sagt ja til, men ikke sendt, telles ikke som ledig når neste ordre fordeles (056).
  Bryter per butikk, `stores.hold_yarn`, av for alle; av betyr nøyaktig som før.
- Ingen egen reservasjonstabell og ingen utløpstid, som i byggesettet: det som er holdt av, leses av tilbudene og ordrene
  (`v_yarn_held`). Avslag, utløpt frist, kansellering eller neste synk etter sending slipper det av seg selv.
- `offer_if_free` sjekker og holder av i ett, med lås per butikk. Admins «Gi ordren til butikk» går utenom med vilje.
- Holdes av når ordren er BETALT og tilbys en butikk. To kunder kan fortsatt betale for samme nøste i kassen; da får den andre
  ordren en annen butikk, eller «Trenger handling». Sperre i selve kassen er Shopifys lager.
- Prøvd i lokal Postgres: fire samtidige ordrer på siste nøste, 25 runder, ett ja hver gang; og hver tilstand fra tilbud til
  sendt. 056 er KJØRT. Fordelingen av alle 125 gamle ordregrupper var lik før og etter.
- `order-intake`, `offer-respond`, `timeout-sweeper` og `admin-actions` ble lagt ut 24.12 (alle bunter `_shared/offers.ts`).
  Ikke prøvd med en testordre: slå bryteren på for én butikk først.

## Kobling av garn (24.12.2026, markedsplass trinn 1, del 1)
- Oppgave fc3c3462 fra Halvor. `match-suggest` leser lageret hver natt og legger varene synken ikke kjente igjen i
  `match_items` (055): forslag, fargen mangler, garn vi ikke har, ikke garn, eller må sorteres. Den kobler ingenting.
  Et ja på admin.garnly.no › Garn og plagg › Koble garn lager et alias, og neste synk tar det med. `sync-store` er ikke endret.
- Bryteren `stores.match_review` er av for alle. Uten den kan ingen svare ja for butikken.
- 055 er kjørt og `match-suggest` lagt ut 24.12 (buntet med esbuild). Første kjøring: 19 162 ukoblede varer. 74 forslag
  (KreStoffer 63, Garnkilden 9, Strikkefryd 2), alle lest over uten feil. 935 er farger Garnly mangler i garn vi har, 1 085
  garn vi ikke har, 2 928 må sorteres for hånd og 14 140 er ikke garn. Det som mangler er altså sortiment, ikke kobling.
- Venter på Halvor: skal treff uten strekkode i `sync-store` (SKU, navn, fargekode) slutte å koble av seg selv (valg A).
- Bedre forslag (ute 25.12): KlompeLOMPE bare når kassa også sier det (Halvor 25.12). En farge butikken alt har, foreslås bare
  når både koden og fargenavnet er likt («Finull PT2 4306 Lys Lilla» og «Vams PT3 25 Gul» hos Strikkefryd; PT2 og PT3 er Raumas
  nummer på garnet). Koden leses også når den bare står i fargenavnet hos oss («SFN41 Grå melert», hver fjerde farge), og
  «403 Grå» leses ikke lenger som 403 gram. Strikkefryd har nå ti forslag med 218 nøster (sju i Tumi, Lun Merino 18, Finull 4306
  og Vams 25), Garnkilden fem og KreStoffer rundt 90. Et menneske må fortsatt si ja.
- Navnekontroll av garn som alt er koblet (`checkNames`): sier kassa et annet garn eller en annen farge enn Garnly, står
  strekkoden trolig på feil farge hos oss. Prøvd på alle 2 329 fargene Garnkilden har koblet på strekkode: seks avvik, alle ekte
  (Tynn Line 9312 og 9523, Mitu 4941, Tumi 1900, 2230 og 7255). Bevisst feilkoblede farger fanges i 3 760 av 3 761 tilfeller.
  Strikkefryd: Finull 4105 og 4186 har byttet strekkode i kassa, og åtte garn har strekkoden til et annet (se øverst). Kall
  `match-suggest` med `names` og `dry_run` for å kontrollere på nytt.

## Angreknapp for kunder i EU – UTE 24.12.2026
- Oppgave b56724ef fra Halvor. Kunden angrer på `/pages/angre` uten innlogging: skjema, bekreftelse, kvittering på e-post
  med dato og klokkeslett. Ni språk (`_shared/withdrawal_texts.ts`). Publisert etter ja fra Embrik; rådgiver har ikke sett teksten.
- 054 er kjørt, og Edge Function `angre` er lagt ut 23.12 (muntlig ja fra Embrik).
- Ute i hovedtemaet 169207300156 (navnet sier fortsatt «angreknapp (utkast 24.12)»): `sections/garnly-angre`,
  `blocks/garnly-angre-link` i bunnen og `garnly.angre` i språkfilene (skrives av `scripts/angre-locales.ts`). Siden er
  `/pages/angre` med malen `page.angre`. Det forrige temaet er 168866938940; publiser det for å gå tilbake.
- Sammenlignet med syv andre butikker i EU: samme felt og ingen innlogging. Lenken i bunnen ble gjort til en tydelig knapp.
- Gjenstår for hånd: lenken i ordrebekreftelsen (Settings › Notifications; kan ikke gjøres fra API-et), og at vilkårene og
  angrevilkårene nevner siden (de nevner bare e-post og angreskjemaet). Ikke prøvd: en ekte testordre fra start til slutt.
- Åpent hos Halvor: hvem som er selger i EU, hvordan KreStoffer skal få beskjed (nå bare support@garnly.no), og vilkårene.
- Saken vises i admin.garnly.no › Garnbutikk › Ordrer (garnlyno).

## Nytt butikkpanel (23.12.2026)

- Hele panelet er tegnet på nytt etter Embriks utkast: Ordrer, Garn og plagg, Oppskrifter og Oppgjør, med ekte bilder av
  garnet også på ordrene, og «Garnly» for admin. Ingen SQL. Serveren for ordre, frakt, lager og oppgjør er ikke rørt.
- Ny Edge Function `store-yarn` er lagt ut (buntet med esbuild). Prøvd fra databasen med ekte data for alle tre butikkene:
  oversikt, lager, 250 av 250 tilfeldige fargebilder, oppskriftsforsidene.
- Prøvd i Chromium på nettbrett og telefon mot en etterlignet server: godta og avslå, pakking med etikett og sending, feil og
  nytt forsøk, kansellert mens den pakkes, kassauttrekk, søk, KreStoffer (DKK, egen Shopify), Garnly-fanen, innlogging og
  nettbrudd. **Ikke prøvd:** innlogget som en ekte butikk, og en ekte etikett eller sending fra det nye panelet.
- `INNLEGG` i `yarn_sales.ts` er antall innlegg i appen per plagg 23.12.2026. Det brukes bare når en ordre passer like godt til
  flere plagg. Et nytt plagg som selger godt i samme farge og mengde som et gammelt, bør legges inn der.
- Tilbake til det gamle panelet: `git revert` av flettingen. `store-yarn` kan stå.

## Fraktfakturaer og utsending av avregningen (22.12.2026)

- **SQL MÅ KJØRES:** `053_frakt_av_seg_selv.sql` (etter 052, trygg å kjøre flere ganger). Fra og med desember 2026 føres
  fraktfakturaene av seg selv (`apply_due_freight_invoices`), og de uvanlige stopper med en grunn (`freight_invoice_status`).
  Månedene før står med 70 kr og rettes ikke (Embrik 23.12.2026).
- **SQL KJØRT 22.12.2026:** `052_fraktfaktura_og_utsending.sql` (nummer 051 er innkjøpsrådene). Trygg å kjøre flere ganger, ingen
  DROP, og regneboka og avregningene som finnes, er urørt. Prøvd tre ganger på rad lokalt (`qa/sql/052_*.sql`).
- Admin leser fraktfakturaene fra Proteria inn i `freight_invoices`. **Fakturaen gjelder, med alle kostnader, også gebyrer**
  (Embrik 22.12.2026). Til den er kommet, trekkes 70 kr per ordre foreløpig; `apply_freight_invoice` fører forskjellen som en
  justering på siste dag i måneden av seg selv (053). Betalte avregninger endres aldri.
- Strikkefryd: oktober 916 kr mot 420 trukket gir −558,00 kr, november 1 980 mot 2 100 gir +135,00 kr (inkl. mva). Ingen av dem føres.
- `settlement_statements.mail_*` sier når og til hvem avregningen ble sendt fra admin.garnly.no.
- Panelet er ikke endret: en justering vises alt i returlista på Oppgjør, med teksten.
- **4 øre:** SF-2026-02 er 8 156,98 kr her, men Halvor sendte og betalte 8 156,94 kr 25.11. Ikke rettet.

## Garnfakta fra admin (22.12.2026) – LAGT UT

- **`yarn-facts`** leser fiber, løpelengde, pinner, strikkefasthet og vaskeråd på alle aktive garn og fyller det som
  mangler, for admin.garnly.no › Garn og lager › Datahull (Embrik: agenten skal hente og fylle inn automatisk). Bare
  tomme felt, bare verdier med fast form, metafelt og beskrivelse i samme kall. Tilgang som `admin-actions`.
- 42 av 179 garn mangler noe (30 er `kun-krestoffer`). `yarn-facts` v2 lagt ut 22.12 (buntet med esbuild uten kommentarer). v1 svarte 403 til admin: `SUPABASE_SERVICE_ROLE_KEY` i Edge Functions er nå den nye typen (`sb_secret_…`), mens admin sender den eldre JWT-en. `verifiedBridgeActor` godtar begge. `admin-actions` og `settlement-fees` er rettet i koden, men ikke lagt ut.
- Oversettelsene (åtte språk) får linjene bare når Shopify-nøkkelen har `read_translations` og `write_translations`.

## Innkjøpsråd i butikkpanelet (22.12.2026) – LAGT UT

Embrik: innkjøpsrådet i admin var for langt til å brukes. Butikkene skal få en kort oppsummering av hva som er solgt i
hele Garnly og når, uten hvem som solgte.

- **Ny fane «Innkjøpsråd»** i panelet: solgte nøster per uke i åtte uker, fargene butikken bør bestille mer av (Garnly
  solgte flere siste fire uker enn butikken har på lager), og de seks garnene som selger mest, med uke for uke og «Stiger» /
  «Faller». Alt fra `purchase_advice` (051). Garnly-brukere velger butikk.
- **«Mest solgt i Garnly» er flyttet ut av «Salg»**, som nå bare er butikkens eget. `sales_report_total` (037) står i basen
  og brukes fortsatt av admin.garnly.no.
- Prøvd: 051 mot lokal Postgres 16 (perioder, testordre, kansellert, tilgang), utregningen som SELECT mot basen, og fanen
  i Chromium på nettbrett og telefon med Strikkefryds tall.
- **051 er kjørt 22.12.2026** gjennom Supabase-koblingen, etter Embriks ja («legg ut sidene som er feridg til nå»). Sjekket i
  basen: lik fila, 246 nøster siste fire uker mot 255 før, en butikkbruker får bare svar for sin egen butikk, og uten
  innlogging får ingen kjøre den. Fanen er ikke prøvd innlogget i det ekte panelet.

## Første EU-ordre og fargen i tilbudsmailen (18.12.2026)

- **#1104 til Frankrike** (Tynn Merinoull, 14 nøster) gikk til KreStoffer og ble godtatt. Ordren 65174-K ble laget i
  deres Shopify i EUR med DKK ved siden av (kurs 7,4758), og fransk moms 20 % står på gruppa (`vat_pct`). Første ekte
  ordre med momslinjer. Alexander: «plukket og pakket». Den står som «Ikke distribuert» hos Garnly til de markerer den
  sendt i sin Shopify; sporingen hentes da innen et kvarter (`hentPartnerSporing`). Uprøvd: at Shipmondo lager fransk
  etikett ut fra fraktlinja «Pickup point (Garnly)» (kunden velger ikke et bestemt hentested i Garnlys kasse).
- **Tilbudsmailen viser farge, merke og strekkode** (Alexander: fargenummeret sto bare i panelet):
  «4 × Tynn Merinoull – 3161 Mellombrun (Sandnes Garn, EAN 7039560720069)», garnpakker med innhold
  (`tilbudslinje` i `_shared/notify.ts`, test i `notify_test.ts`). Rullet ut 18.12: order-intake v27,
  offer-respond v39, timeout-sweeper v32 (første utrulling av sweeperen siden v31 – den har nå også `ship_countries`
  og alt annet siden 01.12). Alle tre er byte-like buntene; sweeperen kjører hvert minutt uten feil etterpå.
  store-settings bruker også `makeNextOffer`, men er ikke rullet ut på nytt.
- **Danmark og EU ligger nå på garnly-knit.com** (`/da-dk/`, `/de-de/` osv.); garnly.no er Norge med dansk og engelsk
  som ekstra språk. Lagt om utenfor denne økta.
- **Priser i Danmark mot KreStoffer (15.12):** de 64 importerte garnene har KreStoffers pris. De 32 andre KreStoffer har
  (Sandnes, Permin) får norsk pris omregnet + 2 %: stort sett 1–3 % over KreStoffer, men Ballerina Chunky Mohair 20 %
  under (97 mot 121 kr), Bella +25 %, Cashmere +6 %, Fritidsgarn +5 %, Tynn Line −4 %. Venter på Embrik: følge
  KreStoffers pris nøyaktig eller med +2 %.

## Eget språk i hvert EU-marked (10.12.2026)

Embrik: «kan ikke hvert marked ha deres eget språk». Gjort samme dag:

- **Språk slått på og publisert:** de, fr, nl, es, fi, sv (`shopLocaleEnable` + `shopLocaleUpdate`). Standardspråk per
  marked, engelsk som alternativ overalt: Tyskland og Østerrike `de`, Frankrike `fr`, Luxembourg `fr` (+ `de`),
  Belgia `nl` (+ `fr`), Nederland `nl`, Spania `es`, Finland `fi` (+ `sv`), Sverige `sv`, Irland `en`.
  Adressene er nå `/de-de/`, `/fr-fr/`, `/nl-be/`, `/sv-se/` osv.; `/en-xx/` virker fortsatt.
- **Oversatt** (translationsRegister, alle seks språk): body_html og produkttype på alle 304 produkter, «Farge» på
  alle 304, 14 kolleksjoner, 11 sider, menyene, 6 vilkårstekster, temaets maler og header/footer, 72 egne
  `garnly.*`-temastrenger og 83 metaobjekter (kombinasjoner og plagg). Temaets egne tekster (knapper, kasse) hadde
  språkene fra før. Sjekket: Drops Belle på `/de-de/`, `/fr-fr/`, `/nl-nl/`, `/es-es/`, `/fi-fi/`, `/sv-se/`.
- **Står fortsatt på norsk** (ikke oversettbart med translationsRegister):
  - ~~Hardkodet i temaets Liquid~~ – rettet 10.12: søkefeltet, «Etter type/merke», «Alt garn», «N farger», og på
    produktsiden «per nøste», USP-lista, faktaetikettene, «Frakt og retur» og oppskriftsboksen, pluss oppskriftsboksen
    i handlekurven, henter nå teksten fra `garnly.ui.*` i `locales/*.json` (nb, da, en ordrett som før; de, fr, nl,
    es, fi, sv nye). Ingen `request.locale`-grener igjen i malene. Publisert i hovedtemaet 10.12 (commit 598a0dd + 1a4d725; språkfilene de/es/fi/fr/nl/sv ble flettet med `garnly.*`-oversettelsene som translationsRegister hadde skrevet inn der, og sjekket like før publisering).
    Fraktteksten sier fortsatt «PostNord til pakkeboks» og «79 NOK i Norge» også på EU-språkene (oversatt fra
    engelsk) – KreStoffer sender EU-pakkene selv.
  - Produktmetafeltene (fiber, vaskeråd, pinner, produsent) – heller ikke oversatt til engelsk.
  - Størrelser og fargenavn i metaobjektene (som på engelsk).
- **Fraktboksen, banneret og forsiden rettet (10.12):** produktsiden viser `usp2_eu` / `shipping_p1_eu` («sendes fra
  en lokal garnbutikk i Danmark, fraktpris i kassen») når `localization.country` ikke er NO; plaggsidene bruker
  `garnly.note_local` utenfor Norge. Banneret og «3. Sendes fra …» på forsiden sier «lokale garnbutikker» på alle språk
  unntatt norsk (translationsRegister). Antar at KreStoffer er eneste butikk utenfor Norge – endres det, må teksten med.
- **Vilkår for DK/EU:** utkast i Claude Docs («Kjøpsvilkår for kunder i EU – utkast»): KreStoffer som selger, Garnly
  som formidler, dansk rett, ingen toll, åpne spørsmål (CVR, moms per land, returadresse, kontakt, leveringstid).
  Ikke publisert; Halvor, Alexander og regnskapsfører må lese. Embrik 10.12: retur til KreStoffer, kunden betaler
  returfrakten; kunden kontakter Garnly om alt; leveringstid 5–7 virkedager. KreStoffers juridiske navn/CVR mangler.
- **Garnly er mva-registrert (Embrik 10.12).** Shopify regner 25 % mva i Norge (draftOrderCalculate: KOS 129 kr → 25,80).
- **Moms i KreStoffers ordrer (rettet 10.12, migrasjon 050):** ordren laget med orderCreate fikk `taxesIncluded: true`
  uten `taxLines`, og Shopify regner ikke moms på API-ordrer – kvitteringen og OSS-tallene viste 0 i moms. Nå får
  varene og frakten momslinjer med leveringslandets sats (`_shared/vat.ts`), i kundens valuta og DKK, og satsen
  lagres i `routing_groups.vat_pct`. Provisjonen regnes av varene uten den momsen (`settlement_ex_vat(beløp, sats)`),
  ikke alltid 25 %; refusjonstriggeren likeså. Regneboka var uendret etter migrasjonen (74 rader, samme md5).
  offer-respond v38 rullet ut 10.12 (sjekket mot bunten). Gjelder ordrer KreStoffer godtar fra nå; eldre ordrer i deres Shopify har ingen
  momslinjer. Alexander må bekrefte at de bruker OSS med satsen i kundens land.
- **Innhold som ikke stemmer for EU-kunder** (oversatt trofast, innholdet ikke endret – må avgjøres av Garnly):
  vilkårene sier priser i norske kroner med norsk mva, norsk rett, Forbrukertilsynet/Forbrukerklageutvalget/
  Datatilsynet, og at mottaker betaler toll utenfor Norge (EU-pakkene sendes fra Danmark, innenfor EU).
  Forsiden og kunngjøringslinja sier «norske garnbutikker». Utlandsfrakt er 400 kr på siden «Frakt og retur», men
  500 kr i fraktvilkårene. Interne lenker i de oversatte tekstene peker til ett marked per språk (f.eks. `/de-de/`
  også for Østerrike).

## EU åpnet: KreStoffer selger i ti EU-land (10.12.2026)

Alexander 10.12: OSS godkjent, bogholderen ferdig – «vi kan launche EU nu». Åpnet samme dag:

- Deployet: **order-refunded** v3 (refusjon i EUR/SEK omregnes til DKK med gruppas kurs) og **admin-actions** v6
  («Gi ordren til butikk» bruker `ship_countries`). offer-respond v36 lå ute fra før. timeout-sweeper (v31) er ikke
  byttet: KreStoffer er eneste butikk i EU, så en ordre som ikke blir besvart, eskaleres uansett versjon.
- **Språket:** butikkens primærspråk var byttet til norsk, så de ti adressene hadde blitt `/nb-de/` osv. Satt
  tilbake til engelsk (`webPresenceUpdate`, `/en-de/`, `/en-at/` …).
- **Markedene ACTIVE:** Østerrike, Belgia, Tyskland, Spania, Finland, Frankrike, Irland, Luxembourg, Nederland,
  Sverige. Det gamle utkastmarkedet «Den europeiske union» står fortsatt som utkast (kan slettes).
- **Sjekket:** `draftOrderCalculate` 2 × Sandnes Smart til Berlin: «Pickup point» 10,99 € (117,77 NOK), varer
  15,90 €; til Stockholm: «Pickup point» 109 kr, varer 166 kr. `/en-de/`, `/en-se/`, `/en-fr/`: Drops Belle 29/34
  kjøpbare (2,95 € / 28 kr), Sandnes Sunday 47/65 (8,95 € / 94 kr), «Add to cart» i EUR.
- **Åpent:** EU-prisene er Garnlys NOK-pris + 2 % med Shopifys avrunding, ikke KreStoffers egne priser (Danmark har faste).
  Kassesjekken i shopify-app kjenner ikke `ship_countries`. Ingen ekte EU-ordre ennå.

## Garnet KreStoffer har, inn i Garnly – bare i Danmark (09.12.2026)

Embrik: «i garnly kan vi egt ha alle garnmerker da … kan ta alt garn». Valg (09.12): bare i Danmark, KreStoffers
egen pris, KreStoffers bilder, Garnlys egen tekst. Byggeplan §15d.

- **Hvorfor bare ~800 var koblet:** KreStoffer har 14 325 varianter (stoff, kit, oppskrifter, tilbehør og garn).
  Av garnmerkene Garnly hadde, fører de bare Sandnes og litt Permin. 17 Atlas-farger manglet EAN hos Garnly
  (rettet i Shopify 09.12 med KreStoffers strekkoder).
- **64 garn er nå i Garnly, publisert bare i Danmark** (tag `kun-krestoffer`):
  - 29 var alt **utkast i Garnly** (Halvors, okt. 2026, med fargekoder og EAN): 19 Drops og 10 Permin (Angel = «Angel
    Mohair»). Aktivert med KreStoffers pris på fargene de har (koblet på EAN).
  - 35 er **nye**: Hjertegarn (7), Lang Yarns (6), Rico Design (7), DMC (3), Katia (4), Lammy (3), Strikkefeber,
    Drops Daisy og Glitter, Permin Julie og Jutta. KreStoffers bilder, Garnlys tekst (norsk + dansk), faktafeltene.
  - Utelatt: DMC Mouliné (broderigarn), Permin Bella og Bella Color (Garnly har dem aktive; KreStoffer mangler EAN –
    må kobles på fargenavn, se under).
- **Norge:** markedet Norge har nå katalogen «Norge (uten garn som bare KreStoffer har)» med en publikasjon
  (`Publication/234202169404`, alle produkter, `autoPublish`). De 64 er tatt ut. Nye produkter havner der av seg
  selv. Sjekket: `garnly.no/products/drops-belle` gir 404, `/da-dk/products/drops-belle` vises. Merk:
  `/products.json` tar ikke hensyn til markedet og lister dem likevel. Kolleksjoner styres av salgskanalen
  (katalogpublikasjoner kan bare ha produkter).
- **Pris:** faste DKK-priser i prislista Danmark (`PriceList/30608785468`) = KreStoffers pris. Grunnpris i NOK =
  DKK × 1,431 (ECB 09.12), rundet opp; brukes ikke i noe aktivt marked.
- **Kobling til lageret:** `partner_imports` (049) har KreStoffers variant → Garnly-variant. `link_partner_imports()`
  gjør dem til `product_aliases` etter sync-products, så de matcher også der KreStoffer mangler EAN (Hjertegarn
  Cotton nr. 8, Lammy Cotton 8/4 …).
- **`import-partner-yarn`** (vedlikehold, v3) lager produktene, prisene og koblingene. Appens nøkkel mangler
  `write_publications` og `read/write_translations`, så publisering, dansk tekst og aktivering ble gjort via
  Shopify-koblingen (MCP). Skal det gjøres igjen: samme rekkefølge (ut av Norge → dansk tekst → publiser → aktiv).
- **Resultat (09.12 kl. 17:45):** sync-products 5 452 aktive farger (fra 3 777), 1 463 nye alias, KreStoffer-synk
  2 289 matchet (fra 848), 2 193 med lager. Sjekket på `/da-dk/`: Belle 29/34 kjøpbare til 18,50 kr, Hjertegarn
  Cotton nr. 8 48/51, Elise 18/24, Snow 77/88; alle gir 404 i Norge.
- **Ikke gjort:** nye Sandnes-farger/-garn KreStoffer har (Tykk Line, Mandarin Naturell, Spectra green …),
  Permin Bella/Bella Color-koblingen på fargenavn, og KreStoffers farger som mangler i Halvors utkast
  (f.eks. Leonora: 10 av 38 koblet). Tilbehør, kit og oppskrifter er ikke med.

## Danmark åpnet: KreStoffer live (07.12.2026)

Alexander (KreStoffer) ba om å vente til mandag (personalet skulle læres opp, og Sandnes-garnet kom fredag). Åpnet
mandag 07.12 ca. 11:45 norsk tid:

- `stores.active = true` for KreStoffer, og **e-post per ordre** slått på (`notify_offers = true`,
  `notify_channel = 'email'`, til webshop@krestoffer.dk). E-posten er på norsk, som panelet.
- Fraktvalgene i markedet Danmark er aktive: «Pakkeshop» 59 DKK (971374559292) og «Levering til døren» 79 DKK
  (971378163772). Sjekket med `draftOrderCalculate` til en adresse i Odense: begge vises, i DKK.
- Synk 11:00 UTC ok, 799 varer på lager.
- Ikke lagt ut: den nyeste timeout-sweeper (bundlen er klar). Den endrer bare noe når flere butikker sender til
  samme land, og KreStoffer er alene i Danmark. Legges ut sammen med EU-åpningen.
- EU-markedene står fortsatt som DRAFT (venter på KreStoffers OSS-registrering).

## Fanen «Oppskrifter» for Garnkilden (04.12.2026)

**Oppdatert samme dag: alle butikker** (Embrik: «Alle skal kunne selge de milotte oppskriftene»). Migrasjon 048
(kjørt) gir alle butikker, også nye, `pattern_publishers = {Milotté}`, og legger til `pattern_sales_by_store(p_month)`
for Garnly (bare `is_garnly_admin()`; butikkbrukere får null rader, sjekket). Siden Garnbutikk › Oppskrifter på
admin.garnly.no viser solgt per butikk (måned, måneden før, året) og per oppskrift per butikk. Den ligger på grenen
`claude/filene-osm-lkrd5t` i `garnlyno` og er IKKE lagt ut ennå: den må inn i `main` og `nettside` der.

Garnkilden har lov til å selge Milottés oppskrifter i butikken og skal føre hvor mange de selger (Kurt, Embrik). Fanen «Oppskrifter» i panelet viser oppskriftene med **+1** og **−**, hvor mange som er solgt i måneden, måneden før og hittil i året, og når det sist ble trykket. Man kan bla tilbake i månedene; bare den inneværende måneden kan endres.

- Migrasjon 047 (kjørt): `patterns`, `pattern_sales` (ett trykk per rad, slettes aldri), `stores.pattern_publishers`, RPC-ene `pattern_sales_overview` og `log_pattern_sale` (sjekker butikk, oppskrift og at − ikke gir under null).
- 25 Milotté-oppskrifter fra milotte.no, uten TheaM-samarbeidene, Frej og Hildir. Jolie Poncho først, så Støl Sweater, resten alfabetisk.
- Fanen vises for butikker med `pattern_publishers` (fra 048: alle).
- Ny oppskrift: `insert into patterns (name, publisher) values ('…', 'Milotté');`. Ta en ut: `update patterns set active = false where …`.
- Åpent: Milotté ser tallene bare via Garnly-admin (ingen egen rapport til dem).

## Nye garn i Garnly-butikken (03.12.2026)

- **Pelliccia (Lana Grossa)** lagt inn for Milottés Gia Mittens / Gia Scarf (Halvor): handle
  `lana-grossa-pelliccia`, `Product/15513890291772`, 16 farger med Lana Grossas EAN og tyske navn som
  de andre Lana Grossa-garnene («003 Nougat»), 129 kr per nøste (Embrik), 50 g / 90 m, pinne 4,5–5,
  15 m = 10 cm, 48 % merino / 38 % babyalpakka / 14 % polyamid, vask etter Lana Grossas symboler.
  Farge 003 = `ProductVariant/68193212760124`. Ingen bilder ennå. Garnkilden har 13 av fargene
  (003: 100 nøster) og Mitu SFN14 (hovedgarnet), så Gia-kitet sendes fra én butikk.
- **21 garn publisert som lå som utkast** (Embrik: «publiser alle»), alle med bilder, pris og tekst,
  og alle på lager hos Garnkilden: Isager Alpaca 1/2/3, Bomulin, Highland Wool, Jensen, Merilin,
  Palet, Soft, Soft Fine, Spinni, Trio 1/2, Tvinni, Tweed; Lana Grossa Basta, Cool Wool, Cool Wool
  Vintage, Cosmo, Glamour, Setasuri. Ca. 4 600 nøster som før sto som «umatchet».
- **Fortsatt ikke hos Garnly**, men på lager hos Garnkilden (kandidater, avgjøres av Embrik/Halvor):
  Rauma Mild Mohair (576 nøster), Lana Grossa Brigitte No. 2 (547), Meilenweit Cashmere, Brillino,
  Frizzante, Popcorn, Filo di Gio, Filo Lurex; Isager Boucle.
- **Finnes hos Garnly, men kobles ikke** (fargen mangler strekkode i Shopify, eller butikken har en
  annen): Sandnes Atlas (16 farger, 5 med EAN), Sunday, Double Sunday, Peer Gynt, Tynn Peer Gynt,
  Alpakka Ull, Fritidsgarn hos Strikkefryd; Isager Silk Mohair (28 av 42 med EAN). Rettes med
  strekkoder i Shopify eller alias (`product_aliases`).

## Garnkilden (Kurt) 01.12.2026: leverandør på varelinjene

- «Er det mulig å legge til leverandør for garn i ordren? Samme farge og betegnelse kan finnes hos
  flere leverandører.» **Gjort:** varelinja lagrer `brand` (Shopifys vendor) ved ordremottak
  (`lines.ts`, order-intake v26), og panelet viser den først: «Sandnes Garn Merinoull – 8581 …».
  77 grupper fra siste 120 dager fikk `brand` fra `products.brand` med SQL.
- «Antall oppskrifter vi selger … oversikt og forenkling for oppgjør?» **Ikke bygget**, venter på
  Embrik: hvilke oppskrifter, hvem som får hva, og om det skal inn i avregningen.

## KreStoffer selger i EU: forberedelser (01.12.2026, åpnet 10.12 – se over)

Embrik: KreStoffer skal selge for Garnly i alle EU-landene i fraktlista deres (ikke Sveits,
Færøyene, Grønland, Island, USA, Brasil). Byggeplan §15c.

- **Shopify, alt som utkast (DRAFT):** ti markeder med adresse og prisliste +2 % (avrunding på):
  Østerrike `garnly.no/en-at/`, Belgia `en-be`, Tyskland `en-de`, Spania `en-es`, Finland `en-fi`,
  Frankrike `en-fr`, Irland `en-ie`, Luxembourg `en-lu`, Nederland `en-nl` (alle EUR) og Sverige
  `en-se` (SEK). Engelsk språk. Kataloger «<Land> (+2 %)».
- **Frakt per land, bare fra KreStoffers lokasjon:** KreStoffers satser (DKK, fraktliste 01.12)
  omregnet med ECB 30.11 (EUR 7,4736 DKK, SEK 11,232/EUR), +3 %, rundet opp til x,99 € / x9 kr.
  Vektgrensene er KreStoffers minus 100 g emballasje. Shopify godtok ikke flere vekttrinn i samme
  fraktvalg («Vektintervallene må være sammenhengende», også med like grenser), så **hvert trinn er
  eget fraktvalg med samme navn** («Pickup point» / «Home delivery»); kunden ser bare trinnet som
  passer vekten. Neste trinn starter 0,1 g over forrige.
  | Land | Valg | Laveste trinn (vanlig ordre) | Resten |
  |---|---|---|---|
  | Tyskland | Pickup point | 0–375 g 10,99 € | –4650 g 12,99 · –9600 16,99 · –14400 20,99 · –20000 29,99 |
  | Østerrike | Pickup point | 0–375 g 17,99 € | –875 18,99 · –1800 26,99 · –4650 27,99 · –9400 34,99 |
  | Belgia | Pickup point | 0–4650 g 9,99 € | –9600 13,99 |
  | Luxembourg | Pickup point | 0–4650 g 9,99 € | –9600 13,99 |
  | Nederland | Pickup point | 0–4470 g 12,99 € | –9600 15,99 · –19900 27,99 |
  | Frankrike | Pickup point | 0–395 g 11,99 € | –4650 13,99 |
  | Finland | Pickup point | 0–397 g 12,99 € | –4650 17,99 · –9600 27,99 · –14250 35,99 · –20000 42,99 |
  | Spania | Home delivery | 0–100 g 17,99 € | –875 18,99 · –1875 24,99 · –4650 26,99 · –9600 35,99 |
  | Irland | Home delivery | 0–875 g 19,99 € | –1900 26,99 · –4600 27,99 · –9900 38,99 |
  | Sverige | Pickup point | 0–397 g 109 kr | –4400 119 · –9600 169 · –14250 209 · –20000 309 |
  En vanlig Garnly-ordre veier 150 g (90 % under 350 g, 64 ordrer). Over øverste trinn: ingen frakt.
- **Bare KreStoffers lager:** i et marked der bare KreStoffers lokasjon har frakt, viser Shopify
  andre varer som utsolgt (sjekket for Danmark: Tilia hos Strikkefryd er «ikke tilgjengelig» på /da-dk/).
- **Databasen (045, 046, kjørt):** `stores.ship_countries` (KreStoffer: AT BE DE ES FI FR IE LU NL
  SE), rutingen tar med butikker som sender til landet. Kundens valuta og ECB-kurs på gruppa;
  oppgjøret regnes i DKK som før.
- **Koden (pushet, IKKE deployet):** utenfor Norge deles ingen ordre (order-intake, omplanlegging),
  `senderTil` i «Gi ordren til butikk» og offer-respond, partnerordre i kundens valuta med DKK som
  shopMoney, refusjoner omregnet. **Må deployes før EU åpnes:** offer-respond (order-intake er deployet 01.12, v26),
  admin-actions, timeout-sweeper, order-refunded (alle bruker offers.ts / partner_order.ts /
  refund_sync.ts). Den gamle koden virker med den nye databasen, så Norge og Danmark går som før.
- **Åpne EU (når KreStoffer sier ja):** deploy funksjonene over; `update stores set active = true
  where slug = 'krestoffer'`; sett markedene til ACTIVE (`marketUpdate(id, {status: ACTIVE})`,
  handles at be de es fi fr ie lu nl se); sjekk at EUR og SEK blir aktive presentment-valutaer
  (i dag bare DKK og NOK); test kassen med en tysk og en svensk adresse; testordre.
  Det gamle utkastmarkedet «Den europeiske union» har de samme landene og kan slettes i Shopify.
- **KreStoffer (Alexander 01.12):** OSS settes opp av bogholderen deres. 63932-K annulleres hos dem
  neste uke (de vil se hvordan den ser ut i bokføringen). To ønsker, bygget (pushet, kommer med
  offer-respond ved åpning): merket `Garnly1080` (`ordreTag`) så de kan søke opp ordren på Garnlys
  ordrenummer, og kortmerket i notatet: «Betalt med Mastercard (Shop Pay) via Garnly …»
  (`betaltMed`, bare merke og lommebok, aldri kortnummer).
- **Moms:** KreStoffer må ta moms i kundens land (OSS over 10 000 € i året). Avklares med dem.
  Kassesjekken i shopify-app (ikke deployet) kjenner ikke `ship_countries` ennå.

## Frakt per butikk i Norge og én sendingsmail i Danmark (01.12.2026)

- **Delt ordre i Norge ga bare 79 kr frakt.** Shopify har flyttet Garnly til markedsstyrt frakt,
  og satser i samme fraktalternativ slås sammen (79 + 0). Nå har hver butikk sitt eget alternativ i
  markedet Norge, og Shopify summerer dem: Studio Ull (`DeliveryValueBasedOptionDefinition/952347033660`,
  bare Oslo-lokasjonen), Strikkefryd (`DeliveryFlatRateOptionDefinition/971376721980`) og Garnkilden
  (`971376754748`), 79 NOK hver. Prøvd i kassen (ingen kjøp): delt ordre 158 kr, én butikk 79 kr.
  **Ny butikk i Norge = nytt fraktalternativ med bare dens lokasjon**, ellers betaler kunden ikke
  for den delen.
- **Fraktinntekten deles likt på butikkene i ordren** (044, `settlement_ledger`): før fikk hver
  gruppe hele fraktbeløpet. Øret som blir til overs går til gruppe 1. Bare delte ordrer endret seg
  (#1057, #1058, #1079), ingen av dem i en avregnet periode. `_oppgjor_for_042` og `_oppgjor_for_044`
  (kontrolltabeller, låst) kan slettes av Embrik.
- **Garnly sender ikke egen sendingsmail på partnerordrer** (KreStoffer): timeout-sweeper (v31)
  fullfører med `notifyCustomer: false`. Kunden får KreStoffers e-post med sporing og faktura.
- **Frakt i Danmark, etter KreStoffers tilbakemelding (Alexander, 01.12):** to valg i markedet
  Danmark, bare KreStoffers lokasjon, begge `isActive: false` til KreStoffer sier ja:
  «Pakkeshop» **59 DKK** (`DeliveryFlatRateOptionDefinition/971374559292`) og «Levering til
  døren» **79 DKK** (`971378163772`). Satt i DKK (Embrik), så kunden ser runde tall, ikke omregnede NOK. 57 DKK dekker pakkeshop, ikke levering hjem.
  KreStoffer velger fraktfirma selv (GLS eller PostNord), Shipmondo velger nærmeste pakkeshop.
  KreStoffer får hele fraktbeløpet i oppgjøret. **Begge må aktiveres når vi åpner.**
- Fraktlinja i KreStoffers ordre heter nå kundens valg, «Pakkeshop (Garnly)» / «Levering til døren
  (Garnly)», ikke bare «Fragt (Garnly)» (`fraktTittel`, offer-respond v35).
- Telefonnummer: Shipmondo krever det. Alle ekte Garnly-ordrer har telefon (kassen krever det);
  testordren #1080 manglet det fordi den ble laget som utkast. `partner_order.ts` sender det videre.

## KreStoffer: klar, men IKKE åpnet (01.12.2026)

- Embrik: ikke live før KreStoffer har sagt ja. Satt tilbake samme dag: `stores.active = false` og
  fraktsatsen for Danmark deaktivert (`isActive: false` på `DeliveryFlatRateOptionDefinition/971374559292`).
  En dansk adresse får da ingen fraktalternativer, så ingen dansk kunde kan fullføre kjøp. Lageret som
  ble aktivert på KreStoffers lokasjon i Garnlys Shopify står igjen, men kan ikke kjøpes uten frakt.
- **Åpne når de sier ja:** `update stores set active = true where slug = 'krestoffer'` og sett
  begge fraktvalgene aktive igjen (marketUpdate på markedet Danmark, `isActive: true` på 971374559292 og 971378163772). Kjør gjerne en synk
  for KreStoffer etterpå (`call_edge_function('sync-store', {"store_id": …})`).
- Testordren #1080 er slettet i Garnlys Shopify (orderDelete). Raden i `routing_orders` står som
  testordre (`is_test`) og telles aldri. 63932-K hos KreStoffer arkiverer de selv.

## KreStoffer aktivert 01.12.2026

- **offer-respond v34** deployet (frakt kreves og vekt på partnerordren, DKK-beløp 042, notat).
  Røyktestet: GET med ugyldig lenke 409, POST uten innlogging 401, OPTIONS 204.
- **Fraktsats for Danmark** i market-driven shipping: «Standard» 79 NOK, bare KreStoffer (Odense)
  (`DeliveryFlatRateOptionDefinition/971374559292`).
- **KreStoffer aktiv** (`active = true`); første ekte synk startet 10:02 UTC (792 varer med lager, aktiveres på lokasjonen i Shopify). Frakt til DK verifisert: «Standard» 79 NOK i kassen.
- **Panelbruker** `webshop@krestoffer.dk` (eier, KreStoffer), passord gitt Embrik direkte.
  Innlogging verifisert mot Supabase Auth; brukeren ser bare KreStoffer.
- Gjenstår: danske vilkår (Halvor), CVR/juridisk navn, Garnlys egen sendingsmail på danske ordrer
  (dobbel e-post), og fraktsatsen i Norge (79 kr én gang ved delt ordre).

## KreStoffer: testordre 01.12.2026

- Garnly #1080 (TEST, dansk adresse = KreStoffers egen, 141 DKK) → KreStoffer **63932-K** i deres
  Shopify, laget av offer-respond (v33) via engangslenke. KreStoffer var ikke aktivert: tilbudet ble
  laget for hånd, `shopify_location_id` satt (står fortsatt), og 1 stk Alpakka følgetråd 1002
  aktivert på lokasjonen deres i Garnlys Shopify (fjernes etter testen).
- KreStoffer (Alexander): plukkseddelen kom riktig ut på printeren med notat og «Fragt (Garnly)».
- KreStoffer sendte med Shipmondo/GLS (057417396394); kunden fikk «Din ordre er på vej» med
  faktura-PDF fra KreStoffers Shopify. timeout-sweeper hentet sporingen 09:48 og fullførte #1080 i
  Garnlys Shopify med GLS-sporing. **Hele flyten virker.** Testvaren er fjernet fra KreStoffers
  lokasjon igjen (ingen lager der). Garnlys fullføring varsler også kunden, så en dansk kunde får to
  sendingsmailer (KreStoffers og Garnlys) – løst: Garnly varsler ikke lenger (se over).
- **Funnet og rettet i koden (ikke deployet):** varelinjene sto som «Shipping not required» og 0 kg,
  så Shipmondo lager ikke etikett. `partner_order.ts` sender nå `requiresShipping: true` og vekten fra
  `products.grams`. Notatet sa «afregner med jer månedligt»; nå «som afregner med jer».
  **offer-respond må deployes** med dette og DKK-beløpene (042) før KreStoffer aktiveres.
- **Frakt i ny Shopify-modell (market-driven shipping):** markedet Norway har én fraktsats «Standard»
  for alle tre lokasjoner, og Shopify tar da bare høyeste sats én gang (#1079: 79 + 0, delt
  Strikkefryd/Garnkilden). Lokasjonsgruppene i fraktprofilen brukes ikke lenger. **Markedet Danmark
  har ingen fraktsats** – en dansk kunde får ingen fraktalternativer i kassen. Må på plass før
  aktivering.

## Utbetalinger som ikke er markert i systemet (24.11.2026)

- **To perioder i måneden står** (Embrik 24.11.2026, etter et øyeblikks tvil om månedlig).
- **SF-2026-01** (Strikkefryd 16.–31. okt, 4 384,19 kr) er betalt, men skal ikke markeres ennå
  (Embrik: «bare ikke marker enda»).
- **Garnkilden 16.–31. okt** (991,64 kr) er betalt utenom systemet. Det finnes ingen avregning ennå,
  fordi Garnkilden mangler juridisk navn, org.nr. og adresse i `stores`. Når de er inne: lag
  avregningen (GK-2026-01) og marker den som betalt.
- **Forfalt:** Strikkefryd 1.–15. nov (8 156,98 kr) og Garnkilden 1.–15. nov (4 049,14 kr) skulle
  vært avregnet innen 20.11 og betales innen 25.11.

## KreStoffer: oppgjør i DKK, dansk språk, moms (23.11.2026)

- **Oppgjør for butikk som er selger (042, kjørt 23.11.2026).** `stores.is_seller` og
  `settlement_currency` (KreStoffer: sann, DKK). Butikken får hele beløpet kunden betalte (varer og
  frakt, inkl. moms, i DKK) minus Garnlys provisjon: `commission_pct` av varene **uten** moms. Ingen
  fraktkostnad, ingen gebyr, ingen mva oppå. Returer: refundert varebeløp i DKK minus provisjonen på
  det. Beløpene i DKK lagres på gruppa når ordren lages hos butikken (`partner_order.ts`:
  `gross_presentment`, `shipping_presentment`, `presentment_currency`) og på refusjonen
  (`refund_sync.ts`: `gross_presentment`). Mangler DKK-beløpet, kan perioden ikke avregnes.
  Prøvd i en transaksjon som ble rullet tilbake: 350 DKK varer + 55 DKK frakt → provisjon 28,
  butikken 377; retur 50 DKK → trekk 46. De norske tallene er uendret (6 perioder, 24 829,14 kr).
  Panelet viser KreStoffers oppgjør på dansk med DKK.
  **Deployet:** order-refunded v2. **Ikke deployet ennå: offer-respond** (skriver DKK-beløpene).
  Må deployes før KreStoffer aktiveres – ellers mangler beløpene og perioden stopper.
  **Avklares:** provisjon av varer med eller uten moms (bygget: uten, som i Norge), moms på
  provisjonen (regnskapsfører), og hvilken kurs NOK → DKK ved utbetaling.
  Tabellen `_oppgjor_for_042` (kopi av tallene før 042, låst for anon/authenticated) kan slettes.
- **Dansk språk slått på 23.11.2026:** språket `da` er publisert, og markedet Danmark har egen
  adresse `garnly.no/da-dk/` (web presence `51264782396`). Produktteksten er ikke oversatt; den
  vises som i dag til noen oversetter den.
- **+2 % i Danmark og delt valutagebyr (Embrik 24.11.2026).** Shopify tar trolig 2 % når kunden
  betaler i DKK og Garnly får NOK (Grow-planen har ikke utbetaling i DKK). Prisene i markedet Danmark
  er satt 2 % opp: katalog «Danmark (+2 %)» (`MarketCatalog/131653828668`) med prislisten «Danmark
  +2 % (valutagebyr)» (`PriceList/30608785468`). Avrunding er på, så prisene er hele kroner (49 kr →
  36 DKK, før 35). Norske priser og vareutvalget i Danmark er uendret (93 varer). **Gebyret deles**
  (043): KreStoffer trekkes `fx_fee_store_pct` = 1 % av alt kunden betalte (kolonnen gebyr i
  regneboka); Garnly bærer resten. Prøvd i en transaksjon som ble rullet tilbake: 357 + 56 DKK →
  valutagebyr 4,13, provisjon 28,56, butikken 380,31. Må stå i avtalen med KreStoffer.
- **Dansk ordrebekreftelse publisert 23.11.2026:** dansk oversettelse av «Order confirmation»
  (EmailTemplate 43583438908, `translationsRegister`, locale `da`). Kilde:
  `docs/epost/ordrebekreftelse_da.liquid`. Sier at Garnly formidler, at butikken er selger og sender
  kvitteringen med moms, og at betalingen er tatt imot på vegne av butikken. Erstatter Shopifys
  danske standardtekst (228 KB, for stor til å sende gjennom koblingen); angres med
  `translationsRemove` for `da`. Norske kunder får den norske som før. **Embrik ser over.**
- **Danske vilkår: utkast til Halvor** i den delte disken (Garnly-mappen): «Utkast – danske vilkår
  for Garnly (KreStoffer som selger) – til Halvor». Ikke publisert. Publiseres som dansk oversettelse
  av vilkårene i Shopify (SHOP_POLICY) når Halvor har godkjent og KreStoffers CVR er inne.
- **Moms:** Garnly krever ikke inn moms i Shopify, verken i Norge eller Danmark (ingen skattelinjer
  på ordrene). En dansk kunde betaler samme pris omregnet til DKK (49 kr → 35 DKK), og ingenting
  trekkes fra. Det passer modellen: KreStoffer er selger og innberetter dansk moms av hele beløpet
  fra sin egen ordre. Forutsetter at vilkårene og kvitteringen sier at KreStoffer er selger.

## Gjennomgang av feil i loggen (21.11.2026)

Audit-loggen og funksjonsloggene for 02.–21.11 er gått gjennom.

- **Sanntidssjekken ved «Godta» virket aldri:** 34 av 34 godkjenninger fikk `live_check_timeout`.
  Alle adaptere henter hele katalogen (Strikkefryd ~5200 rader, Garnkilden ~6000), så sjekken
  rakk aldri fristen. Butikken ventet 8 s hver gang, og katalogkallet fortsatte i bakgrunnen mot
  Mystore og Duell (Duell blokkerte IP-en én gang 17.11). **Rettet:** sjekken kjøres bare for
  adaptere med `sanntid: true` (ny valgfri egenskap i `PosAdapter`); ingen har det i dag, så
  aksepten bruker lageret fra synken direkte, som den i praksis alltid har gjort. `offer-respond`
  v33 deployet og røyktestet.
- **Synkfeil:** 20.11 kl. 19:04–19:16 svarte funksjonene 400 og «Project not specified» (feil hos
  Supabase, gikk over av seg selv). Duell ga HTML (WAF) én gang 17.11. Ingen vedvarende feil;
  begge butikkene har synket siste kvarter.
- **#1033, `refund_not_deducted`:** refusjonen på 28 kr gjaldt garnbyttet 11.11. Gruppa står alt på
  945 kr etter byttet, så det er riktig at den ikke ble trukket på nytt.
- **Ingen grupper med feilmelding** (sending, overføring, sletting, partnerordre), ingen sendt uten
  kassauttrekk, ingen ordre som står i ruting. Eneste åpne: Strikkefryds del av #1057 og #1058, med
  etikett og sending meldt inn 21.11 kl. 16:21.

## Ordre delt i kassen: bare første del ble rutet (21.11.2026)

- **Feilen:** Shopify deler selv ordren i flere fulfillment orders i kassen når ingen lokasjon har
  alt. `order-intake` rutet bare den første (`fos[0]`). Resten fikk ikke hold, ikke tilbud og sto
  usynlig på butikkens lokasjon i Shopify. Rammet #1057 (Alpakka Silke 6041 × 3) og #1058 (Tjukk
  Bomull 219 × 2 og 277 × 2), begge Strikkefryd-delen; Garnkilden-delen ble sendt som normalt.
  Første gang: før 20.11 hadde alltid én butikk alt.
- **Rettet:** `order-intake` (v25) holder og ruter hver åpne fulfillment order for seg, med de
  vanlige reglene (hele delen til én butikk hvis mulig). Internt etterslep:
  `{ order_id, fulfillment_order_ids: [...] }` ruter bare de oppgitte delene, og bare hvis ingen
  gruppe peker på dem. Brukt for #1057 og #1058: begge delene ligger som tilbud til Strikkefryd.
- **Frakt 79 kr per butikk (Embrik 21.11: «helst én butikk … om det blir flere butikker, så blir det
  79 kr frakt per butikk»):** hver butikk har sin egen lokasjonsgruppe i fraktprofilen, Norge
  Standard 79 kr. Shopify legger sammen frakten per gruppe, så en ordre fra én butikk koster 79 kr,
  fra to 158 kr. Strikkefryd er flyttet ut av gruppa med Garnkilden og Studio Ull AS (Oslo, ingen
  lager). Nye butikker må få sin egen gruppe.
- **Cargonizer-referanse per del:** første del av en ordre har ordrenummeret som referanse
  («#1058»), de andre får «#1058-2», «#1058-3» (`sendingsReferanse`, cargonizer.ts, 2 tester).
  Søket som finner igjen en sending uten lagret id, går på referansen, og det er ikke bekreftet at
  Cargonizer holder søket innenfor én avsender. Uten dette kunne Strikkefryd fått Garnkildens etikett
  for #1058, som alt er sendt. `shipping-label` v10 og `ship-order` v10 deployet (røyktestet 401 uten
  innlogging). `fulfillment-webhook` og `timeout-sweeper` kjører forrige versjon; de søker bare når
  gruppen mangler lagret sendings-id, og det har den alltid etter etiketten eller sendeknappen.
- **Strikkefryds del ble merket sendt med Garnkildens sending (21.11.2026, 13:35):** Strikkefryd godtok
  delene kl. 12:34. Backstoppen i `timeout-sweeper` hentet sendingene i Shopify en time senere, og
  `matchFulfillments` (`_shared/fulfillment.ts`) koblet Garnkildens sending til Strikkefryds gruppe:
  fant den ingen gruppe på sendingens location, falt den tilbake på alle grupper, og én kandidat ble
  valgt uten å se på varene. Kortene forsvant fra «Til pakking», og Strikkefryd fikk purring på
  kassauttrekk for #1057. **Rettet:** en sending matcher bare grupper på samme location (eller uten
  location), og én kandidat krever minst én felles variant (3 nye tester). `fulfillment-webhook` v10 og
  `timeout-sweeper` v30 deployet (sweeperen svarer 200). Gruppene er satt tilbake til «Til pakking»
  (status, sporing, `manually_shipped_at` og purringen nullet; `fulfilled_reverted` i audit_log). Shopify
  var aldri endret: begge fulfillment orderne står åpne hos Strikkefryd. `ship-order` v10 bruker samme
  matching bare når fulfillment orderen alt er lukket; deployes med rettelsen neste gang.
- **Garnkildens del av #1057 og #1058:** meldt inn til PostNord før etiketten (#1057: 20.11 09:50:43,
  etikett samme sekund; #1058: «Slått ut» først 11:33:24, meldt inn samme sekund, etikett 11:33:35).
- **Gjenstår:**
  - Oppgjøret legger hele fraktinntekten på første gruppe (040, «står fraktinntekten på den første
    gruppa»), men trekker 70 kr per pakke på hver. Med 79 kr per butikk bør fraktinntekten fordeles
    per gruppe. Ikke endret.
  - «Bytt garn X med lignende garn Y og spar 79 kr» i handlekurven: lista over lignende garn er laget
    (`docs/lignende-garn/`, 79 av 93 garn har minst ett lignende). Gjenstår: Halvor ser over lista,
    hvor den skal ligge, og endringen i temaet.

## Oppgjøret følger samarbeidsavtalen (18.11.2026)

- **Hvorfor:** Embrik sendte avregningen SF-2026-01 (Strikkefryd, salg sendt 16.–31. oktober): «den jeg
  sendte her er riktig. så fiks det så det blir riktig». Regneboka ga butikken varebeløpet inkl. mva minus
  10 %, per måned, etter dagen ordren ble tildelt: 4 581,90 kr for de seks ordrene. Avregningen sier
  4 384,19 kr.
- **Migrasjon 040** (`040_oppgjor_etter_avtalen.sql`), **KJØRT 21.11.2026** i SQL Editor (verifisert: SF-2026-01 = 4 384,19, avvik 0):
  grunnlag per ordre = varesalg + fraktinntekt − fraktkostnad (70 kr per pakke) − faktisk betalingsgebyr,
  uten mva; butikken 90 % avrundet per ordre; 25 % mva på periodens sum; returer trekkes fra. To perioder
  i måneden etter `fulfilled_at`. Nye: `routing_orders.payment_fee`, vilkår og selskapsopplysninger på
  `stores` (frosset på gruppa ved tildeling, som provisjonen), `settlement_statements` (avregninger med
  frosne tall og nummer), `settlement_period_totals`, `settlement_periods`, `settlement_period_detail`,
  `settlement_overview`, `issue_`/`withdraw_settlement_statement`, `mark_`/`unmark_settlement_paid` per
  periode. Fjernet: `settlement_lines`, `settlement_summary`, `settlement_months`,
  `settlement_month_lines`. `settlement_payouts` står igjen, tom og merket utgått.
  Blokka legger inn gebyrene for #1019–#1055 (lest fra Shopify 18.11) og SF-2026-01 med avregningsdato
  11.11.2026, og **stopper hvis regneboka ikke gir avregningens tall** (6 ordrer, grunnlag 3 897,05,
  andel 3 507,35, mva 876,84, til utbetaling 4 384,19).
- **Prøvd:** tre ganger på rad mot lokal Postgres 16 med de 37 ekte ordrene (uten kundedata) og de gamle
  funksjonene fra 031/036/038 under. Alle seks periodene stemmer med en uavhengig utregning i Python, og
  16.–31. oktober med avregningen linje for linje. 56 kontroller: butikkbruker ser bare sin butikk og kan
  ikke lese regneboka eller avregne, anon får ingenting, service role uten navn nektes; løpende periode,
  manglende gebyr og manglende org.nr. stopper avregningen; sen ordre og retur etter avregning havner i
  neste åpne periode; endring etter avregning gir avvik (frosset beløp står); angret avregning beholder
  nummeret; delt ordre; KreStoffer uten gebyrtrekk; butikk uten mva-registrering.
- **`settlement-fees`** (ny funksjon, `_shared/payment_fee.ts`, 11 tester): leser
  `order.transactions.fees` for ordrer som mangler gebyr. **Lagt ut 18.11.2026 (v1, uten JWT-sjekk; krever
  x-cron-secret eller service role-nøkkel + x-garnly-actor).** Tørrkjørt mot #1055: 8,40 kr, likt Shopify.
  Cron `settlement-fees` (12 og 42 over hver time) legges inn av 040. Annen betalingsmåte enn Shopify
  Payments gir «må legges inn for hånd» (gjøres i admin).
- **Panelet:** «Oppgjør» viser én periode om gangen (`settlement_period_detail`) med avregningens kolonner
  og sum, status (løper, ikke avregnet, avregnet med nummer, utbetalt) og fristene. «Marker som utbetalt»
  er tatt ut av panelet: avregning og utbetaling gjøres på admin.garnly.no. Til 040 er kjørt, sier fanen
  «Oppgjøret oppdateres». Prøvd i Chromium som Strikkefryds bruker mot ekte PostgREST med 040.
- **admin.garnly.no** (repoet `garnlyno`): Garnbutikk › Oppgjør lager avregningen, markerer utbetalingen,
  henter gebyrer, lar Garnly fylle inn butikkens selskapsnavn og org.nr., og skriver ut avregningen med
  samme oppsett og ordlyd som SF-2026-01.
- **Må gjøres:** Fyll inn Garnkildens selskapsnavn, organisasjonsnummer og adresse i admin
  (uten dem kan avregningen ikke lages). Marker SF-2026-01 som utbetalt når den er betalt.
- **Valg som ikke står i avregningen** (spørsmål SP-313–SP-317 i `garnlyno/docs/SPORSMAL.md`): en retur
  trekker butikkens andel av varene, mens frakt og gebyr på ordren står; delt ordre har fraktinntekten på
  første pakke og gebyret fordelt etter varebeløp; 16.–siste avregnes innen den 5.; prefiks GK for
  Garnkilden; nummeret følger året avregningen lages i.
- **KreStoffer:** `payment_fee_on_store = false` (Embrik 18.11: Garnly betaler gebyret på danske ordrer).
  Oppgjør i DKK, dansk fraktsats og moms er ikke bygget; regneboka regner i dag alle butikker med 25 %
  norsk mva på varene (`settlement_ex_vat`). Må løses før KreStoffer aktiveres.

## Garnly-admin flytter til admin.garnly.no (17.11.2026)

- **Hvorfor:** Embrik: «butikkene må ha tilgang til shopadmin … men vi admin trenger bare én
  innlogging, og et sted der all oversikt ligger». Butikkpanelet (shopadmin.garnly.no) er
  fortsatt butikkenes. Garnlys oversikt – Trenger handling, alle ordrer, synk, salg og oppgjør
  for alle butikker – står i fanen «Garnbutikk» på admin.garnly.no (app-repoet `garnlyno`).
- **Migrasjon 038** (`038_admin_fra_garnly_admin.sql`), **MÅ KJØRES** i SQL Editor:
  `is_garnly_admin()` er sann for service role (ga null rader før), og ny
  `garnly_admin_actor()` gir navnet fra `x-garnly-actor` når kallet er service role, ellers
  e-posten til en innlogget i `garnly_admins`. `mark_settlement_paid` / `unmark_settlement_paid`
  bruker den og nekter uten navn; kroppen er ellers lik den i basen 17.11 (fra 031). Prøvd to
  ganger på rad mot lokal Postgres 16: service role uten navn nektes, med navn markeres og
  angres (navnet står i `marked_by`, `annullert_av` og audit_log), panelets admin virker som
  før, en butikkbruker med falsk header nektes, og `authenticated` kan ikke kalle
  `garnly_admin_actor()` direkte.
- **`admin-actions`** tar imot `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` + `x-garnly-actor`
  (`_shared/admin_bridge.ts`, 5 tester, nøkkelen sammenlignes i konstant tid). Uten navn: 400.
  Panelets JWT-vei er uendret. **MÅ DEPLOYES:** `supabase functions deploy admin-actions`.
- **Neste:** når Embrik har prøvd fanen på admin.garnly.no, fjernes «Garnly»-fanen fra panelet.

## Salg og Oppgjør i panelet (17.11.2026)

- **Migrasjon 036:** `missed_lines` + trigger `routing_groups_missed_lines` (hva hver aktiv butikk
  ikke hadde nok av da ordren kom inn; ingen historikk før 17.11), `sales_report_top`,
  `sales_report_missed` og `settlement_month_lines` (regneboka per måned, med frakten). Tilgang
  som 031: butikken ser seg selv, Garnly alle. Testet med simulert JWT: Strikkefryd får 0 rader for
  Garnkilden; admin ser begge. Triggeren testet i en transaksjon som ble rullet tilbake.
- **Panelet:** fanene «Salg» (mest solgt + det dere manglet, 7/30/90 dager) og «Oppgjør» (én måned
  om gangen, «‹ Forrige / Neste ›», «Marker som utbetalt» for Garnly). Testet i Chromium med
  simulert admin-innlogging og svar fra databasen byttet ut med kjente tall; ingen feil i konsollen.
  Ikke testet med ekte innlogging – første ekte visning er når noen åpner panelet etter push.
- **037:** «Mest solgt i Garnly» øverst i Salg: summert over alle butikker (aldri per butikk), med
  butikkens eget lager; rød 0 når de ikke har en vare som går. Med to aktive butikker kan hver regne
  ut den andres salg (total − eget) – sagt til Embrik.
- Oppgjørsregelen var da: butikken får varebeløpet minus provisjon (10 %); frakten er Garnlys.
  **Erstattet 18.11.2026 av avtalens regel (040), se øverst.**

## KreStoffer: lagerlesing fra egen Shopify bygget (11.11.2026)

- KreStoffer (kre-stoffer.myshopify.com, Odense) ligger i `stores` som `pos_system 'shopify'`,
  `active = false`, uten `shopify_location_id`. App-nøklene står i `store_secrets.secrets.app`.
  Appen «Garnly - KreStoffer» ligger i Partner-organisasjonen «Studio Ull AS» (den første, i
  butikkorganisasjonen «Garnly», kunne ikke distribueres). Nøklene er byttet, og første steg av
  installasjonen er testet med signert forespørsel (302 til kre-stoffer, riktige tilganger).
  **Installert 18.11.2026 09:22 UTC.**
- **Prøvekjøring 18.11.2026** (`partner-preview`, skriver ingenting): lokasjon «KreStoffer, Odense»,
  13 317 varelinjer med lagerstyring, 3 673 med EAN. 847 av Garnlys 3 327 aktive varer treffer på
  EAN, 759 av dem med lager. Tallene er ikke til å stole på: plassholdere rundt 9 999/10 000 på
  tilbehør, og 700–900 nøster per farge på Alpakka Silke. 9 569 varianter står på «fortsett å selge»
  (CONTINUE), som hos dem betyr at de bestiller inn med kort leveringstid når fargen er tom.
  **Besluttet (Embrik):** CONTINUE står med 30 uansett tall, øvrige følger «available», tak 30
  (`pos_config.continue_selling_qty` / `stock_cap`, satt på KreStoffer). Butikken godkjenner hver ordre.
- **KreStoffer er selger i Danmark, ikke Garnly (18.11.2026, Embrik og Halvor).** Garnly tar imot
  pengene på vegne av butikken; vilkår og kvittering avgjør hvem som er selger. Byggeplan §15b.
- Alexander (18.11): varsle før testordrer (Black Week). Han lurte på tilgangen til ordrehistorikk
  (60 dager følger med `write_orders`); vi leser ikke ordrene deres.
- **Bygget:** `_shared/adapters/shopify.ts` (5 tester) leser «available» fra butikkens nettlokasjon
  med strekkode, SKU, garnnavn og farge; registrert i adapters/index.ts, og `sync-store` tar med
  `shopify`-butikker. Partnerkallene bruker API 2026-10 (`PARTNER_SHOPIFY_API_VERSION`).
- **`sync-store` deployet med adapteren 18.11.2026 (v38).** Strikkefryd og Garnkilden synker som før.
  Prøvesynk for KreStoffer (`{"store_id": "<KreStoffer>", "dry_run": true, "wait": true}`): 13 324
  linjer, 847 treff, 792 varer med lager (780 av dem på 30). Ligger i `inventory`/`unmatched_items`,
  ingenting skrevet til Shopify (ingen location). Butikken er inaktiv, så cron synker den ikke og
  rutingen ser den ikke.
- **Ruting per land bygget og deployet 18.11.2026 (039).** `stores.country` (KreStoffer `DK`),
  `routing_orders.ship_country` (generert fra leveringsadressen; alle 65 ordrer står med `NO`).
  `store_coverage` / `qualified_stores` har fått et land-argument; de gamle med ett argument ruter
  bare i Norge, så ingenting kunne gå galt mens funksjonene ble deployet. Deployet: admin-actions v5,
  order-intake v24, offer-respond v31, timeout-sweeper v28 (den siste tok også med
  PostNord-backstoppen fra 03.11 for etiketter som er skrevet ut). Prøvd med KreStoffer slått på i en
  transaksjon som ble rullet tilbake: en vare begge land har gikk til KreStoffer for `DK` og til
  Strikkefryd/Garnkilden for `NO`. «Manglet» (036) teller bare butikker i ordrens land.
- **NB om deploy:** de fire funksjonene over er deployet som én minifisert fil (`deno bundle --minify`,
  npm-importer eksterne) fordi MCP-deploy krever alt innhold i kallet. Kilden er fortsatt filene i
  repoet; deploy med CLI (`supabase functions deploy`) gir vanlige filer igjen.
- **Ordren i butikkens Shopify bygget og deployet 18.11.2026 (041, `_shared/partner_order.ts`).**
  Godta → ordren lages hos KreStoffer (betalt, kunden som kunde, priser i DKK, frakt, merke
  `garnly-<gruppe>`), og butikkens Shopify sender kvitteringen. timeout-sweeper henter sporingen hvert
  kvarter og fullfører i Garnlys Shopify. Panelkortet viser ordrenummeret hos dem, uten etikett og
  sendeknapp. Deployet: offer-respond v32, timeout-sweeper v29, partner-preview v2 (ordreutkast).
  Prøvd uten å lage ordre: tre Garnly-varer funnet hos KreStoffer på strekkode, utkastet bygget.
  **Ikke prøvd:** selve `orderCreate` hos KreStoffer (skjemaet er sjekket). Første ekte ordre bør være
  en avtalt testordre (de vil ha beskjed først).
- **Før KreStoffer kan aktiveres:**
  1. ~~Lokasjon i Garnlys Shopify~~ **Laget 18.11.2026:** «KreStoffer (Odense)»,
     `gid://shopify/Location/95550046268`, tom. Id-en står i `pos_config.garnly_location_id`, men
     `stores.shopify_location_id` er **bevisst tom** til butikken aktiveres: sync-store skriver
     `garnly.stock_by_store` for alle butikker med lokasjon, og kassasjekken (shopify-app,
     parti-validering) tar største antall én lokasjon har uten å se på land. Med koblingen satt ville
     KreStoffers 30-tall sluppet norske kunder gjennom på varer bare KreStoffer har.
     Ved aktivering: sett `shopify_location_id` fra `pos_config.garnly_location_id`, og gjør
     kassasjekken landbevisst først (bare lokasjoner i kundens land – se punkt 2).
  2. ~~Fraktprofiler~~ **Gjort 18.11.2026 (Embrik: «bare ha norge og danmark som marked. ha samme
     pris … frakten er 79 uansett»):** Markeder: «Norway» og «Danmark» (tidligere «European Union»,
     nå bare DK, lokal valuta DKK, samme priser omregnet). EU-markedet med 14 land er satt til utkast
     (DRAFT), kan slås på igjen. Generell profil: Garnkilden, Strikkefryd og Studio Ull → bare Norge,
     Standard 79 kr; «Utland» (27 land, 500 kr) er slettet. KreStoffer (Odense) → egen gruppe, bare
     Danmark, Standard 79 kr (NOK, vises omregnet i DKK).
     Opprinnelig punkt: norske lokasjoner sender bare til Norge, KreStoffer bare til Danmark – ellers kan
     norske kunder kjøpe varer bare KreStoffer har (de eskaleres, men sendes aldri over grensen).
     **Kassasjekken er gjort landbevisst 18.11.2026:** metafeltet har land i nøkkelen
     (`"DK:gid://…": 30`, `lagerNokkel` i routing.ts), bare aktive butikker tas med (sync-store v39),
     og funksjonen teller bare lokasjoner i leveringslandet (11 tester i shopify-app). **Men den er
     ikke deployet:** ingen kasseregel er aktiv i Garnlys Shopify (`validations` er tom). Embrik må
     deploye med Shopify CLI (`shopify-app/README.md`) og slå den på under Innstillinger → Kasse →
     Kasseregler. Det var heller aldri gjort for Norge – garnparti-regelen sjekkes i dag bare av rutingen.
  3. Markets for Danmark, danske vilkår og ordrebekreftelse (Embrik/Halvor).
  4. Oppgjør i DKK med frakten til butikken (ikke bygget).
- Garnlys bestselgere hos KreStoffer: Tynn Silk Mohair 56 av 64 farger, Ballerina Chunky Mohair
  15 av 43, Bella 13 av 70, Tilia 0 av 60.
- Gebyret til Shopify Payments på danske ordrer betaler Garnly (Embrik 18.11.2026).
- **Før butikken kan aktiveres:** ruting per land og kassesjekk mot land (byggeplan §15b), dansk
  frakt, ordre i butikkens Shopify, oppgjør i DKK, dansk marked og momsregistrering.

## «Prøv ruting på nytt» og «Gi ordren til butikk» virket ikke etter utløpt frist (03.11.2026)

- **#1030** (5 × 3 Tilia): Strikkefryd fikk tilbudet 11:08, svarte ikke innen 16:08, og ordren ble
  eskalert – Strikkefryd er eneste butikk med Tilia (15–32 av hver farge). «Prøv ruting på nytt»
  sa «Ingen butikk har varene», fordi den bare så på butikker som ikke hadde hatt tilbud.
  «Gi ordren til butikk» ville feilet på den unike nøkkelen (routing_group_id, store_id) i `offers`.
- **Rettet:** `storesToReoffer` (routing.ts, 2 tester) tar med butikker der fristen gikk ut eller
  lageret kom tilbake, men ikke de som aktivt avslo. `pendingTilbud` (offers.ts) gjenbruker den gamle
  tilbudsraden (status → pending, det den var står i audit_log som `reopened`). `admin-actions` v3
  deployet og røyktestet.

## Pakker i retur fra PostNord – sendingen meldes nå inn ved etiketten (03.11.2026)

- **Feilen:** Strikkefryd skrev ut etiketten, leverte inn pakken og trykket «Slått ut og klar til
  sending» timer eller dager senere. Overføringen til PostNord skjedde på knappen, så PostNord fikk
  pakker uten informasjon og sendte dem i retur: #1019, #1020, #1021 (returnert), #1027
  (klargjøres for retur 02.11 kl. 21:50, meldt inn 23:08). Pakker som ble meldt inn før de kom til
  PostNord, kom fram (#1022–#1026). Sjekket på my.postnord.no for alle ni.
- **Rettelsen:** `etikett.ts` melder sendingen inn (`overfoerGruppe`) før etiketten gis ut. Feiler
  det, får butikken ingen etikett, men «Prøv igjen om litt». Backstoppen i `transfer_sync.ts` tar
  også etiketter som er skrevet ut uten overføring. `shipping-label` v9 deployet og røyktestet;
  `timeout-sweeper` (backstoppen) er ikke deployet på nytt – trengs bare for etiketter fra før
  rettelsen, og det finnes ingen nå.
- **Ulempe:** kanselleres ordren etter at etiketten er skrevet ut, står sendingen meldt inn uten pakke.
- **Gjenstår:** nye sendinger for #1019, #1020, #1021 (og #1027 hvis den ikke stoppes) når pakkene er
  tilbake hos Strikkefryd, med ny sporing i Shopify.

## Garnly-appen for partnerbutikker med egen Shopify (02.11.2026)

- Dansk partnerbutikk på vei inn; modellen står i byggeplanen §15b.
- **Bygget og deployet:** `shopify-install` (v1) med `_shared/shopify_oauth.ts` (7 tester) og
  `_shared/partner_shop.ts`, migrasjon 035. Røyktestet: ugyldig domene 400, ukjent butikk 404.
- **Gjenstår for å koble butikken til:** lage appen i Dev Dashboard, butikkraden i `stores`
  (`pos_system 'shopify'`, `active = false`, `pos_config.shop_domain`), klient-id og -hemmelighet
  i `store_secrets.secrets.app`, og sende installasjonslenken. Oppskrift i
  `shopify-partner-app/README.md`.
- **Ikke bygget:** lagersynk fra butikkens Shopify (adapter `shopify`), ruting per marked, ordre i
  butikkens Shopify ved godkjenning, Shipmondo, oppgjør i DKK.

## Testordrer slettet i Shopify, og Strikkefryd trykker ikke «Slått ut» (28.10.2026)

- **#1001–#1018 er slettet i Shopify** (`orderDelete`, Embrik 28.10). Alle var testordrer fra
  Claude Connector-appen, merket TEST, refundert og arkivert. Radene i `routing_orders`/
  `routing_groups` står som historikk; ingen backstop slår dem opp i Shopify (testordrer og
  kansellerte hoppes over i `transfer_sync`, `refund_sync` leser bare ordrer som finnes).
- **Strikkefryd skriver ut etiketten, men trykker aldri «Slått ut og klar til sending».**
  #1019, #1020, #1021, #1023 og #1024 har sending og etikett, men ikke kassauttrekk,
  fulfillment i Shopify eller overføring til PostNord. Det finnes ingen kall til `ship-order`
  og ingen `ship_failed` – knappen står på kortet, den er bare ikke trykket. Garnkilden gjorde
  begge deler for #1022. Kunden har ikke fått sporing, og sendingen er «Usendt» hos PostNord
  til knappen trykkes. Strikkefryd må trykke knappen på hvert kort.

## Matching på garnnavn + fargekode, og farge fra Mystore (09.10.2026)

**Problemet.** Halvors kontroll av garnbasen fant 104 produkter med varianter uten EAN. Synken
kobler kassa og Shopify på EAN først, og Strikkefryd har hele garnlinjer uten EAN i Mystore
(Saga, Puno, Tilia, Pernilla, Alpakka Lin …). Mystore-linjene het bare «Saga» – fargen ble
aldri lest – så 57 Saga-farger var 57 like rader, og alt sto som utsolgt hos oss.
Strikkefryd orker ikke legge inn EAN. Det trengs heller ikke.

**Løsningen (deployet 09.10: sync-store v37):**
- `_shared/adapters/mystore.ts` leser fargen per variant. Verifisert mot ekte data:
  variantlisten har `meta.product_variants[].products_stock_attributes = "7-3648"`
  (fargesett 7 «Farger Filcolana», fargeverdi 3648 «111 Pumpkin»). Linja heter nå
  «Saga 111 Pumpkin» og har garn, farge og merke hver for seg. Fargeverdiene (~3 800)
  mellomlagres i `pos_catalog` (source `mystore-farger:<shop>`): første kjøring blar hele
  lista (~76 kall, ~45 s ekstra), deretter hentes bare nye. HTML-entiteter i navnene
  («Korallr&oslash;d») dekodes (`dekodHtml`).
- `_shared/matching.ts` har et femte steg, garnnavn + fargekode, etter EAN, alias, SKU og navn.
  Kobler bare ved nøyaktig ett treff, aldri mot en variant med en annen EAN, og bare til merket
  kassa oppgir når det er kjent («Farger Solberg Spinderi», Duells leverandør). Tåler
  «(Utgått) 30%», «50g», «Léttlopi»/«Lettlopi», «Finull PT2» = Finull, «Lamullgarn» = Lamull,
  «Cashmere Classic» = Cardiff Cashmere Classic. 11 nye tester.
- Duell-adapteren gir leverandøren som merke.

**Tørrkjøring mot ekte data** (Strikkefryds 5 038 varianter fra Mystore, Garnkildens umatchede
garnrader, alle 7 836 varianter i Shopify; bare farger med lager som ikke er koblet i dag):

| | Strikkefryd | Garnkilden |
|---|---|---|
| Kobles nå (aktive produkter) | 148 farger, 1 874 nøster | 2 farger, 34 nøster |
| Kobles når utkastet aktiveres | 540 farger, 8 294 nøster | 957 farger, 12 343 nøster |
| Fargen finnes ikke i Shopify | 213 farger, 2 420 nøster | 164 farger, 1 428 nøster |
| Garnet finnes ikke i Shopify | 392 farger, 908 nøster | 218 farger, 1 997 nøster |
| Varianten i Shopify har ingen fargekode | 3 | 13 |
| Ulik EAN i kassa og Shopify | 3 | 7 |

De fleste nye koblingene hos Strikkefryd kommer fordi navnet nå har fargen og er likt Shopify
(«Saga 111 Pumpkin» = «Saga – 111 Pumpkin»); garn + kode tar resten. Av «fargen finnes ikke»
er 171 farger (2 670 nøster) i vanlig salg på garn som er aktive hos oss – mest Sandnes Atlas,
Sunday, Double Sunday og Peer Gynt. Dem må Halvor legge inn. Resten er utgåtte farger på salg.

**Funnet underveis:** de 94 aliasene i `product_aliases` (mest Cardiff) peker fortsatt på
produktene i den gamle Shopify-butikken og har ikke virket siden flyttingen 27.09. Cardiff er
utkast, så ingenting tapes i dag; garn + kode kobler Cardiff uten dem når den aktiveres.

**Første kjøring (Strikkefryd 09.10 01:29):** 2 434 koblede varianter mot 1 799 før, alle
3 767 fargeverdier mellomlagret, ingen feil. Nye varer aktiveres på butikkens location i bolker
på 25 innenfor 240 s per kjøring (2 Shopify-kall per vare); det som ikke rekkes, tas av neste.

**Sortimentet, etter Embriks ja 09.10:**
- De 35 utkastene som butikkene har lager av, er aktive og publisert i alle fem kanalene
  (Ístex 4, Rauma 9, Rowan 7, Permin Bella og Bella Color, Solberg 5, Cardiff 2, Viking 6).
- 9 aktive produkter uten lager i noen butikk er satt til utkast: Kidsilk Erle, Alpakka Forte,
  Alpakka Wool, Tjukk Mohair, Atlas PetiteKnit, KlompeLOMPE Merinoull, KlompeLOMPE Tynn
  Merinoull, Labbegarn, Tresko.
- Rauma Finull: de 37 fargene i «Finull (2)» (blåtoner og melert) er lagt inn som varianter på
  Finull, med samme strekkode, SKU = strekkode, 65 kr, 50 g og bildet. Finull har nå 137
  farger. Den ble delt i to bare fordi Shopify hadde maks 100 varianter per produkt; grensen er
  2 048 siden 15.10.2025, og temaet viser opptil 250. «Finull (2)» er arkivert
  (Embriks ja 09.10). sync-products hopper over arkiverte varianter, og radene har ikke EAN.
- Etter åpningen og to synkrunder (09.10 01:42 og 01:48): Garnkilden kobler 1 912 varianter
  (1 345 før), Strikkefryd 2 467 (1 799 før i går). Alle nye varer med lager er aktivert på
  butikkenes locations, ingen står igjen. De 37 nye Finull-fargene har lager hos begge
  (Garnkilden 37 farger / 501 nøster, Strikkefryd 33 / 617), verifisert i Shopify.
- Utsolgte farger skjules ikke. Hele fargekartet vises, og lageret oppdateres selv når en
  butikk får inn varen.

**sync-products tåler samme EAN på to varianter** (`_shared/ean.ts`, deployet v19).
`products.ean` er unik, og etter Finull-flyttingen hadde utkastet og Finull samme strekkode.
Aktiv variant får EAN-en, den andre lagres uten, og raden som hadde den fra før mister den
før upserten. Uten dette hadde hele sync-products stoppet på den unike nøkkelen. Svaret viser
`ean_flyttet` og `ean_duplikater`.

**Gjenstår:** slett `test-etikett` (brukt som midlertidig, låst lesefunksjon mot Mystore
09.10, utløper 09.10 22:22 UTC uansett): `supabase functions delete test-etikett`.
Halvors liste: 171 manglende farger, 10 EAN-avvik, fargekoder på Isager Silk Mohair/Soft og
Bellissima, priser (Tynn Merinoull Lemon 47 kr, Plum 52,50 kr), 18 Permin-produkter til 0 kr.

## Dobbelte farger og feil fargekoder (22.10.2026)

Halvor fant Mitu «Natur - SFN10» to ganger. Skanning av alle aktive garn (samme fargekode, eller
samme navn med ulik kode), kontrollert mot hva Garnkilden (Duell) og Strikkefryd (Mystore)
kaller hver EAN i kassa:

- **Slettet (Embriks ja):** Mitu «Natur - SFN10» og Alpakka Lin «Flamingorosa- 1366» – lagt inn
  på nytt som «Navn - kode» uten EAN og uten lager, ved siden av fargen med EAN. Ingen ordrer.
- **Fargekode rettet (18):** en utgått farge sto med koden til fargen som erstattet den, så to
  ulike farger hadde samme kode. Riktig kode er den kassene bruker: 9004 Lemon (ikke 2009/9602),
  5023 Lilac (ikke 4813), 4018 Scarlet Red, 3009 Orange Tiger, 3073 Sjokolade, 3522 Pudder,
  227 Gammelrosa, 192 Bris, Mitu 3083 Burgunder, Tumi 0232 Burgunder, og Tynn Merinoull
  «2650 Lys eikenott» → «2650 Beigemelert» (Lys eikenøtt er 2550). Strekkodene er uendret.
- **Står (bevisst):** samme farge i to pakninger med hver sin EAN og lager – Merinoull 3081 og
  4032, Tynn Merinoull 2650 (vanlig og KlompeLOMPE).
- **Funnet underveis, rettet (sync-products v20, 24.10):** sync-products deaktiverte aldri
  varianter som er slettet i Shopify. Steget sendte alle ~7 800 variant-id-ene i én URL, kallet
  feilet, og feilen ble ikke sjekket. Nå regnes forskjellen ut i `_shared/variants.ts` (med
  test) og radene deaktiveres etter id i bolker, med sperre hvis Shopify svarer med langt færre
  varianter enn vanlig. Første kjøring: `deaktivert: 2` – de to slettede dobbelte fargene.
- **Til Halvor:** Puno «343 Marineblå Melange» (Strikkefryd sier 21347), og Alpaca Silk
  «1358 Lys lilla», «2329 Marine» og Pelini «50 Beige» – uten EAN og lager, finnes ikke i noen
  kasse, og har en navnebror med EAN. Trolig dobbelte.

## Supabase-rådgiveren og skriving gjennom view (21.10.2026)

Rådgiveren flagger 8 «Security Definer View» som CRITICAL. De er bevisste (se 030): de
filtrerer selv på butikk/admin. Men gjennomgangen fant et ekte hull rådgiveren ikke ser:
`authenticated` hadde ALLE rettigheter på viewene, og `v_panel_stats` og `v_admin_sync` er
enkle view over `stores`, altså automatisk oppdaterbare – og som eier går de forbi RLS. En
innlogget butikkbruker kunne slette sin egen butikkrad (CASCADE til lager, synk, aliaser,
brukere, hemmeligheter) eller endre id-en på den via REST-API-et.

034 (kjørt 21.10): `authenticated` har bare SELECT, og bare på de sju viewene panelet leser.
`v_panel_stats` (ubrukt siden 08.10), `v_admin_settlement`, `v_store_settlement` og
`v_pos_catalog_status` har ingen tilgang for innloggede. Rådgiveren viser nå 7 view.

Resten av rådgiverlista, vurdert:
- 8 SECURITY DEFINER-funksjoner kan kalles av innloggede: alle sjekker selv
  (`current_store_ids`/`is_garnly_admin` må kunne kalles, viewene bruker dem). Bevisst.
- 15 tabeller med RLS uten policy: bevisst, bare service role leser dem. De to
  `_flytting_backup_*_2026_09_27` kan slettes når Embrik vil (krever DROP).
- `pg_net` i public: Supabase-standard, lar vi stå.
- Lekkede passord-beskyttelse er av: slås på i dashboardet (Authentication → passord).

## Prisgjennomgang (09.10.2026)

Alle 93 aktive garn er sammenlignet med andre norske nettbutikker, produsentenes veiledende
priser og Strikkefryds egne priser (Mystore, uten mva × 1,25). 63 lå riktig. Etter Embriks ja
er 21 garn rettet (productVariantsBulkUpdate, verifisert etterpå):

- Feil: Solberg Alva 49 → 129, Viking Snorre 79 → 138, Viking Alpaca Bris 79 → 105,
  Viking Wool 79 → 69, Tynn Merinoull 9004 Lemon 47 → 85, Plum 2 farger 52,50 → 105.
- Gammel pris på noen farger: Poppy 129, Smart 75, Perfect 59, Duo 79, Børstet Alpakka 129,
  Fritidsgarn 59, Paia 89, Metallic 109, Alpakka Ull 89 (tweed 99), tweedfargene i Peer Gynt
  og Tynn Peer Gynt 69.
- Én pris per garn, lik Strikkefryd: Pus 119, Faerytale 129, Arwetta 75, Merci 94.

Ikke endret: SUNDAY PetiteKnit 85 (flere tar 79), Cardiff Classic 215 på 18 farger (andre tar
210), Permin Bella 139 og Alpakka Tweed 99 (markedet litt lavere, men likt Strikkefryd).
Ingen ordrer hadde de gale prisene. Prinsippet videre: Garnly tar samme pris som butikkenes
hyllepris / veiledende pris, én pris per garn, med tillegg bare der produsenten har det (tweed).

Funnet underveis, til Halvor: fargenavn med teknisk prefiks («pistachio-mist Pistachio Mist»,
Filcolana), samme fargekode to ganger i 16 garn (lageret deles på to varianter), og farger
uten navn (Isager Silk Mohair, Faerytale, Trend Merino m.fl.).

## Svarfrist 5 timer i stedet for 3 (08.10.2026)

Embrik vil gi butikkene mer tid. Migrasjon 033 setter `offer_ttl_hours = 5` for begge
butikkene og som standard for nye. Fristen løper fortsatt bare i åpningstid (man–fre 10–17,
lør 10–15, søndag stengt), regnet av `deadlineWithinBusinessHours`. Ingen tilbud var ute da
endringen ble gjort.

| Ordren kommer | Frist med 3 t | Frist med 5 t |
|---|---|---|
| Tirsdag 10:00 | tirsdag 13:00 | tirsdag 15:00 |
| Tirsdag 14:00 | tirsdag 17:00 | onsdag 12:00 |
| Tirsdag 22:00 | onsdag 13:00 | onsdag 15:00 |
| Fredag 14:00 | fredag 17:00 | lørdag 12:00 |
| Lørdag 12:00 | lørdag 15:00 | mandag 12:00 |

Konsekvens: på hverdager går alt som kommer etter kl. 12 over til neste dag. Svarer ikke
butikken, får neste butikk ordren først da, og kunden venter lenger. Svarer butikken med
en gang, endrer fristen ingenting.

## Panelet: bort med tallene i toppen, fanen «Oppgjør» og «Godta alle» (08.10.2026)

Embrik ba om å fjerne tre ting, for både butikkene og Garnly-admin:

- **«0 nye / 0 å pakke / 0 i dag»** i toppen. Fanene og kolonnene viser det samme, og tre
  nuller var bare støy. Toppen har nå butikknavnet til venstre og varsel/innstillinger/Logg ut
  til høyre. Panelet leser ikke lenger `v_panel_stats` (viewet står, ubrukt). Nøkkeltallene
  i Garnly-fanen (`v_admin_stats`) er ikke rørt.
- **Fanen «Oppgjør»**, med månedsoversikten, linjene, CSV-nedlastingen og «Marker som
  utbetalt». Butikkene ser bare «Aktive ordrer» og «Tidligere ordrer»; Garnly ser bare «Garnly».
- **«Godta alle»** over «Nye ordrer» (vistes ved to eller flere tilbud). Hver ordre godtas
  eller avslås nå på sitt eget kort. Automatisk godkjenning (`stores.auto_accept`) er ikke rørt.

**Står igjen i databasen, uendret:** `settlement_ledger`, `settlement_adjustments`
(refusjonstrekk, webhooken og nattlig backstop går som før), `settlement_payouts` og
funksjonene `settlement_lines` / `settlement_summary` / `settlement_months` /
`mark_settlement_paid`. «Refundert» på ordren i Tidligere ordrer er beholdt. Uten fanen leses
oppgjøret med SQL rett fra `settlement_ledger` (funksjonene gir null rader uten innlogget
admin), og en utbetaling føres i `settlement_payouts`. Fanen kan hentes fram igjen fra
commit 3372359 (`panel/`).

Testet i Chromium mot panelet med stubbet Supabase: butikk og admin, brukerbytte, etikett i
tre varianter, avslag, admin-handlinger – ingen JS-feil, og toppen ligger riktig på 1280 og
390 px bredde.

## Etikett i «Til pakking», og kansellering rydder i Cargonizer (04.10.2026)

Butikken kan skrive ut fraktetiketten mens de pakker, ikke bare etter at ordren er sendt.

1. **Ikonet på kortet i «Til pakking»** (40×40, «Skriv ut fraktetikett») kaller `shipping-label`.
   Finnes ingen sending i Cargonizer, lages den der og da med samme oppsett som sendeknappen
   (butikkens avsender og avtale, pakkeboks eller hentested etter vekt, SMS) – men **alltid
   `transfer=false`**. Sendings-id og sporing lagres på gruppen. Med DirectPrint-skriver går
   etiketten dit, ellers åpnes PDF-en. Kortet viser «Etikett skrevet ut HH:MM» etterpå.
2. **«Slått ut og klar til sending»** gjenbruker sendingen, fulfiller i Shopify og *overfører*
   den så til PostNord (`transfer_sync.ts`). Testordrer overføres ikke. Var etiketten skrevet ut,
   skrives den ikke ut igjen, og toasten sier bare «Sendt. Du finner den under Tidligere ordrer.»
3. **Én sending per ordre.** Opprettelsen er låst per gruppe (`consignment_lock_at`). Trykker
   butikken på etiketten og sendeknappen samtidig, venter det ene kallet på det andre og bruker
   samme sending – det stopper ikke med «Kontakt Garnly».
4. **Kansellert i Shopify før overføring:** `order-cancelled` sletter den uoverførte sendingen
   (`DELETE /consignments/<id>.xml`, udokumentert, men virker). Går det ikke, står ordren under
   «Trenger handling» som «Kansellert – sendingen hos X må slettes i Cargonizer», og Garnly får
   én e-post. Cron `void-consignments` (hver halvtime) prøver igjen og lukker saken når sendingen
   er borte, også om den er slettet for hånd. Etikett og sendeknapp nekter på kansellerte ordrer.

Migrasjon 032: `label_printed_at`, `label_printed_via`, `consignment_lock_at`,
`consignment_voided_at`, `consignment_void_error` på `routing_groups`; `v_panel_assigned` med
etikettstatus; fjerde årsak i `v_admin_action_needed`; cron `void-consignments`.

### Funnet underveis: ordrenummer gjentar seg

#1008, #1009 og #1010 finnes to ganger i `routing_orders` – fra den gamle Shopify-butikken
(10.09) og den nye (04.10). Oppslaget i Cargonizer går på ordrenummer, og søkte 60 dager bakover.
Det kunne gitt butikken en annen ordres etikett, latt `transfer_sync` melde inn feil pakke, og
latt slettingen ta feil sending. Nå:

- søket starter dagen før gruppen ble laget, aldri lenger bakover (`sokFra`, testet)
- slettingen tar bare sendingen som er lagret på gruppen og de `audit_log` sier Garnly laget –
  aldri et søketreff

### Verifisert mot ekte data (04.10.2026)

Uten butikkinnlogging: aksept via `offer-respond` med nytt engangstoken, kassauttrekk via den
ekte `mark_pos_deducted` som butikkbrukeren («test via Claude» i loggen), og etikett/sending via
en midlertidig funksjon som kalte `lagEtikett` og `sendOrdre` direkte. Antall sendinger er talt
i Cargonizer hos begge avsendere.

| Ordre | Butikk | Hva | Resultat |
|---|---|---|---|
| #1009 | Strikkefryd | etikett ×2 samtidig | én sending (76350439), det andre kallet stoppet på låsen (før venting ble lagt inn) |
| #1009 | Strikkefryd | etikett igjen | samme sending, `ny: false` |
| #1009 | Strikkefryd | «Slått ut» | gjenbrukt, fulfillet, `etikett: allerede`, overføring hoppet over (testordre) |
| #1008 | Strikkefryd | etikett fra Tidligere ordrer | eksisterende 76350373, ingen ny |
| #1010 | Garnkilden | etikett → kansellert → slett | 76350445 slettet i Cargonizer, borte fra søket |
| #1010 | Garnkilden | etikett og «Slått ut» samtidig | én ny sending (76350489); etikett-kallet ventet og brukte den |
| alle | begge | sendinger i Cargonizer | nøyaktig én per ordre, ingen hos feil avsender |

«Trenger handling» med `sending_ma_slettes` er sjekket i en tilbakerullet transaksjon: admin ser
raden med beskjeden, butikkbrukeren ser ingenting. Paneltestene (Playwright) dekker etikettstatus
på kortet, ikonet i «Til pakking», toasten i alle tre tilfeller og den nye admin-raden.

#1010 ligger hos **Garnkilden**, ikke Strikkefryd: Strikkefryd avslo den 18:19, før testen.

### Rydd – trenger Embrik

- `test-etikett` er satt til å svare 410 og krever JWT, men står som funksjon. Slett den:
  `supabase functions delete test-etikett` (MCP-en kan ikke slette funksjoner).
- Testsendingene 76350373 (#1008), 76350439 (#1009) og 76350489 (#1010) er åpne i Cargonizer,
  ikke overført. Slett dem der når du vil.
- `fulfillment-webhook` og `timeout-sweeper` kjører fortsatt forrige `transfer_sync` (60 dager
  bakover, ingen kanselleringssjekk) til de deployes neste gang. Begge rører bare fulfillede
  grupper, så risikoen er liten, men de bør deployes.

## Oppgjør og salg per butikk (01.10.2026)

Regelen er som før: butikken får varebeløpet minus `commission_pct`. Frakt er Garnlys og aldri
med i butikkens oppgjør. Testordrer telles aldri.

### 1. Refusjoner trekkes automatisk

Shopify-webhooken `refunds/create` går til den nye funksjonen `order-refunded`. Den spør
Shopify om refusjonen (payloaden er bare et varsel), finner butikken via
`routing_groups.assigned_store_id`, og lager en rad i `settlement_adjustments`:

- `gross_inc_vat` = minus refundert varebeløp (inkl. mva), `amount_inc_vat` = minus
  varebeløp × (100 − provisjon) / 100, `reason` «Refusjon #ordrenr», `group_id`, og
  `occurred_at` = da refusjonen skjedde.
- **Refundert frakt trekkes ikke.** Refunderes 85 kr i varer og 79 kr frakt, trekkes butikken
  76,50 kr.
- **Kommer refusjonen etter at måneden er betalt ut**, havner trekket i neste ubetalte måned
  (`settlement_month`, satt av en trigger).
- Refunderes varer før noen butikk fikk ordren, er det ingen å trekke. Refusjoner som ikke
  lar seg knytte til én butikk, trekkes ikke automatisk; Garnly får beskjed (`notifyOps` og
  `refund_not_deducted` i revisjonsloggen). Det gjelder: refusjon av et beløp uten varelinjer
  (godvilje), mer tilbake enn varer og frakt, eller samme variant i to grupper.
- Ble refusjonsbeløpet satt ned i Shopify, trekkes butikken bare for det kunden faktisk fikk
  tilbake for varene.

Varelinjene våre lagrer fulfillment order-linjens id, ikke ordrelinjens, så refusjonen kobles
til gruppa på variant. Fordelingen er ren logikk i `_shared/settlement.ts` (11 tester).
Provisjon og øreavrunding regnes i databasen, med samme regnestykke som salget. Da går en
hel refusjon nøyaktig i null mot salget.

**Backstop:** cron `refund-backstop` kl. 04:50 UTC går gjennom ordrer med refusjoner de siste
tre dagene. Trygt å kjøre om igjen: `(shopify_refund_id, group_id)` er unik.

**Webhooken er registrert** (`WebhookSubscription/2080370425916`), av funksjonen selv med appens
token (`{"mode":"ensure_webhook"}`), så den signeres med hemmeligheten `verifyShopifyHmac`
sjekker. Uten signatur, med falsk signatur og med feil cron-hemmelighet: 401.

### 2. Fanen «Oppgjør»

Én fane for Garnly og butikk. Garnly ser den ved siden av «Garnly», butikkene ved siden av
«Tidligere ordrer».

- **Butikk** (bare Garnly; alle eller én) og **periode**: denne måneden, forrige måned eller
  egendefinert fra–til.
- **Sammendrag per butikk:** ordrer, varesalg, Garnly (10 %), refusjoner/justeringer, til
  utbetaling. Varesalg − Garnly + refusjoner = til utbetaling.
- **Trykk på en butikk:** hver ordre med dato, ordrenr, varebeløp, provisjon og til butikk;
  refusjoner som egne røde minuslinjer. Et trekk som ble flyttet fordi måneden var betalt,
  sier «trukket i oktober».
- **Last ned CSV** for valgt butikk og periode: én linje per ordre og refusjon, semikolon og
  desimalkomma og BOM, så norsk Excel åpner den riktig.
- **Måned for måned** med «Marker som utbetalt» per butikk per måned, med dato. Bare for
  måneder som er over (en løpende måned kan få flere ordrer), bare for Garnly, og datoen kan
  ikke være fram i tid. Beløpet fryses i det den markeres; endrer måneden seg etterpå, står
  det «Markert med X kr». «Angre» annullerer markeringen, men raden blir stående
  (`annullert_at`), så det går an å se hva som skjedde.
- **Butikken** ser samme tall, bare sine egne, uten butikkvelger og uten knapper.

Den gamle seksjonen «Oppgjør per butikk» under Garnly-fanen er fjernet.

### 3. «Refundert» i Tidligere ordrer

Kortet får merket «Refundert», og detaljvinduet sier hvor mye varer som ble refundert og når.

### Hvordan tallene regnes

`settlement_ledger` er den ene regneboka: én linje per ordre (gruppe) og per justering, med
provisjonen regnet og avrundet per linje. Summen av linjene i CSV-en er derfor nøyaktig det
som står i sammendraget. Funksjonene `settlement_lines`, `settlement_summary` og
`settlement_months` leser den, og bestemmer selv hvem som ser hva: Garnly alle butikker, en
butikk bare seg selv, uansett hvilken `p_store` panelet sender. Utbetalinger skrives bare
gjennom `mark_settlement_paid` / `unmark_settlement_paid`, som sjekker `garnly_admins`
eksplisitt.

To endringer i regnestykket fra før:

- **Måneder i norsk tid.** Før gikk månedsgrensen ved midnatt UTC, så en ordre kl. 00:30 natt
  til 1. i måneden havnet i forrige måned.
- **Provisjonen fryses på ordren** (`routing_groups.commission_pct`, satt av en trigger når
  butikken får den). En ny avtale med en butikk skriver ikke lenger om måneder som er betalt.
  Eksisterende ordrer er fylt med dagens sats (10 % for begge).

`v_admin_settlement` og `v_store_settlement` er erstattet, og regnet hver sin vei: den ene
bare `assigned`, den andre også `fulfilled`, begge i UTC.

### Verifisert mot ekte data

Med en ekte refusjon: #1004 (Strikkefryd, testordre) ble refundert i Shopify i dag, 85 kr i
varer + 79 kr frakt. `is_test` satt midlertidig til `false`, så kjørt gjennom den deployede
funksjonen:

- Backstoppen fant alle fem refunderte ordrene. Fire ble hoppet over som testordrer; #1004 ga
  én rad: Strikkefryd, varebeløp −85,00, provisjon 10 %, **trekk −76,50**, oktober. Frakten
  (79 kr) ikke trukket.
- Samme refusjon kjørt på nytt: «fantes fra før», ingen dobbel rad.
- Som Garnly: september viser Strikkefryd 1 ordre, 85,00 / 8,50 / 76,50; oktober −76,50.
- Som Strikkefryd: bare egne tall, ingen knapper, og «Refundert 85,00 kr» på #1004.
- Som Garnkilden: tom liste – også når Strikkefryds id sendes inn direkte.
- **I ekte Chromium, innlogget som de tre ekte brukerne mot den ekte databasen:** 23 av 23
  riktige – sammendrag, minuslinjer, CSV-innhold, dialogen for utbetalt, «Refundert» i
  historikken, og at butikkene ikke ser hverandre. Markeringen ble fanget i nettleseren, så
  testen ikke skrev noe.
- **Utbetaling, i en transaksjon som ble rullet tilbake:** butikk avvist, løpende måned
  avvist, september markert med 76,50 (frosset), dobbel markering avvist, en refusjon datert
  september havnet i oktober, angre annullerte, ny markering tok raden i bruk igjen.
- Øreavrunding: 99,95 kr gir provisjon 10,00 (ikke 9,99) og 89,95 til butikken, likt for salg
  og refusjon.

#1004 er satt tilbake til testordre. Regneboka er tom igjen (0 linjer).

### Rydd – trenger Embrik

Supabase-koblingen stopper SQL med DROP eller DELETE til noen bekrefter i appen, og ga opp
etter 60 sekunder. Tre ting ble derfor stående. Ingen av dem påvirker tallene:

- **Test-trekket på #1004** står i `settlement_adjustments`. Det telles ikke, fordi #1004 er
  testordre, men Strikkefryd ser «Refundert» på den i Tidligere ordrer – noe som er sant.
  `delete from settlement_adjustments where shopify_refund_id = 'gid://shopify/Refund/1111326326844';`
- **`v_admin_settlement` og `v_store_settlement`** er stengt for panelet og merket UTGÅTT.
  `drop view v_admin_settlement; drop view v_store_settlement;`
- 031 ble lagt inn bit for bit med vanlig SQL i stedet for som én migrasjon. Filen i repoet er
  fasit; den står ikke i `supabase_migrations`.

### Deploy

`order-refunded` er deployet via Supabase-koblingen (CLI-tokenet var slettet), med samme filer
som i repoet. Panelet går ut med Vercel ved push.

## Innlogginger til panelet (01.10.2026)

Tre brukere, alle med nytt passord (gitt til Embrik direkte, ikke lagret her):

| Bruker | Rolle |
|---|---|
| `embrik.skrindo@gmail.com` | Garnly-admin |
| `butikk@garnkilden.no` | Garnkilden (var `garnkilden@garnly.no`) |
| `post@strikkefryden.no` | Strikkefryd (var `strikkefryd@garnly.no`) |

Byttet i `auth.users` og `auth.identities` (samme bruker-id, så `store_users`, `garnly_admins`
og historikken henger med). Verifisert med ekte innlogging mot Supabase Auth: de nye går
inn, de gamle adressene og det gamle admin-passordet avvises. Eldre notater under nevner de
gamle adressene – det er historikk. `stores.contact_email` peker fortsatt på Embrik for begge
butikkene (e-post per tilbud er av).

## Admin-toppen, og ingenting arves ved brukerbytte (01.10.2026)

**Admin:** toppen viser nå **«Garnly admin»**, og tallene er på tvers av alle butikker, fra
`v_admin_stats` (testordrer holdes utenfor, som for butikkene): **på tilbud** (ute hos en
butikk nå), **å pakke**, **i dag** (tildelt i dag). Før sto det «Garnly Strikkefryd» med
Strikkefryds tall. Det kom ikke fra databasen – admin er ikke koblet til noen butikk – men
fra forrige innlogging i samme fane: toppen ble bare satt for butikkbrukere, så en ren admin
arvet det som sto der. En bruker som er både admin og butikk ser fortsatt butikkens topp.

**Brukerbytte i samme nettleser.** Panelet holder butikknavn, tall, kort, faner og
butikkvelger i over ti variabler og i DOM-en, og utlogging nullstilte bare noen av dem.
Gjenskapt i Chromium med den gamle koden:
- admin etter Strikkefryd: «Garnly Strikkefryd», Strikkefryds tall, og Strikkefryds ordrekort
  – med kundenavn og adresse – liggende skjult i DOM-en
- Garnkilden etter admin: **ingen faner synlige** – butikken så en tom side
- økt som løp ut, og en annen logget inn: den forriges data lå igjen under

Nå laster «Logg ut» siden på nytt, og det samme skjer hvis økten løp ut og en *annen* bruker
logger inn. Samme bruker inn igjen etter utløpt økt fortsetter uten omlasting. Å nullstille
hver variabel for hånd ville glemt én; en omlasting glemmer ingenting. «garnly.store» (sist
valgte butikk) og lydvalget i localStorage står igjen – butikkvalget brukes bare hvis den nye
brukeren har tilgang til den butikken, og lyden er en innstilling for nettbrettet.

Testet i Chromium med en Supabase-stubb som, som den ekte, holder økten i localStorage:
Strikkefryd → logg ut → admin → logg ut → Garnkilden → økten løper ut → Garnkilden igjen
(ingen omlasting) → økten løper ut → Strikkefryd (omlasting). 12 av 12 riktige; den gamle
koden feilet 7 av dem.

## Avslag uten bekreftelse (01.10.2026)

«Avslå» i panelet spurte «Avslå denne ordren? Den går videre til neste butikk.» før den gjorde
noe – to trykk per avslag. Bekreftelsen er fjernet: ett trykk avslår. Et avslag straffes ikke,
og ordren går bare videre til neste butikk. «Godta» er uendret. Bekreftelsen på automatisk
godkjenning står igjen – den kan ikke angres ordre for ordre.

Testet i Chromium: ett trykk på «Avslå» gir null dialoger og nøyaktig ett kall til
`offer-respond` med `decline`. Samme test mot den gamle koden fikk dialogen, og null kall.

## Sikkerhetslinteren: to lekkende view tettet (01.10.2026)

Supabase-linteren flagget 11 view som «Security Definer View» (ERROR). Gjennomgått ett for ett,
og testet som anon, som hver butikk, som admin og som service role.

**To var ekte lekker.** `v_store_overview` og `v_offer_stats_30d` (fra 001, laget før panelet)
kjørte som eier uten noe filter, og var lesbare for `anon`. Anon-nøkkelen står åpent i
`panel/config.js`, så hvem som helst kunne hente butikkliste, kassesystem, synkstatus, antall
varer på lager, umatchede varer og godtatt/avslått/utløpt per butikk rett fra REST-API-et –
bekreftet med `set role anon`, som ga begge butikkene. Ingen kundedata. En innlogget butikk
kunne også se den andres tall. Begge er nå `security_invoker` og stengt for anon og
authenticated. Dashboardet bruker service role og ser dem som før (2 rader); `v_offer_stats_30d`
brukes ingen steder i koden.

**De ni andre er bevisste**, og blir stående i linteren. `v_panel_*` og `v_admin_*` kjører som
eier og filtrerer selv på `current_store_ids()` / `is_garnly_admin()` (008, 025), fordi
butikkene ikke skal ha lesetilgang på tabellene under – bare på kolonnene viewene plukker ut.
Linteren ser at de kjører som eier, ikke filteret. Testet: hver butikk ser bare sine egne rader
(0 rader fra den andre), null admin-rader; admin ser alt (16 ordrer, 2 butikker). Anon er tatt
ut av alle viewene i tillegg – panelet leser ingenting før innlogging.

**Funksjonene, samme runde:**
- `anon` kan ikke lenger kalle `current_store_ids`, `is_garnly_admin` eller `mark_pos_deducted`.
  Ingen av dem var farlige (`mark_pos_deducted` avviste alle uten butikk), men anon har ingen
  grunn til å kalle dem. Innloggede beholder dem – panelet og RLS-policyene trenger dem.
- `call_edge_function`, `mark_store_assigned`, `mark_store_timeout`, `qualified_stores` og
  `store_coverage` kan bare kalles av service role og cron. `call_edge_function` leser
  cron-hemmeligheten fra vault, men ga «permission denied for schema vault» for både anon og
  butikkbrukere også før endringen.
- Fast `search_path` på de seks som manglet det.
- Verifisert etterpå: rutingens RPC-er virker som service role, `mark_pos_deducted` kan
  fortsatt kalles av butikkene, og cron-jobbene svarer 200 etter endringen.

**Igjen i linteren, med vilje:**
- 9 × «Security Definer View» – se over.
- 3 × «Signed-In Users Can Execute SECURITY DEFINER Function» – panelet trenger dem.
- «RLS Enabled No Policy» (INFO) på 14 tabeller – riktig: ingen klient skal lese dem, bare
  service role. To av dem er `_flytting_backup_*_2026_09_27`, som kan slettes når flyttingen er
  bekreftet ferdig.
- «pg_net i public» – å flytte utvidelsen krever å fjerne og legge den inn igjen, med cron-
  kallene i mellomtiden. Ikke verdt risikoen for en advarsel.

**For Embrik:** «Leaked Password Protection» er av. Det er en bryter i Auth-innstillingene i
Supabase som avviser passord som finnes i HaveIBeenPwned. Se
https://supabase.com/docs/guides/auth/password-security – den er bare tilgjengelig på Pro-plan
og oppover.

## Tunge pakker til hentested, ikke stopp (01.10.2026)

Pakker over **10 kg** går nå til nærmeste PostNord-**hentested** (`mypack`) i stedet for å
stoppe. Over **35 kg** – grensen for hentested – stopper sendingen med «Kontakt Garnly», og
ordren havner i admin under «Trenger handling» som før.

Vekten regnes nå ut **før** vi leter etter pakkested, og produktene som ikke tar vekten faller
ut (`produkterForVekt` i `_shared/shipping/consignment.ts`). Ellers ville vi funnet en pakkeboks
i nærheten, sett at pakken er for tung, og stoppet – selv om et hentested to gater bort tar den.

| Vekt | Går til |
|---|---|
| ≤ 10 kg | pakkeboks; finnes ingen i nærheten, hentested (som før) |
| 10–35 kg | hentested, også der det finnes pakkebokser |
| > 35 kg | stopper: «Pakken veier X kg, og PostNord tar maks 35 kg. Kontakt Garnly.» |

**Hvor 35 kg kommer fra.** `transport_agreements.xml` oppgir bare grensen for Parcel Locker.
For Service Point spurte vi Cargonizer selv via `/consignment_costs.xml`, som tar nøyaktig
samme XML som en ekte sending, men **ikke oppretter noe**. Metoden ble kalibrert mot grensen vi
kjente først:

| Produkt | Godtatt | Avvist | Avtale |
|---|---|---|---|
| `postnord_mypack_small` (pakkeboks) | 10,00 kg | 10,01 kg | 37187 og 37185 |
| `mypack` (hentested) | 35,00 kg | 35,01 kg («Kolli … mer enn 35 Kg») | 37187 og 37185 |

Grensene står i `maksVektKg`. Endrer PostNord dem, er det én linje.

**Mobilnummer: uendret.** Hentested krever ikke mobil, men en ordre uten mobil stopper
fortsatt med «Kontakt Garnly». Mobil er påkrevd i kassen, så mangler det, er noe galt med
ordren, og det skal Garnly se. Teksten sa før «PostNord pakkeboks krever det», og det stemmer
ikke lenger for tunge pakker. Nå: «Ordren mangler mobilnummer, som er påkrevd i kassen.
Kontakt Garnly.»

### Verifisert mot ekte data

Gjennom den ekte `sendOrdre` på testordren #1004, med øyeblikksbilde før og nøyaktig
gjenoppretting etter:

- **15,15 kg i Trondheim** (300 nøster), der det finnes pakkebokser: gikk rett til hentested,
  **Rema 1000 Ladetorget**, som `mypack`. Cargonizer godtok den (sending **76315793**,
  `#1004-TUNG`), `state=open`, ikke overført. Revisjonsraden har `vekt_kg` og `produkt`.
- **37,65 kg** (750 nøster): «Pakken veier 37.65 kg, og PostNord tar maks 35 kg. Kontakt
  Garnly.» Ingen sending opprettet – null treff i Cargonizer på referansen.
- **Uten mobilnummer, lett pakke:** stopper før noe kall til Cargonizer, null treff på
  referansen.

### Rydd

Testsending **76315793** (`#1004-TUNG`) i Cargonizer bør slettes sammen med 76315379. Ingen av
dem er overført.

## Hentested når det ikke finnes pakkeboks, og «sendt manuelt» (01.10.2026)

### 1. Vanlig hentested som reserve

Finnes det ingen PostNord-pakkeboks nær kunden, sendes pakken nå som **Service Point**
(`mypack`, «MyPack Collect») på samme butikk-avsender og samme avtale, i stedet for å stoppe.
Feiler bare hvis det heller ikke finnes hentested.

Pakkebokser finnes ikke overalt. Sjekket mot `/service_partners.xml` 01.10.2026: 9990
Båtsfjord, 9760 Honningsvåg, 8700 Nesna, 3864 Rauland og 5966 Eivindvik har **null**
pakkebokser, men fem hentesteder hver. 6997 har ingen av delene, og feiler fortsatt.

Reserveproduktet ligger i `stores.shipping_product_fallback` (= `mypack` for begge), som
resten av fraktoppsettet. Lest ut av `transport_agreements.xml`: Service Point krever pakkested
og vekt, men **ikke** mobilnummer, og har både SMS- og e-postvarsling. Bare Parcel Locker har
`max_weight` (10 kg); Service Point oppgir ingen der. Grensen for hentested (35 kg) er funnet
senere samme dag – se «Tunge pakker til hentested» over.

Produktet som ble brukt lagres i `service_partner.produkt` og i revisjonsloggen, så det står
hvorfor kunden fikk hentested og ikke boks. Testordrer får fortsatt `transfer=false`.

### 2. «Sendt manuelt» i stedet for evig overføringsforsøk

Er en ordre fulfillet i Shopify med et annet fraktselskap enn PostNord, eller finnes det ingen
Cargonizer-sending, har vi ingenting å overføre. Før prøvde backstoppen hvert kvarter og
varslet drift etter tre forsøk – om en pakke som var sendt helt fint. Nå:

- **Annet fraktselskap** (`carrier` fra Shopify, alt som ikke inneholder «postnord»): merkes
  `manually_shipped_at` **uten noe oppslag** i Cargonizer. En PostNord-sending med samme
  ordrenummer er i så fall ikke den som ble brukt, og å overføre den ville bestilt en henting
  av en pakke som alt er på vei med noen andre.
- **Ukjent transportør** (tom `carrier`) er «vet ikke», ikke «annen transportør»: da slår vi
  opp i Cargonizer. Finnes ingen sending → `manually_shipped_at`. En feil i selve oppslaget
  (nett, 5xx) er fortsatt et vanlig forsøk som prøves igjen.
- Ingen driftsvarsel, og backstoppen hopper over gruppen fra da av.

Panelet viser «Sendt manuelt med Bring» der det ellers ville stått «Ikke overført til
transportør ennå. Garnly prøver videre» – om en pakke som er sendt helt fint.

### Verifisert mot ekte data

Alt på testordren #1004, med øyeblikksbilde før og gjenopprettet nøyaktig etterpå:

- **Hentested, gjennom den ekte `sendOrdre`:** kunden flyttet til 9990 Båtsfjord. Ingen
  pakkeboks → sendingen gikk til **Extra Båtsfjord, Havnegata 2** som `mypack`. Cargonizer
  godtok den (sending **76315379**), og den står `state=open` – testordren ble ikke overført.
  `service_partner.produkt = mypack` og revisjonsraden sier `overfort: false`.
- **Bring:** `carrier = Bring` → `manuelt / sendt med Bring`, 0 forsøk, intet varsel.
  Kjørt med en **ugyldig Cargonizer-nøkkel med vilje**, så ingenting kunne overføres om
  sjekken skulle slippe gjennom.
- **Ingen sending:** ukjent transportør og et ordrenummer uten sending → `manuelt / ingen
  Cargonizer-sending`, ett oppslag, intet varsel, ingen feilrader.
- **I ekte Chromium:** kortet sier «Sendt manuelt med Bring». Testen ble kjørt uten den
  grenen først, og viste da nettopp «Ikke overført til transportør ennå» – og feilet.

### Rydd

Testsending **76315379** (referanse `#1004-HENTESTED`) i Cargonizer bør slettes. Den er ikke
overført.

## Reserveknappen er fjernet – en feilet sending går til Garnly (01.10.2026)

Under «Slått ut og klar til sending» lå «Sendt på annen måte – registrer bare
kassauttrekk». Den var bestilt som en vei ut når den automatiske sendingen ikke går. **Den
gjorde ikke jobben sin:** den registrerte bare uttrekket. Ordren ble stående som `assigned`,
så kortet lå igjen i pakkelista med de samme to knappene, og Shopify fikk aldri en
fulfillment – kunden fikk aldri beskjed om at pakken var sendt.

Nå har kortet bare den ene knappen. Feiler sendingen – kunden mangler mobilnummer, pakken er
for tung (i dag: over 35 kg), eller det finnes ikke pakkested i nærheten – sier feilboksen **«Kontakt
Garnly»**, og ordren havner i admin under **«Trenger handling»** med feilmeldingen. Garnly
sender den manuelt og fulfiller i Shopify; webhooken setter gruppen til `fulfilled`, og den
forsvinner fra både pakkelista og admin av seg selv.

`v_admin_action_needed` har fått en tredje årsak, `sending_feilet`, med `feilsteg` og
`feilmelding`. Tidspunktet hentes fra revisjonsloggen (`ship_failed`), siden det ikke står på
gruppen. Admin-kortet for en feilet sending har bare «Åpne i Shopify» – den skal ikke gis bort
eller rutes på nytt, den er alt butikkens. Den daglige e-posten tar dem med.

Server-veien (`kun_uttrekk` i `ship-order`, `bareUttrekk` i `ship.ts`) er fjernet sammen med
knappen.

### Verifisert

- **Mot ekte data:** #1005 ble midlertidig satt som feilet sending. Admin så den som
  `sending_feilet` hos Garnkilden med feilmeldingen, nøkkeltallet «Trenger handling» gikk til
  1, og **butikkbrukeren fikk 0 rader**. Daglig e-post: som testordre `sending_feilet: 0`, som
  ekte ordre `sending_feilet: 1, sendt: true`. Gjenopprettet etterpå.
- **I ekte Chromium:** kortet har bare `send` før sending, også når forrige forsøk feilet
  («Prøv igjen»). Admin-kortet for feilet sending viser feilmeldingen og bare Shopify-lenken.
  Testen ble kjørt med reserveknappen tilbake, og feilet da.

### Merk

Sendes en ordre manuelt **utenom Cargonizer**, vil overføringsbackstoppen (`transfer_sync`)
ikke finne noen sending å overføre, og varsle drift etter tre forsøk. Sendes den via
Cargonizer – som er det naturlige – finner den sendingen og merker den som overført.

## Etikettskriveren er Garnlys oppsett, ikke butikkens (01.10.2026)

Valget lå i butikkpanelets innstillinger. Butikkene skal ikke forholde seg til DirectPrint i
det hele tatt – de merker bare forskjellen på om etiketten kommer ut av seg selv eller må
hentes med ikonet på kortet.

- `stores.label_printer_id` → **`stores.directprint_printer_id`** (navnet DirectPrint faktisk
  har). Settes bare av Garnly; admin-visningen får en skriverliste fra Cargonizer
  `/printers`, og inntil den er bygget settes den direkte i databasen.
- `label_printer_name` er **droppet**. Den ble bare brukt til å vise valget i
  panelinnstillingene, og den siden finnes ikke lenger. En kolonne ingenting skriver til blir
  lest som sannhet av noen senere – samme grunn som produktbildet ble tatt helt ut.
- `store-settings` snakker ikke med Cargonizer lenger og svarer bare `{ ok, auto_accept }`.
- Innstillinger-vinduet har bare «Godta nye ordrer automatisk».

Toasten etter sending: **«Sendt. Etiketten skrives ut.»** når skriveren er satt, ellers
«Sendt. Du finner den under Tidligere ordrer.»

### Verifisert

- **Ekte endepunkt:** `store-settings` svarer `{"ok":true,"auto_accept":true}` – ingen
  skriverfelt i svaret.
- **Databasen:** ingen `label_printer*`-kolonner igjen; begge butikker har
  `directprint_printer_id = null`.
- **I ekte Chromium, begge tilfeller:** med skriver satt er toasten nøyaktig «Sendt. Etiketten
  skrives ut.» og ingen PDF lastes ned; uten skriver «Sendt. Du finner den under Tidligere
  ordrer.». Innstillingsdialogen har **ingen skriverfelt**, og ordet «skriver» finnes ikke i
  teksten. Lagringen sender bare `auto_accept`. Testen ble kjørt med «skriver» nevnt i
  dialogen igjen, og feilet da.
- Admin-fanen og resten av panelet er uendret og fortsatt grønt.

### Merk

Cargonizer-kontoen har **ingen DirectPrint-skrivere** ennå (`/printers` er tom), så
automatisk utskrift er bare verifisert i nettleser mot en stubb, ikke mot ekte maskinvare.

`hentPrintere`/`parsePrintere` i `shipping/cargonizer.ts` er beholdt – admin-visningen skal
bruke dem til å velge skriver for en butikk.

**Garnkilden har automatisk godkjenning PÅ** siden 01.10 kl. 10:48, satt av
`garnkilden@garnly.no` selv (står i `audit_log`). Ordrer de får tilbud om blir deres uten at
noen trykker Godta.

## Garnly-admin i butikkpanelet (01.10.2026)

Egen fane «Garnly», bare for brukere i `garnly_admins`. Rollen er en egen tabell og ikke
`store_users.role = 'admin'`: `store_users` har `store_id` som del av primærnøkkelen og not
null, så en admin måtte knyttes til en vilkårlig butikk – og ville dukket opp som butikk i
panelet og i butikkvelgeren. **Admin-brukeren har ingen rad i `store_users`**, og hvilke
faner som vises styres nå av medlemskap der, ikke av butikklista (admin ser alle butikker via
`stores_admin`-policyen, men er ikke selv en av dem).

Admin-bruker opprettet: `embrik.skrindo@gmail.com`.

### Hva fanen viser

- **Trenger handling**: eskalerte grupper, og tilbud som står ubesvart etter fristen. Hvert
  kort viser ordrenr, kunde, varelinjer, **hvem som har avslått og hvorfor**
  (`response_note`), og hvor lenge den har ventet.
- **Synkstatus** per butikk: grønn prikk når synken går, rød med feilmeldingen når den ikke
  gjør det, gul når det er over en time siden sist. Siste feil og antall feil siste uke står
  under.
- **Alle ordrer** på tvers av butikker, med status, butikk, frist og sporingsnummer. Filter
  på butikk og status. Testordrer er skjult som standard, med bryter.
- **Oppgjør per butikk** og nøkkeltall. «Trenger handling» og synkfeil lyser rødt.

### Handlinger

- **Gi til butikk** – oppretter et tilbud til butikken admin velger, **uten lagersjekk**.
  Lageret vårt er maks 15 minutter gammelt og kan være feil på nettopp den varen; når
  rutingen har gitt opp, er et menneske som ringer butikken en bedre kilde. `qualified_stores`
  omgås med vilje her, og bare her. Loggføres som `manual_assign` med `uten_lagersjekk: true`
  og hvem som gjorde det.
- **Prøv ruting på nytt** – kjører `makeNextOffer` mot dagens lager, for eksempel etter at en
  butikk har synket inn nytt.
- **Kanseller** er bare en lenke til ordren i Shopify. Refusjon skal gjøres der, av et
  menneske.

Tilbudslogikken er delt: `sendOffer` (token, frist, varsling, auto-godkjenning) brukes både av
`makeNextOffer` og av den manuelle tildelingen. Var den duplisert, ville en manuell tildeling
fort mistet enten fristen, engangslenka eller auto-godkjenningen.

### Varsling

Eskalering sender e-post i det den skjer (`escalateGroup` → `notifyOps`) – det var på plass
fra før. Nytt er `ops-digest`: daglig kl. 08 går det ut en e-post hvis noe står i «Trenger
handling». **Ingenting sendes når lista er tom** – en daglig «alt er fint» blir filtrert bort,
og da forsvinner også den som betyr noe.

Klokkeslettet sjekkes i funksjonen, ikke i cron: pg_cron går i UTC, og 08:00 i Norge er 06:00
UTC om sommeren og 07:00 om vinteren. Jobben fyrer på begge, og funksjonen slipper bare
gjennom den som faktisk er kl. 08 lokalt.

### Hvorfor synken feilet

Mystore svarte **504 Gateway Time-out** på første produktside 30.09 kl. 13:16 og 01.10 kl.
07:01. Deres server, ikke vår kode – neste kjøring et kvarter senere gikk fint begge ganger,
og `consecutive_sync_failures` sto på 0 etterpå, så ingen varsling gikk ut (grensen er tre på
rad). De eldre feilene var noe annet: 27.09 var Shopify-nøklene under butikkflyttingen, 23.09
var Duell-proxyen utilgjengelig, og 05.09 var en ekte bug som ble rettet.

Mystore-adapteren prøver nå på nytt: opptil tre forsøk ved 429 og 5xx, med 2 s og 4 s
mellomrom. 4xx prøves ikke – en 401 blir ikke bedre av å spørre igjen. Rekursjonen ved 429 var
dessuten ubundet før; nå er den begrenset.

### Verifisert mot ekte data

**RLS-grensen, med ekte innlogging som begge roller:**

| | admin | butikkbruker (Garnkilden) |
|---|---|---|
| `stores` | Strikkefryd + Garnkilden | bare Garnkilden |
| `v_admin_stats` / `_orders` / `_sync` / `_settlement` / `_action_needed` | data | **0 rader i alle** |
| `garnly_admins` | sin egen rad | 0 rader |
| `store_users` | **0 rader** (admin er ikke en butikk) | sin egen |
| `POST admin-actions` | virker | **403 «Krever Garnly-admin»** |

Uten token: 401. Ukjent handling: 400. Gruppe som ikke kan rutes: pent avslag, ikke en 500.

**Handlingene, på ekte:** #1002s gruppe ble midlertidig satt til eskalert, og «Gi til butikk»
ble kjørt mot **Garnkilden, som aldri var kandidat på den ordren**. Resultat: ny tilbudsrad
(seq 2, status `offered`, med token og frist innenfor åpningstid), gruppen tilbake til
`routing`, og revisjonsrad `manual_assign` med `av: embrik.skrindo@gmail.com` og
`uten_lagersjekk: true`. Alt gjenopprettet etterpå.

**Den daglige e-posten, i to trinn:** eskalert **testordre** ga `eskalert: 0, sendt: false`
(testordrer vekker ingen); samme ordre som ekte ga `eskalert: 1, sendt: true`. Uten `force`
på et annet klokkeslett: hoppet over med begrunnelse.

**I ekte Chromium, begge roller:** admin ser bare Garnly-fanen (butikkfanene er skjult siden
hen ikke har butikk), med nøkkeltall der «Trenger handling» og synkfeil lyser rødt, avslag med
begrunnelse, grønn og rød synkprikk, filtre som virker (3 rader med testordrer, 2 uten, 1 med
butikkfilter), og begge handlingene sender riktig kall. Butikkbrukeren ser **ikke** fanen.
Testen ble kjørt med fanen synlig for alle først, og feilet da.

### Fortsatt åpent

`RESEND_API_KEY` og `OPS_EMAIL` er tomme, så både eskaleringsvarselet og den daglige e-posten
havner bare i funksjonsloggen. Admin-fanen viser det samme uansett, men ingen får beskjed uten
å åpne panelet.

## Produktbilde ute av panelet (01.10.2026)

Bildet ble lagt inn dagen før og brukes ikke – butikken plukker på navn, farge og strekkode,
og bildet stjal plassen på kortet. Ute av panelet, ute av `line_items`, og ute av
Shopify-spørringen.

Med det forsvant også forbeholdet fra i går: spørringen brukte `variant.image` og
`product.featuredImage`, som Shopify har merket deprecated til fordel for `media`. Den
avhengigheten er borte, og `order-intake` krever igjen bare `read_products`.

`backfill-lines` brukte `image_url` som markør for «rutet før endringen». Den er byttet til
`variant_title`, som alltid settes. Uten byttet ville jobben ment at hver nye ordre trengte
etterfylling, i all evighet.

Lagrede linjer er ryddet: ingen rader har `image_url` igjen.

Kortet viser fortsatt navn og variant («Merinoull – 8581 Dyp skoggrønn»), antall stort,
strekkode i monospace, SKU, og innholdet i garnpakker. Verifisert i ekte Chromium for begge
butikktyper: ingen `<img>` igjen i noen linje, resten uendret.

## Automatisk godkjenning kan skrus på av butikken (01.10.2026)

Motoren har vært der hele tiden: `stores.auto_accept` kom i 001, og `makeNextOffer` kaller
`offer-respond` internt med tokenet i det tilbudet går ut. Det som manglet var en bryter –
feltet kunne bare settes med SQL.

Bryteren ligger nå i panelets innstillinger, sammen med etikettskriveren. Begge lagres via
**`store-settings`** (som erstatter `label-printers`; det navnet ble feil da den også skulle
lagre auto-godkjenning). Panelet har ikke skriverett på `stores`, og hver endring skrives til
`audit_log` med hvem som gjorde den – fra det øyeblikket blir ordrer butikkens uten at et
menneske har sett på dem.

### Det butikken får vite

Teksten i dialogen sier rett ut at **de ikke kan avslå etterpå**: går de tom mellom synk og
pakking, må de ta kontakt med Garnly. Å skru den på krever en bekreftelse – det skal ikke
skje med en tommel på et nettbrett.

Står den på, forklarer «Nye ordrer»-feltet hvorfor det er tomt («ordrer går rett til Til
pakking»). Uten det ser panelet ut som om det ikke virker.

### Risikoen som følger med

Sanntidssjekken mot kassa har en frist (`LIVE_CHECK_MS`). Ryker den, godtas ordren på forrige
synk, som er maks 15 minutter gammel – det skjedde på #1005 (`live_check_timeout` mot Duell).
Det er samme risiko som når et menneske trykker Godta, men uten et menneske som kan se at
hylla er tom. Begge butikkene står på `false` i dag.

### Verifisert

- **Mot ekte API, innlogget som Garnkilden:** lesing gir butikkens faktiske innstillinger,
  lagring går gjennom, og revisjonsraden står med `av: garnkilden@garnly.no`.
- **Tilgang:** 401 uten token, og **403 når Garnkilden spør om Strikkefryds butikk-id**.
- **Robusthet:** feiler skriveroppslaget mot Cargonizer, svarer endepunktet likevel `ok` med
  tom liste, så en nede-situasjon hos Logistra ikke sperrer en innstilling som ikke har med
  frakt å gjøre.
- **I ekte Chromium, begge butikktyper:** dialogen leser tilstanden fra serveren, bekreftelsen
  kommer når bryteren skrus på, lagringen sender både skriver og auto-godkjenning, og
  kø-teksten endrer seg. Testen ble kjørt uten bekreftelsen først, og feilet da.

## Panelet etter test av #1005 (30.09.2026)

Fem justeringer etter at flyten var kjørt for ekte:

**Etiketten lastes ikke ned av seg selv.** De fleste butikkene har DirectPrint, og da er
etiketten alt på vei til skriveren. For de uten skriver var en PDF som åpnet seg i en ny fane
midt i pakkingen i veien. Nå vises bare en bekreftelse, og etiketten hentes fra ikonet.

**Etikettknappen er blitt et ikon** med hjelpetekst «Skriv ut fraktetikett» – på pakkekortet,
på kortene i «Tidligere ordrer» og i detaljruten. Den store knappen tok plassen til det
butikken faktisk skal trykke på. Ikonet vises bare når det finnes en sending å hente.

**Kortet forsvinner fra pakkelista med én gang** (024 fjerner 24-timersvinduet fra 023).
Bekreftelsen sier hvor ordren ble av: «Sendt. Du finner den under Tidligere ordrer.»

**Varelinjene viser hva som skal plukkes.** Kortet sa før bare «Merinoull», og butikken måtte
gjette hvilket nøste av tretti. Nå står produkt og variant («Merinoull – 8581 Dyp
skoggrønn»), antallet stort, strekkoden i monospace så den kan skannes, SKU, og et lite
variantbilde. `line_items` lagrer feltene ved ordremottak (`_shared/lines.ts`).

**Garnpakker viser innholdet.** De har verken strekkode eller variantbilde – variantene er
størrelser (XS, S, M). Innholdet står i Shopify-metafeltet `garnly.garn_innhold`, én garnsort
per linje. Det er **ikke** en Shopify-bundle: `productVariantComponents` er tomt, så
metafeltet er eneste kilde.

### Etterfylling

`backfill-lines` henter feltene fra Shopify for ordrer som alt lå i panelet. Kjørt: 3 av 3
grupper oppdatert, ingen feil. #1005 fikk «8581 Dyp skoggrønn», strekkode 7039560690720 og
ekte bilde-URL. **Linjene matches på variant-id, ikke line_item_id** – deles en fulfillment
order, får linjene nye id-er, mens variant-id-en står.

### To forbehold

- **Garnpakkens metafelt sier ikke eksakt antall per størrelse.** Det står «7–11 nøster etter
  størrelse». Butikken ser hvilke garn og farger pakken består av, men ikke hvor mange nøster
  størrelse M skal ha. Skal det bli presist, må Shopify ha antallet per variant.
- **Bildene hentes med `variant.image` og `product.featuredImage`**, som Shopify har merket
  deprecated til fordel for `media`. `media` krever `read_files`/`read_images`, som appen ikke
  har. De gamle feltene krever bare `read_products` og virker i 2025-07. Byttes når scopene
  utvides; til da er API-versjonen pinnet.

### Verifisert i ekte Chromium, begge butikktyper

Kjørt både for en butikk **med** og **uten** etikettskriver:

- Ingen kall til `shipping-label` etter sending i noen av tilfellene (0 av 0).
- Bekreftelsen er riktig for hver type: «Etiketten skrives ut …» mot «Sendt. Du finner den
  under Tidligere ordrer.»
- Ikonet har hjelpeteksten, og finnes ikke på kort uten sending.
- Ikonet i «Tidligere ordrer» henter etiketten **uten** å åpne detaljruten.
- Linjene: navn med variant, antall i 26 px, strekkode, SKU, bilde, og garnpakkens to
  innholdslinjer. En linje uten de nye feltene (rutet før endringen) vises uten tomme felt.

Testen ble kjørt mot koden med automatisk nedlasting tilbake først, og feilet da – den fanger
altså feilen.

## «Slått ut og klar til sending» – butikken sender fra panelet (30.09.2026)

Én knapp erstatter «Fulfill with CargonizerConnect» i Shopify og den gamle «Slått ut i
kassa»-knappen. Bakgrunnen er to hull ekte ordre #1004 avdekket:

1. **Butikkene har ikke Shopify-tilgang**, så de kunne ikke fulfille selv. Å gi dem tilgang
   er ikke et alternativ – da ser de alle butikkers ordrer.
2. **CargonizerConnect overfører ikke sendingen.** Innstillingen for automatisk overføring
   finnes bare på «Home Small main shipment», ikke på pakkeboks.

Trykket går til `ship-order` → `_shared/ship.ts`, i denne rekkefølgen:

1. `mark_pos_deducted` – kalt med **butikkbrukerens egen JWT**, så tilgangssjekken er den
   samme som før. Service-role-klienten brukes bare der panelet ikke skal nå til.
2. sending i Cargonizer: `POST /consignments.xml`, butikkens avsender og transportavtale,
   produkt `postnord_mypack_small` (Parcel Locker), nærmeste pakkeboks fra
   `/service_partners.xml`, vekt fra varene, `postnord_notification_sms`, `transfer=true`
3. sendings-id, sendingsnummer, sporingsnummer og sporingslenke lagres
4. `fulfillmentCreate` i Shopify med sporing og `notifyCustomer`
5. etiketten: DirectPrint hvis butikken har valgt en skriver, ellers PDF i panelet

### Hvert steg tåler å kjøres på nytt

Før vi lager en sending: lagret sendings-id først, så oppslag på ordrenummeret, og først når
ingen av delene gir treff lager vi en ny. Før vi fulfiller: Shopify spørres om det gjenstår
noe på fulfillment orderen. Feiler et steg, står det som er gjort, feilen vises på kortet, og
knappen blir til «Prøv igjen».

**Feil funnet i egen kode under testen:** gjenbruksveien lagret ikke sendingen på nytt.
Stoppet et forsøk mellom «sending laget» og «sending lagret», ville sendingsnummer og
transportør blitt stående tomt for alltid. Nå lagres det på hver runde. Det retter også
sendinger CargonizerConnect laget i overgangen.

### Verifisert mot ekte API og ekte data

- **XML-en godtas.** Sending 76296274 opprettet med `transfer=false`, referanse
  GARNLY-XML-TEST. Etikett-PDF hentet: 20 kB, én side.
- **#1004 (har sending fra før):** tre kjøringer på rad ga samme sending 76296163, ingen ny.
  Sendingsnummer og transportør ble fylt inn av den rettede gjenbruksveien.
- **#1002 (ingen sending):** sendingen ble opprettet, nærmeste pakkeboks til 7043 valgt
  (Rema 1000 Møllenberg), og andre kjøring gjenbrukte den samme – ingen tredje sending.
- **Testordre-regelen holder:** sending 76296275 for #1002 står med `state=open` og
  `transfer-at` tom. Ingenting er sendt til PostNord.
- **Sporingsnummeret** tas fra sporingslenken, ikke fra sendingsnummeret: for #1004 er
  lenkens tall 70727320855841324, mens sendingsnummeret er 40170727320855841324. Det er
  lenkens tall PostNord søker på.
- **Vekt:** alle 2569 aktive varer har nå vekt fra Shopify (25–1400 g, snitt 52 g), hentet av
  `sync-products`. Fallback per vare brukes bare hvis Shopify mangler vekten.
- **Tilgang:** endepunktene svarer 401 uten token, 401 på ugyldig token, 400 uten `group_id`,
  og CORS slipper bare panelets origin gjennom.
- **Panelet i ekte Chromium:** kort uten sending viser «Slått ut og klar til sending» pluss
  reserveknappen; kort med feil viser rød feilboks og «Prøv igjen»; sendt kort viser
  pakkeboks, sporing, «Overført til PostNord» og etikettknappen. Innstillingsdialogen lister
  skrivere og lagrer valget. Testen ble kjørt uten feilboksen først, og feilet da.

### To ting som må ryddes

- **Testsendinger i Cargonizer:** 76296274 (GARNLY-XML-TEST) og 76296275 (#1002). Ingen av
  dem er overført til PostNord, men de bør slettes.
- **Fraktvalg i kassen er ikke koblet.** Produktet er Parcel Locker uansett hva kunden valgte.
  Så lenge det bare finnes én fraktmåte stemmer det, men velges hjemlevering senere, må
  `stores.shipping_product` kobles til kundens valg først.

### Kortet blir stående etter sending

`v_panel_assigned` viser nå sendte ordrer i 24 timer. Den nye knappen registrerer
kassauttrekket **først**, og uten dette ville kortet forsvunnet i samme sekund som butikken
trykket – med etiketten og sporingen på.

## Sendinger overføres til transportøren automatisk (30.09.2026)

CargonizerConnect lager sendingen og fulfiller ordren i Shopify, men **overfører den ikke**.
#1004 lå som «Usendt» hos avsender 25849 med `state=open` og `transfer-at` tom. Appen har
bare automatisk overføring på «Home Small main shipment», ikke på pakkeboks. Uten overføring
får transportøren aldri EDI-en, og sporingsnummeret kunden fikk i Shopify er dødt.

Garnly gjør det nå selv, i det `fulfilled_at` settes, med backstop i `timeout-sweeper`
(hvert kvarter per gruppe). Ren logikk i `shipping/cargonizer.ts` (`transferBeslutning`),
I/O i `_shared/transfer_sync.ts`. Migrasjon 022.

    POST /consignments/transfer.xml?consignment_ids[]=<id>

**`.xml`-endelsen er ikke pynt.** Uten den svarer Cargonizer 302 til forsiden, som er en
HTML-404 – et `fetch` som følger redirecter ville lest en feilet overføring som suksess. Med
`.xml` kommer 400 og `<errors><error>…</error></errors>`. Verifisert mot ekte API.

**Vi stoler ikke på svaret.** Cargonizer dokumenterer 302 som et gyldig svar, så statusen
alene sier ikke om overføringen gikk gjennom. Etter POST-en leses sendingen på nytt, og
overføringen bokføres bare hvis tilstanden faktisk har endret seg. `transfer-at` veier tyngre
enn `state`: er tidspunktet satt, er pakken meldt inn uansett hva tilstanden heter.

**Ukjente tilstander overføres ikke.** Cargonizer dokumenterer ikke vokabularet. Vi kjenner
`open` (ikke overført) og `transferred`/`closed` (overført). En tilstand vi aldri har sett
kan like gjerne bety «under overføring» som «avvist», og å melde inn samme pakke to ganger er
verre enn å la et menneske se på den. Da blir det feil + varsel i stedet.

**Testordrer overføres aldri** (`routing_orders.is_test`). En testsending som blir meldt inn
er en ekte transportbestilling.

### Verifisert mot ekte data

- Oppslag på lagret id (76296163) og søk på ordrenummer gir samme sending; beslutningen blir
  `overfor`. Ukjent id gir `null`, ikke krasj.
- Feilparsing mot ekte 400-svar: «Denne handlingen kunne ikke utføres på de markerte
  sendingene».
- **Bevisst feil-test i produksjon:** avsender-ID-en ble midlertidig fjernet fra Strikkefryd
  og #1004 gjort om til ikke-testordre. Backstoppen plukket gruppen opp på første sveip,
  bokførte forsøket (`transfer_attempts` 1, `transfer_checked_at` satt, feilmelding lagret),
  og varslet drift nøyaktig ved tredje forsøk – én gang. Fjerde forsøk ga nytt forsøk, men
  ikke nytt varsel. Alt gjenopprettet etterpå.
- **Testordre-sperren holder:** med `is_test` tilbake på #1004 har backstoppen gått flere
  sveip uten å røre gruppen (`transfer_attempts` står på 0).
- Panelvisningen testet i ekte Chromium: overført kort viser «Overført til PostNord», et kort
  som har stått usendt i to timer viser gul advarsel, og et som ble sendt for to minutter
  siden viser ingenting. Testen ble kjørt mot koden med fraktlinja fjernet først, og feilet
  da – den fanger altså feilen.

### #1004 blir ikke overført av dette

#1004 er merket `is_test = true`, og regelen over gjelder den. Sendingen ligger fortsatt som
«Usendt». Skal den faktisk sendes, må den overføres manuelt i Cargonizer – eller flagget tas
av først. Det er en bevisst konsekvens av regelen, ikke en feil.

### Transportørnavn

`routing_groups.carrier` settes fra Shopifys `trackingInfo.company` (som CargonizerConnect
fyller). Panelet skriver «Overført til PostNord» bare når vi faktisk vet det; ellers
«Overført til transportør». Ellers hadde en Bring-pakke fått PostNord-tekst.

## «Tidligere ordrer» i panelet (30.09.2026)

Når butikken trykket «Slått ut i kassa», forsvant ordren. Da fant de ikke igjen etiketten,
sporingen eller innholdet – som er nettopp det de trenger når kunden ringer. Ny fane, med søk
på ordrenummer og kundenavn, siste 30 dager og «Vis flere».

`v_panel_history` har to slags rader: `tildelt` (full detalj) og `avslaatt`.

**Avslåtte ordrer får ingen kundedata i det hele tatt.** Spesifikasjonen ba om «uten
kundeadresse», men navnet er også kundedata, og butikken som avslo skal verken pakke eller
sende. Nullingen skjer i SQL, ikke i panelet, der den kunne blitt borte i en opptegning.

Verifisert ved å utgi seg for begge butikkbrukerne: Strikkefryd ser sine seks rader, de
avslåtte uten navn og adresse; Garnkilden ser **null** rader av Strikkefryds.

Søk går forbi datovinduet: leter butikken etter et ordrenummer, skal de finne det uansett
alder, uten å måtte trykke «Vis flere» i blinde først.

### Bekreftet

- **Etikett for gamle ordrer virker.** `from=` testet mot ekte API helt tilbake til tre år
  før sendingen – treff hele veien. Ingen øvre grense på spennet.
- **Lagret consignment-id brukes direkte**, uten nytt søk. Testet med #1004s lagrede id
  76296163: 20 kB PDF.
- **CargonizerConnect skriver `#1004` – med firkant.** Toleransen for begge skrivemåter er
  altså det som får oppslaget til å treffe. Uten den hadde det feilet.

### Pakkeboks vises ikke, og kan ikke vises

Den finnes ikke i dataene våre: Shopify gir kundens gateadresse. Den finnes heller ikke i
Cargonizer-sendingen – `tod-code`, `tod-city` og `tod-postcode` er alle tomme på #1004, og
mottakeradressen er hjemmeadressen. Med PostNord MyPack tildeler transportøren hentestedet
senere og varsler kunden selv. Panelet viser derfor leveringsadressen og sporingslenken, som
er der hentestedet dukker opp.

## Ekte ordre gjennom hele kjeden (30.09.2026, #1004)

Strikkefryd, PostNord pakkeboks via CargonizerConnect. **«Hent fraktetikett (PDF)» virket på
første forsøk** – CargonizerConnect skriver ordrenummeret i avsenders referanse, og oppslaget
traff. Det var det siste ubekreftede punktet i etikettløsningen.

### Feil funnet: «Slått ut i kassa» virket ikke etter sending

`mark_pos_deducted` filtrerte på `status = 'assigned'`. Funksjonen ble skrevet i 013, før
`fulfilled` fantes, og ble glemt da 015/016 innførte statusen – views og TypeScript ble
oppdatert, RPC-en ikke. Butikken fikk «Fant ingen tildelt ordre».

Rekkefølgen som feilet er den vanligste i butikk: pakk → lag sending → slå ut i kassa.
Gruppen er da `fulfilled`, ikke `assigned`.

Rettet i 020. Verifisert ved å utgi seg for butikkbrukeren i SQL, så hele tilgangsveien ble
kjørt og ikke omgått: `pos_deducted_at` satt 19:12:53, `pos_deducted_by`
strikkefryd@garnly.no, dobbelttrykk gir samme tidspunkt, og Garnkilden nektes fortsatt.

De fire tilstandene ligger nå også som ren logikk i `_shared/inventory.ts`
(`pendingForGroup`), med test på nettopp «sendt først, så slått ut». SQL-viewet er fortsatt
implementasjonen; den rene funksjonen er der for at regelen skal være lesbar og testbar –
det var mangelen på det som lot feilen gå upåaktet.

### Sporingsnummer lagres nå

`getOrderFulfillments` henter `trackingInfo`, og `fulfilled_at` lagres sammen med
`tracking_number` og `tracking_url`. Vi oppretter ikke fulfillments selv, så dette er eneste
stedet sporingen finnes. Settes bare når den finnes, så en fulfillment uten sporing ikke
nuller ut en vi alt har. #1004 etterfylt manuelt (PostNord 70727320855841324), siden den ble
merket sendt før endringen.

## Fraktetikett som PDF i panelet (30.09.2026)

Ikke alle butikker har etikettskriver. Sendingen lages fortsatt i CargonizerConnect – vi
oppretter ingenting – men backenden slår den opp i Cargonizer og leverer PDF-en til panelet.

Verifisert mot ekte data 30.09 (sending 76295361, referanse TEST-1002):

| Kall | Resultat |
|---|---|
| `GET /consignments.xml?text=<ordrenummer>` | sendingen, med `<id>` |
| `GET /consignments/label_pdf?consignment_ids[]=<id>` | PDF, også når `state = open` |

Fire ting som ikke er åpenbare, alle funnet i testen:

1. **`text=` treffer delstreng.** `text=1002` fant «TEST-1002», og ville like gjerne funnet
   «10021» og «21002». Koden filtrerer derfor på **eksakt lik** `consignor-reference`. Uten
   det ville en kunde fått en annen kundes fraktetikett. Ligger som test.
2. **Søk på sporingsnummer eller sendingsnummer gir ingen treff.** Bare avsenders referanse.
3. **Avsender-ID per butikk**: Garnkilden 25848, Strikkefryd 25849 (Oslo 25846). En sending
   må slås opp med ID-en til butikken som laget den. Lagret i `stores.shipping_sender_id`.
4. **Etiketten er gyldig før overføring** til transportør, så butikken kan hente den med
   en gang – de trenger ikke vente på at sendingen er sendt til Bring.

Id-en lagres i `routing_groups.cargonizer_consignment_id` første gang, så vi søker bare én
gang per ordre. `<id>` finnes ikke i Cargonizers dokumentasjon; den er lest ut av et ekte svar.

**Nøkkelen forlater aldri serveren.** Cargonizers dokumentasjon sier PDF-URL-ene «is only
accessible trough an API call. It can not be referenced directly», så panelet kunne uansett
ikke lenket dit. `shipping-label` sjekker at brukeren hører til butikken gruppen er tildelt –
uten den sjekken kunne én butikk lastet ned en annen butikks etiketter, med deres kunders
navn og adresse.

### Bekreftet mot ekte API 30.09

`CARGONIZER_KEY` er satt. Testet med nøkkel mot sending 76295361 (avsender 25846):

| Kall | Resultat |
|---|---|
| `finnConsignment("TEST-1002", 25846)` | id 76295361, state `open` |
| `hentEtikett(76295361, 25846)` | 47 253 byte, signatur `%PDF-` |
| `finnConsignment("#1002", 25846)` | `null` – delstreng avvist mot ekte data |
| `finnConsignment("TEST-1002", 25849)` | `null` – avsender-ID-en skiller butikkene |
| `hentEtikett(76295361, 25849)` | 404 – **Cargonizer håndhever avsender også på PDF-en** |

Den siste er verdt å merke seg: selv om koden vår skulle fått tak i feil sendings-id, kan
feil avsender ikke hente etiketten. Skillet ligger i Cargonizer, ikke bare hos oss.

**Svaret har flere `<id>`-elementer.** Sendingen har sin egen, og hver `<bundle>` har sin
(76295361 mot 82387924 i testen). Sendingens ligger som direkte barn av `<consignment>`.
Derfor parses XML-en ordentlig – en regex over svaret ville plukket buntens id og hentet
feil etikett.

`api.cargonizer.no` og `cargonizer.no` gir identisk svar; koden bruker det dokumenterte.

### Ikke bekreftet ennå

- **Hva CargonizerConnect skriver i avsenders referanse.** Woo-versjonen bruker ordrenummeret.
  Koden godtar både «#1002» og «1002», men begge som eksakt treff. Må sjekkes på første ekte
  ordre gjennom appen.
- Standard datovindu for `consignments.xml` uten `from` er ikke dokumentert. Vi sender derfor
  alltid `from`, 60 dager før ordren.

## Avslagsveien testet (30.09.2026)

Testen 29.09 dekket bare godta → sendt → slått ut i kassa. Avslag var sist kjørt 09.09, altså
før flyttingen til ny Shopify-butikk og før alt som er endret siden. Avslag rører ikke
Shopify, så den lot seg teste mot basen alene.

Kjørt med en testordre (2 × Finull 401, som begge butikkene fører):

| Steg | Resultat |
|---|---|
| Garnkilden avslår | tilbudet går til Strikkefryd 0,2 s etter, ny frist og eget token |
| Strikkefryd avslår | gruppen og ordren settes `escalated`, «Ingen kvalifiserte butikker igjen i køen» |
| `timeout_streak` | uendret – aktivt avslag straffes ikke, som regelen sier |

**Rettet: butikken fikk feil beskjed.** Siste butikk som avslo fikk «går videre til neste
butikk», selv om det ikke fantes noen neste og ordren gikk til Garnly. `makeNextOffer` svarer
allerede om noen faktisk fikk tilbudet; nå brukes svaret til å velge melding. Verifisert med
begge utfallene.

**Åpent: eskaleringsvarselet når ingen.** `escalateGroup` kaller `notifyOps`, som uten
`RESEND_API_KEY` bare skriver til loggen. Det er her systemet med vilje gir fra seg ordren til
et menneske, og akkurat den overleveringen er brutt. Ordren blir liggende ON_HOLD i Shopify
til noen ser den i dashbordet, som viser eskalerte ordrer.

## Testordrer holdes utenfor oppgjøret (30.09.2026)

`routing_orders.is_test` settes i `order-intake` fra Shopify-taggen «TEST» eller Shopifys eget
`test`-flagg (testbetaling gjennom Bogus Gateway). Testordrer rutes og pakkes som ekte ordrer
– det er poenget med å teste – men holdes utenfor `v_store_settlement` og alle tellerne i
`v_panel_stats`. Kortene vises fortsatt i panelet, så butikken pakker og bekrefter
kassauttrekk som vanlig.

To signaler, fordi taggen krever at noen husker den og `test`-flagget bare settes ved
testbetaling. Regelen ligger ren i `_shared/testorder.ts`.

**Taggen matches på hele tagen, ikke delstreng.** «testgarn» og «Bestilt til testing» er
produktinformasjon; matchet vi på delstreng, ville ekte salg falt ut av oppgjøret.

#1002 (29.09) er merket. Den er sendt og kan ikke kanselleres i Shopify uten å avbryte
distribusjonen, og lageret er allerede riktig på 55 – den skal altså ikke refunderes.
Strikkefryds oppgjør gikk fra 255 kr til 0. Verifisert ved å slå flagget av og på: med
`is_test = false` kommer raden tilbake med 255 kr, så det er ekskluderingen som virker og ikke
et brudd i viewet.

#1001 og #1003 er kansellert i Shopify (22:22:37Z og 22:23:23Z), og `orders/cancelled`-webhooken
lukket gruppene. Alle tre har taggen «TEST» i Shopify.

## Lagerdrift mot Shopify lukket (29.09.2026, kveld)

Testen av hele flyten avdekket at **`sync-store` sammenlignet mot sin egen forrige utregning,
ikke mot Shopify**. Endrer Shopify `on_hand` selv – fulfillment, retur med restock, manuell
retting i admin – og vårt nye tall havner tilfeldigvis likt med det forrige, skrives
ingenting og Shopify blir stående feil. Uten en eneste feilmelding.

Reprodusert: #1002 (Alpakka Ull 6081, Strikkefryd) ble sendt og slått ut i kassa mellom to
synker uten at kassetallet endret seg. Synken regnet 55 = forrige 55 og hoppet over. Shopify
ble stående på 52.

To lag, fordi de fanger ulike ting:

1. **`v_pos_recent_transitions`** – produkter i grupper som ble sendt eller slått ut i kassa
   siste døgn skrives alltid, uavhengig av diff. Dekker tilstandsskiftene vi selv kjenner til.
2. **`reconcile-inventory`** – nattlig kl. 02:20 UTC. Leser `on_hand` per location fra Shopify
   og retter alle avvik mot `inventory.qty`. Dekker resten: returer med restock og manuelle
   endringer i admin. Stopper og varsler ved over 1000 avvik, for da er noe grunnleggende galt.

Begge verifisert ved å innføre drift med vilje (satte Shopify til 48 mot basens 55):
avstemmingen rapporterte `deviations: 1` og rettet til 55; `sync-store` rettet den samme
driften med `rows_changed: 0`, altså uten at diffen så noe.

### Gruppestatus `fulfilled`

En sendt gruppe sto igjen som `assigned` og lå i panelets pakkeliste for alltid. Ny status
`fulfilled` settes sammen med `fulfilled_at`. **Alle views som filtrerte på `assigned` måtte
med:** `v_pos_pending_deduction`, `v_panel_assigned`, `v_panel_stats` og `v_store_settlement`.
Glemt ett av dem ville enten kassauttrekket eller oppgjøret forsvunnet stille. Det samme
gjaldt `refreshOrderStatus`, purringen i `timeout-sweeper` og `order-cancelled`.

Panelet viser sendte ordrer med merket «Sendt» til kassauttrekket er bekreftet, og slipper
dem så. `v_panel_stats` har ny teller `awaiting_pos`.

### Tidlig kassauttrekk

Trykker butikken «Slått ut i kassa» FØR sendingen er opprettet, har kassa trukket fra mens
Shopify fortsatt holder varene som `committed`. `v_pos_pending_deduction` legger nå antallet
tilbake i det tilfellet, så vi ikke trekker dobbelt. Det er ikke et sjeldent tilfelle:
butikken slår ofte ut i kassa når de plukker.

### Arkivert

Grupper fra den gamle Shopify-butikken har status `archived`. To av dem sto som `assigned` og
talte med i oppgjøret som ordrer uten beløp – Strikkefryd viste 3 ordrer der bare 1 var ekte.
Nå 1 ordre, 255 kr.

### Testordrene #1001–#1003 er IKKE kansellert

Shopify melder `cancelledAt: null` på alle tre. `orders/cancelled`-webhooken har derfor ikke
feilet; det kom ingenting å levere. #1001 og #1003 ligger fortsatt ON_HOLD med åpne tilbud til
Garnkilden, og `timeout-sweeper` vil la dem gå videre når fristen ryker. #1002 er FULFILLED og
teller i oppgjøret.

## Fulfillment eies av CargonizerConnect (29.09.2026)

**Backenden fulfiller ikke lenger.** Frakt går via CargonizerConnect (Logistra) i Shopify:
butikken lager sendingen der, og appen fulfiller ordren med sporingsnummer.
`SHIPPING_PROVIDER` skal bli stående på `none`, og `createFulfillment` kalles ikke lenger fra
`offer-respond` (funksjonen står igjen i `shopify.ts`, merket ubrukt).

Det river ut grunnlaget for `fulfilled_at` slik det ble satt 29.09 tidligere på dagen. Uten
et nytt grunnlag blir feltet aldri satt, kassauttrekket fra 013 slår aldri inn – og i det
CargonizerConnect fulfiller, faller `committed` bort i Shopify og hullet er tilbake.

Nytt grunnlag, med Shopify som fasit:

- **Webhook `fulfillments/create`** → `fulfillment-webhook`. Registrert på API 2026-07.
- **Backstop i `timeout-sweeper`**: grupper som er tildelt, usendt og eldre enn en time
  spørres mot Shopify, høyst hvert kvarter per gruppe (`fulfillment_checked_at`), maks 20
  per sveip. Overlever en tapt webhook.
- Begge går gjennom `reconcileFulfilledAt` i `_shared/fulfillment_sync.ts`, så det er én
  kodevei og ikke to.

**Vi leser ikke tallene ut av webhook-payloaden.** Den bruker REST-id-er for *ordrelinjer*,
mens `routing_groups.line_items[].line_item_id` er id-en til en *fulfillment order-linje*.
De to lar seg ikke sammenligne. Webhooken brukes derfor bare som varsel, og så spør vi
Shopify. Vi leser på ordrenivå og ikke på fulfillment order: en FO kan bli splittet eller
slått sammen underveis, og da peker vår lagrede id på noe som ikke finnes lenger.

Matchingen fra sending til gruppe ligger ren i `_shared/fulfillment.ts`: location først (hver
butikk har sin egen), varianter som skille når to grupper ligger hos samme butikk. Finner den
ingenting å gå etter, står gruppen umerket – en feilmerket gruppe ville holdt igjen lager for
varer som ikke er sendt. Backstoppen prøver igjen.

### Studio Ull AS (Oslo)

`gid://shopify/Location/94717182012` er Halvors Cargonizer-avsender, ikke en butikk, og står
med 0 på lager. Den påvirker ikke rutingen: `order-intake` ruter på vårt eget lager, der
locationen ikke finnes, og `offer-respond` flytter alltid fulfillment orderen til butikkens
egen location ved aksept. `order-intake` logger nå hvilken location Shopify tildelte, så vi
ser om den blir valgt ofte. **Anbefalt:** slå av «fulfill online orders» på den i Shopify, så
den aldri kan bli valgt i det hele tatt.

### Ryddet

De 23 inaktive «Yarn kit»-radene fra den gamle butikken er slettet (migrasjon 014). Ingenting
pekte på dem. 5203 produkter igjen, 2546 synkes, 23 ekskluderte garnpakker.

### Ikke verifisert ende-til-ende

Den nye butikken har **null ordrer**, og appen mangler `write_draft_orders`, så testordren
lot seg ikke lage. Verifisert så langt: webhooken er registrert, endepunktet avviser ugyldig
signatur (401), sveipet kjører begge nye veier uten feil, og matchingen har syv tester.
Selve kjeden fulfillment → webhook → `fulfilled_at` → `on_hand` gjenstår.

## Dobbelttelling av lager lukket (29.09.2026)

Garnly-salg trekkes ikke automatisk i butikkens kasse. Butikken slår dem ut manuelt, av og
til dager etter at ordren er sendt. Shopifys `committed` dekker bare tiden **før**
fulfillment: i det fulfillment opprettes trekker Shopify selv ned `on_hand`, og neste synk
skriver kassetallet rett over igjen. Varen blir salgbar to ganger.

- `routing_groups.fulfilled_at` settes når `createFulfillment` faktisk har gått gjennom.
- `routing_groups.pos_deducted_at` settes av butikken via knappen «Slått ut i kassa» i
  panelet, som går gjennom RPC-en `mark_pos_deducted` (security definer, avgrenset av
  `current_store_ids()` – panelet har ingen skriverett på tabellen).
- `v_pos_pending_deduction` summerer linjene som er sendt, men ikke bekreftet uttrekt.
- `sync-store` trekker dem fra: `sellableQty(kassetall, safety_stock, ventende)`.
  Summen inngår i `qty`, så diffen fanger endringer i ventende uttrekk selv når kassetallet
  står stille.
- `timeout-sweeper` purrer én gang per ordre etter 24 t (`pos_reminder_sent_at`).

**Bare fulfillede linjer trekkes fra.** En tildelt, men usendt ordre står fortsatt som
`committed` i Shopify og trekkes fra `available` der. Trakk vi den fra her også, ville vi
trukket dobbelt og vist for lite på lager.

**Vi skriver fortsatt `on_hand`, ikke `available`.** Det opprinnelige forslaget var å skrive
`available` og trekke fra alle åpne linjer. Det går opp regnestykket, men bare så lenge hver
eneste `committed` i Shopify svarer til en Garnly-linje vi følger med på. En ordre som aldri
kom gjennom `order-intake`, en manuelt opprettet ordre, en umatchet varelinje – hver av dem
ville blåst opp `on_hand` permanent, stille. `on_hand` er det kassa faktisk måler, og
Shopify regner `available` selv.

Verifisert mot ekte data 29.09: Peer Gynt 1012 Natur hos Garnkilden, kassetall 21, ordre på
10 fulfillet uten bekreftet uttrekk → `on_hand` 11. Bekreftet uttrekk → `on_hand` 21 igjen,
med `rows_changed: 1` selv om kassetallet aldri endret seg. RPC-en avviser kall uten
butikktilgang.

**Retningen på feilen er valgt:** glemt knapp gir for lite på lager, aldri oversalg.

## Synkefrekvens ryddet (27.09.2026)

**Produktsynken kjørte ikke automatisk.** `sync-products` har alltid vært manuell – filhodet
sa «eller daglig via cron», men jobben fantes ikke. Cron hadde bare `sync-stores`,
`timeout-sweeper`, `pos-catalog` og opprydding. Et nytt garn lagt inn i Shopify fikk dermed
ingen rad i `products`, kassalinjene for varen havnet i `unmatched_items`, og det ble aldri
skrevet lager: varen så utsolgt ut selv med fulle hyller. Migrasjon 012 legger den inn
kl. 03:40 UTC, etter `pos-catalog`.

**Lagersynken gikk hvert 20. minutt, ikke hvert 15.** To ting, begge i `_shared/schedule.ts`:

1. `last_sync_at` ble satt på nytt når synken var *ferdig*. Avstanden til neste synk ble
   dermed 15 min pluss kjøretiden. Garnkilden (~45 s) traff 15 min, Strikkefryd (~130 s)
   drev til 20. Stempelet settes nå bare ved start, som er riktig anker.
2. Stempelet settes aldri presis på cron-tikket – utsending og oppstart tar sekunder, og
   butikkene synkes sekvensielt, så butikk nummer to venter på nummer én. Uten slakk havner
   15-minutters-merket rett etter et tikk, og butikken må vente på det neste. `graceMin`
   (2 min) trekkes derfor fra terskelen.

Slakken må være større enn forsinkelsen på stempelet. Det er grunnen til at punkt 1 måtte
fikses og ikke bare kompenseres for: en kjøring på 130 s ville dratt forsinkelsen over
enhver fornuftig slakk. Begge grensene er testet i `schedule_test.ts`.

**Natt: hver time mellom 22 og 08** i stedet for hvert 15. minutt – butikkene er stengt og
kassene står stille. Vinduet er i lokal tid (Europe/Oslo), ikke UTC, så sommertid følger med;
pg_cron kjører i UTC og kan ikke uttrykke det, derfor ligger avgjørelsen i koden.
`NIGHT_SYNC_INTERVAL_MIN=0` slår av nattsynken helt.

Verifisert i drift: Garnkilden gikk fra 20,1 til 15,0 min rett etter deploy, og nattgatingen
er kjørt ende-til-ende (svarte `{"started":0,"skipped":"natt"}` med vinduet satt til hele
døgnet, deretter tilbakestilt).

## Flyttet til ny Shopify-butikk (27.09.2026)

Garnly byttet Shopify-butikk: **`kycbgs-yy` → `fhxr10-gu.myshopify.com`**.
Produktene fikk nye id-er, og lokasjonene er nye:

| Location | GID |
|---|---|
| Strikkefryd (Mjøndalen) | `gid://shopify/Location/94717476924` |
| Garnkilden (Stavanger) | `gid://shopify/Location/94717509692` |

Backenden er flyttet over og verifisert ende-til-ende:

- **Secrets** byttet til den nye appen (client credentials-grant, som før).
  `SHOPIFY_WEBHOOK_SECRET` satt til appens client secret.
  `SHOPIFY_ADMIN_TOKEN` står tom – ellers ville den overstyrt grant-en.
- **Webhooks** opprettet på nytt på API 2026-07:
  ORDERS_PAID → `order-intake`, ORDERS_CANCELLED → `order-cancelled`.
  Den nye butikken hadde null webhooks før dette.
- **Alle 8 Edge Functions** deployet på nytt.
- **`sync-products`** kjørt: 5195 varianter speilet (3391 med EAN),
  `tracking_enabled: 0`, `garnpakker_unntatt: 23`. 2546 produkter synkes.
- **Lager skrevet** med `backfill-store-inventory` for begge butikker
  (Strikkefryd 1741 varer, Garnkilden 1150) + metafelt `garnly.stock_by_store`.

### Garnpakker unntas nå på Shopify-data, ikke på navn

Unntaket fra 003 traff `brand = 'Garnly' and name like 'Yarn kit%'`. Etter
flyttingen heter pakkene «Garnpakke – …» med nye id-er, så det unntaket sluttet
stilltiende å virke. `sync-products` kjenner dem nå igjen på `productType` eller
tag `garnpakke` i Shopify, og setter `exclude_from_sync` selv. Det overlever
neste flytting. Gavekort hoppes over i `order-intake` på
`variant.product.isGiftCard`; en ordre med bare gavekort settes ikke på hold.

### Fellen som var lett å gå i

Etter flyttingen sto Shopify på 0 i lager overalt, mens `inventory` i basen
allerede hadde riktige tall. `sync-store` skriver bare **differanser**, så den så
ingen endring og ville aldri rørt Shopify – butikken ville stått tom for alltid
uten en eneste feilmelding. Derfor engangs-backfill. Samme grunn til at
`sync_runs` så friske ut på gamle credentials: `rows_changed` var 0, så Shopify
ble aldri kontaktet. Verifisert ved å sette ett lagertall feil med vilje og se
synken skrive riktig tall tilbake til Shopify.

### Åpent

- **`RESEND_API_KEY` er tom.** Ingen driftsvarsler sendes – heller ikke varselet
  etter tre feilede synker på rad. Går synken ned, er det ingen som får beskjed.
- Den nye butikken har fortsatt en tredje location, «Shop location», som
  fullfører nettordrer. Den står på 0 i alt, så den tar ikke salg, men den bør
  ryddes vekk når flyttingen er satt.
- Garnpakkene er merket `dummy-content` i Shopify.

## Nå (09.09.2026, kveld)

**Backenden kjører.** Cron hvert 5. minutt, 242 vellykkede synkkjøringer.
Butikkpanelet, alias-matchingen og Duell-synken er slått sammen med det som
allerede sto i drift, og migrasjonene 003–008 er kjørt.

| Butikk | Kassesystem | Rader lest | Matchet | Med lager | Status |
|---|---|---|---|---|---|
| Strikkefryd | Mystore | 5262 | 1845 | 1742 varianter i Shopify | live siden 05.09 |
| Garnkilden | Duell | 6010 | 1341 | 1167 varer, 15 437 enheter | **live 09.09** |

### Garnkilden virker nå

Tre ting sto i veien, alle løst:

1. **WAF.** `api.kasseservice.no` blokkerer datasenter-IP-er. Kallene rutes nå
   gjennom en tinyproxy på en Oracle Always Free-maskin (79.76.60.202).
   `DUELL_PROXY_URL` i function-secrets. Gratis, fast IP, dekker alle
   Duell-butikker – ikke én proxy per butikk.

   **Duell bekreftet hvitelisting av 79.76.60.202 den 10.09.2026.** Den IP-en er
   dermed en del av avtalen, ikke bare et teknisk valg. Byttes proxyen ut, eller
   får maskinen ny IP, stopper Garnkilden-synken til Duell har hvitelistet den nye
   adressen. Si fra til dem før en eventuell flytting, ikke etter.
2. **Sideblading.** Duell kapper sider til 100 rader uansett hva `length` sier.
   Adapteren flyttet `start` med ønsket sidestørrelse (500) og hoppet dermed over
   fire av fem rader: Garnkilden ga 700 av 3345 rader. Retter man dette, leses
   alle 6010.
3. **Manglende strekkode.** `all/product/stock` gir verken strekkode eller navn,
   bare `product_id` og antall – derfor matchet 0 av 700. Strekkoden ligger i
   `product/list` (6010 produkter, 5098 med strekkode). Den er klient-omfattende
   og tar ~2 minutter å bla gjennom, så den mellomlagres i tabellen `pos_catalog`
   og friskes opp daglig av den nye `pos-catalog`-funksjonen. Lager og katalog
   kobles på `product_id`; `product_number` er ikke unikt og duger ikke som nøkkel.

De 2357 garnvarene som fortsatt ikke matcher, er garn Garnkilden fører men som
Garnly ikke har i sortimentet. Det er en sortimentsbeslutning, ikke en feil.
Knapper, pinner og oppskrifter (1900 varer) skal heller ikke matche.

### Garnkilden er live (09.09, kveld)

Embrik ga klarsignal. `stores.active` satt til true, og lageret skrevet med
`deno task backfill-store garnkilden`, ikke med cron-synken: første synk må
aktivere og slå på lagersporing på over tusen varianter, og det får ikke plass i
Edge Function-budsjettet.

| Steg | Resultat |
|---|---|
| Aktivert på location | 1124 nye, 1167 totalt |
| Antall skrevet | 1167 varer |
| Metafelt `stock_by_store` | 1167 varianter |

Verifisert direkte mot Shopify: Merinoull 1001 optisk hvit viser 37 hos
Garnkilden og 36 hos Strikkefryd, både som inventory level og i metafeltet.
Videre endringer tas av cron-synken hvert 5. minutt.

**Feil funnet og rettet underveis.** Backfill-skriptet skrev `stock_by_store`
med bare butikkens egen location. For de 931 varene begge butikker fører, ville
Strikkefryds antall blitt slettet fra metafeltet, og kassevalideringen ville
trodd Garnkilden var alene om varen. Cron-synken ville ikke rettet det, siden den
bare skriver metafelt for varer der antallet endrer seg. Skriptet henter nå
tallene på tvers av butikkene.

Strikkefryd gikk samtidig fra 1565 til 1845 matchede rader, etter alias-seeden og
de 1513 nye variantene fra 05.09.

### Butikkpanelet er live

**https://garnly-butikkpanel.vercel.app**

Embrik vil ikke ha e-post til butikkene, bare panelet. `notify_offers` står derfor
på false på begge butikker, og verken Resend- eller Twilio-nøkkel er satt. Panelet
er eneste kanal.

Vercel med rot `panel/`, samme sted som dashboardet. Cloudflare Pages ble droppet
(krever innlogging vi ikke har), og Supabase Storage duger ikke fordi den serverer
HTML som `text/plain` av sikkerhetsgrunner. En midlertidig `panel`-funksjon holdt
det gående til Vercel var oppe, og er slettet nå: to kopier kan komme i utakt.

Verifisert mot Vercel-adressen: begge butikker logger inn med anon-nøkkelen som
faktisk serveres derfra, RLS gir hver av dem kun egne rader, panel-viewene svarer
200, og `offer-respond` returnerer nøyaktig dette origin i CORS-headeren.
`v_panel_queue` eksponerer ikke `raw_order` – kun postnummer og sted av kundedata.

Innloggingene ligger utenfor repoet. Passordene bør byttes av butikkene selv.

### Testordre kjørt ende til ende (09.09, 13:30)

Ordre #1001 og #1002 lagt inn som utkastordre markert betalt. Gratis, krever ingen
betalingsleverandør, og utløser `orders/paid` som rutingen lytter på. Rutingsappen
har bevisst ikke rett til å opprette ordrer, så de ble lagt inn via Shopify-koblingen.

Verifisert: webhook mottatt, ordre satt på hold, gruppe planlagt, tilbud sendt til
Strikkefryd med riktig frist (3 timer, innenfor åpningstid), avslag går videre og
eskalerer når ingen andre har varen, aktivt avslag gir ikke nedvekting
(`timeout_streak` = 0), aksept flytter fulfillment order og slipper holdet, og
kansellering i Shopify rydder opp i basen.

Fire feil funnet og rettet underveis, alle slike som bare vises i drift:

1. **`hidden` virket ikke på innloggingsskjermen.** `.login` setter `display:grid`,
   som slår nettleserens eget stilsett. Innloggingen ble liggende over panelet etter
   vellykket innlogging, så det så ut som ingenting skjedde. Panelet var ubrukelig.
2. **Panelet svelget klikkene.** `refresh()` byttet ut hele køen med `innerHTML`
   hvert kall, også uten endring. Traff det mellom museknapp ned og opp, forsvant
   klikket sporløst. Skjedde hele tiden fordi `start()` ble kalt på nytt ved hver
   auth-hendelse og hopet opp `visibilitychange`-lyttere.
3. **Sanntidssjekken av lager hentet hele katalogen.** `fetchStockFor` kan ikke
   spørre om enkeltvarer i noen adapter: 5262 rader for Strikkefryd i sider på 50
   med 550 ms pause, over ett minutt. Godta tidde ut. Sjekken har nå 8 sekunders
   frist og godtar ellers på synket lager (maks 15 min gammelt), med logg i audit.
4. **`fulfillmentOrderMove` krasjet aksepten.** Shopify hadde allerede tildelt
   ordren til Strikkefryds location, og avviser flytting til samme sted:
   «Cannot move to the current origin location». Nå sjekkes gjeldende location
   først, og feilen tåles om to butikker svarer tett i tid.

### Gjenstår på sanntidssjekken

Den hopper i praksis over hver gang, fordi ingen av adapterne kan slå opp enkelte
strekkoder. Mystore gjenkjenner `filter[ean][path]`/`[value]`, men avviste
operatorene som ble prøvd (`eq`, `equals`, `like`, `in`, `contains`) før
ratebegrensningen slo inn; `=` og `==` rakk ikke å bli testet. Duell har ingen
verifisert vei. Får man dette på plass, blir Godta også raskt: aksepten bruker nå
11 sekunder, hvorav 8 er fristen som løper ut.

### Feil funnet ved verifisering: 254 varer var usynlige i butikken

Strikkefryd hadde 1742 varer med lager i basen, men bare 1488 aktivert i Shopify.
Arwetta Classic 955 sto med 12 på lager hos oss, mens varen i Shopify bare fantes
på «Shop location» med 0. Kunder så den som utsolgt. Hele Arwetta-serien var rammet.

Årsaken er rekkefølgen i `sync-store`: antallet skrives til `inventory` før
Shopify-skrivingen. Dør kjøringen mellom de to, har basen riktig tall, neste
kjøring ser ingen endring, og varen får aldri noe inventory level på locationen.
Det skjedde 21 ganger fra 06.09 og utover, og reparerte seg aldri selv.

Rettet to steder:
- `sync-store` driver nå Shopify-arbeidet av endrede varer **pluss** varer med
  lager som mangler aktivering. Neste synk henter dermed inn det som er strandet.
- De 254 ble hentet inn med `deno task backfill-store strikkefryd` (258 aktivert).

Begge butikker står nå på null varer som mangler aktivering.

De hengende `sync_runs`-radene er fortsatt et lite problem i seg selv:
bakgrunnsjobben (`EdgeRuntime.waitUntil`) blir av og til gjenvunnet før den er
ferdig, så statusen blir stående på `running`. Lageret blir riktig nå uansett,
men radene bør merkes som avbrutt etter en tidsfrist.

---

## Deployet 04.09.2026
- Supabase `zesaeleooiptrpjzqhxe`: skjema (001) + cron (002) kjørt, 3 cron-jobber aktive.
  `functions_url`/`cron_secret` ligger i **Vault** (ALTER DATABASE ... SET er ikke tillatt på Supabase).
- Alle 7 Edge Functions deployet, 21 secrets satt. `timeout-sweeper` testet OK ende-til-ende.
- Shopify-app «Garnly ruting» på nye Dev Dashboard-plattformen (client credentials-grant, ikke fast
  token). Client ID/secret i function-secrets; backenden fornyer token selv. Webhook-API 2026-07,
  Admin API satt til 2026-07.
- Webhooks opprettet via API: ORDERS_PAID → order-intake, ORDERS_CANCELLED → order-cancelled.
- Locations finnes allerede i Shopify: «Strikkefryd (Mjøndalen)» (gid .../125074604318),
  «Garnkilden (Stavanger)» (gid .../125074637086) + Shop location.
- Dashboard live på Vercel (garnly-garnbutikk.vercel.app, HTTP Basic).
## Strikkefryd LIVE 05.09.2026
- Strikkefryd (Mystore, shop=strikkefryd) lagt inn i stores/store_secrets. Location
  «Strikkefryd (Mjøndalen)» gid .../125074604318. Kontakt = embriks e-post i pilot.
- sync-products: 3690 varianter speilet (1721 med EAN). Bare garn synkes – 23 «Yarn kit»
  ekskludert (exclude_from_sync, migrasjon 003).
- Mystore-adapter rettet mot ekte felt (name-objekt, ikke products_name; status/disabled filtreres).
- **Lager skrevet til Shopify**: 1488 garnvarianter med lager aktivert + lagersporing på +
  antall satt på Strikkefryd-location, og metafelt garnly.stock_by_store satt. Verifisert i Shopify
  (Peer Gynt 1042 = 59 stk osv.). 5262 rader lest, 1565 matchet, resten (oppskrifter/gavekort/ikke-ført) i unmatched_items.
- Videre lagerendringer håndteres av cron hvert 15. min.

## Gjort 02.09.2026 (Cowork)
- Strikkefryd (Mystore) API testet live: 2131 produkter, 4918 varianter, ~88 % med EAN, 3530 varianter med lager.
- Strikkefryds katalog matchet mot Garnly2 på garnlinje + fargekode: **1381 EAN-er skrevet inn som `barcode` på Garnly2-varianter** (av 3667 garnvarianter). Rapport: `docs/barcode_match_rapport.csv`.
- Resten uten strekkode er i hovedsak linjer Strikkefryd ikke fører (Hillesvåg, Isager, deler av Dale/Rauma) → EAN hentes fra Duell-butikken eller produsentlister senere.
- Strikkefryd-token skal inn i `store_secrets` ved deploy; be butikken lage ny token når integrasjonen er i drift (denne har vært delt i chat).
- Fortsatt i Shopify: lager ikke sporet på variantene (settes av inventoryActivate ved første synk), ingen SKU, én location, ingen webhooks.

## Gjort 03.09.2026 (Cowork)
- Duell-butikken er **Garnkilden AS** (Stavanger). API verifisert fra Embriks maskin: login, `department/list` (api_token for avdeling 1), `product/list` (6 001 produkter, 3 107 garn, 85 % med EAN) og `all/product/stock`.
- Duell-adapteren skrevet om etter ekte API: strekkode ligger i `product/list`, lager i `all/product/stock`, maks 100 rader/side, paginer på mottatte rader. `listDepartments()` for onboarding.
- Garnkilden matchet mot Garnly2: 824 varianter identiske med Strikkefryd (bekrefter forrige runde), **340 nye EAN-er skrevet** (Finull, Vams, Pandora, Fivel, Alpaca Silk, Mitu m.fl.), 8 konflikter beholdt Strikkefryd-verdien (se `docs/barcode_match_rapport_garnkilden.csv`).
- Totalt nå: ~1 720 av 3 667 garnvarianter har strekkode. De ~1 950 uten er Filcolana (Arwetta, Peruvian, Saga, Vilja, Tilia, Anina, Pernilla, Alva-rest), Hillesvåg (Ask, Troll, Luna, Huldra, Sol, Vilje, Vidde) og Ryegarn: ingen av de to butikkene fører dem.
- **WAF-advarsel:** api.kasseservice.no svarer med AWS WAF-captcha til skyservere (Cowork-containeren ble blokkert). Fra Embriks Mac gikk alt. Må testes fra Supabase Edge Functions ved deploy; fallback = be support@duell.no hvitliste, eller proxy.
- Duell-tokens er IP-bundet (`ip`-claim i JWT); hver kjøremiljø må logge inn selv (adapteren gjør det).

## Gjort 06.09.2026 (Cowork)
- Embrik/Halvor la inn **57 nye produkter / 1 348 varianter** i Shopify 05.09 (Isager, Ístex, Cardiff, Lana Grossa, Permin, Rauma, Rowan, Solberg, Viking), alle DRAFT, med EAN som både `sku` og `barcode`. Ingen EAN-kollisjoner med de 133 eldre produktene.
- Dekning mot butikkene (`docs/sortiment_dekning_2026-09-06.csv`): **1 275 varianter matcher på EAN** (Strikkefryd 435, Garnkilden 917, begge 77). 69 av de 73 uten strekkode er koblet via `product_aliases` (Cardiff Classic/Prime hos Garnkilden har bare interne koder som «18379», Strikkefryd har ingen EAN på dem). 4 finnes ikke hos noen: Classic 739 Japan Blue, Spinni «3» (ufullstendig tittel), Plötulopi 0417 Red, Tumi B137 Korallrød.
- Viktig funn: Duell leverer noen EAN-er som GTIN-14 med ledende null (`05744003423439`). `normalizeEan` håndterer det; egne analyser må gjøre det samme.
- Lokasjoner i Shopify: Strikkefryd (Mjøndalen) `gid://shopify/Location/125074604318`, Garnkilden (Stavanger) `gid://shopify/Location/125074637086`. Fortsatt ingen lagersporing på noen varianter (5 203); `sync-products` slår det på ved første kjøring.
- Sortimentsregneark (Garnly_sortiment_Strikkefryd_Garnkilden.xlsx) ligger på Embriks Mac i ~/Garnly; garnlinje-versjonen som Google Sheet i Drive «Garnly → AI → Garnly».

## Gjort 09.09.2026 (Cowork)
- **Butikkpanel bygget** (`panel/`). E-post per tilbud skalerer ikke: en butikk med 50 ordrer om dagen får 50 e-poster, og fristene begynner å gå ut. Erstattet med en side butikken har oppe på nettbrett ved pakkebordet.
  - Sanntid via Supabase Realtime på `offers`, polling hvert 30. sekund som reserve, lyd og telling i fanetittel ved ny ordre, wake lock så skjermen ikke sovner.
  - Innlogging med Supabase Auth (e-post + passord). `store_users` + RLS gir butikken kun sine egne rader. Views `v_panel_queue`, `v_panel_assigned`, `v_panel_stats` skjuler `raw_order` og resten av kundedataene.
  - Godta/avslå går til `offer-respond` med bruker-JWT. Funksjonen fikk tre inngangsveier: panel (POST + JWT), engangslenke (GET, reserve) og internt kall (auto_accept). All logikk er delt.
  - «Godta alle» for kø, nedtelling per ordre som skifter farge når det er under en time og under et halvt igjen.
- `stores.notify_offers` (default false) skrur av e-post og SMS per tilbud. `notifyOps` til Garnly står igjen, det er intern varsling og ikke butikkspam.
- Shopify: to butikklokasjoner manglet i fraktprofilen, derfor viste hele butikken utsolgt selv med lager inne. Lagt inn, testet handlekurv og fraktrater. Garnpakkene fikk lagersporing av, siden de settes sammen av garn butikken allerede har.

## Kjente forbedringspunkter (ikke-blokkerende)
- Første synk av en ny butikk gjøres med `deno task backfill-store <slug>` (tung aktivering
  tåler ikke Edge Function-tidsbudsjettet). sync-store bør senere gjøres chunk-gjenopptakbar
  så onboarding skjer uten manuelt steg. Backfill er gjenopptakbar og idempotent.
- Migrasjoner kjøres mot prosjektet via Management API (001–008). Vault holder functions_url/cron_secret.
- Migrasjonsnumrene 003 og 004 fantes i to versjoner. De som er kjørt i produksjon beholdt
  numrene (`003_exclude_from_sync`, `004_inventory_activated`); panel og alias ble flyttet til
  007 og 008.

## Blokkerende avklaringer
1. Frakt: Shipmondo vs Cargonizer (Logistra) – fortsatt åpent.
2. EAN for Filcolana/Hillesvåg/Ryegarn: tredje butikk eller produsentlister.
3. Frakt for Garnkilden: samme åpne valg som for Strikkefryd.

## Ikke deployet ennå (krever tilganger)
- **butikk.garnly.no**: valgfritt. Legg domenet til i Vercel-prosjektet, sett CNAME,
  og oppdater `PANEL_ORIGIN`. Panelet virker uten det.
- **Produksjonsgren i Vercel**: prosjektet ble importert fra `claude/filene-osm-lkrd5t`.
  Sett den til `main` under Settings → Git etter merge, ellers slutter panelet å oppdatere seg.
- **Validation Function**: `shopify app deploy` fra `shopify-app/` (krever Shopify CLI-innlogging),
  deretter aktiveres valideringen i Shopify admin → Settings → Checkout.
- **Ikon** `panel/icon.png` (512×512) for hjemskjerm på nettbrett.

## Ikke bygget ennå
- Partnerside med innlogging (fase 2)

---


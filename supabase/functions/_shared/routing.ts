/**
 * Ren rutinglogikk uten I/O, så den kan testes.
 * Regler (Byggeplan §8.2):
 *   1. Ufravikelig: hele antallet av én varelinje fra samme butikk.
 *   2. Foretrukket: hele ordren fra én butikk.
 *   3. Reserve: del linjene i færrest mulig grupper (grådig).
 */
import type { LineItem } from "./types.ts";

export interface Coverage {
  store_id: string;
  product_id: string;
}

export interface Group {
  line_items: LineItem[];
  /** Butikker som kan levere hele gruppen, i prioritert rekkefølge (fra qualified-sortering) */
  candidates: string[];
}

/**
 * @param lines      varelinjene i ordren
 * @param coverage   (store, product)-par der butikken har >= qty av produktet
 * @param storeOrder alle aktive butikker i fordelingsrekkefølge (eldst last_assigned_at først)
 */
export function planGroups(lines: LineItem[], coverage: Coverage[], storeOrder: string[]): { groups: Group[]; uncovered: LineItem[] } {
  const byStore = new Map<string, Set<string>>();
  for (const c of coverage) {
    if (!byStore.has(c.store_id)) byStore.set(c.store_id, new Set());
    byStore.get(c.store_id)!.add(c.product_id);
  }
  const rank = new Map(storeOrder.map((s, i) => [s, i]));
  const sortStores = (ids: string[]) => [...ids].sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9));

  const storesCovering = (items: LineItem[]) =>
    sortStores([...byStore.entries()].filter(([, set]) => items.every((li) => set.has(li.product_id))).map(([id]) => id));

  // Trinn 1: én butikk har alt
  const full = storesCovering(lines);
  if (full.length > 0) return { groups: [{ line_items: lines, candidates: full }], uncovered: [] };

  // Trinn 2: grådig – velg butikken som dekker flest gjenværende linjer, gjenta
  let remaining = [...lines];
  const groups: Group[] = [];
  while (remaining.length > 0) {
    let best: { store: string; items: LineItem[] } | null = null;
    for (const store of sortStores([...byStore.keys()])) {
      const set = byStore.get(store)!;
      const items = remaining.filter((li) => set.has(li.product_id));
      if (items.length > 0 && (!best || items.length > best.items.length)) best = { store, items };
    }
    if (!best) break; // ingen dekker noe av resten
    const candidates = storesCovering(best.items);
    groups.push({ line_items: best.items, candidates });
    const taken = new Set(best.items.map((i) => i.line_item_id));
    remaining = remaining.filter((li) => !taken.has(li.line_item_id));
  }
  return { groups, uncovered: remaining };
}

/**
 * Frist i åpningstid. business_hours: {"mon":["10:00","17:00"], "sun":null}
 * Tidssone: Europe/Oslo. Returnerer tidspunktet fristen utløper.
 * `stengt` spørres om hver dag fristen ellers ville løpt (se svarfrist). Uten den teller bare åpningstidene.
 */
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
type Dag = { y: number; m: number; d: number; weekday: number };

export function deadlineWithinBusinessHours(
  from: Date,
  ttlHours: number,
  hours: Record<string, [string, string] | null>,
  tz = "Europe/Oslo",
  stengt?: (dag: Dag) => boolean,
): Date {
  let remainingMs = ttlHours * 3600 * 1000;
  let t = new Date(from);
  for (let guard = 0; guard < 14 * 24 * 4 && remainingMs > 0; guard++) {
    const local = toLocal(t, tz);
    const spec = hours[DAYS[local.weekday]];
    if (!spec) { t = nextDayStart(t, tz); continue; }
    const [open, close] = spec.map(parseHm);
    const nowMin = local.hour * 60 + local.minute;
    if (nowMin >= close || stengt?.(local)) { t = nextDayStart(t, tz); continue; }
    if (nowMin < open) { t = atLocalTime(t, open, tz); continue; }
    const untilCloseMs = (close - nowMin) * 60 * 1000 - local.second * 1000;
    if (remainingMs <= untilCloseMs) return new Date(t.getTime() + remainingMs);
    remainingMs -= untilCloseMs;
    t = nextDayStart(t, tz);
  }
  return new Date(t.getTime() + Math.max(0, remainingMs));
}

const FASTE: Record<string, Record<string, string>> = {
  NO: { "1-1": "nyttår", "5-1": "1. mai", "5-17": "17. mai", "12-25": "jul", "12-26": "jul" },
  // Grunnlovsdagen er lukkedag etter lukkeloven, som helligdagene. 1. mai er det ikke.
  DK: { "1-1": "nyttår", "6-5": "grunnlovsdag", "12-25": "jul", "12-26": "jul" },
};

/** Røde dager butikkene holder stengt i Norge og Danmark. Andre land: ingen, til vi har en butikk der. */
export function erHelligdag(y: number, m: number, d: number, land: string): boolean {
  return helligdag(y, m, d, land) !== null;
}

/** Hva helligdagen heter («jul», «påske»), eller null på en vanlig dag. */
export function helligdag(y: number, m: number, d: number, land: string): string | null {
  const faste = FASTE[land];
  if (!faste) return null;
  if (faste[`${m}-${d}`]) return faste[`${m}-${d}`];
  // Første påskedag (gregoriansk).
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const paske = Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
  // Skjærtorsdag, langfredag, påskedagene, Kristi himmelfartsdag og pinsedagene.
  const etter = Math.round((Date.UTC(y, m - 1, d) - paske) / 86_400_000);
  return [-3, -2, 0, 1].includes(etter) ? "påske" : etter === 39 ? "Kristi himmelfartsdag" : [49, 50].includes(etter) ? "pinse" : null;
}

/** Det svarfristen trenger å vite om butikken. */
export interface Fristbutikk {
  offer_ttl_hours: number;
  business_hours: Record<string, [string, string] | null>;
  country?: string | null;
  holiday_deadlines?: boolean | null;
  closed_from?: string | null;
  closed_to?: string | null;
}

/**
 * Svarfristen for et tilbud (byggeplan §8.4). Uten `holiday_deadlines` teller bare åpningstidene, som før.
 *
 * Med den står fristen også stille på søndager og helligdager i landet, på julaften og nyttårsaften, og når butikken selv har
 * stengt (`closed_from`–`closed_to`, begge dagene med). `merknad` sier hvorfor fristen er flyttet, og er null når den ikke er
 * det. `stengt` er sant når butikkens egen stenging flyttet den. REN logikk.
 */
export function svarfrist(fra: Date, butikk: Fristbutikk): { frist: Date; merknad: string | null; stengt: boolean } {
  const timer = Number(butikk.offer_ttl_hours);
  if (!butikk.holiday_deadlines) {
    return { frist: deadlineWithinBusinessHours(fra, timer, butikk.business_hours), merknad: null, stengt: false };
  }
  const land = routingCountry(butikk.country);
  const grunner = new Set<string>();
  let stengt = false;
  const frist = deadlineWithinBusinessHours(fra, timer, butikk.business_hours, undefined, ({ y, m, d, weekday }) => {
    const dato = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (butikk.closed_from && butikk.closed_to && dato >= butikk.closed_from && dato <= butikk.closed_to) return stengt = true;
    const aften = FASTE[land] && m === 12 ? { 24: "jul", 31: "nyttår" }[d] : undefined;
    const grunn = helligdag(y, m, d, land) ?? aften;
    if (grunn) grunner.add(grunn);
    return !!grunn || weekday === 0;
  });
  const hvorfor = [
    grunner.size ? `det er ${[...grunner].join(", ").replace(/, ([^,]*)$/, " og $1")}` : "",
    stengt ? `butikken har stengt til og med ${kortDato(butikk.closed_to!)}` : "",
  ].filter(Boolean);
  return { frist, merknad: hvorfor.length ? `Flyttet fordi ${hvorfor.join(", og ")}.` : null, stengt };
}

/** «2027-01-10» → «10.1». */
export const kortDato = (iso: string): string => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** Midnatt etter `d`: en ny frist gis fra neste dag, ikke fra resten av dagen som ble brukt opp. */
export const nesteDag = (d: Date): Date => nextDayStart(d, "Europe/Oslo");

/**
 * Millisekunder fra `from` til `to` uten døgnene butikken har stengt: dagene uten åpningstid i business_hours, og helligdagene
 * i landet. Står butikken uten noen åpen dag, teller alt, ellers ville ingenting noen gang blitt gammelt.
 */
export function msUtenStengteDager(from: Date, to: Date, hours: Record<string, [string, string] | null> | null | undefined, land: string, tz = "Europe/Oslo"): number {
  if (!hours || !DAYS.some((d) => hours[d])) return to.getTime() - from.getTime();
  let sum = 0;
  for (let t = from; t < to;) {
    const l = toLocal(t, tz);
    const neste = nextDayStart(t, tz);
    const slutt = neste < to ? neste : to;
    if (hours[DAYS[l.weekday]] && !erHelligdag(l.y, l.m, l.d, land)) sum += slutt.getTime() - t.getTime();
    t = slutt;
  }
  return sum;
}

function parseHm(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}

function toLocal(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { weekday: wd, hour: Number(get("hour")) % 24, minute: Number(get("minute")), second: Number(get("second")), y: Number(get("year")), m: Number(get("month")), d: Number(get("day")) };
}

/** Samme lokale dato, gitt klokkeslett (minutter fra midnatt) */
function atLocalTime(d: Date, minutes: number, tz: string): Date {
  const l = toLocal(d, tz);
  return localToUtc(l.y, l.m, l.d, Math.floor(minutes / 60), minutes % 60, tz);
}

function nextDayStart(d: Date, tz: string): Date {
  const l = toLocal(d, tz);
  const next = new Date(Date.UTC(l.y, l.m - 1, l.d + 1, 0, 0, 0));
  return localToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, tz);
}

/** Konverterer lokal veggklokke i tz til UTC (iterativ korreksjon for offset). */
function localToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  let guess = new Date(Date.UTC(y, m - 1, d, h, min, 0));
  for (let i = 0; i < 3; i++) {
    const l = toLocal(guess, tz);
    const diffMin = (l.y - y) * 525600 + (l.m - m) * 43800 + (l.d - d) * 1440 + (l.hour - h) * 60 + (l.minute - min);
    if (diffMin === 0) break;
    guess = new Date(guess.getTime() - diffMin * 60000);
  }
  return guess;
}

/**
 * Er en ny oppdeling verdt å gjennomføre?
 *
 * Brukes når siste butikk har avslått en gruppe og ingen enkeltbutikk kan ta hele.
 * Vi planlegger da på nytt mot dagens lager, uten butikkene som allerede har sagt nei
 * til denne ordren. Er noen linjer dekket av dem som står igjen, er det framgang: enten
 * en oppdeling på flere butikker, eller en butikk som ikke var kandidat sist.
 *
 * Dekker ingen noe, er det ingenting å hente og ordren må til et menneske.
 */
export function replanIsUseful(groups: Group[], _uncovered: LineItem[], _totalLines: number): boolean {
  return groups.reduce((n, g) => n + g.line_items.length, 0) > 0;
}

/**
 * Butikkene som skal få et nytt tilbud når admin trykker «Prøv ruting på nytt».
 *
 * Før så den nye rutingen bare på butikker som ennå ikke hadde fått tilbud. En butikk der fristen
 * hadde gått ut, ble aldri spurt igjen – selv om den var den eneste med varene (#1030, 03.11.2026:
 * «Ingen butikk har varene på lager», mens Strikkefryd hadde alt). Nå kommer alle som har lageret
 * i dag med, unntatt de som aktivt har sagt nei til akkurat denne ordren. Dem gir admin ordren
 * med «Gi ordren til butikk» hvis det skal være.
 *
 * REN logikk. Rekkefølgen er `qualifiedIds` sin (fordelingsregelen).
 */
export function storesToReoffer(qualifiedIds: string[], offers: Array<{ store_id: string; status: string }>): string[] {
  const utelatt = new Set(
    offers.filter((o) => ["declined", "pending", "offered", "accepted"].includes(o.status)).map((o) => o.store_id),
  );
  return qualifiedIds.filter((id) => !utelatt.has(id));
}

/** Butikker som selv har stengt, og om det er for lenge til at en betalt ordre kan vente på dem. */
export type Stengte = Map<string, { til: string; lenge: boolean }>;

/** Så lenge kan en ordre vente på en butikk som har stengt, før Garnly må avgjøre den. */
const MAKS_VENT_MS = 7 * 86_400_000;

/** Butikkene som har stengt «nå»: de der stengingen flytter fristen til et tilbud som sendes nå. REN logikk. */
export function finnStengte(butikker: Array<Fristbutikk & { id: string }>, na: Date): Stengte {
  const ut: Stengte = new Map();
  for (const b of butikker) {
    const f = svarfrist(na, b);
    if (f.stengt) ut.set(b.id, { til: b.closed_to!, lenge: f.frist.getTime() - na.getTime() > MAKS_VENT_MS });
  }
  return ut;
}

/** Rekkefølgen butikkene spørres i: de som har stengt, sist, og de som har stengt lenge, ikke. REN logikk. */
export function apneForst(ids: string[], stengte: Stengte): string[] {
  return [...ids.filter((id) => !stengte.has(id)), ...ids.filter((id) => stengte.get(id)?.lenge === false)];
}

/**
 * planGroups når noen butikker har stengt: kan de åpne levere alt, alene eller sammen, planlegges ordren på dem, og de stengte
 * står bare bakerst i køen. Ellers er alle med som før. `delbar` er kanDeles(land). REN logikk.
 */
export function planMedStengte(
  lines: LineItem[],
  coverage: Coverage[],
  storeOrder: string[],
  stengte: Stengte,
  delbar: boolean,
): { groups: Group[]; uncovered: LineItem[] } {
  const plan = (cov: Coverage[], rekkefolge: string[]) => {
    const p = planGroups(lines, cov, rekkefolge);
    return delbar ? p : helOrdre(p, lines);
  };
  if (!stengte.size) return plan(coverage, storeOrder);
  const sist = [...storeOrder.filter((id) => !stengte.has(id)), ...storeOrder.filter((id) => stengte.has(id))];
  const apne = plan(coverage.filter((c) => !stengte.has(c.store_id)), sist);
  if (!apne.groups.length || apne.uncovered.length) return plan(coverage, sist);
  const har = new Set(coverage.map((c) => `${c.store_id} ${c.product_id}`));
  for (const g of apne.groups) {
    g.candidates.push(...sist.filter((id) => stengte.has(id) && g.line_items.every((li) => har.has(`${id} ${li.product_id}`))));
  }
  return apne;
}

/**
 * Butikken som får en ny frist når fristen gikk ut og ingen andre har garnet (byggeplan §8.6): den som sist lot den gå ut, og
 * fortsatt har garnet. Bare for butikker med `holiday_deadlines`, og bare én gang per gruppe. Null når ordren skal til Garnly.
 * REN logikk.
 */
export function nyFristTil(
  tilbud: Array<{ store_id: string; status: string; deadline_at: string | null; extended_at: string | null; holiday_deadlines: boolean }>,
  qualifiedIds: string[],
  stengte: Stengte,
): string | null {
  if (tilbud.some((o) => o.extended_at)) return null;
  const kan = tilbud.filter((o) => o.status === "expired" && o.holiday_deadlines && qualifiedIds.includes(o.store_id) && !stengte.get(o.store_id)?.lenge);
  return kan.sort((a, b) => (b.deadline_at ?? "").localeCompare(a.deadline_at ?? ""))[0]?.store_id ?? null;
}

/** Landet Garnly selger fra når ordren ikke sier noe annet. */
export const HJEMLAND = "NO";

/**
 * Landet en ordre rutes i: leveringslandet (Shopify `countryCodeV2`), ellers Norge.
 *
 * Garnly sender aldri over tollgrensen (byggeplan §15b): en ordre tilbys bare butikker i samme land
 * som leveringsadressen. En ordre uten leveringsadresse (henting, bare gavekort) er Garnlys egen
 * og rutes i Norge, som alle ordrer gjorde før de danske butikkene kom.
 *
 * REN logikk.
 */
export function routingCountry(countryCode: string | null | undefined): string {
  const k = (countryCode ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(k) ? k : HJEMLAND;
}

/**
 * Kan butikken få tilbud om ordren? Brukes der rutingen omgås (admin gir ordren til en butikk)
 * og som sikring når en butikk godtar. Feil land er aldri riktig, heller ikke uten lagersjekk.
 *
 * REN logikk. `storeCountry` er `stores.country`; mangler den, regnes butikken som norsk.
 */
export function sammeLand(storeCountry: string | null | undefined, orderCountry: string | null | undefined): boolean {
  return routingCountry(storeCountry) === routingCountry(orderCountry);
}

/**
 * Sender butikken til leveringslandet? Eget land, eller et av landene i `stores.ship_countries`
 * (KreStoffer i Odense sender til EU-landene i sin fraktliste, byggeplan §15c). Bare land innenfor
 * samme tollområde står der; Garnly sender aldri over tollgrensen.
 *
 * REN logikk.
 */
export function senderTil(
  store: { country?: string | null; ship_countries?: string[] | null },
  orderCountry: string | null | undefined,
): boolean {
  const land = routingCountry(orderCountry);
  if (routingCountry(store.country) === land) return true;
  return (store.ship_countries ?? []).some((c) => (c ?? "").trim().toUpperCase() === land);
}

/**
 * Kan en ordre til dette landet deles på flere butikker? Bare i Norge (byggeplan §15c): utenfor
 * Norge må én butikk ha hele ordren, ellers eskaleres den. REN logikk.
 */
export function kanDeles(orderCountry: string | null | undefined): boolean {
  return routingCountry(orderCountry) === HJEMLAND;
}

/**
 * Planen for en ordre som ikke kan deles: én gruppe med alt, eller ingen gruppe og alt udekket.
 * REN logikk.
 */
export function helOrdre<T>(
  plan: { groups: Array<{ line_items: T[]; candidates: string[] }>; uncovered: T[] },
  lines: T[],
): { groups: Array<{ line_items: T[]; candidates: string[] }>; uncovered: T[] } {
  if (plan.groups.length === 1 && plan.uncovered.length === 0) return plan;
  return { groups: [], uncovered: lines };
}

/**
 * Nøkkelen i metafeltet garnly.stock_by_store: «NO:gid://shopify/Location/123». Kassasjekken
 * (shopify-app/extensions/parti-validering) teller bare lokasjoner i kundens land. REN logikk.
 */
export function lagerNokkel(storeCountry: string | null | undefined, locationId: string): string {
  return `${routingCountry(storeCountry)}:${locationId}`;
}

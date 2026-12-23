/**
 * store-yarn: garnet i butikkpanelet. Skriver ingenting.
 *
 *   POST { action: "oversikt", store_id }     → plaggene i appen, hva som selger i Garnly, og hva butikken bør ha mer av
 *   POST { action: "lager", store_id }        → det butikken har inne, farge for farge
 *   POST { action: "bilder", variants: [..] } → bildet av hver farge fra nettbutikken
 *   POST { action: "varianter", products: [..] } → Shopify-varianten til hver vare, så salgsrapporten kan vise bilder
 *   POST { action: "oppskriftbilder" }        → forsidene på oppskriftene
 *
 * Krever bruker-JWT. En butikkbruker får bare sin egen butikk, Garnly kan velge. Bare lageret til den ene butikken leses,
 * og salget er summen for hele Garnly, så svaret kan ikke si noe om hva en annen butikk har eller selger.
 *
 * Plaggene ligger i appens database (`shop_garments`, lagt inn på admin.garnly.no) og hentes med `shop_garments_list()`,
 * som bare gir det som er publisert, med appens offentlige anon-nøkkel: den samme som ligger i selve appen.
 */
import { adminClient, json, requireInternalSecret } from "../_shared/db.ts";
import { cors } from "../_shared/cors.ts";
import { gql } from "../_shared/shopify.ts";
import { idNr, type Lagervare, strikkDette } from "../_shared/strikk_dette.ts";
import { fargebilder, type Ordre, raad, SALGSDAGER, solgt } from "../_shared/yarn_sales.ts";

const APP_URL = "https://hhwovcjibwbcflkglxng.supabase.co";
const APP_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhod292Y2ppYndiY2Zsa2dseG5nIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA3MjAxNTAsImV4cCI6MjA4NjI5NjE1MH0.Fb_OKawzTRAGYGGk_D3iw2fTFt7cLmH5LOQAGzUxdRY";
/** Norge har sin egen nettbutikk uten garnet som bare KreStoffer har; det danske markedet har det. */
const NETTBUTIKKER = ["https://garnly.no", "https://garnly-knit.com/da-dk"];
const DAG = 86_400_000;
const UUID = /^[0-9a-f-]{36}$/i;

type Rad = Record<string, unknown>;
interface Vare {
  id: string;
  variant: string;
  produkt: string;
  garn: string;
  merke: string;
  farge: string;
}
const VAREFELT = "id, name, yarn_name, brand, color_code, color_name, shopify_product_id, shopify_variant_id";
const tilVare = (r: Rad): Vare => ({
  id: String(r.id),
  variant: idNr(r.shopify_variant_id),
  produkt: idNr(r.shopify_product_id),
  garn: String(r.yarn_name ?? r.name ?? ""),
  merke: String(r.brand ?? ""),
  farge: [r.color_code, r.color_name].filter(Boolean).join(" "),
});

async function fraAppen(sti: string, body?: unknown): Promise<Rad[]> {
  const res = await fetch(`${APP_URL}/rest/v1/${sti}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", apikey: APP_ANON_KEY, Authorization: `Bearer ${APP_ANON_KEY}` },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${sti} svarte ${res.status}`);
  const rader = await res.json();
  if (!Array.isArray(rader)) throw new Error(`${sti} ga ikke en liste`);
  return rader;
}

/** Det butikken har inne. Leses side for side: PostgREST gir høyst 1000 rader. */
async function hentLager(storeId: string): Promise<Array<Vare & { antall: number }>> {
  const ut: Array<Vare & { antall: number }> = [];
  for (let fra = 0;; fra += 1000) {
    const { data, error } = await adminClient().from("inventory")
      .select(`qty, products!inner(${VAREFELT})`)
      .eq("store_id", storeId).gt("qty", 0).eq("products.active", true)
      .order("product_id").range(fra, fra + 999);
    if (error) throw new Error(`inventory: ${error.message}`);
    for (const r of data ?? []) ut.push({ ...tilVare(r.products as unknown as Rad), antall: r.qty });
    if ((data ?? []).length < 1000) return ut;
  }
}

/** Ordrene i hele Garnly de siste 90 dagene: bare vare, antall og alder. Aldri kunden eller hvem som solgte. */
async function hentSalg(): Promise<{ ordrer: Ordre[]; varer: Map<string, Vare>; idar: string[] }> {
  const db = adminClient();
  const naa = Date.now();
  const rader: Array<{ created_at: string; id: string; routing_groups: Array<{ line_items: Rad[] }> }> = [];
  for (let fra = 0;; fra += 1000) {
    const { data, error } = await db.from("routing_orders").select("id, created_at, routing_groups(line_items)")
      .eq("is_test", false).neq("status", "cancelled").gte("created_at", new Date(naa - SALGSDAGER * DAG).toISOString())
      .order("created_at").order("id").range(fra, fra + 999);
    if (error) throw new Error(`routing_orders: ${error.message}`);
    rader.push(...(data ?? []) as typeof rader);
    if ((data ?? []).length < 1000) break;
  }
  const linjer = (r: typeof rader[number]) => r.routing_groups.flatMap((g) => (Array.isArray(g.line_items) ? g.line_items : []));
  const varer = await hentVarer([...new Set(rader.flatMap(linjer).map((l) => String(l.product_id ?? "")))].filter(Boolean));
  const ordrer = rader.map((r) => {
    const m = new Map<string, number>();
    for (const l of linjer(r)) {
      const variant = varer.get(String(l.product_id))?.variant;
      const n = Number(l.qty) || 0;
      if (variant && n > 0) m.set(variant, (m.get(variant) ?? 0) + n);
    }
    return { dager: Math.floor((naa - Date.parse(r.created_at)) / DAG), linjer: m };
  });
  return { ordrer, varer, idar: rader.map((r) => r.id) };
}

async function hentVarer(ider: string[]): Promise<Map<string, Vare>> {
  const ut = new Map<string, Vare>();
  for (let i = 0; i < ider.length; i += 100) {
    const { data, error } = await adminClient().from("products").select(VAREFELT).in("id", ider.slice(i, i + 100));
    if (error) throw new Error(`products: ${error.message}`);
    for (const r of data ?? []) ut.set(r.id, tilVare(r));
  }
  return ut;
}

/** Ordrer der kunden ville ha en farge denne butikken ikke hadde nok av (vare → antall ordrer). */
async function hentSpurt(storeId: string, idar: string[]): Promise<Map<string, number>> {
  const { data, error } = await adminClient().from("missed_lines").select("product_id, routing_order_id")
    .eq("store_id", storeId).gte("created_at", new Date(Date.now() - SALGSDAGER * DAG).toISOString()).limit(1000);
  if (error) throw new Error(`missed_lines: ${error.message}`);
  const gjelder = new Set(idar);
  const per = new Map<string, Set<string>>();
  for (const r of data ?? []) {
    if (gjelder.has(r.routing_order_id)) per.set(r.product_id, (per.get(r.product_id) ?? new Set()).add(r.routing_order_id));
  }
  return new Map([...per].map(([vare, s]) => [vare, s.size]));
}

async function oversikt(storeId: string) {
  const [rader, lager, salg] = await Promise.all([fraAppen("rpc/shop_garments_list", {}), hentLager(storeId), hentSalg()]);
  const spurt = await hentSpurt(storeId, salg.idar);
  const inne: Lagervare[] = lager.map((v) => ({ variant: v.variant, antall: v.antall }));
  const har = new Map(lager.map((v) => [v.variant, v.antall]));
  const plagg = strikkDette(rader, inne);
  const s = solgt(plagg, salg.ordrer);
  const vareAv = new Map([...salg.varer.values()].map((v) => [v.variant, v]));
  const farger = Object.fromEntries(Object.entries(s.farger).map(([variant, f]) => {
    const v = vareAv.get(variant)!;
    return [variant, { ...f, garn: v.garn, merke: v.merke, farge: v.farge, har: har.get(variant) ?? 0, spurt: spurt.get(v.id) ?? 0 }];
  }));
  return { dager: SALGSDAGER, plagg: plagg.map((p) => ({ ...p, solgt: s.plagg[p.id] ?? 0 })), farger, raad: raad(s.farger, har) };
}

/** Garn for garn. Tomme farger er bare med når de har solgt i Garnly, ellers er det for mange til at noen ser dem. */
async function lageret(storeId: string) {
  const [lager, salg] = await Promise.all([hentLager(storeId), hentSalg()]);
  const noster = new Map<string, number>();
  for (const o of salg.ordrer) for (const [v, n] of o.linjer) noster.set(v, (noster.get(v) ?? 0) + n);
  const inne = new Set(lager.map((v) => v.variant));
  const tomme = [...salg.varer.values()].filter((v) => v.variant && !inne.has(v.variant)).map((v) => ({ ...v, antall: 0 }));
  const garn = new Map<string, { garn: string; merke: string; solgt: number; farger: Array<[string, string, number, number]> }>();
  for (const v of [...lager, ...tomme]) {
    const g = garn.get(v.produkt) ?? { garn: v.garn, merke: v.merke, solgt: 0, farger: [] };
    const n = noster.get(v.variant) ?? 0;
    g.solgt += n;
    g.farger.push([v.variant, v.farge, v.antall, n]);
    garn.set(v.produkt, g);
  }
  const ut = [...garn.values()].sort((a, b) => b.solgt - a.solgt || a.garn.localeCompare(b.garn, "nb"));
  for (const g of ut) g.farger.sort((a, b) => b[3] - a[3] || a[1].localeCompare(b[1], "nb", { numeric: true }));
  return { garn: ut };
}

let katalog: { at: number; bilder: Map<string, string> } | null = null;

async function hentKatalog(): Promise<Map<string, string>> {
  if (katalog && Date.now() - katalog.at < 30 * 60_000) return katalog.bilder;
  const svar = await Promise.allSettled(NETTBUTIKKER.map(async (url) => {
    const alle: unknown[] = [];
    for (let side = 1; side <= 10; side++) {
      const res = await fetch(`${url}/products.json?limit=250&page=${side}`, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`${url} svarte ${res.status}`);
      const p = (await res.json()).products ?? [];
      alle.push(...p);
      if (p.length < 250) break;
    }
    return fargebilder(alle);
  }));
  const bilder = new Map<string, string>();
  for (const s of svar) {
    if (s.status === "fulfilled") for (const [k, v] of s.value) bilder.has(k) || bilder.set(k, v);
    else console.error("[store-yarn] katalogen", s.reason);
  }
  if (svar.every((s) => s.status === "fulfilled")) katalog = { at: Date.now(), bilder };
  return bilder;
}

/** Fargene nettbutikken ikke viser (tatt av salg etter at ordren kom), slås opp i Shopify. */
async function fraShopify(varianter: string[]): Promise<Array<[string, string]>> {
  const data = await gql<{ nodes: Array<Rad | null> }>(
    `query($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id
      media(first: 1) { nodes { ... on MediaImage { image { url } } } }
      product { featuredMedia { ... on MediaImage { image { url } } } } } } }`,
    { ids: varianter.map((v) => `gid://shopify/ProductVariant/${v}`) },
  );
  return data.nodes.flatMap((n): Array<[string, string]> => {
    // deno-lint-ignore no-explicit-any
    const v = n as any;
    const url = v?.media?.nodes?.[0]?.image?.url ?? v?.product?.featuredMedia?.image?.url;
    return url ? [[idNr(v.id), url]] : [];
  });
}

async function hentBilder(varianter: string[]) {
  const alle = await hentKatalog();
  const bilder: Record<string, string> = {};
  for (const v of varianter) if (alle.has(v)) bilder[v] = alle.get(v)!;
  const mangler = varianter.filter((v) => !bilder[v]).slice(0, 50);
  if (mangler.length) {
    try {
      for (const [v, url] of await fraShopify(mangler)) bilder[v] = url;
    } catch (e) {
      console.error("[store-yarn] bilder fra Shopify", e);
    }
  }
  return { bilder };
}

async function oppskriftbilder() {
  const rader = await fraAppen("store_items?select=title,cover_url&is_active=eq.true&cover_url=not.is.null&limit=1000");
  return { bilder: rader.map((r) => [String(r.title ?? "").replace(/\s+by\s+.*$/i, "").trim(), r.cover_url]) };
}

Deno.serve(async (req) => {
  const CORS = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, melding: "method not allowed" }, 405, CORS);

  const body = await req.json().catch(() => ({}));
  const svar = (b: Rad) => json({ ok: true, ...b }, 200, CORS);
  const intern = !requireInternalSecret(req); // Garnlys egen kontroll fra databasen (call_edge_function)
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt && !intern) return json({ ok: false, melding: "ikke innlogget" }, 401, CORS);
  let butikker: string[] = [], garnly = intern;
  if (!intern) {
    const db = adminClient();
    const { data: auth, error: authErr } = await db.auth.getUser(jwt);
    if (authErr || !auth?.user) return json({ ok: false, melding: "ikke innlogget" }, 401, CORS);
    const [medlem, admin] = await Promise.all([
      db.from("store_users").select("store_id").eq("user_id", auth.user.id),
      db.from("garnly_admins").select("user_id").eq("user_id", auth.user.id).maybeSingle(),
    ]);
    butikker = (medlem.data ?? []).map((m) => m.store_id);
    garnly = !!admin.data;
    if (!butikker.length && !garnly) return json({ ok: false, melding: "Ingen tilgang" }, 403, CORS);
  }

  try {
    if (body?.action === "bilder") {
      const v = (Array.isArray(body.variants) ? body.variants : []).map(idNr).filter(Boolean).slice(0, 300);
      return svar(await hentBilder([...new Set<string>(v)]));
    }
    if (body?.action === "varianter") {
      const ider = (Array.isArray(body.products) ? body.products : []).filter((p: unknown) => typeof p === "string" && UUID.test(p)).slice(0, 100);
      return svar({ varianter: Object.fromEntries([...await hentVarer(ider)].map(([id, v]) => [id, v.variant])) });
    }
    if (body?.action === "oppskriftbilder") return svar(await oppskriftbilder());

    const storeId = body?.store_id;
    if (typeof storeId !== "string" || !UUID.test(storeId)) return json({ ok: false, melding: "store_id mangler" }, 400, CORS);
    if (!garnly && !butikker.includes(storeId)) return json({ ok: false, melding: "Ingen tilgang til denne butikken" }, 403, CORS);
    if (body.action === "lager") return svar(await lageret(storeId));
    if (body.action === "oversikt") return svar(await oversikt(storeId));
    return json({ ok: false, melding: "ukjent handling" }, 400, CORS);
  } catch (e) {
    console.error("[store-yarn]", body?.action, e);
    return json({ ok: false, melding: "Fikk ikke hentet garnet. Prøv igjen om litt." }, 502, CORS);
  }
});

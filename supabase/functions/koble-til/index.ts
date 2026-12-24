/**
 * koble-til: butikken kobler til lageret sitt selv (058, markedsplass trinn 1, del 4).
 *
 *   POST { token, handling: "status" }
 *   POST { token, handling: "woo_start", url }              → { url } der butikken godkjenner på sin egen side
 *   POST { token, handling: "regneark", filnavn, innhold }  → fila i base64; svaret sier hvilke linjer som ikke kunne leses
 *   POST ?svar=woo                                          ← WooCommerce sender nøkkelen hit etter godkjenningen
 *
 * `token` er lenken Garnly laget i admin. En butikk som er i gang med regneark, bruker innloggingen i panelet i stedet
 * (bruker-JWT og store_id), og kan bare se status og laste opp.
 *
 * Alt her gjelder butikker laget med create_store_connection. De slås aldri på herfra: active settes av Garnly.
 * Svarene er koder. Teksten butikken leser, ligger i panel/koble-til.js.
 */
import { adminClient, audit, json } from "../_shared/db.ts";
import { cors } from "../_shared/cors.ts";
import { hashToken, newToken } from "../_shared/tokens.ts";
import { AdapterError } from "../_shared/adapters/types.ts";
import { lesWoo, type WooNokkel } from "../_shared/adapters/woocommerce.ts";
import { butikkUrl, lesTilbakekall, wooLenke } from "../_shared/koble_til.ts";
import { ArkError, type ArkSvar, lesArk } from "../_shared/regneark.ts";
import { matchLines } from "../_shared/matching.ts";
import type { ProductRow, StockLine, StoreRow } from "../_shared/types.ts";

const PANEL = (Deno.env.get("PANEL_URL") ?? "https://shopadmin.garnly.no").replace(/\/$/, "");
const MAKS_FIL = 5 * 1024 * 1024;
const MAKS_LINJER = 100_000;
const VISTE_FEIL = 50;

interface Kobling {
  store_id: string;
  token_expires_at: string;
  status: string;
  system: string | null;
  shop_url: string | null;
  message: string | null;
  counts: Record<string, number> | null;
  connected_at: string | null;
  updated_at: string;
}
interface Tilgang {
  store: StoreRow;
  kobling: Kobling | null;
  innlogget: string | null;
}

Deno.serve(async (req) => {
  const CORS = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, kode: "metode" }, 405, CORS);
  if (Number(req.headers.get("content-length") ?? 0) > MAKS_FIL * 1.4 + 10_000) return json({ ok: false, kode: "for_stort" }, 413, CORS);
  const body = await req.json().catch(() => null);
  if (new URL(req.url).searchParams.get("svar") === "woo") return await wooSvar(body);

  const t = await finnTilgang(req, body ?? {});
  if (typeof t === "string") return json({ ok: false, kode: t }, t === "ingen_tilgang" ? 403 : 404, CORS);
  switch (body.handling) {
    case "status":
      return json({ ok: true, ...(await status(t)) }, 200, CORS);
    case "woo_start": {
      const r = await wooStart(t, body.url);
      return json(r, r.ok ? 200 : 422, CORS);
    }
    case "regneark": {
      const r = await regneark(t, body);
      return json(r, r.ok ? 200 : 422, CORS);
    }
    default:
      return json({ ok: false, kode: "ukjent_handling" }, 400, CORS);
  }
});

async function finnTilgang(req: Request, body: Record<string, unknown>): Promise<Tilgang | "ugyldig_lenke" | "utlopt_lenke" | "ingen_tilgang"> {
  const db = adminClient();
  if (typeof body.token === "string" && body.token) {
    const { data } = await db.from("store_connections").select("*, stores!inner(*)").eq("token_hash", await hashToken(body.token)).maybeSingle();
    if (!data) return "ugyldig_lenke";
    const { stores: store, ...kobling } = data as unknown as Kobling & { stores: StoreRow };
    if (Date.parse(kobling.token_expires_at) < Date.now()) return "utlopt_lenke";
    return { store, kobling, innlogget: null };
  }
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || typeof body.store_id !== "string") return "ingen_tilgang";
  const { data: auth } = await db.auth.getUser(jwt);
  if (!auth?.user) return "ingen_tilgang";
  const { data: hører } = await db.from("store_users").select("store_id").eq("user_id", auth.user.id).eq("store_id", body.store_id).maybeSingle();
  if (!hører) return "ingen_tilgang";
  const { data: store } = await db.from("stores").select("*").eq("id", body.store_id).single();
  // Innloggingen er bare for å laste opp et nytt regneark. En butikk med kasse skal ikke kunne bytte den ut her.
  if (!store || store.pos_system !== "csv") return "ingen_tilgang";
  const { data: kobling } = await db.from("store_connections").select("*").eq("store_id", store.id).maybeSingle();
  return { store: store as StoreRow, kobling: kobling as Kobling | null, innlogget: auth.user.email ?? auth.user.id };
}

async function status(t: Tilgang) {
  const { data: fil } = await adminClient().from("store_stock_files").select("file_name, uploaded_at").eq("store_id", t.store.id).maybeSingle();
  const k = t.kobling;
  return {
    navn: t.store.name,
    land: t.store.country,
    status: k?.status ?? "koblet",
    system: k?.system ?? t.store.pos_system,
    adresse: k?.shop_url ?? null,
    feil: k?.message ?? null,
    tall: k?.counts ?? null,
    endret: k?.updated_at ?? null,
    fil: fil ? { navn: fil.file_name, tid: fil.uploaded_at } : null,
  };
}

/** En butikk i drift kan fornye nøkkelen eller laste opp på nytt, men aldri bytte til et annet system eller en annen nettbutikk. */
function laast(t: Tilgang, system: "woocommerce" | "csv", url?: string): boolean {
  if (!t.store.active) return false;
  return t.store.pos_system !== system || (url !== undefined && t.store.pos_config.shop_url !== url);
}

async function oppdater(storeId: string, felt: Record<string, unknown>) {
  const { error } = await adminClient().from("store_connections").update({ ...felt, updated_at: new Date().toISOString() }).eq("store_id", storeId);
  if (error) throw new Error("store_connections: " + error.message);
}

// ---- WooCommerce ---------------------------------------------------------------------------------

async function wooStart(t: Tilgang, inn: unknown): Promise<{ ok: boolean; kode?: string; url?: string }> {
  if (!t.kobling) return { ok: false, kode: "ingen_tilgang" };
  const skrevet = butikkUrl(inn);
  if (!skrevet) return { ok: false, kode: "ugyldig_adresse" };
  const funnet = await finnWoo(skrevet);
  if (!funnet.ok) return funnet;
  if (laast(t, "woocommerce", funnet.url)) return { ok: false, kode: "i_drift" };

  const state = newToken();
  await oppdater(t.store.id, {
    status: "godkjennes", system: "woocommerce", shop_url: funnet.url, message: null, counts: null,
    state_hash: await hashToken(state), state_expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });
  const mottak = `${Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "")}/functions/v1/koble-til?svar=woo`;
  return { ok: true, url: wooLenke({ shopUrl: funnet.url!, state, retur: `${PANEL}/koble-til.html`, mottak }) };
}

/** Finnes WooCommerce på adressen? Følger omdirigeringer selv, så hvert steg sjekkes som en vanlig adresse ute på nettet. */
async function finnWoo(start: string): Promise<{ ok: boolean; kode?: string; url?: string }> {
  let url = start;
  for (let i = 0; i < 4; i++) {
    let res: Response;
    try {
      res = await fetch(`${url}/wp-json/`, { redirect: "manual", headers: { Accept: "application/json", "User-Agent": "Garnly Sync" }, signal: AbortSignal.timeout(20_000) });
    } catch {
      return { ok: false, kode: "svarer_ikke" };
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      const til = butikkUrl(new URL(res.headers.get("location") ?? "", `${url}/wp-json/`).toString());
      if (!til || til === url) return { ok: false, kode: "ikke_woocommerce" };
      url = til;
      continue;
    }
    const data = res.ok ? await res.json().catch(() => null) : (await res.body?.cancel(), null);
    const rom = (data as { namespaces?: unknown } | null)?.namespaces;
    return Array.isArray(rom) && rom.includes("wc/v3") ? { ok: true, url } : { ok: false, kode: res.status >= 500 ? "svarer_ikke" : "ikke_woocommerce" };
  }
  return { ok: false, kode: "ikke_woocommerce" };
}

/** Nøkkelen fra WooCommerce. Alt annet enn 200 gjør at WooCommerce sletter den igjen. */
async function wooSvar(body: unknown): Promise<Response> {
  const s = lesTilbakekall(body);
  if (typeof s === "string") return json({ ok: false, kode: s }, s === "ugyldig" ? 400 : 403);
  const db = adminClient();
  // Tilstanden brukes opp i samme oppdatering som den sjekkes, så to like svar ikke kan komme gjennom.
  const { data } = await db.from("store_connections")
    .update({ state_hash: null, state_expires_at: null, status: "leser", updated_at: new Date().toISOString() })
    .eq("state_hash", await hashToken(s.state)).gt("state_expires_at", new Date().toISOString()).eq("status", "godkjennes")
    .select("store_id, shop_url");
  const k = data?.[0];
  if (!k) return json({ ok: false, kode: "ukjent_tilkobling" }, 403);
  try {
    const { error } = await db.rpc("set_store_key", { p_store: k.store_id, p_key: JSON.stringify({ key: s.key, secret: s.secret }) });
    if (error) throw new Error(error.message);
    const { data: b } = await db.from("stores").select("pos_config").eq("id", k.store_id).single();
    const { error: e2 } = await db.from("stores").update({ pos_system: "woocommerce", pos_config: { ...(b?.pos_config ?? {}), shop_url: k.shop_url } }).eq("id", k.store_id);
    if (e2) throw new Error(e2.message);
  } catch (e) {
    console.error("[koble-til] nøkkelen ble ikke lagret:", e instanceof Error ? e.message : e);
    await oppdater(k.store_id, { status: "feil", message: "ikke_lagret" });
    return json({ ok: false, kode: "ikke_lagret" }, 500);
  }
  // Vi leser varene etterpå: nettbutikken venter på dette svaret, og noen tåler ikke et kall tilbake imens.
  const lesing = lesNettbutikk(k.store_id, k.shop_url!, { key: s.key, secret: s.secret });
  // @ts-ignore EdgeRuntime finnes i Supabase Edge Functions
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(lesing);
  return json({ ok: true });
}

async function lesNettbutikk(storeId: string, shopUrl: string, n: WooNokkel) {
  try {
    await new Promise((r) => setTimeout(r, 2000));
    const { lines, utenTelling } = await lesWoo(shopUrl, n);
    await ferdig(storeId, lines, utenTelling);
  } catch (e) {
    const st = e instanceof AdapterError ? e.status : undefined;
    console.error("[koble-til] lesing feilet:", e instanceof Error ? e.message : e);
    await oppdater(storeId, { status: "feil", message: st === 401 || st === 403 ? "nokkel" : "lesing_feilet" }).catch(() => {});
  }
}

// ---- Regneark ------------------------------------------------------------------------------------

async function regneark(t: Tilgang, body: Record<string, unknown>) {
  if (laast(t, "csv")) return { ok: false, kode: "i_drift" };
  let ark: ArkSvar;
  try {
    const b = atob(String(body.innhold ?? ""));
    if (!b.length) return { ok: false, kode: "tomt" };
    if (b.length > MAKS_FIL) return { ok: false, kode: "for_stort" };
    ark = await lesArk(Uint8Array.from(b, (c) => c.charCodeAt(0)));
  } catch (e) {
    return { ok: false, kode: e instanceof ArkError ? e.kode : "kan_ikke_leses" };
  }
  const feil = { feil: ark.feil.slice(0, VISTE_FEIL), antall_feil: ark.feil.length };
  // Ingenting lagres når ingen linjer kunne leses, så en gal fil ikke tømmer lageret fra forrige gang.
  if (!ark.lines.length) return { ok: false, kode: ark.feil[0]?.hva === "mangler_kolonner" ? "mangler_kolonner" : "ingen_linjer", ...feil };
  if (ark.lines.length > MAKS_LINJER) return { ok: false, kode: "for_stort" };

  const db = adminClient();
  const { error } = await db.from("store_stock_files").upsert({
    store_id: t.store.id, file_name: String(body.filnavn ?? "regneark").slice(0, 200), lines: ark.lines,
    uploaded_at: new Date().toISOString(), uploaded_by: t.innlogget ?? "lenke",
  });
  if (error) throw new Error("store_stock_files: " + error.message);
  if (t.store.pos_system !== "csv") {
    const { error: e2 } = await db.from("stores").update({ pos_system: "csv" }).eq("id", t.store.id);
    if (e2) throw new Error("stores: " + e2.message);
  }
  if (t.kobling) await oppdater(t.store.id, { system: "csv", shop_url: null, state_hash: null });
  const tall = await ferdig(t.store.id, ark.lines, ark.feil.length);
  return { ok: true, tall, ...feil };
}

// ---- Felles --------------------------------------------------------------------------------------

/** Teller opp og melder fra. Bare strekkode teller som treff, slik synken gjør for disse butikkene. */
async function ferdig(storeId: string, lines: StockLine[], utenTelling: number) {
  const db = adminClient();
  const { matched } = matchLines(lines, await produkter(), new Map(), true);
  const tall = {
    lest: lines.length,
    med_strekkode: lines.filter((l) => l.ean).length,
    uten_telling: utenTelling,
    hos_garnly: new Set(matched.map((m) => m.product.id)).size,
  };
  await oppdater(storeId, lines.length
    ? { status: "koblet", message: null, counts: tall, connected_at: new Date().toISOString() }
    : { status: "feil", message: "ingen_telling", counts: tall });
  await audit("store", storeId, "self_connected", tall);
  return tall;
}

/** Garnfargene Garnly selger. 1000 rader per kall. */
async function produkter(): Promise<ProductRow[]> {
  const ut: ProductRow[] = [];
  for (let fra = 0;; fra += 1000) {
    const { data, error } = await adminClient().from("products").select("*").eq("active", true).eq("exclude_from_sync", false).order("id").range(fra, fra + 999);
    if (error) throw new Error("products: " + error.message);
    ut.push(...((data ?? []) as ProductRow[]));
    if (!data || data.length < 1000) return ut;
  }
}

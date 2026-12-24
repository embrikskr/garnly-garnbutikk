/**
 * WooCommerce (REST API v3, bare lesing).
 *
 * pos_config: { "shop_url": "https://butikken.no" }. Nøkkelen butikken godkjente, ligger i Vault (get_store_key, 058).
 *
 * En vare butikken ikke teller, er aldri med: `manage_stock` må være true på varen selv. Arver varianten lageret fra
 * produktet («parent»), er antallet delt mellom fargene, og da vet ingen hvor mange som finnes av hver farge.
 *
 * Feltnavnene er fra WooCommerce sin dokumentasjon (24.12.2026). IKKE prøvd mot en ekte butikk ennå.
 */
import type { StockLine, StoreRow } from "../types.ts";
import { AdapterError, borProveIgjen, dekodHtml, normalizeEan, type PosAdapter, sleep } from "./types.ts";
import { adminClient } from "../db.ts";

export interface WooNokkel {
  key: string;
  secret: string;
}
export interface WooSvar {
  lines: StockLine[];
  utenTelling: number;
}
type Hent = (url: string, init?: RequestInit) => Promise<Response>;

const PER_SIDE = 100;
const SAMTIDIG = 4;
const TIDSFRIST_MS = 30_000;

// Før WooCommerce 9.2 fantes ikke feltet for strekkode, og butikkene brukte utvidelser som lagrer den i meta_data.
const STREKKODE_META = ["_global_unique_id", "_alg_ean", "_wpm_gtin_code", "_ts_gtin", "_ean", "_barcode"];
const FARGE = /farge|farve|färg|colou?r|farbe|kleur|couleur/i;

// deno-lint-ignore no-explicit-any
type Rad = Record<string, any>;

/** Én GET mot butikken. 401/403 prøves aldri på nytt: en feil nøkkel blir ikke riktig av å spørre igjen. */
export async function wooGet(shopUrl: string, sti: string, n: WooNokkel, hent: Hent = fetch, ventMs = 2000): Promise<Rad[]> {
  const url = `${shopUrl}/wp-json/wc/v3${sti}`;
  for (let forsok = 1;; forsok++) {
    let res: Response | null = null;
    try {
      // `manual`: nøkkelen skal aldri følge med til en annen adresse.
      res = await hent(url, {
        headers: { Authorization: "Basic " + btoa(`${n.key}:${n.secret}`), Accept: "application/json", "User-Agent": "Garnly Sync" },
        redirect: "manual",
        signal: AbortSignal.timeout(TIDSFRIST_MS),
      });
    } catch {
      if (forsok >= 3) throw new AdapterError("Nettbutikken svarer ikke", 504);
    }
    if (res?.ok) {
      const data = await res.json().catch(() => null);
      if (Array.isArray(data)) return data;
      throw new AdapterError("Nettbutikken svarte med noe annet enn WooCommerce", 502);
    }
    if (res) {
      await res.body?.cancel();
      if (res.status === 401 || res.status === 403) throw new AdapterError("Nøkkelen til nettbutikken virker ikke. Butikken må koble til på nytt", res.status);
      if (res.status >= 300 && res.status < 400) throw new AdapterError("Nettbutikken har flyttet til en annen adresse. Butikken må koble til på nytt", 301);
      if (!borProveIgjen(res.status) || forsok >= 3) throw new AdapterError(`Nettbutikken svarte med feil ${res.status}`, res.status);
    }
    await sleep(ventMs * forsok);
  }
}

async function alleSider(shopUrl: string, sti: string, n: WooNokkel, hent?: Hent, ventMs?: number): Promise<Rad[]> {
  const ut: Rad[] = [];
  for (let side = 1; side <= 1000; side++) {
    const rader = await wooGet(shopUrl, `${sti}${sti.includes("?") ? "&" : "?"}per_page=${PER_SIDE}&page=${side}&orderby=id&order=asc`, n, hent, ventMs);
    ut.push(...rader);
    if (rader.length < PER_SIDE) return ut;
  }
  throw new AdapterError("Nettbutikken har for mange sider med varer");
}

/** Mange små butikker har strekkoden som varenummer. Den godtas bare når kontrollsifferet stemmer. */
export function gyldigGtin(v: unknown): boolean {
  const s = String(v ?? "").trim();
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  const sum = [...s.slice(0, -1)].reverse().reduce((n, c, i) => n + Number(c) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(s.at(-1));
}

export function wooLinje(p: Rad, forelder?: Rad): StockLine | null {
  if (p.manage_stock !== true) return null;
  const antall = Number(p.stock_quantity ?? 0);
  const valg = (p.attributes ?? []) as Array<{ name?: string; option?: string }>;
  const farge = forelder ? (valg.find((a) => FARGE.test(a.name ?? "")) ?? valg[0])?.option ?? null : null;
  const garn = dekodHtml(String((forelder ?? p).name ?? "")).trim() || null;
  const meta = (p.meta_data ?? []) as Array<{ key?: string; value?: unknown }>;
  const ean = [p.global_unique_id, ...STREKKODE_META.map((k) => meta.find((m) => m.key === k)?.value)].map(normalizeEan).find(Boolean) ??
    (gyldigGtin(p.sku) ? normalizeEan(p.sku) : null);
  const tillegg = valg.map((a) => a.option).filter(Boolean).join(" ");
  return {
    ean,
    sku: p.sku ? String(p.sku) : null,
    name: forelder && garn ? dekodHtml(`${garn} ${tillegg}`.trim()) : garn,
    qty: Number.isFinite(antall) ? Math.max(0, Math.floor(antall)) : 0,
    external_id: `w:${p.id}`,
    yarn: forelder ? garn : null,
    color: farge ? dekodHtml(farge) : null,
    brand: (forelder ?? p).brands?.[0]?.name ?? null,
  };
}

export async function lesWoo(shopUrl: string, n: WooNokkel, hent?: Hent, ventMs?: number): Promise<WooSvar> {
  const produkter = await alleSider(shopUrl, "/products?status=publish", n, hent, ventMs);
  const lines: StockLine[] = [];
  let utenTelling = 0;
  const ta = (p: Rad, forelder?: Rad) => {
    const l = wooLinje(p, forelder);
    if (l) lines.push(l);
    else utenTelling++;
  };
  const medVarianter: Rad[] = [];
  for (const p of produkter) {
    if (p.type === "simple") ta(p);
    else if (p.type === "variable") medVarianter.push(p);
  }
  // WooCommerce gir variantene ett produkt om gangen. Fire samtidig holder tiden nede uten å tynge nettbutikken.
  let neste = 0;
  await Promise.all(Array.from({ length: SAMTIDIG }, async () => {
    while (neste < medVarianter.length) {
      const p = medVarianter[neste++];
      for (const v of await alleSider(shopUrl, `/products/${Number(p.id)}/variations?status=publish`, n, hent, ventMs)) ta(v, p);
    }
  }));
  return { lines, utenTelling };
}

export async function wooNokkel(storeId: string): Promise<WooNokkel> {
  const { data, error } = await adminClient().rpc("get_store_key", { p_store: storeId });
  if (error) throw new AdapterError(`Nøkkelen kunne ikke hentes: ${error.message}`);
  if (!data) throw new AdapterError("Butikken har ikke koblet til nettbutikken sin");
  return JSON.parse(data as string) as WooNokkel;
}

export const wooAdapter: PosAdapter = {
  system: "woocommerce",
  async fetchStock(store: StoreRow): Promise<StockLine[]> {
    const url = String(store.pos_config.shop_url ?? "");
    if (!url) throw new AdapterError(`Butikk ${store.name}: pos_config.shop_url mangler`);
    return (await lesWoo(url, await wooNokkel(store.id))).lines;
  },
  async fetchStockFor(store, secrets, eans) {
    const want = new Set(eans);
    const m = new Map<string, number>();
    for (const l of await this.fetchStock(store, secrets)) if (l.ean && want.has(l.ean)) m.set(l.ean, (m.get(l.ean) ?? 0) + l.qty);
    return m;
  },
};

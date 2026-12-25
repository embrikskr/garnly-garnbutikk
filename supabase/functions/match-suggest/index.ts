/**
 * match-suggest: forslag til kobling for varer sync-store ikke koblet (055, markedsplass trinn 1).
 *
 *   { "store_id": "<uuid>" }              – én butikk (cron hver natt, ett kall per butikk)
 *   {}                                    – alle aktive etter hverandre; går ut på tid med dagens tre butikker
 *   { "store_id": "...", "dry_run": true, "wait": true }  – regn ut, lagre ingenting
 *   { "store_id": "...", "dry_run": true, "wait": true, "names": true }  – ta med listen over koblet garn der
 *                                           navnet i kassa sier noe annet (checkNames). Uten den logges bare antallet
 *
 * Leser lageret fra kassa på samme måte som sync-store, men skriver bare til match_items: aldri lager,
 * aldri Shopify, aldri product_aliases. Et ja gis på admin.garnly.no (accept_matches).
 *
 * Auth: x-cron-secret.
 */
import { adminClient, json, requireInternalSecret } from "../_shared/db.ts";
import { getAdapter } from "../_shared/adapters/index.ts";
import { kunStrekkode, matchLines } from "../_shared/matching.ts";
import { checkNames, suggestLines } from "../_shared/match_suggest.ts";
import type { ProductRow, StoreRow } from "../_shared/types.ts";

Deno.serve(async (req) => {
  const nei = requireInternalSecret(req);
  if (nei) return nei;
  const body = await req.json().catch(() => ({}));
  const db = adminClient();
  let q = db.from("stores").select("*").in("pos_system", ["duell", "mystore", "csv", "shopify", "woocommerce"]);
  q = body.store_id ? q.eq("id", body.store_id) : q.eq("active", true);
  const { data: stores, error } = await q;
  if (error) return json({ error: error.message }, 500);

  const work = (async () => {
    const products = await alleProdukter();
    const results: Record<string, unknown>[] = [];
    for (const store of (stores ?? []) as StoreRow[]) {
      try {
        results.push(await suggestFor(store, products, !!body.dry_run, !!body.names));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[match-suggest ${store.name}]`, msg);
        results.push({ store: store.name, error: msg });
      }
    }
    console.log("[match-suggest]", JSON.stringify(results));
    return results;
  })();
  // @ts-ignore EdgeRuntime finnes i Supabase Edge Functions
  if (!body.wait && typeof EdgeRuntime !== "undefined") {
    // @ts-ignore
    EdgeRuntime.waitUntil(work.catch((e: unknown) => console.error("match-suggest bakgrunnsfeil:", e)));
    return json({ started: stores?.length ?? 0, background: true });
  }
  return json({ results: await work });
});

/** Alle Garnlys garnfarger, også de som ikke er åpnet for salg. 1000 rader per kall. */
async function alleProdukter(): Promise<ProductRow[]> {
  const db = adminClient();
  const out: ProductRow[] = [];
  for (let from = 0;; from += 1000) {
    const { data, error } = await db.from("products").select("*").eq("exclude_from_sync", false).order("id").range(from, from + 999);
    if (error) throw new Error("products: " + error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

async function suggestFor(store: StoreRow, all: ProductRow[], dryRun: boolean, listNames: boolean) {
  const db = adminClient();
  const { data: sec } = await db.from("store_secrets").select("secrets").eq("store_id", store.id).maybeSingle();
  const lines = await getAdapter(store.pos_system).fetchStock(store, (sec?.secrets ?? {}) as Record<string, string>);

  const aliases = new Map<string, string>();
  for (let from = 0;; from += 1000) {
    const { data, error } = await db.from("product_aliases").select("external_id, product_id").eq("store_id", store.id)
      .order("external_id").range(from, from + 999);
    if (error) throw new Error("product_aliases: " + error.message);
    for (const a of data ?? []) aliases.set(a.external_id, a.product_id);
    if (!data || data.length < 1000) break;
  }
  const active = all.filter((p) => p.active);
  const { matched, unmatched } = matchLines(lines, active, aliases, kunStrekkode(store.pos_system));

  // Uten kassesystemets id er det ingenting å lage et alias av. Samme id to ganger: første linje gjelder.
  const byId = new Map(unmatched.filter((l) => l.external_id).map((l) => [l.external_id!, l] as const).reverse());
  const items = suggestLines([...byId.values()], active, new Set(matched.map((m) => m.product.id)));
  const drafts = suggestLines(items.filter((i) => !i.suggestion && i.kind !== "ikke_garn").map((i) => i.line), all.filter((p) => !p.active));
  const draftOf = new Map(drafts.filter((d) => d.suggestion).map((d) => [d.line.external_id!, d]));

  const rows = items.map((i) => {
    const draft = draftOf.get(i.line.external_id!);
    return {
      external_id: i.line.external_id,
      name: i.line.name ?? "",
      ean: i.line.ean,
      qty: Math.max(0, Math.round(i.line.qty)),
      kind: draft ? "farge_mangler" : i.kind,
      group_label: draft ? draft.group : i.group,
      product_id: i.suggestion?.product.id ?? null,
      via: i.suggestion?.via ?? null,
      score: i.suggestion?.score ?? null,
      is_draft: !!draft,
    };
  });
  const per: Record<string, number> = {};
  for (const r of rows) per[r.kind] = (per[r.kind] ?? 0) + 1;
  if (!dryRun) {
    for (let i = 0; i < rows.length; i += 1000) {
      const { error } = await db.rpc("save_match_items", { p_store: store.id, p_items: rows.slice(i, i + 1000) });
      if (error) throw new Error("save_match_items: " + error.message);
    }
  }
  const names = checkNames(matched, active);
  return {
    store: store.name, lines: lines.length, matched: matched.length, unmatched: unmatched.length, drafts: draftOf.size, ...per, dry_run: dryRun,
    name_mismatch: names.length,
    ...(listNames && { names: names.map((n) => ({ id: n.line.external_id, till: n.line.name, ean: n.line.ean, qty: n.line.qty, garnly: n.product.name, reason: n.reason })) }),
  };
}

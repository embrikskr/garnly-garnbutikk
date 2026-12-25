/**
 * Leser alle radene i et oppslag, side for side.
 *
 * PostgREST gir høyst 1000 rader per kall og sier ikke fra når det er flere. Et oppslag uten sider ser
 * derfor riktig ut helt til tabellen passerer 1000. Slik leste synken bare 1000 av KreStoffers 1463 alias
 * fra 09.12.2026: 39 farger uten strekkode ble aldri koblet og sto som utsolgt, enda butikken hadde dem.
 *
 * Spørringen må ha en entydig rekkefølge (.order() på nøkkelen). Uten den kan Postgres gi sidene i ulik
 * rekkefølge, så én rad kommer to ganger og en annen ikke i det hele tatt.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Taket per kall i Supabase. Ber man om flere, får man likevel bare så mange. */
export const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function allRows<T>(what: string, page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0;; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${what}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/** Butikkens alias (007): kassesystemets egen id → Garnly-produkt, for varer uten brukbar EAN. */
export async function loadAliases(db: SupabaseClient, storeId: string): Promise<Map<string, string>> {
  const rows = await allRows<{ external_id: string; product_id: string }>("product_aliases", (from, to) =>
    db.from("product_aliases").select("external_id, product_id").eq("store_id", storeId).order("external_id").range(from, to));
  return new Map(rows.map((a) => [a.external_id, a.product_id]));
}

/**
 * Regneark: for butikker uten kobling. Butikken laster opp CSV eller Excel på /koble-til i butikkpanelet; Edge Function
 * `koble-til` leser fila (_shared/regneark.ts) og lagrer linjene i store_stock_files (058).
 *
 * Et regneark er bare sant en stund. Er det eldre enn pos_config.max_age_hours (24 timer, uten dager og helligdager
 * butikken er stengt), feiler synken med vilje. Da regnes lageret som gammelt, og med stores.pause_when_stale på får butikken ingen nye
 * tilbud før en ny fil er lastet opp.
 */
import type { StockLine, StoreRow } from "../types.ts";
import { AdapterError, type PosAdapter } from "./types.ts";
import { adminClient } from "../db.ts";
import { msUtenStengteDager, routingCountry } from "../routing.ts";

export const MAKS_ALDER_TIMER = 24;

export function forGammelt(uploadedAt: string, maksTimer: number, butikk: Partial<Pick<StoreRow, "business_hours" | "country">>, na = Date.now()): boolean {
  return msUtenStengteDager(new Date(uploadedAt), new Date(na), butikk.business_hours, routingCountry(butikk.country)) > maksTimer * 3600_000;
}

export const csvAdapter: PosAdapter = {
  system: "csv",
  async fetchStock(store: StoreRow): Promise<StockLine[]> {
    const { data, error } = await adminClient().from("store_stock_files").select("lines, uploaded_at").eq("store_id", store.id).maybeSingle();
    if (error) throw new AdapterError(`Regnearket kunne ikke leses: ${error.message}`);
    if (!data) throw new AdapterError("Butikken har ikke lastet opp noe regneark");
    const maks = Number(store.pos_config.max_age_hours ?? MAKS_ALDER_TIMER);
    if (forGammelt(data.uploaded_at, maks, store)) throw new AdapterError(`Regnearket er over ${maks} timer gammelt. Butikken må laste opp et nytt`);
    return data.lines as StockLine[];
  },
  async fetchStockFor(store, secrets, eans) {
    const want = new Set(eans);
    const m = new Map<string, number>();
    for (const l of await this.fetchStock(store, secrets)) if (l.ean && want.has(l.ean)) m.set(l.ean, (m.get(l.ean) ?? 0) + l.qty);
    return m;
  },
};

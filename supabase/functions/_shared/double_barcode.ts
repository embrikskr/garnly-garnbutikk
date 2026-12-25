/**
 * REN logikk: samme strekkode på flere varer i den samme kassa.
 *
 * Strikkefryd har strekkoden til Merinoull 3064 også på Tynn Merinoull 3064 (desember 2026). Synken la dem
 * sammen, og nettbutikken viste 33 nøster der butikken har 17. Heter minst én av varene det samme som fargen hos
 * Garnly, er det bare den som teller. De andre har feil strekkode i kassa, og kobles som om de ikke hadde noen:
 * på navnet hvis Garnly har fargen, ellers ikke i det hele tatt.
 *
 * Sier navnene ingenting, eller peker alle på en annen farge, legges de sammen som før: da vet vi ikke hvilken
 * som er riktig, og det er strekkoden på fargen hos Garnly som bør sees på (checkNames).
 */
import { checkNames } from "./match_suggest.ts";
import { matchLines } from "./matching.ts";
import type { ProductRow, StockLine } from "./types.ts";

export interface WrongBarcode {
  line: StockLine;
  /** Fargen strekkoden tilhører, og fargen navnet i kassa førte til. Null når Garnly ikke har den. */
  from: ProductRow;
  to: ProductRow | null;
}

/** matchLines, uten varer som bare er koblet fordi de har strekkoden til et annet garn i samme kasse. */
export function matchStock(lines: StockLine[], products: ProductRow[], aliases: Map<string, string> = new Map(), bareStrekkode = false) {
  const first = matchLines(lines, products, aliases, bareStrekkode);
  const perProduct = new Map<string, typeof first.matched>();
  for (const m of first.matched) {
    if (m.via === "ean") perProduct.set(m.product.id, [...perProduct.get(m.product.id) ?? [], m]);
  }
  const doubles = [...perProduct.values()].filter((g) => g.length > 1);
  if (!doubles.length) return { ...first, wrongBarcode: [] as WrongBarcode[] };

  const mismatch = new Set(checkNames(doubles.flat(), products).map((x) => x.line));
  const wrong = doubles.filter((g) => g.some((m) => !mismatch.has(m.line))).flat().filter((m) => mismatch.has(m.line));
  if (!wrong.length) return { ...first, wrongBarcode: [] as WrongBarcode[] };

  // Varenummeret er av og til strekkoden en gang til, og da ville linja bare havnet på samme farge igjen.
  const again = wrong.map((m) => ({ ...m, line: { ...m.line, ean: null, sku: m.line.sku === m.line.ean ? null : m.line.sku } }));
  const second = matchLines(again.map((m) => m.line), products, aliases, bareStrekkode);
  const to = new Map(second.matched.map((m) => [m.line, m]));
  for (const m of again) if (to.get(m.line)?.product.id === m.product.id) to.delete(m.line);

  const dropped = new Set(wrong.map((m) => m.line));
  return {
    matched: [...first.matched.filter((m) => !dropped.has(m.line)), ...to.values()],
    unmatched: [...first.unmatched, ...again.map((m) => m.line).filter((l) => !to.has(l))],
    wrongBarcode: again.map((m, i): WrongBarcode => ({ line: wrong[i].line, from: m.product, to: to.get(m.line)?.product ?? null })),
  };
}

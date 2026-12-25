import { assertEquals } from "jsr:@std/assert@1";
import { matchStock } from "./double_barcode.ts";
import type { ProductRow, StockLine } from "./types.ts";

const farge = (id: string, yarn: string, code: string | null, color: string, ean: string | null, brand = "Sandnes Garn"): ProductRow => ({
  id, ean, sku: ean, name: `${yarn} – ${[code, color].filter(Boolean).join(" ")}`, brand, yarn_name: yarn, color_code: code, color_name: color,
  shopify_product_id: null, shopify_variant_id: null, shopify_inventory_item_id: null, active: true, exclude_from_sync: false,
} as ProductRow);
const linje = (id: string, yarn: string, color: string, ean: string | null, qty: number, mer: Partial<StockLine> = {}): StockLine =>
  ({ external_id: id, name: `${yarn} ${color}`, yarn, color, ean, sku: null, qty, ...mer });

const produkter = [
  farge("m3064", "Merinoull", "3064", "KlompeLompe Kanelstang", "7039560741033"),
  farge("t1012", "Tynn Merinoull", "1012", "Natur", "7039560720014"),
  farge("l9564", "Line", "9564", "matcha", "7039560670791"),
  farge("tl9564", "Tynn Line", "9564", "Matcha", "7039560770613"),
  farge("v08", "Vandre", null, "08 Skumring", "7045840145897", "Rauma Garn"),
];
/** Antall per farge, og det som ikke ble koblet. */
const regn = (lines: StockLine[], aliases?: Map<string, string>, bareStrekkode = false) => {
  const r = matchStock(lines, produkter, aliases, bareStrekkode);
  const antall: Record<string, number> = {};
  for (const m of r.matched) antall[m.product.id] = (antall[m.product.id] ?? 0) + m.line.qty;
  return { antall, ukoblet: r.unmatched.map((l) => [l.external_id, l.ean]), feil: r.wrongBarcode.map((w) => [w.line.external_id, w.from.id, w.to?.id ?? null]) };
};

Deno.test("et annet garn med samme strekkode i kassa telles ikke med", () => {
  const r = regn([linje("v:1", "Merinoull", "3064 KlompeLompe Kanelstang", "7039560741033", 17), linje("v:2", "Tynn Merinoull", "3064 KlompeLompe Kanelstang", "7039560741033", 16)]);
  assertEquals(r, { antall: { m3064: 17 }, ukoblet: [["v:2", null]], feil: [["v:2", "m3064", null]] });
});

Deno.test("har Garnly fargen navnet sier, får den antallet", () => {
  const linjer = [linje("v:1", "Line", "9564 Matcha", "7039560670791", 12), linje("v:2", "Tynn Line", "9564 Matcha", "7039560670791", 15, { sku: "7039560670791" })];
  assertEquals(regn(linjer), { antall: { l9564: 12, tl9564: 15 }, ukoblet: [], feil: [["v:2", "l9564", "tl9564"]] });
  // En butikk som har koblet til selv, kobles bare på strekkode og på det et menneske har sagt ja til.
  assertEquals(regn(linjer, undefined, true), { antall: { l9564: 12 }, ukoblet: [["v:2", null]], feil: [["v:2", "l9564", null]] });
  assertEquals(regn(linjer, new Map([["v:2", "tl9564"]]), true).antall, { l9564: 12, tl9564: 15 });
});

Deno.test("en annen farge med samme strekkode telles ikke med", () => {
  const r = regn([linje("v:1", "Vandre", "08 Skumring", "7045840145897", 13), linje("v:2", "Vandre", "20 Mørk grå", "7045840145897", 13)]);
  assertEquals([r.antall, r.feil], [{ v08: 13 }, [["v:2", "v08", null]]]);
});

Deno.test("samme farge to ganger i kassa legges sammen som før", () => {
  const r = regn([linje("v:1", "Merinoull", "3064 Kanelstang", "7039560741033", 17), linje("v:2", "Merinoull (Utgått) 40%", "3064", "7039560741033", 4), linje("v:3", "", "", "7039560741033", 2, { name: null })]);
  assertEquals(r, { antall: { m3064: 23 }, ukoblet: [], feil: [] });
});

Deno.test("peker alle navnene på et annet garn, røres ingenting", () => {
  assertEquals(regn([linje("v:1", "Tynn Line", "9564 Matcha", "7039560670791", 15)]).antall, { l9564: 15 });
  assertEquals(regn([linje("v:1", "Tynn Line", "9564", "7039560670791", 15), linje("v:2", "Tynn Line", "9564 Matcha", "7039560670791", 3)]).antall, { l9564: 18 });
});

Deno.test("en kobling et menneske har sagt ja til, røres ikke", () => {
  const r = regn([linje("v:1", "Merinoull", "3064 Kanelstang", "7039560741033", 17), linje("v:2", "Tynn Merinoull", "3064", null, 16)], new Map([["v:2", "m3064"]]));
  assertEquals([r.antall, r.feil], [{ m3064: 33 }, []]);
});

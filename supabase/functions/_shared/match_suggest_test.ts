import { assertEquals } from "jsr:@std/assert@1";
import { normGtin, notYarnGroup, suggestLines } from "./match_suggest.ts";
import type { ProductRow, StockLine } from "./types.ts";

let n = 0;
const farge = (brand: string, yarn: string, code: string | null, color: string | null, ean: string | null = null, grams = 50) => ({
  id: `p${++n}`, ean, sku: null, name: `${yarn} – ${[code, color].filter(Boolean).join(" ")}`, brand, yarn_name: yarn, color_code: code,
  color_name: color, shopify_product_id: null, shopify_variant_id: null, shopify_inventory_item_id: null, active: true, exclude_from_sync: false,
  grams,
} as ProductRow & { grams: number });
const linje = (name: string, ean: string | null = null, brand: string | null = null): StockLine => ({ name, ean, sku: null, qty: 5, brand });

const merinoull = farge("Sandnes Garn", "Merinoull", "2650", "Beigemelert", "7039560740821");
const produkter = [
  merinoull,
  farge("Sandnes Garn", "Sunday", "4600", "Jazzy Pink", "7039560031561"),
  farge("Sandnes Garn", "Double Sunday", "1012", "Natur", null),
  farge("Rauma Garn", "Finull", "432", "Dyp grønn", "7045840004088"),
  farge("Sandnes Garn", "Tynn Merinoull", "1012", "Natur", null),
  farge("Drops", "Daisy", null, "Mørkebrun", null),
  farge("Isager", "Spinni", "3", null, null, 100),
];
const ett = (l: StockLine) => suggestLines([l], produkter)[0];

Deno.test("gyldig strekkode blir forslag, også når den mangler nullen foran", () => {
  assertEquals(normGtin("077540781720"), "0077540781720");
  assertEquals(normGtin("7039560740822"), null); // feil kontrollsiffer
  assertEquals(normGtin("2000000000008"), null); // butikkens egen kode
  assertEquals(ett(linje("hva som helst", "7039560740821")).suggestion?.via, "strekkode");
});

Deno.test("samme garn og kode med en annen strekkode er et svakt forslag", () => {
  const r = ett(linje("Merinoull - 2650", "7039560690935"));
  assertEquals([r.kind, r.suggestion?.product.id, r.suggestion?.via, r.suggestion?.score], ["forslag", merinoull.id, "annen strekkode", 0.5]);
});

Deno.test("fargenavnet holder når Garnly ikke har kode", () => {
  assertEquals(ett(linje("Drops Daisy garn Mørkebrun")).suggestion?.via, "garn+fargenavn");
  assertEquals(ett(linje("Drops Daisy garn Mørk brun melert")).suggestion, null);
});

Deno.test("et annet garn eller en oppskrift blir aldri forslag", () => {
  assertEquals(ett(linje("Double Sunday 4600 Jazzy Pink")).kind, "farge_mangler"); // ikke Sunday 4600
  assertEquals(ett(linje("Tynn Merinoull 2650")).group, "Sandnes Garn Tynn Merinoull");
  assertEquals(ett(linje("432 Finull dame")).suggestion, null);
  assertEquals(ett(linje("Spinni 50g - 3")).suggestion, null); // 50 g mot 100 g
});

Deno.test("to like gode farger gir ikke noe forslag", () => {
  const to = [farge("Dale Garn", "Alva", "10", null), farge("Dale Garn", "Alva", "10", null)];
  assertEquals(suggestLines([linje("Alva 10")], to)[0].suggestion, null);
});

Deno.test("det som ikke er garn, samles", () => {
  assertEquals(notYarnGroup("Addi rundpinne 80cm 7mm"), "Pinner og nåler");
  assertEquals(notYarnGroup("Digital bomuldsjersey med pige smølfer"), "Stoff");
  assertEquals(notYarnGroup("Merinoull 1012 Natur"), null);
  assertEquals(ett(linje("Gavekort 700 kr.")).kind, "ikke_garn");
});

import { assertEquals } from "jsr:@std/assert@1";
import { checkNames, normGtin, notYarnGroup, suggestLines } from "./match_suggest.ts";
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

Deno.test("KlompeLOMPE foreslås bare når kassa også sier KlompeLOMPE", () => {
  const klompe = farge("Sandnes Garn", "Tynn Merinoull", "4344", "KlompeLOMPE Mørk Pudderrosa", "7039560740166");
  const vanlig = farge("Sandnes Garn", "Tynn Merinoull", "2321", "marsipan", "7039560720670");
  const svar = (l: StockLine) => suggestLines([l], [klompe, vanlig])[0];
  const r = svar(linje("Tynn Merinoull - 4344", "7039560720816"));
  assertEquals([r.kind, r.suggestion, r.group], ["farge_mangler", null, "Sandnes Garn Tynn Merinoull"]);
  assertEquals(svar(linje("Tynn Merinoull - 4344")).suggestion, null);
  assertEquals(svar(linje("Tynn Merinoull 2321 KlompeLompe Marsipan")).suggestion, null);
  assertEquals(svar(linje("Tynn Merinoull 4344 KlompeLompe Mørk pudderrosa")).suggestion?.product.id, klompe.id);
  assertEquals(svar(linje("Tynn Merinoull - 4344", "7039560740166")).suggestion?.via, "strekkode");
});

Deno.test("en farge butikken alt har koblet, foreslås ikke for en vare med en annen strekkode", () => {
  const f = farge("Rauma Garn", "3-tråds Strikkegarn", "128", "Vinrød", "7045840001926");
  const l = linje("3-tråds Strikkegarn - 128", "7045840001933");
  assertEquals(suggestLines([l], [f])[0].suggestion?.via, "annen strekkode");
  assertEquals(suggestLines([l], [f], new Set([f.id]))[0].kind, "farge_mangler");
});

Deno.test("er både koden og fargenavnet likt, foreslås den selv om butikken alt har fargen koblet", () => {
  // Strikkefryd har «Finull PT2 4306 Lys Lilla» med butikkens egen strekkode. PT2 er garnets nummer hos Rauma.
  const f = farge("Rauma Garn", "Finull", "4306", "Lys lilla", "7045840004057");
  const g = farge("Rauma Garn", "Vams", null, "25 Gul", "7045840002596");
  const svar = (name: string, ean: string) => suggestLines([linje(name, ean)], [f, g], new Set([f.id, g.id]))[0].suggestion;
  assertEquals([svar("Finull PT2 4306 Lys Lilla", "7000001003065")?.product.id, svar("Finull PT2 4306 Lys Lilla", "7000001003065")?.score], [f.id, 0.8]);
  assertEquals(svar("Vams PT3 25 Gul", "7000002003057")?.product.id, g.id);
  assertEquals(svar("Vams PT3 25 Rød", "7000002003057"), null);
  assertEquals(svar("Vams PT3 269 Lys turkis", "7000001003058"), null);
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

Deno.test("koden teller også når den bare står i fargenavnet hos Garnly", () => {
  const tumi = farge("Rauma Garn", "Tumi", null, "SFN41 Grå melert", "7045840076818");
  const vams = farge("Rauma Garn", "Vams", null, "63 Kamel");
  const air = farge("Drops", "Air", null, "31 Sort");
  const alle = [tumi, vams, air, farge("Rauma Garn", "Tumi", null, "SFN43 Mørk grå melert"), farge("Drops", "Air", null, "33 Rosa sand")];
  const svar = (l: StockLine) => suggestLines([l], alle)[0].suggestion;
  assertEquals([svar(linje("Tumi 41 Grå melert"))?.product.id, svar(linje("Tumi 41 Grå melert"))?.via], [tumi.id, "garn+kode"]);
  assertEquals(svar(linje("Vams - 63"))?.product.id, vams.id);
  assertEquals([svar(linje("Drops Air garn Sort", "7071723017456"))?.product.id, svar(linje("Drops Air garn Sort"))?.via], [air.id, "garn+fargenavn"]);
  // Har garnet både 57 og B57, er «57» den som heter 57.
  const b57 = farge("Rauma Garn", "Babygarn", null, "B57 Blå"), f57 = farge("Rauma Garn", "Babygarn", "57", "Rød");
  assertEquals(suggestLines([linje("Babygarn - 57")], [b57])[0].suggestion?.product.id, b57.id);
  assertEquals(suggestLines([linje("Babygarn - 57")], [b57, f57])[0].suggestion?.product.id, f57.id);
});

Deno.test("«403 Grå» er en fargekode, ikke 403 gram, og «(Ut)» foran garnet teller ikke", () => {
  const graa = farge("Rauma Garn", "Finull", "403", "Grå melert");
  assertEquals(suggestLines([linje("Finull 403 Grå melert")], [graa])[0].suggestion?.via, "garn+kode");
  assertEquals(suggestLines([linje("(ut)  Finull - 403")], [graa])[0].suggestion?.product.id, graa.id);
  assertEquals(suggestLines([linje("Finull 100 g 403")], [graa])[0].suggestion, null); // en annen størrelse
});

Deno.test("navnekontrollen finner koblet garn der kassa sier noe annet", () => {
  const tynnLine = farge("Sandnes Garn", "Tynn Line", "9312", "Bright Lime", "7039560670814");
  const mitu = farge("Rauma Garn", "Mitu", "4941", "Lys blå", "7045840019518");
  const sky = farge("Isager", "Alpaca 3", null, "Sky"), thyme = farge("Isager", "Alpaca 3", null, "Thyme"), f59 = farge("Isager", "Alpaca 3", null, "59");
  const sunday = farge("Sandnes Garn", "SUNDAY PetiteKnit", "9581", "Grønn"), baby = farge("Viking of Norway", "Baby Merino", null, "261");
  const b57 = farge("Rauma Garn", "Babygarn", null, "B57 Blå"), petunia = farge("Filcolana", "Petunia", "261", "Rød");
  const alle = [tynnLine, mitu, sky, thyme, f59, sunday, baby, b57, petunia, farge("Sandnes Garn", "Line", "9312", "Bright Lime"), ...produkter];
  const svar = (name: string, product: ProductRow, mer: Partial<StockLine> = {}) =>
    checkNames([{ line: { ...linje(name), ...mer }, product }], alle).map((x) => x.reason)[0] ?? null;

  assertEquals(svar("Line - 9312 (Utgått) 40%", tynnLine), "annet garn");
  assertEquals(svar("BabyMerino - 261", petunia), "annet garn");
  assertEquals(svar("Mitu - 7244 Lys blå (utgått) 30%", mitu), "annen fargekode");
  assertEquals(svar("Alpaca 3 - 59", sky), "annen fargekode");
  assertEquals(svar("Alpaca 3 - Thyme", sky), "annet fargenavn");
  // Samme farge, skrevet på en annen måte.
  assertEquals(svar("Tynn Line - (Ut) 9312", tynnLine), null);
  assertEquals(svar("Sunday - 9581-PK", sunday), null);
  assertEquals(svar("BabyMerino - 261", baby), null);
  assertEquals(svar("Babygarn - 57", b57), null);
  assertEquals(svar("Alpaca 3 - Skye", sky), null); // en skrivefeil, ikke en annen farge
  assertEquals(svar("Tynn Line 9312 Bright Lime", tynnLine, { yarn: "Tynn Line", color: "9312 Bright Lime", brand: "Farger Sandnes" }), null);
  assertEquals(checkNames([{ line: { ...linje(""), name: null }, product: sky }], alle), []);
});

Deno.test("navnekontrollen leser kodene slik kassene skriver dem", () => {
  const moss = farge("Rauma Garn", "3-tråds Strikkegarn", "761", "Mosegrønn"), hvit = farge("Rauma Garn", "Vams", null, "00 Hvit");
  const multi = farge("Lammy Yarns", "Cotton 8/4", null, "Multi 620"), skumring = farge("Rauma Garn", "Vandre", null, "08 Skumring");
  const alle = [moss, hvit, multi, skumring, farge("Rauma Garn", "Vandre", null, "11 Mosegrønn")];
  const svar = (yarn: string, color: string, product: ProductRow) =>
    checkNames([{ line: { ...linje(`${yarn} ${color}`), yarn, color }, product }], alle).map((x) => x.reason)[0] ?? null;
  assertEquals(svar("3-tråds strikkegarn", "7/61 Mosegrønn", moss), null);
  assertEquals(svar("Vams PT3", "V00 Hvit", hvit), null);
  assertEquals(svar("Cotton 8/4 fra Lammy", "Cotton 8/4 Multi 620", multi), null);
  assertEquals(svar("Vandre", "20 Mørk grå", skumring), "annen fargekode");
  assertEquals(svar("Cotton 8/4 fra Lammy", "Cotton 8/4 Multi 621", multi), "annen fargekode");
});

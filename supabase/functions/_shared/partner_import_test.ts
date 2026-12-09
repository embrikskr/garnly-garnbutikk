import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  beskrivelseHtml,
  dansk,
  fargerSomSkalInn,
  type GarnTekst,
  type KildeProdukt,
  nokFraDkk,
  produktInput,
  rensFarge,
  TAG_KUN_PARTNER,
  unikeNavn,
} from "./partner_import.ts";

const tekst: GarnTekst = {
  handle: "drops-belle-garn",
  brand: "Drops",
  yarn_name: "Belle",
  title: "Belle",
  handle_new: "drops-belle",
  fiber: "53 % bomull, 33 % viskose og 14 % lin",
  fibertype: ["Bomull", "Viskose", "Lin"],
  vekt_g: 50,
  lopelengde_m: 120,
  pinner: "4 mm",
  strikkefasthet: "21 m = 10 cm",
  vaskerad: "Maskinvask 40 grader",
  beskrivelse_nb: "Et lett sommergarn <med> glans.",
  beskrivelse_da: "Et let sommergarn med glans.",
};

const kilde: KildeProdukt = {
  id: 1,
  title: "Drops Belle garn",
  handle: "drops-belle-garn",
  variants: [
    { id: 11, title: "Hvid", price: "18.50", grams: 55, image_id: 101 },
    { id: 12, title: "Natur - forventet levering midt/slut december", price: "18.50", grams: 55, image_id: 102 },
    { id: 13, title: "Sort", price: "18.50", grams: 55, image_id: null },
  ],
  images: [
    { id: 101, src: "https://cdn/hvid.jpg", variant_ids: [11] },
    { id: 102, src: "https://cdn/natur.jpg", variant_ids: [12] },
    { id: 103, src: "https://cdn/felles.jpg", variant_ids: [] },
    { id: 104, src: "https://cdn/sort-gammel.jpg", variant_ids: [13] },
  ],
};

Deno.test("rensFarge fjerner leveringsnotater og garnnavnet foran", () => {
  assertEquals(rensFarge("Hvid - forventet levering midt/slut december"), "Hvid");
  assertEquals(rensFarge("Koks meleret - Udgår så begrænset returret"), "Koks meleret");
  assertEquals(rensFarge("Cotton 8/4 Multi 620", "Cotton 8/4 "), "Multi 620");
  assertEquals(rensFarge("Rød, blå & pink"), "Rød, blå & pink");
  assertEquals(rensFarge("Grøn/blå mix"), "Grøn/blå mix");
});

Deno.test("unikeNavn gir like navn et nummer og erstatter Default Title", () => {
  assertEquals(unikeNavn(["Hvid", "hvid", "Default Title", "Sort"]), ["Hvid", "hvid (2)", "Standard", "Sort"]);
});

Deno.test("nokFraDkk runder opp til hel krone", () => {
  assertEquals(nokFraDkk("18.50", 1.4376), "27.00");
  assertEquals(nokFraDkk(10, 1.5), "15.00");
  assertThrows(() => nokFraDkk("0", 1.4));
});

Deno.test("beskrivelseHtml følger mønsteret og escaper teksten", () => {
  const h = beskrivelseHtml(tekst, "nb");
  assertEquals(h.startsWith("<p>Et lett sommergarn &lt;med&gt; glans. Sendes fra en lokal garnbutikk i Danmark.</p>"), true);
  assertEquals(h.includes("<strong>Løpelengde:</strong> 120 m / 50 g"), true);
  assertEquals(beskrivelseHtml(tekst, "da").includes("<strong>Løbelængde:</strong>"), true);
  assertEquals(beskrivelseHtml({ ...tekst, fiber: null, lopelengde_m: null, pinner: null, strikkefasthet: null, vaskerad: null }, "nb").includes("<br>"), false);
});

Deno.test("fargerSomSkalInn hopper over farger Garnly alt har (samme EAN)", () => {
  const ean = new Map([["drops belle garn hvid", "5704908113335"], ["drops belle garn sort", "5704908113342"]]);
  const f = fargerSomSkalInn(kilde, tekst, ean, new Set(["5704908113342"]));
  assertEquals(f.map((x) => [x.kildeVariantId, x.navn, x.ean]), [[11, "Hvid", "5704908113335"], [12, "Natur", null]]);
});

Deno.test("produktInput: tag, pris, strekkode, bilde per farge, ingen bilder fra utelatte farger", () => {
  const f = fargerSomSkalInn(kilde, tekst, new Map([["drops belle garn hvid", "5704908113335"]]), new Set());
  const inn = produktInput(kilde, tekst, f.slice(0, 2), 1.4376);
  assertEquals(inn.tags.includes(TAG_KUN_PARTNER), true);
  assertEquals(inn.status, "DRAFT");
  assertEquals(inn.vendor, "Drops");
  assertEquals(inn.variants.length, 2);
  assertEquals(inn.variants[0].price, "27.00");
  assertEquals((inn.variants[0] as { barcodes?: unknown }).barcodes, [{ value: "5704908113335" }]);
  assertEquals("barcodes" in inn.variants[1], false);
  assertEquals((inn.variants[1] as { file?: { originalSource: string } }).file?.originalSource, "https://cdn/natur.jpg");
  // hvid, natur, felles – ikke sort-gammel (Sort er ikke med)
  assertEquals(inn.files.map((x) => x.originalSource), ["https://cdn/hvid.jpg", "https://cdn/natur.jpg", "https://cdn/felles.jpg"]);
  assertEquals(inn.productOptions[0].values.map((v) => v.name), ["Hvid", "Natur"]);
  assertEquals(inn.metafields.find((m) => m.key === "lopelengde_m")?.value, "120");
});

Deno.test("produktInput uten farger feiler", () => {
  assertThrows(() => produktInput(kilde, tekst, [], 1.4));
});

Deno.test("dansk bytter fiber- og vaskeord", () => {
  assertEquals(dansk("70 % merinoull, 20 % bomull og 10 % lin"), "70 % merinould, 20 % bomuld og 10 % hør");
  assertEquals(dansk("Håndvask 30 grader, tørkes flatt"), "Håndvask 30 grader, tørres fladt");
  assertEquals(dansk("50 % ull og 50 % alpakka"), "50 % uld og 50 % alpaka");
  assertEquals(beskrivelseHtml(tekst, "da").includes("bomuld, 33 % viskose og 14 % hør"), true);
});

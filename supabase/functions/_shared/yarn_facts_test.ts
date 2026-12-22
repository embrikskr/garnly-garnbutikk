import { assertEquals } from "jsr:@std/assert@1";
import { insertFacts, metafieldsFor, missingFacts, steps, translateValues, TRANSLATED, valueProblem } from "./yarn_facts.ts";

const RAGG =
  "<p>Tykt og slitesterkt sokkegarn. Sendes fra en lokal garnbutikk i Danmark.</p><p><strong>Fiber:</strong> 70 % ull og 30 % polyamid<br><strong>Løpelengde:</strong> 77 m / 50 g<br><strong>Pinne:</strong> 5 mm</p>";
const PLUM =
  "<p>Plum fra Rauma Garn.</p><p><strong>Fiber:</strong> 70 % super kid mohair, 30 % polyamid<br><strong>Løpelengde:</strong> 250 m / 25 g<br><strong>Vask:</strong> Håndvask 30°</p>";

Deno.test("hullene leses av metafeltene, og løpelengde krever både lengde og vekt", () => {
  assertEquals(missingFacts(new Map([["fiber", "100 % ull"], ["lopelengde_m", "100"], ["pinner", " "]])), ["lopelengde", "pinner", "strikkefasthet", "vaskerad"]);
});

Deno.test("nye linjer havner i fast rekkefølge, og resten står tegn for tegn", () => {
  assertEquals(
    insertFacts(RAGG, { strikkefasthet: "16 m = 10 cm", vaskerad: "Maskinvask 40 °C, tørkes flatt" }),
    RAGG.replace("5 mm</p>", "5 mm<br><strong>Strikkefasthet:</strong> 16 m = 10 cm<br><strong>Vask:</strong> Maskinvask 40 °C, tørkes flatt</p>"),
  );
  assertEquals(
    insertFacts(PLUM, { pinner: "3–5 mm", strikkefasthet: "18–24 m = 10 cm" }),
    PLUM.replace("<strong>Vask:", "<strong>Pinne:</strong> 3–5 mm<br><strong>Strikkefasthet:</strong> 18–24 m = 10 cm<br><strong>Vask:"),
  );
});

Deno.test("en linje som finnes, røres aldri, og et garn uten fakta får et nytt avsnitt", () => {
  assertEquals(insertFacts(RAGG, { pinner: "4,5 mm" }), RAGG);
  assertEquals(insertFacts("<p>Hei.</p>", { fiber: "100 % ull", pinner: "4 mm" }), "<p>Hei.</p><p><strong>Fiber:</strong> 100 % ull<br><strong>Pinne:</strong> 4 mm</p>");
});

Deno.test("metafelt: bare tomme felt, og filterverdiene deles opp", () => {
  const m = metafieldsFor({ pinner: "3,5–4,5 mm", strikkefasthet: "20–22 m = 10 cm", lopelengde: "110 m / 50 g", fiber: "50 % merinoull, 50 % bomull" }, new Map([["vekt_g", "50"], ["fibertype", '["Ull"]']]));
  assertEquals(Object.fromEntries(m.map((x) => [x.key, x.value])), {
    fiber: "50 % merinoull, 50 % bomull",
    lopelengde_m: "110",
    pinner: "3,5–4,5 mm",
    pinne_mm: '["3,5 mm","4 mm","4,5 mm"]',
    strikkefasthet: "20–22 m = 10 cm",
    masker_10cm: '["20 m = 10 cm","21 m = 10 cm","22 m = 10 cm"]',
  });
  assertEquals(steps("pinner", "3,25–4 mm"), ["3,25 mm", "3,75 mm", "4 mm"]);
});

Deno.test("bare verdier med fast form slipper inn", () => {
  for (const [f, v] of [["pinner", "3,5–4 mm"], ["strikkefasthet", "21 m = 10 cm"], ["lopelengde", "260 m / 100 g"], ["fiber", "90 % merinoull, 10 % polyamid"], ["vaskerad", "Håndvask 30 °C, ikke tørketrommel, tørkes flatt"]] as const) {
    assertEquals(valueProblem(f, v), null, v);
  }
  for (const [f, v] of [["pinner", "4 mm <b>"], ["pinner", "4–3 mm"], ["pinner", "40 mm"], ["strikkefasthet", "210 m = 10 cm"], ["lopelengde", "260 m"], ["fiber", "90 % ull"], ["fiber", "100 % kjøp hos oss"], ["vaskerad", "Håndvask. Besøk www.eksempel.no"]] as const) {
    assertEquals(typeof valueProblem(f, v), "string", v);
  }
});

Deno.test("oversettelsene: egne ord og etiketter på alle språkene", () => {
  const v = { fiber: "50 % merinoull, 50 % bomull", strikkefasthet: "22 m = 10 cm", vaskerad: "Maskinvask 30 °C, ikke tørketrommel, tørkes flatt" };
  assertEquals(translateValues(v, "da"), { fiber: "50 % merinould, 50 % bomuld", strikkefasthet: "22 m = 10 cm", vaskerad: "Maskinvask 30 °C, ikke tørretumbler, tørres fladt" });
  assertEquals(translateValues(v, "en"), { fiber: "50% merino wool, 50% cotton", strikkefasthet: "22 sts = 10 cm", vaskerad: "Machine wash 30 °C, do not tumble dry, dry flat" });
  for (const l of TRANSLATED) assertEquals(Object.keys(translateValues(v, l)).length, 3, l);
  assertEquals(translateValues({ fiber: "100 % suri alpakka", pinner: "4 mm" }, "de"), { pinner: "4 mm" });
  assertEquals(
    insertFacts("<p>A</p><p><strong>Métrage :</strong> 77 m / 50 g</p>", translateValues({ strikkefasthet: "16 m = 10 cm" }, "fr"), "fr"),
    "<p>A</p><p><strong>Métrage :</strong> 77 m / 50 g<br><strong>Échantillon :</strong> 16 m = 10 cm</p>",
  );
  assertEquals(
    insertFacts("<p><strong>Entretien\u00a0:</strong> x</p>", { pinner: "4 mm" }, "fr"),
    "<p><strong>Aiguilles\u00a0:</strong> 4 mm<br><strong>Entretien\u00a0:</strong> x</p>",
  );
  assertEquals(insertFacts("<p>A</p><p><strong>Pind:</strong> 5 mm</p>", { pinner: "4 mm", vaskerad: "Håndvask" }, "da"), "<p>A</p><p><strong>Pind:</strong> 5 mm<br><strong>Vask:</strong> Håndvask</p>");
});

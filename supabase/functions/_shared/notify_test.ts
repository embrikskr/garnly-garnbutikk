import { assertEquals } from "jsr:@std/assert@1";
import { tilbudslinje } from "./notify.ts";

Deno.test("tilbudslinje: farge, merke og strekkode, så butikken kan plukke fra e-posten", () => {
  assertEquals(
    tilbudslinje({ qty: 4, title: "Tynn Merinoull", variant_title: "3161 Mellombrun", brand: "Sandnes Garn", barcode: "7039560720069" }),
    "4 × Tynn Merinoull – 3161 Mellombrun (Sandnes Garn, EAN 7039560720069)",
  );
});

Deno.test("tilbudslinje: eldre linjer uten farge og strekkode, og produkter uten varianter", () => {
  assertEquals(tilbudslinje({ qty: 2, title: "Merinoull" }), "2 × Merinoull");
  assertEquals(tilbudslinje({ qty: 1, title: "Gavekort", variant_title: "Default Title" }), "1 × Gavekort");
});

Deno.test("tilbudslinje: garnpakke viser innholdet", () => {
  assertEquals(
    tilbudslinje({ qty: 1, title: "Garnpakke Siri", variant_title: "S", kit_contents: ["5 × KOS 1012", "3 × Tynn Silk Mohair 1012"] }),
    "1 × Garnpakke Siri – S [5 × KOS 1012; 3 × Tynn Silk Mohair 1012]",
  );
});

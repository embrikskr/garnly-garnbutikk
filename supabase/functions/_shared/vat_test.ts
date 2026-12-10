import { assertEquals } from "jsr:@std/assert@1";
import { momsIBelop, momsnavn, momssats } from "./vat.ts";

Deno.test("momssats: leveringslandets sats, null for land vi ikke selger til", () => {
  assertEquals(momssats("DK"), 25);
  assertEquals(momssats("de"), 19);
  assertEquals(momssats(" FI "), 25.5);
  assertEquals(momssats("LU"), 17);
  assertEquals(momssats("US"), null);
  assertEquals(momssats(null), null);
});

Deno.test("momsIBelop: momsen i en pris med moms, rundet til øre", () => {
  assertEquals(momsIBelop(12.95, 19), 2.07);
  assertEquals(momsIBelop(125, 25), 25);
  assertEquals(momsIBelop(100, 25.5), 20.32);
  assertEquals(momsIBelop(0, 25), 0);
  assertEquals(momsIBelop(50, 0), 0);
});

Deno.test("momsnavn: på landets språk, VAT ellers", () => {
  assertEquals(momsnavn("DK"), "Moms");
  assertEquals(momsnavn("DE"), "MwSt.");
  assertEquals(momsnavn("ES"), "IVA");
  assertEquals(momsnavn("XX"), "VAT");
});

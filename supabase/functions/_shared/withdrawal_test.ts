import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { angreNokkel, kundeserviceBeskjed, kvittering, lesAngring, ordretall, sprakFor, tidspunkt } from "./withdrawal.ts";
import { TEKSTER } from "./withdrawal_texts.ts";

const skjema = { navn: " Mette  Hansen ", ordre: "#1105", epost: "Mette@Example.dk", hele: true, sprak: "da", domene: "garnly-strik.dk" };
const d = new Date("2026-12-24T09:05:00Z");

Deno.test("skjemaet leses, og mangler gir null", () => {
  assertEquals(lesAngring(skjema), { navn: "Mette Hansen", ordre: "#1105", epost: "mette@example.dk", hele: true, varer: "", sprak: "da", domene: "garnly-strik.dk" });
  for (const feil of [{ navn: "" }, { ordre: " " }, { epost: "mette" }, { epost: "a@b.dk,c@d.dk" }, { hele: false }, { hele: false, varer: "  " }]) assertEquals(lesAngring({ ...skjema, ...feil }), null);
  assertEquals(lesAngring({ ...skjema, hele: false, varer: "2 KOS" })?.varer, "2 KOS");
  assertEquals(lesAngring(null), null);
});

Deno.test("samme melding to ganger gir én nøkkel, en annen ordre eller andre varer gir en ny", async () => {
  const n = (x: object) => angreNokkel(lesAngring({ ...skjema, ...x })!);
  assertEquals(await n({}), await n({ ordre: "Ordre 1105", navn: "M. Hansen", epost: "METTE@example.dk" }));
  assertNotEquals(await n({}), await n({ ordre: "1106" }));
  assertNotEquals(await n({}), await n({ hele: false, varer: "KOS" }));
  assertEquals(ordretall("GK-1105-K"), "1105");
  assertEquals(ordretall("abc"), "");
});

Deno.test("kvitteringen har innhold, dato og klokkeslett på kundens språk", () => {
  const k = kvittering(lesAngring(skjema)!, d);
  assertStringIncludes(k.text, "24. december 2026");
  assertStringIncludes(k.text, "10.05");
  assertStringIncludes(k.text, "Hele ordren");
  assertStringIncludes(k.html, "Mette Hansen");
  assertStringIncludes(tidspunkt(d, "en"), "24 December 2026");
  const ond = kvittering(lesAngring({ ...skjema, navn: "<img src=x onerror=1>" })!, d);
  assert(!ond.html.includes("<img"));
});

Deno.test("kundeservice ser om ordren må sjekkes", () => {
  const a = lesAngring(skjema)!;
  assertStringIncludes(kundeserviceBeskjed(a, d, null).subject, "Må sjekkes");
  assertEquals(kundeserviceBeskjed(a, d, "#1105").subject, "Angret: #1105");
});

Deno.test("alle ni språkene har alle tekstene, og ukjent språk blir engelsk", () => {
  const nokler = (o: object) => Object.entries(o).map(([k, v]) => { assert(typeof v === "string" && v.length > 0, k); return k; }).sort();
  for (const t of Object.values(TEKSTER)) {
    assertEquals(nokler(t.side), nokler(TEKSTER.nb.side));
    assertEquals(nokler(t.epost), nokler(TEKSTER.nb.epost));
    assert(t.side.done_text.includes("{{ time }}") && t.side.done_text.includes("{{ email }}"));
  }
  assertEquals([sprakFor("no"), sprakFor("de-AT"), sprakFor("pl"), sprakFor(undefined)], ["nb", "de", "en", "en"]);
});

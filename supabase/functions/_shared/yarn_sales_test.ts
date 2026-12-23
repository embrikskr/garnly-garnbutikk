import { assertEquals } from "jsr:@std/assert@1";
import type { Plagg } from "./strikk_dette.ts";
import { fargebilder, type Ordre, raad, solgt } from "./yarn_sales.ts";

/** valg: fargene i hvert garnvalg, som [variant, nøster per størrelse]. */
const plagg = (id: string, valg: Array<Array<[string, number[]]>>, tittel = id): Plagg => ({
  id, tittel, designer: "", kategori: "", bilde: null, storrelser: [], grad: "ingen",
  valg: valg.map((v) => ({
    navn: "",
    grad: "ingen",
    farger: v.map(([variant, trenger]) => ({ variant, garn: "", merke: "", farge: "", bilde: null, har: 0, trenger })),
  })),
});
const ordre = (linjer: Record<string, number>, dager = 0): Ordre => ({ dager, linjer: new Map(Object.entries(linjer)) });

Deno.test("et plagg er solgt når ordren har alle fargene i samme størrelse", () => {
  const p = [plagg("Genser", [[["a", [5, 6]], ["b", [1, 2]]]]), plagg("Skjerf", [[["c", [5]]]])];
  assertEquals(solgt(p, [ordre({ a: 6, b: 2, c: 5 })]).plagg, { Genser: 1, Skjerf: 1 });
  assertEquals(solgt(p, [ordre({ a: 6, b: 1 }), ordre({ c: 4 })]).plagg, {});
});

Deno.test("passer flere plagg, vinner det folk strikker mest av, og så det med færrest garnvalg", () => {
  const slipover = plagg("s", [[["x", [5]]], [["a", [5]]]], "Betty Slipover");
  assertEquals(solgt([slipover, plagg("b", [[["a", [5, 6]]]], "Betty Scarf")], [ordre({ a: 5 })]).plagg, { b: 1 });
  assertEquals(solgt([slipover, plagg("n", [[["a", [5]]]], "Nytt plagg")], [ordre({ a: 5 })]).plagg, { n: 1 });
});

Deno.test("det som ikke selger, gir aldri et råd", () => {
  const p = [plagg("Skjerf", [[["a", [5, 6]]], [["usolgt", [5, 6]]]])];
  const s = solgt(p, [ordre({ a: 5 }), ordre({ a: 6 }, 10), ordre({ enkelt: 9 }), ordre({ b: 2 }), ordre({ b: 4 })]);
  assertEquals(s.farger.a, { ordrer: 2, noster: 11, uker: [0, 0, 0, 0, 0, 0, 6, 5], bor: 6 });
  assertEquals(s.farger.enkelt.bor, 0); // én ordre, og ikke til et plagg
  assertEquals(raad(s.farger, new Map([["a", 5]])), ["a", "b"]);
  assertEquals(raad(s.farger, new Map([["a", 6], ["b", 3]])), []);
});

Deno.test("ordrer eldre enn åtte uker teller, men står ikke i ukene", () => {
  const { a } = solgt([], [ordre({ a: 60 }, 56), ordre({ a: 60 }, 80)]).farger;
  assertEquals([a.noster, a.uker.reduce((x, y) => x + y, 0), a.bor], [120, 0, 60]);
});

Deno.test("fargen har sitt eget bilde, ellers garnets", () => {
  const b = (id: string) => `https://cdn/${id}.jpg`;
  const m = fargebilder([{ images: [{ src: b("garn"), variant_ids: [] }, { src: b("2"), variant_ids: [2] }], variants: [{ id: 1, featured_image: { src: b("1") } }, { id: 2 }, { id: 3 }] }, { variants: [{ id: 4 }] }]);
  assertEquals([...m], [["1", b("1")], ["2", b("2")], ["3", b("garn")]]);
});

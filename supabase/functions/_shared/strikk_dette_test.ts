import { assertEquals } from "jsr:@std/assert@1";
import { strikkDette } from "./strikk_dette.ts";

const del = (variant: number, produkt: number, mer = {}) => ({
  variant_id: `gid://shopify/ProductVariant/${variant}`,
  product_id: String(produkt),
  noste_g: 50,
  garn: `Garn${produkt}`,
  merke: "Merke",
  farge: `Farge${variant}`,
  bilde: "https://cdn.shopify.com/x.jpg",
  ...mer,
});
const plagg = (id: string, kombinasjoner: unknown[], gram = [[100, 150], [50, 50]]) => ({
  id,
  title: id,
  designer: "Milotté",
  category: "Genser",
  image_url: "https://x.no/a.jpg",
  yarn: { storrelser: ["S", "M"], versjoner: [{ navn: "Lange", gram }], kombinasjoner },
});
const lager = (variant: number, _produkt: number, antall: number) => ({
  variant: `gid://shopify/ProductVariant/${variant}`,
  antall,
});

Deno.test("alle fargene må være på plass, størrelse for størrelse", () => {
  const p = plagg("A", [{ navn: "To garn", deler: [del(1, 10), del(2, 20)] }]);
  assertEquals(strikkDette([p], [lager(1, 10, 3), lager(2, 20, 1)])[0].grad, "alle");
  assertEquals(strikkDette([p], [lager(1, 10, 2), lager(2, 20, 1)])[0].grad, "noen"); // nok til S, ikke M
  assertEquals(strikkDette([p], [lager(1, 10, 3)])[0].grad, "ingen");
});

Deno.test("flere versjoner: den som trenger mest gjelder, og garnvalgets egne gram går foran", () => {
  const p = plagg("A", [{ deler: [del(1, 10)] }, { deler: [del(2, 10)], gram: [[20, 60]] }]);
  p.yarn.versjoner.push({ navn: "Korte", gram: [[300, 10]] });
  assertEquals(strikkDette([p], [])[0].valg.map((v) => v.farger[0].trenger), [[6, 3], [1, 2]]);
});

Deno.test("samme farge i to deler legges sammen", () => {
  const p = plagg("A", [{ deler: [del(1, 10), del(1, 10)] }]);
  assertEquals(strikkDette([p], [lager(1, 10, 3)])[0].valg[0].farger.map((f) => f.trenger), [[3, 4]]);
});

Deno.test("et plagg uten mengder eller garn er ikke butikkens mangel", () => {
  const d = strikkDette([plagg("A", [{ deler: [del(1, 10)] }], [[0, 0]]), plagg("B", []), { id: "C" }], []);
  assertEquals(d, []);
});

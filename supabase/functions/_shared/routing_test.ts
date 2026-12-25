import { assertEquals } from "jsr:@std/assert@1";
import {
  apneForst, deadlineWithinBusinessHours, finnStengte, helOrdre, kanDeles, lagerNokkel, nesteDag, nyFristTil, planGroups, planMedStengte, routingCountry, sammeLand,
  senderTil, svarfrist,
} from "./routing.ts";
import { matchLines, normName } from "./matching.ts";
import type { LineItem, ProductRow } from "./types.ts";

const li = (id: string, product: string, qty = 1): LineItem => ({ line_item_id: id, variant_id: "v" + id, product_id: product, qty, title: product });

Deno.test("én butikk har alt → én gruppe, kandidater i fordelingsrekkefølge", () => {
  const lines = [li("1", "A", 3), li("2", "B", 1)];
  const cov = [
    { store_id: "s1", product_id: "A" }, { store_id: "s1", product_id: "B" },
    { store_id: "s2", product_id: "A" }, { store_id: "s2", product_id: "B" },
    { store_id: "s3", product_id: "A" },
  ];
  const r = planGroups(lines, cov, ["s2", "s1", "s3"]);
  assertEquals(r.groups.length, 1);
  assertEquals(r.groups[0].candidates, ["s2", "s1"]);
  assertEquals(r.uncovered, []);
});

Deno.test("ingen har alt → splitt i færrest mulig grupper", () => {
  const lines = [li("1", "A"), li("2", "B"), li("3", "C")];
  const cov = [
    { store_id: "s1", product_id: "A" }, { store_id: "s1", product_id: "B" },
    { store_id: "s2", product_id: "C" },
    { store_id: "s3", product_id: "B" },
  ];
  const r = planGroups(lines, cov, ["s3", "s1", "s2"]);
  assertEquals(r.groups.length, 2);
  assertEquals(r.groups[0].line_items.map((l) => l.product_id), ["A", "B"]);
  assertEquals(r.groups[0].candidates, ["s1"]);
  assertEquals(r.groups[1].line_items.map((l) => l.product_id), ["C"]);
  assertEquals(r.groups[1].candidates, ["s2"]);
  assertEquals(r.uncovered, []);
});

Deno.test("linje ingen dekker → uncovered", () => {
  const lines = [li("1", "A"), li("2", "Z")];
  const cov = [{ store_id: "s1", product_id: "A" }];
  const r = planGroups(lines, cov, ["s1"]);
  assertEquals(r.groups.length, 1);
  assertEquals(r.uncovered.map((l) => l.product_id), ["Z"]);
});

Deno.test("grådig velger butikken med flest linjer, ikke første i rekkefølgen", () => {
  const lines = [li("1", "A"), li("2", "B"), li("3", "C")];
  const cov = [
    { store_id: "s1", product_id: "A" },
    { store_id: "s2", product_id: "A" }, { store_id: "s2", product_id: "B" }, { store_id: "s2", product_id: "C" },
  ];
  // s2 dekker alt → trinn 1
  const r = planGroups(lines, cov, ["s1", "s2"]);
  assertEquals(r.groups.length, 1);
  assertEquals(r.groups[0].candidates, ["s2"]);
});

const HOURS = { mon: ["10:00", "17:00"], tue: ["10:00", "17:00"], wed: ["10:00", "17:00"], thu: ["10:00", "17:00"], fri: ["10:00", "17:00"], sat: ["10:00", "15:00"], sun: null } as Record<string, [string, string] | null>;

Deno.test("frist innenfor samme dag", () => {
  // Torsdag 27. aug 2026 kl 11:00 Oslo (UTC+2) = 09:00Z
  const from = new Date("2026-08-27T09:00:00Z");
  const d = deadlineWithinBusinessHours(from, 3, HOURS);
  assertEquals(d.toISOString(), "2026-08-27T12:00:00.000Z"); // 14:00 Oslo
});

Deno.test("frist ruller over stengetid til neste dag", () => {
  // Torsdag 16:00 Oslo, 3 t frist: 1 t igjen i dag, 2 t fredag fra 10:00 → 12:00 Oslo = 10:00Z
  const from = new Date("2026-08-27T14:00:00Z");
  const d = deadlineWithinBusinessHours(from, 3, HOURS);
  assertEquals(d.toISOString(), "2026-08-28T10:00:00.000Z");
});

Deno.test("frist hopper over søndag", () => {
  // Lørdag 14:30 Oslo, 3 t: 0,5 t igjen lørdag, resten mandag 10:00 + 2,5 t = 12:30 Oslo = 10:30Z
  const from = new Date("2026-08-29T12:30:00Z");
  const d = deadlineWithinBusinessHours(from, 3, HOURS);
  assertEquals(d.toISOString(), "2026-08-31T10:30:00.000Z");
});

Deno.test("tilbud utenfor åpningstid starter ved åpning", () => {
  // Torsdag 22:00 Oslo → fredag 10:00 + 3 t = 13:00 Oslo = 11:00Z
  const from = new Date("2026-08-27T20:00:00Z");
  const d = deadlineWithinBusinessHours(from, 3, HOURS);
  assertEquals(d.toISOString(), "2026-08-28T11:00:00.000Z");
});

const NORSK = { offer_ttl_hours: 5, business_hours: HOURS, country: "NO", holiday_deadlines: true };
const DANSK = { ...NORSK, country: "DK", business_hours: { ...HOURS, sat: ["10:00", "14:00"] as [string, string] } };
/** Fristen til et tilbud sendt `lokal` norsk tid (vintertid hvis ikke annet er sagt), som «man 28.12 15:00». */
const fristen = (lokal: string, butikk: Parameters<typeof svarfrist>[1] = NORSK, sone = "+01:00") => {
  const { frist, merknad } = svarfrist(new Date(lokal + sone), butikk);
  const f = Object.fromEntries(new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(frist).map((p) => [p.type, p.value]));
  return [`${f.weekday.replace(".", "")} ${f.day}.${f.month} ${f.hour}:${f.minute}`, merknad];
};

Deno.test("svarfrist: jul og nyttår (#1110)", () => {
  assertEquals(fristen("2026-12-23T22:00"), ["man 28.12 15:00", "Flyttet fordi det er jul."]);
  assertEquals(fristen("2026-12-31T18:00"), ["lør 2.1 15:00", "Flyttet fordi det er nyttår."]);
  // KreStoffer har åpent fire timer på lørdag, så den femte timen er mandag.
  assertEquals(fristen("2026-12-31T18:00", DANSK), ["man 4.1 11:00", "Flyttet fordi det er nyttår."]);
  // Tre timer igjen lille julaften, resten etter jul.
  assertEquals(fristen("2026-12-23T14:00"), ["man 28.12 12:00", "Flyttet fordi det er jul."]);
  assertEquals(fristen("2026-12-30T16:00"), ["lør 2.1 14:00", "Flyttet fordi det er nyttår."]);
  assertEquals(fristen("2027-03-24T18:00"), ["lør 27.3 15:00", "Flyttet fordi det er påske."]);
});

Deno.test("svarfrist: en vanlig dag er helt lik som før, og med bryteren av er alle dager det", () => {
  const av = { ...NORSK, holiday_deadlines: false, closed_from: "2026-12-01", closed_to: "2027-12-31" };
  for (let t = Date.UTC(2026, 11, 1); t < Date.UTC(2027, 11, 1); t += 5 * 3600_000 + 7 * 60_000) {
    const fra = new Date(t), gammel = deadlineWithinBusinessHours(fra, 5, HOURS);
    assertEquals(svarfrist(fra, av), { frist: gammel, merknad: null, stengt: false });
    const ny = svarfrist(fra, NORSK);
    // Flyttet fram når det står hvorfor, ellers på minuttet som før.
    assertEquals(ny.merknad ? ny.frist > gammel : ny.frist.getTime() === gammel.getTime(), true, fra.toISOString());
  }
  // Tirsdag 12. januar 2027.
  assertEquals([fristen("2027-01-12T09:00"), fristen("2027-01-12T11:30"), fristen("2027-01-12T15:00"), fristen("2027-01-12T20:00")],
    [["tir 12.1 15:00", null], ["tir 12.1 16:30", null], ["ons 13.1 13:00", null], ["ons 13.1 15:00", null]]);
  // Lørdag kveld: søndagen er stengt som alltid, og er ingen flytting.
  assertEquals(fristen("2027-01-16T18:00"), ["man 18.1 15:00", null]);
  // En rød dag etter stengetid flytter ingenting.
  assertEquals(fristen("2028-05-17T18:00", NORSK, "+02:00"), ["tor 18.5 15:00", null]);
});

Deno.test("svarfrist: hvert land har sine helligdager, og søndag teller aldri", () => {
  // 1. mai 2028 er en mandag, 17. mai en onsdag, 5. juni 2029 en tirsdag.
  assertEquals([fristen("2028-05-01T09:00", NORSK, "+02:00"), fristen("2028-05-01T09:00", DANSK, "+02:00")], [["tir 2.5 15:00", "Flyttet fordi det er 1. mai."], ["man 1.5 15:00", null]]);
  assertEquals([fristen("2028-05-17T09:00", NORSK, "+02:00"), fristen("2028-05-17T09:00", DANSK, "+02:00")], [["tor 18.5 15:00", "Flyttet fordi det er 17. mai."], ["ons 17.5 15:00", null]]);
  assertEquals([fristen("2029-06-05T09:00", NORSK, "+02:00"), fristen("2029-06-05T09:00", DANSK, "+02:00")], [["tir 5.6 15:00", null], ["ons 6.6 15:00", "Flyttet fordi det er grunnlovsdag."]]);
  const sondagsapen = { ...NORSK, business_hours: { ...HOURS, sun: ["12:00", "17:00"] as [string, string] } };
  assertEquals(fristen("2027-01-16T18:00", sondagsapen), ["man 18.1 15:00", null]);
});

Deno.test("svarfrist: butikken har selv stengt", () => {
  const ferie = { ...NORSK, closed_from: "2026-12-28", closed_to: "2026-12-30" };
  assertEquals(fristen("2026-12-23T22:00", ferie), ["lør 2.1 15:00", "Flyttet fordi det er jul og nyttår, og butikken har stengt til og med 30.12."]);
  assertEquals(fristen("2027-02-16T09:00", { ...NORSK, closed_from: "2027-02-15", closed_to: "2027-02-20" }), ["man 22.2 15:00", "Flyttet fordi butikken har stengt til og med 20.2."]);
  // Stengingen starter i morgen, og det er en time igjen av dagen.
  assertEquals(fristen("2027-02-15T16:00", { ...NORSK, closed_from: "2027-02-16", closed_to: "2027-02-16" }), ["ons 17.2 14:00", "Flyttet fordi butikken har stengt til og med 16.2."]);
  assertEquals(fristen("2027-02-15T11:00", { ...NORSK, closed_from: "2027-02-16", closed_to: "2027-02-16" }), ["man 15.2 16:00", null]);
});

Deno.test("en ny frist løper fra neste åpne dag", () => {
  const ny = (iso: string) => svarfrist(nesteDag(new Date(iso)), NORSK).frist.toISOString();
  assertEquals(ny("2027-01-12T14:00:30Z"), "2027-01-13T14:00:00.000Z");
  assertEquals(ny("2027-01-16T14:00:30Z"), "2027-01-18T14:00:00.000Z"); // lørdag → mandag
  assertEquals(ny("2026-12-24T14:00:30Z"), "2026-12-28T14:00:00.000Z"); // #1110
});

Deno.test("ny frist når ingen andre har garnet: samme butikk, én gang", () => {
  const o = (store_id: string, status: string, ekstra = {}) => ({ store_id, status, deadline_at: "2026-12-28T14:00:00Z", extended_at: null, holiday_deadlines: true, ...ekstra });
  const ingen = new Map();
  assertEquals(nyFristTil([o("a", "expired")], ["a"], ingen), "a");
  // Bryteren er av, garnet er solgt, butikken sa nei, eller den har alt fått en ny frist.
  assertEquals(nyFristTil([o("a", "expired", { holiday_deadlines: false })], ["a"], ingen), null);
  assertEquals(nyFristTil([o("a", "expired")], [], ingen), null);
  assertEquals(nyFristTil([o("a", "declined")], ["a"], ingen), null);
  assertEquals(nyFristTil([o("a", "expired", { extended_at: "2026-12-28T14:00:00Z" })], ["a"], ingen), null);
  // To lot fristen gå ut: den siste får den, og etter den får ingen flere.
  const to = [o("a", "expired"), o("b", "expired", { deadline_at: "2026-12-29T14:00:00Z" })];
  assertEquals(nyFristTil(to, ["a", "b"], ingen), "b");
  assertEquals(nyFristTil([to[0], { ...to[1], extended_at: "2026-12-29T14:00:00Z" }], ["a", "b"], ingen), null);
  assertEquals(nyFristTil([o("a", "expired")], ["a"], new Map([["a", { til: "2027-01-31", lenge: true }]])), null);
});

Deno.test("en butikk som har stengt, spørres bare når ingen åpne har garnet", () => {
  const na = new Date("2027-02-15T08:00:00Z");
  const butikk = (id: string, closed_from: string | null, closed_to: string | null, paa = true) => ({ ...NORSK, id, closed_from, closed_to, holiday_deadlines: paa });
  const stengte = finnStengte([
    butikk("apen", null, null), butikk("kort", "2027-02-15", "2027-02-17"), butikk("lang", "2027-02-10", "2027-03-01"),
    butikk("senere", "2027-02-20", "2027-02-28"), butikk("ferdig", "2027-02-01", "2027-02-14"), butikk("av", "2027-02-15", "2027-02-17", false),
  ], na);
  assertEquals([...stengte], [["kort", { til: "2027-02-17", lenge: false }], ["lang", { til: "2027-03-01", lenge: true }]]);
  // Den som har stengt lenge, spørres ikke: da må Garnly avgjøre ordren.
  assertEquals(apneForst(["lang", "kort", "apen"], stengte), ["apen", "kort"]);
  assertEquals(apneForst(["b", "a"], new Map()), ["b", "a"]);

  const lines = [li("1", "A"), li("2", "B")];
  const har = (id: string, ...p: string[]) => p.map((product_id) => ({ store_id: id, product_id }));
  const plan = (cov: { store_id: string; product_id: string }[], delbar = true) =>
    planMedStengte(lines, cov, ["kort", "apen", "x"], stengte, delbar).groups.map((g) => [g.line_items.map((l) => l.product_id).join(""), ...g.candidates]);
  // Den åpne har alt, og den stengte står bak i køen.
  assertEquals(plan([...har("kort", "A", "B"), ...har("apen", "A", "B")]), [["AB", "apen", "kort"]]);
  // To åpne har alt til sammen.
  assertEquals(plan([...har("kort", "A", "B"), ...har("apen", "A"), ...har("x", "B")]), [["A", "apen", "kort"], ["B", "x", "kort"]]);
  // Utenfor Norge deles ingen ordre, så da må den vente på den stengte.
  assertEquals(plan([...har("kort", "A", "B"), ...har("apen", "A"), ...har("x", "B")], false), [["AB", "kort"]]);
  // De åpne mangler noe: hele ordren til den som har alt.
  assertEquals(plan([...har("kort", "A", "B"), ...har("apen", "A")]), [["AB", "kort"]]);
  // Ingen har stengt: som planGroups.
  const cov = [...har("kort", "A"), ...har("apen", "A", "B")];
  assertEquals(planMedStengte(lines, cov, ["kort", "apen"], new Map(), true), planGroups(lines, cov, ["kort", "apen"]));
});

const P = (o: Partial<ProductRow>): ProductRow => ({
  id: o.id ?? "p", ean: null, sku: null, name: o.name ?? "x", brand: null, yarn_name: null, color_code: null, color_name: null,
  shopify_product_id: null, shopify_variant_id: null, shopify_inventory_item_id: null, active: true, exclude_from_sync: false, ...o,
});

Deno.test("matching: EAN først, så SKU, så navn", () => {
  const products = [
    P({ id: "1", ean: "7020000000019", name: "Sandnes Garn Lun Merino – Hvit" }),
    P({ id: "2", sku: "SG-1001", name: "Dale Garn Alpakka – Storm Blue" }),
    P({ id: "3", name: "Filcolana Peruvian – Cream", brand: "Filcolana", yarn_name: "Peruvian", color_name: "Cream" }),
  ];
  const { matched, unmatched } = matchLines([
    { ean: "7020000000019", sku: "X", name: "noe annet", qty: 5 },
    { ean: null, sku: "sg-1001", name: null, qty: 2 },
    { ean: null, sku: null, name: "FILCOLANA  Peruvian - Cream", qty: 1 },
    { ean: "9999999999999", sku: null, name: "Ukjent", qty: 1 },
  ], products);
  assertEquals(matched.map((m) => m.product.id), ["1", "2", "3"]);
  assertEquals(unmatched.length, 1);
});

Deno.test("normName", () => {
  assertEquals(normName("Lun Merino – Hvit"), "lun merino hvit");
  assertEquals(normName("  Alpakka  Følgetråd - Storm Blue!"), "alpakka følgetråd storm blue");
});

Deno.test("matching: alias slår SKU og navn, men ikke EAN", () => {
  const products = [
    P({ id: "cc501", name: "Cardiff Cashmere Classic – 501 Neve" }),
    P({ id: "x", ean: "5744003423439", name: "Isager Palet – Blush" }),
  ];
  const aliases = new Map([["1052167", "cc501"], ["v:114413", "cc501"]]);
  const { matched, unmatched } = matchLines([
    { ean: null, sku: "1052167", name: "Cashmere Classic 501", qty: 9, external_id: "1052167" },
    { ean: "7000001016607", sku: null, name: "Cardiff Cashmere Classic 501 Neve", qty: 3, external_id: "v:114413" },
    { ean: "5744003423439", sku: null, name: "Palet - Blush", qty: 15, external_id: "202001" },
    { ean: null, sku: "999", name: "Ukjent", qty: 1, external_id: "999" },
  ], products, aliases);
  assertEquals(matched.map((m) => m.product.id), ["cc501", "cc501", "x"]);
  assertEquals(unmatched.length, 1);
});

Deno.test("normalizeEan: GTIN-14 med ledende null = EAN-13, korte interne koder forkastes", async () => {
  const { normalizeEan } = await import("./adapters/types.ts");
  assertEquals(normalizeEan("05744003423439"), "5744003423439");
  assertEquals(normalizeEan("5744003423439"), "5744003423439");
  assertEquals(normalizeEan("18379"), null);
  assertEquals(normalizeEan(""), null);
});

Deno.test("replanIsUseful: framgang så lenge noen linjer blir dekket", async () => {
  const { replanIsUseful } = await import("./routing.ts");
  const L = (id: string) => ({ line_item_id: id, variant_id: "v", product_id: "p" + id, qty: 1, title: id });
  const a = L("a"), b = L("b");

  // Splitt på to butikker.
  assertEquals(replanIsUseful([{ line_items: [a], candidates: ["s2"] }, { line_items: [b], candidates: ["s3"] }], [], 2), true);
  // Én butikk tar halve, resten eskalerer: halve ordren blir levert.
  assertEquals(replanIsUseful([{ line_items: [a], candidates: ["s2"] }], [b], 2), true);
  // En butikk som ikke var kandidat sist tar alt. Framgang, ikke en runddans:
  // butikkene som har sagt nei til ordren er allerede holdt utenfor.
  assertEquals(replanIsUseful([{ line_items: [a, b], candidates: ["s4"] }], [], 2), true);
  // Ingen av de gjenværende dekker noe.
  assertEquals(replanIsUseful([], [a, b], 2), false);
});

import { storesToReoffer } from "./routing.ts";

Deno.test("storesToReoffer: utløpt frist og tom-for-lager spørres igjen, aktivt avslag ikke", () => {
  const offers = [
    { store_id: "strikkefryd", status: "expired" },
    { store_id: "garnkilden", status: "declined" },
    { store_id: "c", status: "declined_stock" },
    { store_id: "d", status: "pending" },
  ];
  assertEquals(storesToReoffer(["strikkefryd", "garnkilden", "c", "d", "ny"], offers), ["strikkefryd", "c", "ny"]);
});

Deno.test("storesToReoffer: ingen kvalifiserte – ingen nye tilbud", () => {
  assertEquals(storesToReoffer([], [{ store_id: "a", status: "expired" }]), []);
});

Deno.test("routingCountry: leveringslandet, ellers Norge", () => {
  assertEquals(routingCountry("DK"), "DK");
  assertEquals(routingCountry(" dk "), "DK");
  assertEquals(routingCountry("NO"), "NO");
  assertEquals(routingCountry(null), "NO");
  assertEquals(routingCountry(""), "NO");
  assertEquals(routingCountry("Danmark"), "NO");
});

Deno.test("sammeLand: aldri over tollgrensen, butikk uten land er norsk", () => {
  assertEquals(sammeLand("DK", "DK"), true);
  assertEquals(sammeLand("DK", "NO"), false);
  assertEquals(sammeLand("NO", null), true);
  assertEquals(sammeLand(null, "NO"), true);
  assertEquals(sammeLand("DK", null), false);
});

Deno.test("lagerNokkel: landet foran lokasjonen, butikk uten land er norsk", () => {
  assertEquals(lagerNokkel("DK", "gid://shopify/Location/9"), "DK:gid://shopify/Location/9");
  assertEquals(lagerNokkel(null, "gid://shopify/Location/1"), "NO:gid://shopify/Location/1");
});

Deno.test("senderTil: eget land og ship_countries, aldri ellers", () => {
  const krestoffer = { country: "DK", ship_countries: ["DE", "se"] };
  assertEquals(senderTil(krestoffer, "DK"), true);
  assertEquals(senderTil(krestoffer, "DE"), true);
  assertEquals(senderTil(krestoffer, "SE"), true);
  assertEquals(senderTil(krestoffer, "NO"), false);
  assertEquals(senderTil(krestoffer, null), false); // uten adresse rutes ordren i Norge
  assertEquals(senderTil({ country: "NO" }, "NO"), true);
  assertEquals(senderTil({ country: "NO", ship_countries: null }, "DE"), false);
});

Deno.test("kanDeles: bare ordrer til Norge deles", () => {
  assertEquals(kanDeles("NO"), true);
  assertEquals(kanDeles(null), true);
  assertEquals(kanDeles("DK"), false);
  assertEquals(kanDeles("DE"), false);
});

Deno.test("helOrdre: én gruppe med alt, ellers eskaleres alt", () => {
  const a = { line_item_id: "a", product_id: "p1", qty: 1 };
  const b = { line_item_id: "b", product_id: "p2", qty: 1 };
  const hel = { groups: [{ line_items: [a, b], candidates: ["s1"] }], uncovered: [] };
  assertEquals(helOrdre(hel, [a, b]), hel);
  const delt = { groups: [{ line_items: [a], candidates: ["s1"] }, { line_items: [b], candidates: ["s2"] }], uncovered: [] };
  assertEquals(helOrdre(delt, [a, b]), { groups: [], uncovered: [a, b] });
  const delvis = { groups: [{ line_items: [a], candidates: ["s1"] }], uncovered: [b] };
  assertEquals(helOrdre(delvis, [a, b]), { groups: [], uncovered: [a, b] });
});

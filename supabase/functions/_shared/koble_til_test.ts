import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { butikkUrl, lesTilbakekall, wooLenke } from "./koble_til.ts";
import { gyldigGtin, lesWoo, wooGet, wooLinje } from "./adapters/woocommerce.ts";
import { AdapterError } from "./adapters/types.ts";
import { forGammelt } from "./adapters/csv.ts";
import { erHelligdag } from "./routing.ts";
import { matchLines } from "./matching.ts";
import type { ProductRow } from "./types.ts";

const svar = (d: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(d), { status, headers: h });
const N = { key: "ck_x", secret: "cs_x" };

Deno.test("adressen butikken skriver inn", () => {
  assertEquals(butikkUrl(" Garnbutikken.no "), "https://garnbutikken.no");
  assertEquals(butikkUrl("http://www.butikk.dk/shop/"), "https://www.butikk.dk/shop");
  assertEquals(butikkUrl("https://butikk.no/wp-admin/index.php"), "https://butikk.no");
  assertEquals(butikkUrl("https://butikk.no/wp-json/"), "https://butikk.no");
});

Deno.test("adresser serveren aldri skal hente fra", () => {
  for (const u of ["", "butikk", "localhost", "https://127.0.0.1", "10.0.0.1", "https://[::1]/", "http://2130706433", "https://x.internal", "https://a.supabase.co",
    "https://bruker:pass@butikk.no", "https://butikk.no:8080", "ftp://butikk.no", "file:///etc/passwd", "javascript:alert(1)", "garn butikk.no", null, 5]) {
    assertEquals(butikkUrl(u), null, String(u));
  }
});

Deno.test("lenken til WooCommerce ber bare om lesing", () => {
  const u = new URL(wooLenke({ shopUrl: "https://b.no/shop", state: "abc", retur: "https://p.no/r", mottak: "https://m.no/f?svar=woo" }));
  assertEquals(u.pathname, "/shop/wc-auth/v1/authorize");
  assertEquals(Object.fromEntries(u.searchParams), { app_name: "Garnly", scope: "read", user_id: "abc", return_url: "https://p.no/r", callback_url: "https://m.no/f?svar=woo" });
});

Deno.test("svaret fra WooCommerce: riktig form, og bare lesetilgang", () => {
  const ok = { key_id: 1, user_id: "a".repeat(32), consumer_key: "ck_" + "a".repeat(40), consumer_secret: "cs_" + "b".repeat(40), key_permissions: "read" };
  assertEquals(lesTilbakekall(ok), { state: ok.user_id, key: ok.consumer_key, secret: ok.consumer_secret });
  assertEquals(lesTilbakekall({ ...ok, key_permissions: "read_write" }), "for_mye_tilgang");
  assertEquals(lesTilbakekall({ ...ok, consumer_key: "x" }), "ugyldig");
  assertEquals(lesTilbakekall(null), "ugyldig");
});

Deno.test("WooCommerce: varianter, og en vare butikken ikke teller er aldri med", async () => {
  const hent = (u: string) =>
    Promise.resolve(svar(
      /variations\?/.test(u)
        ? [
          { id: 11, manage_stock: true, stock_quantity: 4, sku: "a", global_unique_id: "5711028832101", attributes: [{ name: "Størrelse", option: "50 g" }, { name: "Farve", option: "202 Bl&aring;" }] },
          { id: 12, manage_stock: "parent", stock_quantity: 40, attributes: [{ name: "Farve", option: "203" }] },
          { id: 13, manage_stock: true, stock_quantity: -2, attributes: [{ name: "Farve", option: "204" }] },
        ]
        : [
          { id: 1, type: "variable", name: "Bella", brands: [{ name: "Permin" }] },
          { id: 2, type: "simple", name: "Pinne", manage_stock: false },
          { id: 3, type: "external", name: "Annonse", manage_stock: true, stock_quantity: 3 },
        ],
    ));
  const r = await lesWoo("https://b.dk", N, hent, 1);
  assertEquals(r.utenTelling, 2);
  assertEquals(r.lines, [
    { ean: "5711028832101", sku: "a", name: "Bella 50 g 202 Blå", qty: 4, external_id: "w:11", yarn: "Bella", color: "202 Blå", brand: "Permin" },
    { ean: null, sku: null, name: "Bella 204", qty: 0, external_id: "w:13", yarn: "Bella", color: "204", brand: "Permin" },
  ]);
});

Deno.test("WooCommerce: 100 varer betyr at det finnes en side til", async () => {
  const sett: string[] = [];
  const r = await lesWoo("https://b.dk", N, (u) => {
    sett.push(u);
    return Promise.resolve(svar(sett.length === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: i, type: "simple", name: "x", manage_stock: true, stock_quantity: 1 })) : []));
  }, 1);
  assertEquals([sett.length, r.lines.length], [2, 100]);
});

Deno.test("feil nøkkel stopper med en gang, 503 prøves igjen, og nøkkelen følger aldri med til en ny adresse", async () => {
  let n = 0;
  const e = await assertRejects(() => wooGet("https://b.dk", "/products", N, () => (n++, Promise.resolve(svar({}, 401))), 1), AdapterError, "koble til på nytt");
  assertEquals([n, e.status], [1, 401]);
  n = 0;
  assertEquals(await wooGet("https://b.dk", "/products", N, () => Promise.resolve(++n < 3 ? svar({}, 503) : svar([])), 1), []);
  await assertRejects(() => wooGet("https://b.dk", "/products", N, (_u, i) => (assertEquals(i?.redirect, "manual"), Promise.resolve(svar({}, 301, { location: "https://x.no" }))), 1), AdapterError, "flyttet");
  await assertRejects(() => wooGet("https://b.dk", "/products", N, () => Promise.reject(new Error("nett")), 1), AdapterError, "svarer ikke");
});

Deno.test("strekkoden finnes i feltet, i en utvidelse eller som varenummer", () => {
  const v = { id: 1, name: "x", manage_stock: true, stock_quantity: 1 };
  assertEquals(wooLinje({ ...v, meta_data: [{ key: "_alg_ean", value: "7072993002511" }] })!.ean, "7072993002511");
  assertEquals(wooLinje({ ...v, sku: "5711028832101" })!.ean, gyldigGtin("5711028832101") ? "5711028832101" : null);
  assertEquals([gyldigGtin("4006381333931"), gyldigGtin("4006381333932"), gyldigGtin("12345678"), gyldigGtin("1012")], [true, false, false, false]);
});

Deno.test("et regneark er gammelt etter et døgn", () => {
  const na = Date.parse("2026-12-24T12:00:00Z");
  assertEquals([forGammelt("2026-12-23T12:30:00Z", 24, {}, na), forGammelt("2026-12-23T11:30:00Z", 24, {}, na)], [false, true]);
});

Deno.test("dager butikken er stengt teller ikke for regnearket", () => {
  const d = ["10:00", "17:00"] as [string, string];
  const uke = { mon: d, tue: d, wed: d, thu: d, fri: d, sat: d, sun: null };
  const gammelt = (fra: string, til: string, h: Record<string, [string, string] | null> = uke, land = "NO") => forGammelt(fra, 24, { business_hours: h, country: land }, Date.parse(til));
  // Lastet opp lørdag 12. desember kl. 15: holder til mandag kl. 15, for søndagen er stengt.
  assertEquals([gammelt("2026-12-12T14:00:00Z", "2026-12-14T13:59:00Z"), gammelt("2026-12-12T14:00:00Z", "2026-12-14T14:01:00Z")], [false, true]);
  // Lastet opp på den stengte dagen: klokka starter ved midnatt.
  assertEquals([gammelt("2026-12-13T12:00:00Z", "2026-12-14T22:59:00Z"), gammelt("2026-12-13T12:00:00Z", "2026-12-14T23:01:00Z")], [false, true]);
  // Sommertiden starter søndag 28. mars 2027, og det døgnet er stengt.
  assertEquals([gammelt("2027-03-27T14:00:00Z", "2027-03-29T12:59:00Z"), gammelt("2027-03-27T14:00:00Z", "2027-03-29T13:01:00Z")], [false, true]);
  // Julaften kl. 12 (torsdag): fredag og lørdag er juledagene, søndag er stengt. Holder til mandag 28. kl. 12.
  assertEquals([gammelt("2026-12-24T11:00:00Z", "2026-12-28T10:59:00Z"), gammelt("2026-12-24T11:00:00Z", "2026-12-28T11:01:00Z")], [false, true]);
  // 17. mai 2028 (onsdag) er rød i Norge, ikke i Danmark.
  assertEquals([gammelt("2028-05-16T10:00:00Z", "2028-05-18T09:00:00Z"), gammelt("2028-05-16T10:00:00Z", "2028-05-18T09:00:00Z", uke, "DK")], [false, true]);
  // Uten noen åpen dag teller alt.
  assertEquals(gammelt("2026-12-12T14:00:00Z", "2026-12-14T13:59:00Z", { mon: null }), true);
});

Deno.test("butikker som kobler til selv: varenummer og navn kobler aldri av seg selv", () => {
  const p = { id: "p1", ean: "7072993002511", sku: "1012", name: "Tynn Silk Mohair 1012", active: true } as ProductRow;
  const l = (o: object) => ({ ean: null, sku: null, name: null, qty: 1, ...o });
  const linjer = [l({ sku: "1012" }), l({ name: "Tynn Silk Mohair 1012" }), l({ ean: "7072993002511" }), l({ external_id: "w:9" })];
  assertEquals(matchLines(linjer, [p], new Map([["w:9", "p1"]]), true).matched.map((m) => m.via), ["ean", "alias"]);
  assertEquals(matchLines(linjer, [p], new Map([["w:9", "p1"]])).matched.length, 4);
});

Deno.test("helligdager følger påsken", () => {
  const rod = (d: string, land = "NO") => { const [y, m, dag] = d.split("-").map(Number); return erHelligdag(y, m, dag, land); };
  // Påskedag 28. mars 2027 og 16. april 2028.
  assertEquals(["2027-03-25", "2027-03-26", "2027-03-28", "2027-03-29", "2027-05-06", "2027-05-16", "2027-05-17", "2028-04-13", "2028-04-17"].map((d) => rod(d)), Array(9).fill(true));
  assertEquals([rod("2027-03-24"), rod("2027-03-30"), rod("2027-12-24"), rod("2027-05-01", "DK"), rod("2027-12-25", "SE")], Array(5).fill(false));
});

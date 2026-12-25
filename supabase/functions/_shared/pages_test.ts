import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { allRows, loadAliases, PAGE_SIZE } from "./pages.ts";

/** Som PostgREST: aldri mer enn 1000 rader, uansett hva man ber om, og ingen beskjed om at det finnes flere. */
function fakeRest<T>(rows: T[]) {
  const calls: Array<[number, number]> = [];
  const page = (from: number, to: number) => {
    calls.push([from, to]);
    return Promise.resolve({ data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null });
  };
  return { calls, page };
}
const numbers = (n: number) => Array.from({ length: n }, (_, i) => i);

Deno.test("allRows: leser forbi 1000 rader, i rekkefølge og uten dubletter", async () => {
  const { page, calls } = fakeRest(numbers(1463));
  assertEquals(await allRows("rader", page), numbers(1463));
  assertEquals(calls, [[0, 999], [1000, 1999]]);
});

Deno.test("allRows: nøyaktig full side gir ett kall til, tom tabell gir ett", async () => {
  const full = fakeRest(numbers(2 * PAGE_SIZE));
  assertEquals((await allRows("rader", full.page)).length, 2000);
  assertEquals(full.calls.length, 3);
  const tom = fakeRest([]);
  assertEquals(await allRows("rader", tom.page), []);
  assertEquals(tom.calls.length, 1);
});

Deno.test("allRows: en feil midtveis stopper lesingen, den gir aldri en halv liste", async () => {
  const page = (from: number) => Promise.resolve(from ? { data: null, error: { message: "tidsavbrudd" } } : { data: numbers(1000), error: null });
  await assertRejects(() => allRows("product_aliases", page), Error, "product_aliases: tidsavbrudd");
});

Deno.test("loadAliases: alle aliasene til én butikk, også når den har flere enn 1000", async () => {
  // KreStoffer 25.12.2026: 1463 alias. Radene ligger hulter til bulter, som i en tabell uten rekkefølge.
  const table = numbers(1463).map((i) => ({ store_id: "kre", external_id: `v:${(i * 733) % 1463}`, product_id: `p${(i * 733) % 1463}` }));
  table.splice(700, 0, { store_id: "andre", external_id: "v:1", product_id: "feil" });
  let ordered = "";
  const db = {
    from: (name: string) => {
      assertEquals(name, "product_aliases");
      return {
        select: () => ({
          eq: (_column: string, store: string) => ({
            order: (column: "external_id") => {
              ordered = column;
              const rows = table.filter((r) => r.store_id === store).sort((a, b) => a[column] < b[column] ? -1 : 1);
              return { range: (from: number, to: number) => fakeRest(rows).page(from, to) };
            },
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
  const aliases = await loadAliases(db, "kre");
  assertEquals(aliases.size, 1463);
  assertEquals(aliases.get("v:1"), "p1");
  assertEquals(aliases.get("v:1462"), "p1462");
  assertEquals(ordered, "external_id");
});

/**
 * import-partner-yarn: garnet KreStoffer har, inn i Garnlys Shopify (byggeplan §15d, Embrik 09.12.2026).
 *
 * Vedlikeholdsjobb, ikke cron. Kjøres manuelt i små porsjoner (Edge Functions har tidsgrense):
 *   select call_edge_function('import-partner-yarn', '{"store_slug":"krestoffer", "items":[…], …}'::jsonb);
 *
 * Per garn i `items` (tekstene vi har skrevet, se _shared/partner_import.ts):
 *  1. Henter produktet fra butikkens offentlige nettbutikk (`/products/<handle>.json`).
 *  2. Finner strekkodene i unmatched_items (etter navn) og hopper over farger Garnly alt har.
 *  3. `productSet` som UTKAST med Garnlys tekst, butikkens bilder og pris omregnet til NOK.
 *  4. Faste DKK-priser i prislista for Danmark = butikkens egen pris.
 *  5. Koblingen butikkens variant → Garnly-varianten lagres i partner_imports. Etter sync-products
 *     blir den til product_aliases (`v:<variant-id>`, link_partner_imports()), så lageret matcher
 *     selv uten EAN.
 * Med `activate_existing` brukes et utkast Garnly alt har (samme handle): pris, kobling og taggen.
 *
 * **Publisering gjøres ikke her.** Appens nøkkel har ikke write_publications eller
 * read/write_translations (09.12.2026). Etterpå, med en nøkkel som har det (Shopify-koblingen):
 * ta produktene ut av publikasjonen for Norge, publiser dem i nettbutikken, registrer den danske
 * beskrivelsen (beskrivelseHtml(tekst, "da")) og sett dem aktive – i den rekkefølgen, så de aldri
 * vises i Norge.
 *
 * Finnes handelen alt i Garnly (`handle_new`), hoppes garnet over: jobben tåler å kjøres på nytt.
 * Bruker Admin API 2026-10 (barcodes-lista, files på productSet), ikke 2025-07 som resten.
 */
import { adminClient, json, requireInternalSecret } from "../_shared/db.ts";
import { adminToken } from "../_shared/shopify.ts";
import { fargerSomSkalInn, type GarnTekst, type KildeProdukt, produktInput, TAG_KUN_PARTNER } from "../_shared/partner_import.ts";

const VERSJON = "2026-10";

// deno-lint-ignore no-explicit-any
async function gql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const shop = Deno.env.get("SHOPIFY_SHOP");
  if (!shop) throw new Error("SHOPIFY_SHOP mangler");
  for (let forsok = 0; forsok < 4; forsok++) {
    const res = await fetch(`https://${shop}/admin/api/${VERSJON}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await adminToken(shop) },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 2000 * (forsok + 1))); continue; }
    const svar = await res.json();
    if (svar.errors?.length) {
      if (svar.errors.some((e: { extensions?: { code?: string } }) => e.extensions?.code === "THROTTLED") && forsok < 3) {
        await new Promise((r) => setTimeout(r, 2000 * (forsok + 1)));
        continue;
      }
      throw new Error("GraphQL: " + svar.errors.map((e: { message: string }) => e.message).join("; "));
    }
    return svar.data as T;
  }
  throw new Error("Shopify: for mange forsøk");
}

function brukerfeil(data: Record<string, { userErrors?: Array<{ field?: string[]; message: string }> }>, felt: string) {
  const f = data?.[felt]?.userErrors ?? [];
  if (f.length) throw new Error(`${felt}: ` + f.map((e) => `${(e.field ?? []).join(".")} ${e.message}`).join("; "));
}

interface Body {
  store_slug: string;
  shop_url: string; // butikkens offentlige nettbutikk, f.eks. https://krestoffer.dk
  items: GarnTekst[];
  nok_per_dkk: number;
  dk_price_list_id: string;
  online_store_publication_id: string;
  norway_publication_id: string;
  status?: "DRAFT" | "ACTIVE";
  dry_run?: boolean;
  /** Finnes garnet alt som utkast i Garnly (Halvors utkast, okt. 2026), aktiveres det bare i Danmark. */
  activate_existing?: boolean;
}

/**
 * Et utkast Garnly alt har (med fargekoder og strekkoder): aktiveres bare i Danmark, med butikkens
 * pris på fargene butikken har (koblet på EAN). Et produkt som alt er aktivt uten taggen, røres ikke:
 * det vises i Norge og er ikke vårt å flytte.
 */
async function aktiverUtkast(
  produktId: string,
  kilde: KildeProdukt,
  eanEtterNavn: Map<string, string>,
  butikkId: string,
  b: Body,
  db: ReturnType<typeof adminClient>,
): Promise<Record<string, unknown>> {
  const p = await gql<{ product: { id: string; status: string; tags: string[]; variants: { nodes: Array<{ id: string; barcodes: { nodes: Array<{ value: string }> } }> } } }>(
    `query($id: ID!) { product(id: $id) { id status tags variants(first: 250) { nodes { id barcodes(first: 3) { nodes { value } } } } } }`, { id: produktId });
  const produkt = p.product;
  if (produkt.status === "ACTIVE" && !produkt.tags.includes(TAG_KUN_PARTNER)) return { hoppet: "aktiv i Norge", id: produktId };

  const variantEtterEan = new Map<string, string>();
  for (const v of produkt.variants.nodes) for (const bc of v.barcodes.nodes) variantEtterEan.set(bc.value, v.id);
  const lenker = kilde.variants.flatMap((v) => {
    const ean = eanEtterNavn.get(`${kilde.title} ${v.title}`.trim().toLowerCase());
    const variant = ean ? variantEtterEan.get(ean) : undefined;
    return variant ? [{ store_id: butikkId, external_id: `v:${v.id}`, shopify_product_id: produktId, shopify_variant_id: variant, ean, dkk: Number(v.price) }] : [];
  });
  if (b.dry_run) return { utkast: produktId, farger_i_utkast: produkt.variants.nodes.length, farger_hos_butikken: kilde.variants.length, koblet: lenker.length };

  const { error } = await db.from("partner_imports").upsert(lenker, { onConflict: "store_id,external_id" });
  if (error) throw new Error(`partner_imports: ${error.message}`);
  const priser = lenker.map((l) => ({ variantId: l.shopify_variant_id, price: { amount: l.dkk.toFixed(2), currencyCode: "DKK" } }));
  for (let i = 0; i < priser.length; i += 100) {
    const pr = await gql(`mutation($id: ID!, $p: [PriceListPriceInput!]!) {
      priceListFixedPricesAdd(priceListId: $id, prices: $p) { userErrors { field message } } }`,
      { id: b.dk_price_list_id, p: priser.slice(i, i + 100) });
    brukerfeil(pr, "priceListFixedPricesAdd");
  }
  const tag = await gql(`mutation($id: ID!, $t: [String!]!) { tagsAdd(id: $id, tags: $t) { userErrors { field message } } }`,
    { id: produktId, t: [TAG_KUN_PARTNER] });
  brukerfeil(tag, "tagsAdd");
  // Ut av Norge, publisering og aktivering gjøres etterpå (se filhodet): appens nøkkel har ikke
  // write_publications. Utkastet står som utkast til da.
  return { klar_til_aktivering: produktId, farger: produkt.variants.nodes.length, koblet: lenker.length };
}

Deno.serve(async (req) => {
  const unauthorized = requireInternalSecret(req);
  if (unauthorized) return unauthorized;
  const b = (await req.json()) as Body;
  if (!b?.store_slug || !b.shop_url || !Array.isArray(b.items) || !(b.nok_per_dkk > 0)) {
    return json({ error: "store_slug, shop_url, items og nok_per_dkk må med" }, 400);
  }
  const db = adminClient();
  const { data: butikk } = await db.from("stores").select("id").eq("slug", b.store_slug).single();
  if (!butikk) return json({ error: "Fant ikke butikken" }, 404);

  const resultat: Array<Record<string, unknown>> = [];
  for (const tekst of b.items) {
    if (tekst.skip) { resultat.push({ handle: tekst.handle, hoppet: "skip" }); continue; }
    try {
      // Finnes garnet alt i Garnly? Da er det importert før (eller lagt inn for hånd).
      const finnes = await gql<{ productByIdentifier: { id: string } | null }>(
        `query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id } }`, { h: tekst.handle_new });
      const kildeRes = await fetch(`${b.shop_url.replace(/\/$/, "")}/products/${tekst.handle}.json`);
      if (!kildeRes.ok) throw new Error(`Butikkens produkt svarte ${kildeRes.status}`);
      const kilde = (await kildeRes.json()).product as KildeProdukt;

      // Strekkodene butikken har, etter fullt navn (unmatched_items lagrer «<tittel> <variant>»).
      const navn = kilde.variants.map((v) => `${kilde.title} ${v.title}`.trim());
      const { data: umatchet } = await db.from("unmatched_items").select("name, ean")
        .eq("store_id", butikk.id).in("name", navn);
      const eanEtterNavn = new Map((umatchet ?? []).filter((r) => r.ean).map((r) => [String(r.name).toLowerCase(), String(r.ean)]));

      if (finnes.productByIdentifier) {
        if (!b.activate_existing) { resultat.push({ handle: tekst.handle, hoppet: "finnes", id: finnes.productByIdentifier.id }); continue; }
        resultat.push({ handle: tekst.handle, ...(await aktiverUtkast(finnes.productByIdentifier.id, kilde, eanEtterNavn, butikk.id, b, db)) });
        continue;
      }
      const eaner = [...eanEtterNavn.values()];
      const { data: kjente } = eaner.length
        ? await db.from("products").select("ean").in("ean", eaner)
        : { data: [] as Array<{ ean: string }> };
      const farger = fargerSomSkalInn(kilde, tekst, eanEtterNavn, new Set((kjente ?? []).map((r) => r.ean)));
      if (!farger.length) { resultat.push({ handle: tekst.handle, hoppet: "alle farger finnes" }); continue; }

      const input = produktInput(kilde, tekst, farger, b.nok_per_dkk, "DRAFT");
      if (b.dry_run) {
        resultat.push({ handle: tekst.handle, farger: farger.length, med_ean: farger.filter((f) => f.ean).length, bilder: input.files.length, eksempel: input.variants[0] });
        continue;
      }

      // 3. Produktet
      const ps = await gql(`mutation($input: ProductSetInput!) {
        productSet(input: $input, synchronous: true) {
          product { id handle variants(first: 250) { nodes { id selectedOptions { name value } } } }
          userErrors { field message } } }`, { input });
      brukerfeil(ps, "productSet");
      const produkt = ps.productSet.product as { id: string; handle: string; variants: { nodes: Array<{ id: string; selectedOptions: Array<{ value: string }> }> } };
      const varianterEtterNavn = new Map(produkt.variants.nodes.map((v) => [v.selectedOptions[0]?.value, v.id]));

      // 7. Koblingen (lagres før resten, så den ikke går tapt om noe senere feiler)
      const lenker = farger.map((f) => ({
        store_id: butikk.id,
        external_id: `v:${f.kildeVariantId}`,
        shopify_product_id: produkt.id,
        shopify_variant_id: varianterEtterNavn.get(f.navn) ?? null,
        ean: f.ean,
        dkk: Number(f.dkk),
      }));
      const { error: lenkeFeil } = await db.from("partner_imports").upsert(lenker, { onConflict: "store_id,external_id" });
      if (lenkeFeil) throw new Error(`partner_imports: ${lenkeFeil.message}`);

      // 4. Faste DKK-priser (butikkens egen pris)
      const priser = lenker.filter((l) => l.shopify_variant_id).map((l) => ({
        variantId: l.shopify_variant_id, price: { amount: l.dkk.toFixed(2), currencyCode: "DKK" },
      }));
      for (let i = 0; i < priser.length; i += 100) {
        const pr = await gql(`mutation($id: ID!, $p: [PriceListPriceInput!]!) {
          priceListFixedPricesAdd(priceListId: $id, prices: $p) { userErrors { field message } } }`,
          { id: b.dk_price_list_id, p: priser.slice(i, i + 100) });
        brukerfeil(pr, "priceListFixedPricesAdd");
      }

      // 5–6 (dansk beskrivelse, ut av Norge, publisering, aktivering) gjøres etterpå: se filhodet.
      resultat.push({ handle: tekst.handle, id: produkt.id, ny_handle: produkt.handle, farger: farger.length, med_ean: farger.filter((f) => f.ean).length, bilder: input.files.length });
    } catch (e) {
      resultat.push({ handle: tekst.handle, feil: e instanceof Error ? e.message : String(e) });
    }
  }
  return json({ ok: true, resultat });
});

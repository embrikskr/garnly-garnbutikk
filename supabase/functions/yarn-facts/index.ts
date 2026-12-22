/**
 * yarn-facts: garnfaktaene i Shopify, for admin.garnly.no (Garn og lager › Datahull).
 *
 *   POST { action: "list" }                                   alle aktive garn med hva de har og mangler
 *   POST { action: "fill", items: [{ handle, values }] }      fyller tomme felt (høyst 25 garn)
 *   POST { action: "fill", items, dry_run: true }             viser hva som ville blitt skrevet
 *
 * Tilgang: bare admin.garnly.no, med service role-nøkkelen og x-garnly-actor (_shared/admin_bridge.ts).
 * Ingenting som alt står på et garn, endres. Reglene og formene står i _shared/yarn_facts.ts.
 *
 * Beskrivelsen finnes på åtte språk til (10.12.2026). De får de samme linjene når nøkkelen har
 * read/write_translations. Har den ikke det, står den norske riktig, og svaret sier `translations: "mangler tilgang"`.
 */
import { json } from "../_shared/db.ts";
import { gql } from "../_shared/shopify.ts";
import { databaseAccepts, verifiedBridgeActor } from "../_shared/admin_bridge.ts";
import { insertFacts, metafieldsFor, missingFacts, TRANSLATED, translateValues, valueProblem, YARN_FACTS, type YarnValues } from "../_shared/yarn_facts.ts";

const FIELDS = `id handle title vendor status productType tags descriptionHtml
  metafields(first: 25, namespace: "garnly") { nodes { key value } }`;

const LIST = `query Garn($after: String) {
  products(first: 100, after: $after, query: "status:active product_type:Garn") {
    nodes { ${FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;

const ONE = `query EttGarn($id: ProductIdentifierInput!) { productByIdentifier(identifier: $id) { ${FIELDS} } }`;

const UPDATE = `mutation FyllGarn($product: ProductUpdateInput!) {
  productUpdate(product: $product) { product { id } userErrors { field message } }
}`;

const TRANSLATION = `query Oversettelser($id: ID!) {
  translatableResource(resourceId: $id) {
    translatableContent { key digest }
    ${TRANSLATED.map((l) => `${l}: translations(locale: "${l}") { key value }`).join("\n    ")}
  }
}`;

const REGISTER = `mutation Oversett($id: ID!, $t: [TranslationInput!]!) {
  translationsRegister(resourceId: $id, translations: $t) { userErrors { field message } }
}`;

interface Product {
  id: string;
  handle: string;
  title: string;
  vendor: string;
  status: string;
  productType: string;
  tags: string[];
  descriptionHtml: string;
  metafields: { nodes: Array<{ key: string; value: string }> };
}

const metafields = (p: Product) => new Map(p.metafields.nodes.map((m) => [m.key, m.value]));

async function list() {
  const out: unknown[] = [];
  let after: string | null = null;
  do {
    const d: { products: { nodes: Product[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(LIST, { after });
    for (const p of d.products.nodes) {
      const mf = metafields(p);
      out.push({
        id: p.id,
        handle: p.handle,
        title: p.title,
        vendor: mf.get("produsent") ?? p.vendor,
        tags: p.tags,
        facts: {
          fiber: mf.get("fiber") ?? null,
          lopelengde_m: Number(mf.get("lopelengde_m")) || null,
          vekt_g: Number(mf.get("vekt_g")) || null,
          pinner: mf.get("pinner") ?? null,
          strikkefasthet: mf.get("strikkefasthet") ?? null,
          vaskerad: mf.get("vaskerad") ?? null,
        },
        missing: missingFacts(mf),
      });
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  return out;
}

/** Beskrivelsen på de andre språkene. En feil her stopper ikke resten: den norske er alt lagret. */
async function fillTranslations(id: string, values: YarnValues): Promise<string> {
  try {
    const d = await gql(TRANSLATION, { id });
    const r = d.translatableResource;
    const digest = r?.translatableContent?.find((t: { key: string }) => t.key === "body_html")?.digest;
    // Alle språkene som har en oversettelse skrives, også når teksten er lik: digesten er ny, og uten den regner
    // Shopify oversettelsen som utdatert.
    const t = TRANSLATED.flatMap((locale) => {
      const old = r?.[locale]?.find((x: { key: string }) => x.key === "body_html")?.value;
      return old && digest
        ? [{ locale, key: "body_html", value: insertFacts(old, translateValues(values, locale), locale), translatableContentDigest: digest }]
        : [];
    });
    if (!t.length) return "ingen oversettelser";
    const res = await gql(REGISTER, { id, t });
    const errs = res.translationsRegister?.userErrors ?? [];
    return errs.length ? `feilet: ${errs[0].message}` : `${t.length} språk`;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return /access|scope|denied/i.test(m) ? "mangler tilgang" : `feilet: ${m.slice(0, 200)}`;
  }
}

async function fill(item: { handle?: unknown; values?: unknown }, dryRun: boolean) {
  const handle = typeof item.handle === "string" ? item.handle : "";
  const raw = (item.values && typeof item.values === "object" ? item.values : {}) as Record<string, unknown>;
  const fail = (melding: string) => ({ handle, ok: false, melding, written: [] as string[] });
  if (!handle) return fail("handle mangler");

  const values: YarnValues = {};
  for (const f of YARN_FACTS) {
    const v = raw[f];
    if (typeof v !== "string" || !v) continue;
    const problem = valueProblem(f, v);
    if (problem) return fail(problem);
    values[f] = v;
  }

  const d = await gql<{ productByIdentifier: Product | null }>(ONE, { id: { handle } });
  const p = d.productByIdentifier;
  if (!p || p.status !== "ACTIVE" || p.productType !== "Garn") return fail("fant ikke garnet i butikken");

  const mf = metafields(p);
  const missing = missingFacts(mf);
  for (const f of YARN_FACTS) if (!missing.includes(f)) delete values[f];
  const written = Object.keys(values);
  if (!written.length) return { handle, ok: true, melding: "Alt sto der fra før.", written };

  // Mangler bare vekten (eller bare lengden), må den nye verdien stemme med den som står der.
  if (values.lopelengde) {
    const [m, g] = values.lopelengde.match(/\d+/g)!;
    if ((mf.get("lopelengde_m") ?? m) !== m || (mf.get("vekt_g") ?? g) !== g) return fail("løpelengden stemmer ikke med det som står på garnet");
  }

  const descriptionHtml = insertFacts(p.descriptionHtml, values);
  const product = { id: p.id, descriptionHtml, metafields: metafieldsFor(values, mf) };
  if (dryRun) return { handle, ok: true, melding: "Ville blitt skrevet.", written, product };

  const res = await gql(UPDATE, { product });
  const errs = res.productUpdate?.userErrors ?? [];
  if (errs.length) return fail(errs.map((e: { message: string }) => e.message).join("; "));
  const translations = await fillTranslations(p.id, values);
  return { handle, ok: true, melding: "Fylt inn.", written, translations };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, melding: "method not allowed" }, 405);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const bridge = await verifiedBridgeActor(
    token,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    req.headers.get("x-garnly-actor"),
    databaseAccepts,
  );
  if (bridge.kind === "missing_actor") return json({ ok: false, melding: "x-garnly-actor mangler" }, 400);
  if (bridge.kind !== "ok") return json({ ok: false, melding: "Krever admin.garnly.no" }, 403);

  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "list") return json({ ok: true, yarns: await list() });
    if (body.action === "fill") {
      const items = Array.isArray(body.items) ? body.items.slice(0, 25) : [];
      const results = [];
      for (const item of items) {
        const r = await fill(item ?? {}, body.dry_run === true).catch((e) => ({
          handle: String(item?.handle ?? ""),
          ok: false,
          melding: e instanceof Error ? e.message : String(e),
          written: [] as string[],
        }));
        if (body.dry_run !== true) console.log("[yarn-facts]", bridge.actor, JSON.stringify(r));
        results.push(r);
      }
      return json({ ok: true, results });
    }
    return json({ ok: false, melding: `Ukjent handling: ${body.action}` }, 400);
  } catch (e) {
    const melding = e instanceof Error ? e.message : String(e);
    console.error("[yarn-facts]", body.action, melding);
    return json({ ok: false, melding }, 500);
  }
});

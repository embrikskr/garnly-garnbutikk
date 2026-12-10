/**
 * Ordren i partnerbutikkens egen Shopify (byggeplan §15b, først KreStoffer i Odense).
 *
 * Partnerbutikken er selger. Når butikken godtar i panelet, lages ordren i deres Shopify med
 * kunden som kunde, leveringsadressen, varene og frakten, og som betalt: pengene tok Garnly imot
 * på butikkens vegne. Butikkens Shopify sender ordrebekreftelsen, som er kundens kvittering fra
 * selgeren (Halvor 18.11.2026: «vilkårene og kvitteringen» avgjør hvem som er selger). Lageret
 * trekkes der, og butikken sender med sitt eget fraktoppsett.
 *
 * Når butikken har sendt, henter vi sporingen derfra og fullfører fulfillment orderen i Garnlys
 * Shopify, så kunden får sporingen fra Garnly som ellers (hentPartnerSporing, backstop i
 * timeout-sweeper hvert kvarter).
 *
 * Kassauttrekket er gjort i det ordren lages: butikkens Shopify trekker lageret selv, og
 * `pos_deducted_at` settes med en gang (se inventory.ts – «slått ut, ikke sendt» legger varene
 * tilbake mens Garnlys Shopify holder dem som committed, så de ikke trekkes to ganger).
 *
 * Feltene i orderCreate er sjekket mot Admin API 2026-10 (18.11.2026; momslinjer 10.12.2026).
 */
import { adminClient, audit } from "./db.ts";
import { partnerGql } from "./partner_shop.ts";
import { createFulfillment, getFulfillmentOrder, gql, releaseHold } from "./shopify.ts";
import { normalizeEan } from "./adapters/types.ts";
import { momsIBelop, momsnavn, momssats } from "./vat.ts";
import type { LineItem, StoreRow } from "./types.ts";

// ---------------------------------------------------------------------------
// Ren logikk
// ---------------------------------------------------------------------------

export interface Kunde {
  email?: string | null;
  name?: string | null;
  address1?: string | null;
  address2?: string | null;
  zip?: string | null;
  city?: string | null;
  countryCodeV2?: string | null;
  phone?: string | null;
}

/** «Anne Marie Hansen» → fornavn «Anne Marie», etternavn «Hansen». Ett ord blir etternavn. REN logikk. */
export function delNavn(navn: string | null | undefined): { firstName: string | null; lastName: string | null } {
  const ord = (navn ?? "").trim().split(/\s+/).filter(Boolean);
  if (!ord.length) return { firstName: null, lastName: null };
  if (ord.length === 1) return { firstName: null, lastName: ord[0] };
  return { firstName: ord.slice(0, -1).join(" "), lastName: ord[ord.length - 1] };
}

const øre = (x: number) => Math.round(x * 100) / 100;

/**
 * Prisen per stk kunden betalte, i kundens valuta. Shopify gir totalen for hele linja etter
 * rabatt; vi ruter av og til bare en del av linja, så prisen regnes per stk. REN logikk.
 */
export function enhetspris(linjeTotal: number, antallPaLinja: number): number {
  return antallPaLinja > 0 ? øre(linjeTotal / antallPaLinja) : 0;
}

export interface Partnerlinje {
  partnerVariantId: string;
  qty: number;
  unitPrice: number;
  title: string;
  /** Vekten per stk fra Garnlys produkt (products.grams). Fraktsystemet hos butikken trenger den. */
  grams?: number | null;
}

export interface PartnerordreGrunnlag {
  groupId: string;
  orderName: string;
  kunde: Kunde;
  /** Valutaen kunden betalte i (presentment), f.eks. DKK eller EUR. Prisene i `linjer` og `frakt` er i den. */
  currency: string;
  /**
   * Butikkens egen valuta, når kunden betalte i en annen (en tysk kunde betaler EUR, KreStoffer
   * fører DKK). Da lages ordren med kundens beløp som presentment og butikkens som shopMoney.
   */
  butikkValuta?: string | null;
  /** Butikkens valuta per én enhet av kundens (ECB). Brukes bare sammen med `butikkValuta`. */
  kurs?: number | null;
  linjer: Partnerlinje[];
  /** Frakten kunden betalte, eller null når den hører til en annen gruppe av ordren. */
  frakt: number | null;
  /** Fraktvalget kunden tok i Garnlys kasse («Pakkeshop», «Levering til døren»). Butikken velger fraktfirma ut fra det. */
  fraktmetode?: string | null;
  /** Kortet kunden betalte med («Mastercard (Shop Pay)»), så butikken kan finne kunden. Aldri mer enn merke og lommebok. */
  betaltMed?: string | null;
  test: boolean;
  /** Butikkens Shopify sender ordrebekreftelsen til kunden. Av for testordrer. */
  sendKvittering: boolean;
}

/**
 * Merket med Garnlys ordrenummer, «Garnly1080», så butikken kan søke opp ordren når kunden oppgir
 * nummeret fra Garnlys ordrebekreftelse (KreStoffer, Alexander 01.12.2026). REN logikk.
 */
export function ordreTag(orderName: string): string {
  return `Garnly${(orderName ?? "").replace(/[^0-9A-Za-z]/g, "")}`;
}

const LOMMEBOK: Record<string, string> = { APPLE_PAY: "Apple Pay", GOOGLE_PAY: "Google Pay", ANDROID_PAY: "Google Pay", SHOPIFY_PAY: "Shop Pay" };

/**
 * Kortmerket kunden betalte med, fra Garnlys transaksjoner: «Mastercard (Shop Pay)». Bare merke og
 * lommebok, aldri kortnummer eller navn. Null når det ikke var kort. REN logikk.
 */
export function betaltMed(
  transaksjoner: Array<{ kind?: string | null; status?: string | null; paymentDetails?: { company?: string | null; wallet?: string | null } | null }>,
): string | null {
  const t = transaksjoner.find((x) => ["SALE", "CAPTURE", "AUTHORIZATION"].includes((x.kind ?? "").toUpperCase())
    && (x.status ?? "").toUpperCase() === "SUCCESS" && x.paymentDetails?.company);
  if (!t) return null;
  const lommebok = LOMMEBOK[(t.paymentDetails?.wallet ?? "").toUpperCase()];
  return lommebok ? `${t.paymentDetails!.company} (${lommebok})` : t.paymentDetails!.company!;
}

/** Merket som finner igjen ordren i butikkens Shopify, så den aldri lages to ganger. */
export function partnerTag(groupId: string): string {
  return `garnly-${groupId}`;
}

/** Beløpet i butikkens valuta, avrundet til øre. REN logikk. */
export function iButikkValuta(belop: number, kurs: number): number {
  return øre(belop * kurs);
}

/**
 * Kursen fra én valuta til en annen i ECBs dagskurser (eurofxref-daily.xml, alt mot EUR): hvor mange
 * `til` én `fra` er. Null hvis en av valutaene mangler. REN logikk.
 */
export function ecbKurs(xml: string, fra: string, til: string): number | null {
  const mot = (valuta: string): number | null => {
    if (valuta === "EUR") return 1;
    const m = xml.match(new RegExp(`currency=['"]${valuta}['"]\\s+rate=['"]([0-9.]+)['"]`));
    return m ? Number(m[1]) : null;
  };
  const a = mot(fra.toUpperCase());
  const b = mot(til.toUpperCase());
  if (!a || !b) return null;
  return Math.round((b / a) * 1e6) / 1e6;
}

/**
 * Navnet på fraktlinja hos butikken. Kundens valg skal stå der, så butikken ser om pakken skal
 * til pakkeshop eller hjem (KreStoffer etter testordre 63932-K: «Fragt (Garnly)» sa ingenting). REN logikk.
 */
export function fraktTittel(metode: string | null | undefined): string {
  const m = (metode ?? "").trim();
  return m ? `${m} (Garnly)` : "Fragt (Garnly)";
}

/** Variablene til orderCreate. REN logikk. */
export function byggPartnerordre(g: PartnerordreGrunnlag) {
  const navn = delNavn(g.kunde.name);
  const land = (g.kunde.countryCodeV2 ?? "").trim().toUpperCase() || null;
  const adresse = {
    firstName: navn.firstName,
    lastName: navn.lastName,
    address1: g.kunde.address1 ?? null,
    address2: g.kunde.address2 || null,
    zip: g.kunde.zip ?? null,
    city: g.kunde.city ?? null,
    countryCode: land,
    phone: g.kunde.phone || null,
  };
  const omregnes = !!g.butikkValuta && g.butikkValuta !== g.currency && !!g.kurs;
  const penger = (amount: number) => omregnes
    ? {
      shopMoney: { amount: iButikkValuta(amount, g.kurs!).toFixed(2), currencyCode: g.butikkValuta! },
      presentmentMoney: { amount: øre(amount).toFixed(2), currencyCode: g.currency },
    }
    : { shopMoney: { amount: øre(amount).toFixed(2), currencyCode: g.currency } };
  const varer = g.linjer.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const total = øre(varer + (g.frakt ?? 0));
  // Betalingen må gå opp i øret i begge valutaer, ellers står ordren som delvis betalt hos butikken:
  // summen av de omregnede linjene, ikke totalen omregnet.
  const betalt = omregnes
    ? {
      shopMoney: {
        amount: øre(g.linjer.reduce((s, l) => s + iButikkValuta(l.unitPrice, g.kurs!) * l.qty, 0) + iButikkValuta(g.frakt ?? 0, g.kurs!)).toFixed(2),
        currencyCode: g.butikkValuta!,
      },
      presentmentMoney: { amount: total.toFixed(2), currencyCode: g.currency },
    }
    : penger(total);
  // Momsen i leveringslandet (vat.ts): butikken er selger, og kvitteringen og momsrapporten deres
  // skal vise den. Shopify regner ikke moms på ordrer laget med orderCreate, så den legges inn her.
  // Beløpene er regnet ut av prisen kunden betalte, i begge valutaer hver for seg.
  const sats = momssats(land);
  const momslinjer = (iKundeValuta: number, iButikkensValuta: number) => sats == null ? [] : [{
    title: momsnavn(land),
    rate: sats / 100,
    priceSet: omregnes
      ? {
        shopMoney: { amount: momsIBelop(iButikkensValuta, sats).toFixed(2), currencyCode: g.butikkValuta! },
        presentmentMoney: { amount: momsIBelop(iKundeValuta, sats).toFixed(2), currencyCode: g.currency },
      }
      : { shopMoney: { amount: momsIBelop(iKundeValuta, sats).toFixed(2), currencyCode: g.currency } },
  }];
  const order: Record<string, unknown> = {
    currency: omregnes ? g.butikkValuta : g.currency,
    ...(omregnes ? { presentmentCurrency: g.currency } : {}),
    email: g.kunde.email || null,
    phone: g.kunde.phone || null,
    customer: { toUpsert: { email: g.kunde.email || null, firstName: navn.firstName, lastName: navn.lastName } },
    shippingAddress: adresse,
    billingAddress: adresse,
    // requiresShipping: uten den står varen som «Shipping not required» hos butikken, og fraktappen
    // (Shipmondo hos KreStoffer) lager ikke etikett (testordre 63932-K, 01.12.2026).
    lineItems: g.linjer.map((l) => ({
      variantId: l.partnerVariantId,
      quantity: l.qty,
      priceSet: penger(l.unitPrice),
      requiresShipping: true,
      ...(l.grams && l.grams > 0 ? { weight: { value: l.grams, unit: "GRAMS" } } : {}),
      ...(sats == null ? {} : {
        taxLines: momslinjer(øre(l.unitPrice * l.qty), omregnes ? øre(iButikkValuta(l.unitPrice, g.kurs!) * l.qty) : øre(l.unitPrice * l.qty)),
      }),
    })),
    shippingLines: g.frakt != null
      ? [{
        title: fraktTittel(g.fraktmetode),
        priceSet: penger(g.frakt),
        ...(sats == null ? {} : { taxLines: momslinjer(g.frakt, omregnes ? iButikkValuta(g.frakt, g.kurs!) : g.frakt) }),
      }]
      : [],
    taxesIncluded: true,
    financialStatus: "PAID",
    transactions: [{ kind: "SALE", status: "SUCCESS", gateway: "Garnly", amountSet: betalt, test: g.test }],
    tags: ["Garnly", ordreTag(g.orderName), partnerTag(g.groupId), ...(g.test ? ["TEST"] : [])],
    note: `Garnly-ordre ${g.orderName}. Betalt${g.betaltMed ? ` med ${g.betaltMed}` : ""} via Garnly, som afregner med jer.`,
    sourceName: "garnly",
    sourceIdentifier: g.groupId,
    test: g.test,
  };
  return {
    order,
    options: {
      // Butikken har alt sagt ja i panelet. Ordren skal ikke stoppe på et lagertall de selv har
      // sagt at ikke stemmer (CONTINUE-varianter, 18.11.2026).
      inventoryBehaviour: "DECREMENT_IGNORING_POLICY",
      sendReceipt: g.sendKvittering && !g.test,
      // Sporingen sender Garnly når pakken er sendt; ikke to e-poster om samme pakke.
      sendFulfillmentReceipt: false,
    },
    total,
  };
}

export interface PartnerFulfillment {
  createdAt: string;
  status: string;
  trackingInfo: Array<{ number: string | null; url: string | null; company: string | null }>;
}

/** Første gyldige sending i butikkens Shopify, med sporing hvis den finnes. REN logikk. */
export function velgSporing(fulfillments: PartnerFulfillment[]):
  | { createdAt: string; number: string | null; url: string | null; company: string | null }
  | null {
  const gyldige = fulfillments
    .filter((f) => !["CANCELLED", "ERROR", "FAILURE"].includes((f.status ?? "").toUpperCase()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!gyldige.length) return null;
  const medSporing = gyldige.find((f) => f.trackingInfo?.some((t) => t.number));
  const f = medSporing ?? gyldige[0];
  const t = f.trackingInfo?.find((x) => x.number) ?? f.trackingInfo?.[0] ?? null;
  return { createdAt: f.createdAt, number: t?.number ?? null, url: t?.url ?? null, company: t?.company ?? null };
}

// ---------------------------------------------------------------------------
// Mot Shopify og databasen
// ---------------------------------------------------------------------------

/** Hvor lenge et påbegynt forsøk holder låsen før et nytt kan prøve. */
const LAS_MS = 2 * 60 * 1000;

const ORDRE_MED_MERKE = `query Finnes($q: String!) { orders(first: 1, query: $q) { nodes { id name } } }`;

const VARIANT = `query Variant($q: String!) {
  productVariants(first: 5, query: $q) { nodes { id sku barcode } } }`;

const OPPRETT = `mutation OrderCreate($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) {
  orderCreate(order: $order, options: $options) {
    order { id name }
    userErrors { field message }
  }
}`;

const GARNLY_PRISER = `query Priser($id: ID!) {
  order(id: $id) {
    presentmentCurrencyCode
    totalShippingPriceSet { presentmentMoney { amount } }
    shippingLine { title }
    transactions(first: 10) { kind status paymentDetails { ... on CardPaymentDetails { company wallet } } }
    lineItems(first: 100) { nodes { quantity variant { id } discountedTotalSet { presentmentMoney { amount } } } }
  }
}`;

const ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

/** Dagens ECB-kurs fra kundens valuta til butikkens. Feiler høyt: uten kurs lages ingen ordre. */
export async function hentKurs(fra: string, til: string): Promise<number> {
  if (fra === til) return 1;
  const svar = await fetch(ECB_URL);
  if (!svar.ok) throw new Error(`Fikk ikke valutakursen fra ECB (${svar.status})`);
  const kurs = ecbKurs(await svar.text(), fra, til);
  if (!kurs) throw new Error(`ECB har ingen kurs ${fra} → ${til}`);
  return kurs;
}

/** Variant-id-en i butikkens Shopify for en Garnly-vare: strekkode først, så SKU. */
export async function finnPartnervariant(storeId: string, ean: string | null, sku: string | null): Promise<string | null> {
  if (ean) {
    const r = await partnerGql<{ productVariants: { nodes: Array<{ id: string; barcode: string | null }> } }>(storeId, VARIANT, { q: `barcode:${ean}` });
    const treff = r.productVariants.nodes.find((v) => normalizeEan(v.barcode) === ean);
    if (treff) return treff.id;
  }
  if (sku) {
    const r = await partnerGql<{ productVariants: { nodes: Array<{ id: string; sku: string | null }> } }>(storeId, VARIANT, { q: `sku:${JSON.stringify(sku)}` });
    const treff = r.productVariants.nodes.find((v) => (v.sku ?? "").trim() === sku.trim());
    if (treff) return treff.id;
  }
  return null;
}

/** Ordren vi alt har laget for gruppen i butikkens Shopify, hvis den finnes. */
export async function finnPartnerordre(storeId: string, groupId: string): Promise<{ id: string; name: string } | null> {
  const r = await partnerGql<{ orders: { nodes: Array<{ id: string; name: string }> } }>(storeId, ORDRE_MED_MERKE, { q: `tag:${partnerTag(groupId)}` });
  return r.orders.nodes[0] ?? null;
}

/**
 * Lager ordren i butikkens Shopify for gruppen, eller gir tilbake den som alt finnes.
 * Kalles fra offer-respond før godkjenningen lagres: feiler den, er ordren ikke deres ennå,
 * og de kan trykke Godta igjen.
 */
export async function lagPartnerordre(groupId: string, store: StoreRow): Promise<{ id: string; name: string; ny: boolean }> {
  const db = adminClient();
  const { data: g, error } = await db.from("routing_groups")
    .select("id, routing_order_id, group_no, line_items, partner_order_id, partner_order_name, partner_order_started_at, routing_orders!inner(shopify_order_id, shopify_order_name, customer, is_test)")
    .eq("id", groupId).single();
  if (error || !g) throw new Error("Fant ikke gruppen");
  if (g.partner_order_id) return { id: g.partner_order_id, name: g.partner_order_name ?? "", ny: false };
  const ro = (Array.isArray(g.routing_orders) ? g.routing_orders[0] : g.routing_orders) as {
    shopify_order_id: string; shopify_order_name: string; customer: Kunde; is_test: boolean;
  };

  // Lås: to trykk på Godta samtidig skal ikke gi to ordrer hos butikken.
  const grense = new Date(Date.now() - LAS_MS).toISOString();
  const { data: las } = await db.from("routing_groups").update({ partner_order_started_at: new Date().toISOString() })
    .eq("id", groupId).is("partner_order_id", null)
    .or(`partner_order_started_at.is.null,partner_order_started_at.lt.${grense}`).select("id");
  if (!las?.length) throw new Error("Ordren lages akkurat nå i Shopify-en deres. Prøv igjen om et øyeblikk.");

  try {
    // Ble den laget sist, men svaret kom aldri fram? Da finnes den med merket vårt.
    let ordre = await finnPartnerordre(store.id, groupId);
    let ny = false;

    // Prisene kunden betalte, i kundens valuta. De står på ordren hos butikken, og de er det
    // butikken gjøres opp etter (042). Hentes også når ordren alt fantes, så beløpene lagres.
    const linjer = g.line_items as LineItem[];
    const priser = await gql<{ order: { presentmentCurrencyCode: string; totalShippingPriceSet: { presentmentMoney: { amount: string } }; shippingLine: { title: string } | null; transactions: Array<{ kind: string; status: string; paymentDetails: { company?: string | null; wallet?: string | null } | null }>; lineItems: { nodes: Array<{ quantity: number; variant: { id: string } | null; discountedTotalSet: { presentmentMoney: { amount: string } } }> } } }>(GARNLY_PRISER, { id: ro.shopify_order_id });
    if (!priser.order) throw new Error("Fant ikke ordren i Garnlys Shopify");
    // Kundens valuta og butikkens (byggeplan §15c): en tysk kunde betaler EUR, KreStoffer fører DKK.
    const kundeValuta = priser.order.presentmentCurrencyCode;
    const butikkValuta = (store.settlement_currency ?? "").trim().toUpperCase() || kundeValuta;
    const kurs = await hentKurs(kundeValuta, butikkValuta);
    const prisFor = (l: LineItem) => {
      const shopifyLinje = priser.order.lineItems.nodes.find((n) => n.variant?.id === l.variant_id);
      return shopifyLinje ? enhetspris(Number(shopifyLinje.discountedTotalSet.presentmentMoney.amount), shopifyLinje.quantity) : 0;
    };
    // Frakten følger den første gruppa av ordren, som i oppgjøret (036).
    const { data: soskne } = await db.from("routing_groups").select("group_no, status").eq("routing_order_id", g.routing_order_id);
    const forste = Math.min(...(soskne ?? []).filter((s: { status: string }) => !["resplit", "cancelled", "archived"].includes(s.status)).map((s: { group_no: number }) => s.group_no));
    const frakt = g.group_no === forste ? Number(priser.order.totalShippingPriceSet?.presentmentMoney?.amount ?? 0) : null;
    const varer = øre(linjer.reduce((sum, l) => sum + prisFor(l) * l.qty, 0));

    if (!ordre) {

      const { data: produkter } = await db.from("products").select("id, ean, sku, grams").in("id", linjer.map((l) => l.product_id));
      const produkt = new Map((produkter ?? []).map((p: { id: string; ean: string | null; sku: string | null; grams: number | null }) => [p.id, p]));

      const partnerlinjer: Partnerlinje[] = [];
      const mangler: string[] = [];
      for (const l of linjer) {
        const p = produkt.get(l.product_id);
        const variantId = await finnPartnervariant(store.id, normalizeEan(p?.ean ?? l.barcode ?? null), p?.sku ?? l.sku ?? null);
        if (!variantId) { mangler.push(l.title); continue; }
        partnerlinjer.push({ partnerVariantId: variantId, qty: l.qty, unitPrice: prisFor(l), title: l.title, grams: p?.grams ?? null });
      }
      if (mangler.length) throw new Error(`Fant ikke disse varene i Shopify-en deres: ${mangler.join(", ")}`);

      const { order, options } = byggPartnerordre({
        groupId,
        orderName: ro.shopify_order_name,
        kunde: ro.customer ?? {},
        currency: priser.order.presentmentCurrencyCode,
        linjer: partnerlinjer,
        frakt,
        fraktmetode: priser.order.shippingLine?.title ?? null,
        betaltMed: betaltMed(priser.order.transactions ?? []),
        butikkValuta,
        kurs,
        test: !!ro.is_test,
        sendKvittering: (store.pos_config as { send_receipt?: boolean } | null)?.send_receipt !== false,
      });
      const svar = await partnerGql<{ orderCreate: { order: { id: string; name: string } | null; userErrors: Array<{ field: string[] | null; message: string }> } }>(store.id, OPPRETT, { order, options });
      const feil = svar.orderCreate.userErrors ?? [];
      if (feil.length || !svar.orderCreate.order) {
        throw new Error(`Shopify-en deres tok ikke imot ordren: ${feil.map((e) => e.message).join("; ") || "ukjent feil"}`);
      }
      ordre = svar.orderCreate.order;
      ny = true;
    }

    const nå = new Date().toISOString();
    await db.from("routing_groups").update({
      partner_order_id: ordre.id,
      partner_order_name: ordre.name,
      partner_order_created_at: nå,
      partner_order_error: null,
      // Det butikken gjøres opp etter (042): varene og frakten kunden betalte, i butikkens
      // oppgjørsvaluta (046). Betalte kunden i en annen valuta, er beløpene regnet om med ECB-kursen
      // fra i dag, og kundens beløp står ved siden av.
      presentment_currency: butikkValuta,
      // Summen av de omregnede linjene, som i ordren hos butikken (byggPartnerordre).
      gross_presentment: Math.round(linjer.reduce((sum, l) => sum + iButikkValuta(prisFor(l), kurs) * l.qty, 0) * 100) / 100,
      shipping_presentment: iButikkValuta(frakt ?? 0, kurs),
      customer_currency: kundeValuta,
      customer_gross: varer,
      customer_shipping: frakt ?? 0,
      fx_rate_to_settlement: kurs,
      // Momsen i leveringslandet (vat.ts, 050). Oppgjøret regner provisjonen av varene uten denne
      // momsen, ikke uten norsk.
      vat_pct: momssats((ro.customer as { countryCodeV2?: string | null } | null)?.countryCodeV2),
      // Butikkens Shopify trakk lageret i det ordren ble laget. Se filhodet.
      pos_deducted_at: nå,
      pos_deducted_by: `ordre ${ordre.name} i butikkens Shopify`,
    }).eq("id", groupId);
    await audit("routing_group", groupId, ny ? "partner_order_created" : "partner_order_found", { store_id: store.id, partner_order: ordre.name, order: ro.shopify_order_name });
    return { id: ordre.id, name: ordre.name, ny };
  } catch (e) {
    const melding = e instanceof Error ? e.message : String(e);
    await db.from("routing_groups").update({ partner_order_started_at: null, partner_order_error: melding.slice(0, 500) }).eq("id", groupId);
    await audit("routing_group", groupId, "partner_order_failed", { store_id: store.id, error: melding });
    throw e;
  }
}

const PARTNER_SENDINGER = `query Sendt($id: ID!) {
  order(id: $id) { id cancelledAt fulfillments(first: 10) { createdAt status trackingInfo { number url company } } }
}`;

/**
 * Har butikken sendt? Da fullføres fulfillment orderen i Garnlys Shopify med sporingen derfra,
 * og kunden får e-posten fra Garnly. Gjør ingenting før butikken har sendt.
 */
export async function hentPartnerSporing(groupId: string): Promise<"sendt" | "venter" | "hoppet_over"> {
  const db = adminClient();
  const { data: g } = await db.from("routing_groups")
    .select("id, routing_order_id, status, assigned_store_id, partner_order_id, partner_order_name, fulfilled_at, shopify_fulfillment_order_id, partner_order_error, routing_orders!inner(shopify_order_name)")
    .eq("id", groupId).maybeSingle();
  if (!g || g.status !== "assigned" || !g.partner_order_id || g.fulfilled_at || !g.assigned_store_id) return "hoppet_over";
  await db.from("routing_groups").update({ partner_checked_at: new Date().toISOString() }).eq("id", groupId);
  const navn = (Array.isArray(g.routing_orders) ? g.routing_orders[0] : g.routing_orders)?.shopify_order_name ?? "";

  const r = await partnerGql<{ order: { cancelledAt: string | null; fulfillments: PartnerFulfillment[] } | null }>(g.assigned_store_id, PARTNER_SENDINGER, { id: g.partner_order_id });
  if (!r.order || r.order.cancelledAt) {
    const melding = r.order ? `Ordren ${g.partner_order_name} er kansellert i butikkens Shopify` : `Fant ikke ordren ${g.partner_order_name} i butikkens Shopify`;
    if (g.partner_order_error !== melding) {
      await db.from("routing_groups").update({ partner_order_error: melding }).eq("id", groupId);
      await audit("routing_group", groupId, "partner_order_missing", { order: navn, melding });
      const { notifyOps } = await import("./notify.ts");
      await notifyOps(`Partnerordre for ${navn} trenger handling`, `${melding}.\n\nOrdren er godtatt av butikken, men ikke sendt. Ta kontakt med butikken.`);
    }
    return "venter";
  }

  const s = velgSporing(r.order.fulfillments ?? []);
  if (!s) return "venter";

  const foId = g.shopify_fulfillment_order_id as string | null;
  if (!foId) throw new Error("Gruppen mangler fulfillment order i Garnlys Shopify");
  // «Sendt manuelt» FØR fulfillment: fulfillments/create-webhooken prøver ellers å melde inn en
  // Cargonizer-sending som ikke finnes (transfer_sync.ts). Sendingen er butikkens egen.
  await db.from("routing_groups").update({ manually_shipped_at: new Date().toISOString() })
    .eq("id", groupId).is("manually_shipped_at", null);
  const fo = await getFulfillmentOrder(foId);
  if (fo && fo.status !== "CLOSED" && fo.remaining > 0) {
    await releaseHold(foId);
    // Kunden får ikke Garnlys sendingsmail: butikken er selger og har alt sendt sin egen, med
    // sporing og faktura (Embrik 01.12.2026, etter testordre 63932-K – ellers to e-poster).
    await createFulfillment(foId, s.number ? { number: s.number, url: s.url ?? undefined, company: s.company ?? undefined } : undefined, false);
  }

  await db.from("routing_groups").update({
    status: "fulfilled",
    fulfilled_at: s.createdAt,
    tracking_number: s.number,
    tracking_url: s.url,
    carrier: s.company,
    partner_order_error: null,
  }).eq("id", groupId).is("fulfilled_at", null);
  await audit("routing_group", groupId, "partner_fulfilled", { order: navn, partner_order: g.partner_order_name, tracking: s.number, carrier: s.company });
  const { refreshOrderStatus } = await import("./offers.ts");
  await refreshOrderStatus(g.routing_order_id);
  return "sendt";
}

/** Backstop: sjekker godtatte partnerordrer som ikke er sendt, hvert kvarter. Kalles av timeout-sweeper. */
export async function partnerSporingEtterslep(grense = 10): Promise<{ sjekket: number; sendt: number }> {
  const db = adminClient();
  const sist = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data } = await db.from("routing_groups").select("id")
    .eq("status", "assigned").not("partner_order_id", "is", null).is("fulfilled_at", null)
    .or(`partner_checked_at.is.null,partner_checked_at.lt.${sist}`).limit(grense);
  let sendt = 0;
  for (const r of data ?? []) {
    try {
      if (await hentPartnerSporing(r.id) === "sendt") sendt++;
    } catch (e) {
      console.error("[partner-sporing]", r.id, e instanceof Error ? e.message : e);
    }
  }
  return { sjekket: (data ?? []).length, sendt };
}

import { assertEquals } from "jsr:@std/assert@1";
import { betaltMed, byggPartnerordre, delNavn, ecbKurs, fraktTittel, iButikkValuta, ordreTag, enhetspris, partnerTag, velgSporing } from "./partner_order.ts";

Deno.test("delNavn: siste ord er etternavn", () => {
  assertEquals(delNavn("Anne Marie Hansen"), { firstName: "Anne Marie", lastName: "Hansen" });
  assertEquals(delNavn("Hansen"), { firstName: null, lastName: "Hansen" });
  assertEquals(delNavn("  "), { firstName: null, lastName: null });
});

Deno.test("enhetspris: linjetotal etter rabatt per stk", () => {
  assertEquals(enhetspris(239.85, 3), 79.95);
  assertEquals(enhetspris(100, 3), 33.33);
  assertEquals(enhetspris(50, 0), 0);
});

const grunnlag = {
  groupId: "g-1",
  orderName: "#1050",
  kunde: { email: "k@eksempel.dk", name: "Mette Jensen", address1: "Vestergade 1", address2: "", zip: "5000", city: "Odense C", countryCodeV2: "dk", phone: "+4512345678" },
  currency: "DKK",
  linjer: [{ partnerVariantId: "gid://shopify/ProductVariant/1", qty: 3, unitPrice: 79.95, title: "Tynn Silk Mohair 1012" }],
  frakt: 49,
  test: false,
  sendKvittering: true,
};

Deno.test("byggPartnerordre: betalt, med kunden, frakt og merke som finner den igjen", () => {
  const { order, options, total } = byggPartnerordre(grunnlag);
  assertEquals(total, 288.85);
  assertEquals(order.financialStatus, "PAID");
  assertEquals(order.taxesIncluded, true);
  assertEquals(order.currency, "DKK");
  assertEquals((order.shippingAddress as Record<string, unknown>).countryCode, "DK");
  assertEquals((order.shippingAddress as Record<string, unknown>).address2, null);
  assertEquals((order.shippingAddress as Record<string, unknown>).firstName, "Mette");
  assertEquals(order.lineItems, [{ variantId: "gid://shopify/ProductVariant/1", quantity: 3, priceSet: { shopMoney: { amount: "79.95", currencyCode: "DKK" } }, requiresShipping: true, taxLines: [{ title: "Moms", rate: 0.25, priceSet: { shopMoney: { amount: "47.97", currencyCode: "DKK" } } }] }]);
  assertEquals(order.shippingLines, [{ title: "Fragt (Garnly)", priceSet: { shopMoney: { amount: "49.00", currencyCode: "DKK" } }, taxLines: [{ title: "Moms", rate: 0.25, priceSet: { shopMoney: { amount: "9.80", currencyCode: "DKK" } } }] }]);
  assertEquals((order.transactions as Array<{ amountSet: unknown }>)[0].amountSet, { shopMoney: { amount: "288.85", currencyCode: "DKK" } });
  assertEquals(order.tags, ["Garnly", "Garnly1050", partnerTag("g-1")]);
  assertEquals(order.note, "Garnly-ordre #1050. Betalt via Garnly, som afregner med jer.");
  assertEquals(order.sourceIdentifier, "g-1");
  assertEquals(options, { inventoryBehaviour: "DECREMENT_IGNORING_POLICY", sendReceipt: true, sendFulfillmentReceipt: false });
});

Deno.test("byggPartnerordre: uten frakt på andre del, testordre uten kvittering", () => {
  const { order, options, total } = byggPartnerordre({ ...grunnlag, frakt: null, test: true });
  assertEquals(order.shippingLines, []);
  assertEquals(total, 239.85);
  assertEquals(order.test, true);
  assertEquals((order.tags as string[]).includes("TEST"), true);
  assertEquals(options.sendReceipt, false);
});

Deno.test("velgSporing: første gyldige sending, helst med sporingsnummer", () => {
  assertEquals(velgSporing([]), null);
  assertEquals(velgSporing([{ createdAt: "2026-11-20T10:00:00Z", status: "CANCELLED", trackingInfo: [{ number: "X", url: null, company: null }] }]), null);
  assertEquals(
    velgSporing([
      { createdAt: "2026-11-20T09:00:00Z", status: "SUCCESS", trackingInfo: [] },
      { createdAt: "2026-11-20T10:00:00Z", status: "SUCCESS", trackingInfo: [{ number: "00370123", url: "https://spor", company: "PostNord DK" }] },
    ]),
    { createdAt: "2026-11-20T10:00:00Z", number: "00370123", url: "https://spor", company: "PostNord DK" },
  );
  assertEquals(velgSporing([{ createdAt: "2026-11-20T09:00:00Z", status: "SUCCESS", trackingInfo: [] }]), { createdAt: "2026-11-20T09:00:00Z", number: null, url: null, company: null });
});

Deno.test("byggPartnerordre: varen krever frakt og har vekt når Garnly kjenner den", () => {
  const { order } = byggPartnerordre({ ...grunnlag, linjer: [{ ...grunnlag.linjer[0], grams: 50 }] });
  const linje = (order.lineItems as Array<Record<string, unknown>>)[0];
  assertEquals(linje.requiresShipping, true);
  assertEquals(linje.weight, { value: 50, unit: "GRAMS" });
});

Deno.test("fraktTittel: kundens fraktvalg står på fraktlinja hos butikken", () => {
  assertEquals(fraktTittel("Pakkeshop"), "Pakkeshop (Garnly)");
  assertEquals(fraktTittel("Levering til døren"), "Levering til døren (Garnly)");
  assertEquals(fraktTittel("  "), "Fragt (Garnly)");
  assertEquals(fraktTittel(null), "Fragt (Garnly)");
});

const ECB_XML = `<Cube time='2026-11-30'>
  <Cube currency='DKK' rate='7.4736'/>
  <Cube currency='SEK' rate='11.2320'/>
  <Cube currency='NOK' rate='10.7135'/>
</Cube>`;

Deno.test("ecbKurs: EUR og krysskurs, null når valutaen mangler", () => {
  assertEquals(ecbKurs(ECB_XML, "EUR", "DKK"), 7.4736);
  assertEquals(ecbKurs(ECB_XML, "SEK", "DKK"), 0.665385);
  assertEquals(ecbKurs(ECB_XML, "DKK", "DKK"), 1);
  assertEquals(ecbKurs(ECB_XML, "EUR", "USD"), null);
});

Deno.test("byggPartnerordre: kunden betaler EUR, butikken fører DKK", () => {
  const { order } = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "Anna Schmidt", countryCodeV2: "DE" },
    currency: "EUR", butikkValuta: "DKK", kurs: 7.4736,
    linjer: [{ partnerVariantId: "gid://shopify/ProductVariant/1", qty: 2, unitPrice: 5.5, title: "Tynn Silk Mohair" }],
    frakt: 10.99, fraktmetode: "Pickup point", test: false, sendKvittering: true,
  });
  assertEquals(order.currency, "DKK");
  assertEquals(order.presentmentCurrency, "EUR");
  const linje = (order.lineItems as Array<Record<string, any>>)[0];
  assertEquals(linje.priceSet, { shopMoney: { amount: "41.10", currencyCode: "DKK" }, presentmentMoney: { amount: "5.50", currencyCode: "EUR" } });
  const frakt = (order.shippingLines as Array<Record<string, any>>)[0];
  assertEquals(frakt.title, "Pickup point (Garnly)");
  assertEquals(frakt.priceSet.shopMoney.amount, "82.13");
  assertEquals(iButikkValuta(21.99, 7.4736), 164.34);
});

Deno.test("byggPartnerordre: samme valuta gir bare shopMoney", () => {
  const { order } = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "Ane", countryCodeV2: "DK" },
    currency: "DKK", butikkValuta: "DKK", kurs: 1,
    linjer: [{ partnerVariantId: "v", qty: 1, unitPrice: 36, title: "x" }],
    frakt: 59, test: false, sendKvittering: true,
  });
  assertEquals(order.currency, "DKK");
  assertEquals(order.presentmentCurrency, undefined);
  assertEquals((order.lineItems as Array<Record<string, any>>)[0].priceSet, { shopMoney: { amount: "36.00", currencyCode: "DKK" } });
});

Deno.test("byggPartnerordre: betalingen i DKK er summen av de omregnede linjene", () => {
  const { order } = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "A B", countryCodeV2: "DE" },
    currency: "EUR", butikkValuta: "DKK", kurs: 7.4736,
    linjer: [
      { partnerVariantId: "v1", qty: 3, unitPrice: 5.55, title: "x" },
      { partnerVariantId: "v2", qty: 1, unitPrice: 12.35, title: "y" },
    ],
    frakt: 10.99, test: false, sendKvittering: true,
  });
  const t = (order.transactions as Array<Record<string, any>>)[0].amountSet;
  // 41.48 × 3 + 92.30 + 82.13 = 298.87
  assertEquals(t.shopMoney.amount, "298.87");
  assertEquals(t.presentmentMoney.amount, "39.99");
});

Deno.test("ordreTag: Garnlys ordrenummer som merke", () => {
  assertEquals(ordreTag("#1080"), "Garnly1080");
  assertEquals(ordreTag("1080"), "Garnly1080");
});

Deno.test("betaltMed: kortmerke og lommebok, aldri mer", () => {
  assertEquals(betaltMed([{ kind: "SALE", status: "SUCCESS", paymentDetails: { company: "Mastercard", wallet: "SHOPIFY_PAY" } }]), "Mastercard (Shop Pay)");
  assertEquals(betaltMed([{ kind: "SALE", status: "SUCCESS", paymentDetails: { company: "Visa", wallet: null } }]), "Visa");
  assertEquals(betaltMed([{ kind: "SALE", status: "FAILURE", paymentDetails: { company: "Visa" } }]), null);
  assertEquals(betaltMed([{ kind: "SALE", status: "SUCCESS", paymentDetails: null }]), null);
  assertEquals(betaltMed([]), null);
});

Deno.test("byggPartnerordre: notatet sier hvilket kort", () => {
  const { order } = byggPartnerordre({ ...grunnlag, betaltMed: "Visa (Apple Pay)" });
  assertEquals(order.note, "Garnly-ordre #1050. Betalt med Visa (Apple Pay) via Garnly, som afregner med jer.");
});

Deno.test("byggPartnerordre: momslinjer med leveringslandets sats, i begge valutaer", () => {
  const { order } = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "Anna Schmidt", countryCodeV2: "DE" },
    currency: "EUR", butikkValuta: "DKK", kurs: 7.4736,
    linjer: [{ partnerVariantId: "gid://shopify/ProductVariant/1", qty: 2, unitPrice: 5.5, title: "Tynn Silk Mohair" }],
    frakt: 10.99, fraktmetode: "Pickup point", test: false, sendKvittering: true,
  });
  const linje = (order.lineItems as Array<Record<string, any>>)[0];
  assertEquals(linje.taxLines, [{
    title: "MwSt.", rate: 0.19,
    priceSet: { shopMoney: { amount: "13.12", currencyCode: "DKK" }, presentmentMoney: { amount: "1.76", currencyCode: "EUR" } },
  }]);
  const frakt = (order.shippingLines as Array<Record<string, any>>)[0];
  assertEquals(frakt.taxLines[0].priceSet, { shopMoney: { amount: "13.11", currencyCode: "DKK" }, presentmentMoney: { amount: "1.75", currencyCode: "EUR" } });
  assertEquals(order.taxesIncluded, true);
});

Deno.test("byggPartnerordre: dansk moms 25 % i DKK, ingen momslinjer for ukjent land", () => {
  const dk = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "Ane", countryCodeV2: "DK" },
    currency: "DKK", butikkValuta: "DKK", kurs: 1,
    linjer: [{ partnerVariantId: "v", qty: 1, unitPrice: 36, title: "x" }],
    frakt: 59, test: false, sendKvittering: true,
  }).order;
  assertEquals((dk.lineItems as Array<Record<string, any>>)[0].taxLines, [{ title: "Moms", rate: 0.25, priceSet: { shopMoney: { amount: "7.20", currencyCode: "DKK" } } }]);
  assertEquals((dk.shippingLines as Array<Record<string, any>>)[0].taxLines[0].priceSet.shopMoney.amount, "11.80");
  const us = byggPartnerordre({
    groupId: "g1", orderName: "#2000", kunde: { name: "Ann", countryCodeV2: "US" },
    currency: "DKK", linjer: [{ partnerVariantId: "v", qty: 1, unitPrice: 36, title: "x" }],
    frakt: 59, test: false, sendKvittering: true,
  }).order;
  assertEquals((us.lineItems as Array<Record<string, any>>)[0].taxLines, undefined);
  assertEquals((us.shippingLines as Array<Record<string, any>>)[0].taxLines, undefined);
});

/**
 * Moms i landet kunden får varene i, for ordrer der partnerbutikken er selger (byggeplan §15b–c).
 *
 * KreStoffer selger til forbrukere i Danmark og ti EU-land og bruker OSS: momsen er satsen i
 * leveringslandet. Prisen kunden betaler, er inkludert moms; momsen regnes ut av den. Ordren som lages
 * i butikkens Shopify (partner_order.ts) får momslinjer, så kvitteringen og butikkens momsrapport
 * (OSS) viser den. Shopify regner ikke moms selv på ordrer laget med orderCreate.
 *
 * Satsene er den vanlige satsen, som gjelder garn (10.12.2026). Endres en sats, endres den her.
 * Oppgjøret får satsen lagret på gruppa (`routing_groups.vat_pct`, 050), så provisjonen regnes av
 * varene uten riktig moms.
 */

/** Vanlig momssats per land, i prosent. */
export const MOMSSATS: Readonly<Record<string, number>> = {
  NO: 25,
  DK: 25,
  AT: 20,
  BE: 21,
  DE: 19,
  ES: 21,
  FI: 25.5,
  FR: 20,
  IE: 23,
  LU: 17,
  NL: 21,
  SE: 25,
};

/** Navnet på momsen på kvitteringen, på landets språk. */
const MOMSNAVN: Readonly<Record<string, string>> = {
  NO: "MVA",
  DK: "Moms",
  SE: "Moms",
  AT: "MwSt.",
  DE: "MwSt.",
  BE: "BTW/TVA",
  NL: "BTW",
  FR: "TVA",
  LU: "TVA",
  ES: "IVA",
  FI: "ALV",
  IE: "VAT",
};

/** Satsen i prosent for landet (ISO 3166-1 alfa-2), eller null når vi ikke kjenner den. REN logikk. */
export function momssats(land: string | null | undefined): number | null {
  const kode = (land ?? "").trim().toUpperCase();
  return kode in MOMSSATS ? MOMSSATS[kode] : null;
}

/** Navnet på momsen for landet, «VAT» når vi ikke har et eget. REN logikk. */
export function momsnavn(land: string | null | undefined): string {
  return MOMSNAVN[(land ?? "").trim().toUpperCase()] ?? "VAT";
}

/** Momsen i et beløp som er inkludert moms, rundet til øre: 12,95 med 19 % → 2,07. REN logikk. */
export function momsIBelop(medMoms: number, prosent: number): number {
  if (!medMoms || !prosent) return 0;
  return Math.round((medMoms * prosent / (100 + prosent)) * 100) / 100;
}

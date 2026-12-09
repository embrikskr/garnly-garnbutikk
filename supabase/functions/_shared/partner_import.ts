/**
 * Garn fra en partnerbutikks nettbutikk inn i Garnlys Shopify (byggeplan §15d, Embrik 09.12.2026).
 *
 * REN logikk, ingen I/O. Gjelder bare KreStoffer: garnet de har, også merkene Garnly ikke hadde, legges
 * inn med KreStoffers bilder og pris, men med Garnlys egen tekst. Produktene får taggen `kun-krestoffer`
 * og vises bare i Danmark (markedet Norge har en egen publikasjon uten dem).
 *
 * Inn: produktet slik KreStoffers offentlige `/products/<handle>.json` gir det, teksten vi har skrevet,
 * strekkodene vi kjenner (fra unmatched_items, etter navn) og kursen DKK → NOK.
 * Ut: `productSet`-input, faste DKK-priser per farge og koblingen KreStoffer-variant → fargenavn.
 */

/** KreStoffers produkt, feltene vi bruker fra `/products/<handle>.json`. */
export interface KildeProdukt {
  id: number;
  title: string;
  handle: string;
  variants: Array<{ id: number; title: string; price: string; grams: number; image_id: number | null; sku?: string | null }>;
  images: Array<{ id: number; src: string; variant_ids: number[]; position?: number }>;
}

/** Teksten og faktaene vi har skrevet for garnet. */
export interface GarnTekst {
  handle: string;
  skip?: boolean;
  brand: string;
  yarn_name: string;
  title: string;
  handle_new: string;
  fiber: string | null;
  fibertype: string[] | null;
  vekt_g: number | null;
  lopelengde_m: number | null;
  pinner: string | null;
  strikkefasthet: string | null;
  vaskerad: string | null;
  beskrivelse_nb: string;
  beskrivelse_da: string;
  farge_prefix_strip?: string | null;
}

export interface Farge {
  kildeVariantId: number;
  navn: string;
  ean: string | null;
  dkk: string;
}

export const TAG_KUN_PARTNER = "kun-krestoffer";

/**
 * Fargenavnet slik det skal stå i Garnly: uten leveringsnotater («- forventet levering midt/slut
 * december», «Udgår så begrænset returret») og uten garnnavnet foran når KreStoffer har det med.
 */
export function rensFarge(tittel: string, prefiks?: string | null): string {
  let t = (tittel ?? "").trim();
  if (prefiks && t.toLowerCase().startsWith(prefiks.toLowerCase())) t = t.slice(prefiks.length);
  t = t.replace(/\s*[-–]\s*(forventet|forventes|udgår|udsolgt|restordre|kommer|på vej|leveres).*$/i, "");
  t = t.replace(/\s*\((forventet|udgår|udsolgt|restordre)[^)]*\)\s*$/i, "");
  t = t.replace(/\s+/g, " ").trim();
  return t || tittel.trim();
}

/** «Default Title» og tomme navn blir «Standard». To like navn får (2), (3) … så Shopify godtar dem. */
export function unikeNavn(navn: string[]): string[] {
  const sett = new Map<string, number>();
  return navn.map((n0) => {
    const n = !n0 || n0 === "Default Title" ? "Standard" : n0;
    const k = n.toLowerCase();
    const antall = (sett.get(k) ?? 0) + 1;
    sett.set(k, antall);
    return antall === 1 ? n : `${n} (${antall})`;
  });
}

/** DKK-pris omregnet til NOK, rundet opp til hel krone. Grunnprisen brukes ikke i noe aktivt marked. */
export function nokFraDkk(dkk: string | number, kurs: number): string {
  const v = Number(dkk);
  if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(kurs) || kurs <= 0) throw new Error(`Ugyldig pris/kurs: ${dkk} / ${kurs}`);
  return Math.ceil(v * kurs).toFixed(2);
}

/** Faktaene (fiber, vask) står på norsk; i den danske beskrivelsen byttes de vanlige ordene. */
const DANSK: Array<[RegExp, string]> = [
  [/merinoull/g, "merinould"], [/lammeull/g, "lammeuld"], [/\bull\b/g, "uld"], [/bomull/g, "bomuld"],
  [/\blin\b/g, "hør"], [/kashmir/g, "cashmere"], [/alpakka/g, "alpaka"], [/resirkulert/g, "genanvendt"],
  [/mercerisert/g, "merceriseret"], [/glassperler/g, "glasperler"], [/paljetter/g, "pailletter"],
  [/tørkes flatt/g, "tørres fladt"], [/ullprogram/g, "uldprogram"], ];
export function dansk(s: string): string {
  return DANSK.reduce((t, [fra, til]) => t.replace(fra, til), s);
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Beskrivelsen i samme mønster som de andre garnene (Atlas): tekst, så faktaene. */
export function beskrivelseHtml(t: GarnTekst, sprak: "nb" | "da" = "nb"): string {
  const ord = sprak === "nb"
    ? { sendes: "Sendes fra en lokal garnbutikk i Danmark.", fiber: "Fiber", lop: "Løpelengde", pinne: "Pinne", fasthet: "Strikkefasthet", vask: "Vask" }
    : { sendes: "Sendes fra en lokal garnbutik i Danmark.", fiber: "Fiber", lop: "Løbelængde", pinne: "Pind", fasthet: "Strikkefasthed", vask: "Vask" };
  const tekst = sprak === "nb" ? t.beskrivelse_nb : t.beskrivelse_da;
  const sp = (v: string) => esc(sprak === "da" ? dansk(v) : v);
  const fakta: string[] = [];
  if (t.fiber) fakta.push(`<strong>${ord.fiber}:</strong> ${sp(t.fiber)}`);
  if (t.lopelengde_m) fakta.push(`<strong>${ord.lop}:</strong> ${t.lopelengde_m} m${t.vekt_g ? ` / ${t.vekt_g} g` : ""}`);
  if (t.pinner) fakta.push(`<strong>${ord.pinne}:</strong> ${esc(t.pinner)}`);
  if (t.strikkefasthet) fakta.push(`<strong>${ord.fasthet}:</strong> ${esc(t.strikkefasthet)}`);
  if (t.vaskerad) fakta.push(`<strong>${ord.vask}:</strong> ${sp(t.vaskerad)}`);
  return `<p>${esc(tekst)} ${ord.sendes}</p>` + (fakta.length ? `<p>${fakta.join("<br>")}</p>` : "");
}

function metafelt(t: GarnTekst) {
  const m: Array<{ namespace: string; key: string; type: string; value: string }> = [];
  const add = (key: string, type: string, value: string | null | undefined) => {
    if (value != null && value !== "") m.push({ namespace: "garnly", key, type, value });
  };
  add("produsent", "single_line_text_field", t.brand);
  add("fiber", "single_line_text_field", t.fiber);
  add("lopelengde_m", "number_integer", t.lopelengde_m ? String(t.lopelengde_m) : null);
  add("vekt_g", "number_integer", t.vekt_g ? String(t.vekt_g) : null);
  add("pinner", "single_line_text_field", t.pinner);
  add("strikkefasthet", "single_line_text_field", t.strikkefasthet);
  add("vaskerad", "multi_line_text_field", t.vaskerad);
  if (t.fibertype?.length) add("fibertype", "list.single_line_text_field", JSON.stringify(t.fibertype));
  if (t.pinner) add("pinne_mm", "list.single_line_text_field", JSON.stringify([t.pinner]));
  if (t.strikkefasthet) add("masker_10cm", "list.single_line_text_field", JSON.stringify([t.strikkefasthet]));
  return m;
}

/**
 * Fargene som skal inn. `eanEtterNavn` er KreStoffers strekkoder etter fullt navn
 * («<produkttittel> <varianttittel>», slik unmatched_items lagrer dem). Farger med en strekkode
 * Garnly alt har (`kjenteEan`), hoppes over: de finnes i Garnly og matcher allerede.
 */
export function fargerSomSkalInn(
  kilde: KildeProdukt,
  tekst: GarnTekst,
  eanEtterNavn: Map<string, string>,
  kjenteEan: Set<string>,
): Farge[] {
  const rå = kilde.variants.map((v) => {
    const ean = eanEtterNavn.get(`${kilde.title} ${v.title}`.trim().toLowerCase()) ?? null;
    return { v, ean: ean && /^\d{8,14}$/.test(ean) ? ean : null };
  }).filter((x) => !(x.ean && kjenteEan.has(x.ean)));
  const navn = unikeNavn(rå.map((x) => rensFarge(x.v.title, tekst.farge_prefix_strip)));
  return rå.map((x, i) => ({ kildeVariantId: x.v.id, navn: navn[i], ean: x.ean, dkk: x.v.price }));
}

/** `productSet`-input for garnet. Bildet til hver farge kobles til varianten. */
export function produktInput(
  kilde: KildeProdukt,
  tekst: GarnTekst,
  farger: Farge[],
  nokPerDkk: number,
  status: "DRAFT" | "ACTIVE" = "DRAFT",
) {
  if (!farger.length) throw new Error(`${tekst.handle}: ingen farger å legge inn`);
  const bildeEtterVariant = new Map<number, string>();
  for (const b of kilde.images) for (const id of b.variant_ids ?? []) bildeEtterVariant.set(id, b.src);
  const gram = new Map(kilde.variants.map((v) => [v.id, v.grams]));

  // Produktbildene: først fargebildene i fargenes rekkefølge.
  const brukteFarger = new Set(farger.map((f) => f.kildeVariantId));
  const bilder: Array<{ src: string; alt: string }> = [];
  const sett = new Set<string>();
  const leggTil = (src: string, alt: string) => {
    if (!src || sett.has(src)) return;
    sett.add(src);
    bilder.push({ src, alt });
  };
  for (const f of farger) {
    const src = bildeEtterVariant.get(f.kildeVariantId);
    if (src) leggTil(src, `${tekst.title} ${f.navn}`);
  }
  // Så de felles bildene (ingen farge, f.eks. nøstet i bruk). Bilder som bare hører til farger vi
  // ikke tar med, hoppes over. Shopify tar inntil 250 per produkt.
  for (const b of kilde.images) {
    const ids = b.variant_ids ?? [];
    if (ids.length && !ids.some((id) => brukteFarger.has(id))) continue;
    if (bilder.length >= 250) break;
    leggTil(b.src, tekst.title);
  }

  return {
    title: tekst.title,
    handle: tekst.handle_new,
    vendor: tekst.brand,
    productType: "Garn",
    status,
    tags: ["garn", tekst.brand, TAG_KUN_PARTNER],
    descriptionHtml: beskrivelseHtml(tekst, "nb"),
    metafields: metafelt(tekst),
    productOptions: [{ name: "Farge", values: farger.map((f) => ({ name: f.navn })) }],
    files: bilder.map((b) => ({ originalSource: b.src, alt: b.alt, contentType: "IMAGE" })),
    variants: farger.map((f) => {
      const src = bildeEtterVariant.get(f.kildeVariantId);
      const g = gram.get(f.kildeVariantId);
      return {
        optionValues: [{ optionName: "Farge", name: f.navn }],
        price: nokFraDkk(f.dkk, nokPerDkk),
        ...(f.ean ? { barcodes: [{ value: f.ean }] } : {}),
        inventoryPolicy: "DENY",
        inventoryItem: {
          tracked: true,
          ...(g ? { measurement: { weight: { value: g, unit: "GRAMS" } } } : {}),
        },
        ...(src ? { file: { originalSource: src, alt: `${tekst.title} ${f.navn}`, contentType: "IMAGE" } } : {}),
      };
    }),
  };
}

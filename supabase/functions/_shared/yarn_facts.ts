/**
 * REN logikk: garnfaktaene i Shopify (22.12.2026, Embrik: «en oversikt over datahull … bør agenten hente og
 * fylle inn den informasjonen automatisk»).
 *
 * Faktaene står to steder på et garn: i metafeltene `garnly.*` (filtrene i butikken) og som linjer i beskrivelsen
 * (det kunden og appen leser). De to skal alltid stemme, så begge skrives i samme kall.
 *
 * **Bare tomme felt fylles.** Det som alt står, røres aldri, heller ikke når kilden sier noe annet. Verdiene må ha
 * den faste formen under. Da kan ikke tekst fra en fremmed nettside havne i butikken, selv om en agent blir lurt.
 */

export type YarnFact = "fiber" | "lopelengde" | "pinner" | "strikkefasthet" | "vaskerad";
export const YARN_FACTS: YarnFact[] = ["fiber", "lopelengde", "pinner", "strikkefasthet", "vaskerad"];

/** Verdien per felt. Løpelengde er «160 m / 50 g». */
export type YarnValues = Partial<Record<YarnFact, string>>;

export interface MetafieldInput {
  namespace: "garnly";
  key: string;
  type: string;
  value: string;
}

const NUM = "\\d{1,2}(?:,\\d{1,2})?";
const PINNER = new RegExp(`^(${NUM})(?:–(${NUM}))? mm$`);
const FASTHET = /^(\d{1,2})(?:–(\d{1,2}))? m = 10 cm$/;
const LENGDE = /^(\d{2,4}) m \/ (\d{1,3}) g$/;
const VASK =
  /^(Håndvask|Ullprogram|Skånsom maskinvask|Maskinvask)( [34569]0 °C)?(, (ikke tørketrommel|tørkes flatt|ikke stryk|stryk på lav varme|ikke klor|ikke tøymykner|kan renses|ikke rens))*$/;

/** Fiberordene som er lov, og gruppen de filtreres på i butikken. Rekkefølgen avgjør: det mest spesifikke først. */
const FIBRE: Array<[RegExp, string[]]> = [
  [/^(extra fine |ekstra fin )?(superwash )?merinoull( superwash)?$/, ["Merino", "Ull"]],
  [/^((superwash|resirkulert|norsk|ny) )?(ull|lammeull|shetlandsull|peruviansk høylandsull)( superwash)?$/, ["Ull"]],
  [/^((baby|superfin|suri) ?)?alpakka$/, ["Alpakka"]],
  [/^((super )?kid ?)?mohair$/, ["Mohair"]],
  [/^(morbær)?silke$/, ["Silke"]],
  [/^kasjmir$/, ["Kasjmir"]],
  [/^((økologisk|resirkulert|mercerisert) )?bomull$/, ["Bomull"]],
  [/^lin$/, ["Lin"]],
  [/^jute$/, ["Jute"]],
  [/^(viskose|bambus|lyocell|modal|cupro)$/, ["Viskose"]],
  [/^((resirkulert) )?(polyamid|nylon|polyester|akryl|elastan|metallisk polyester|metallfiber)$/, ["Syntetisk"]],
];

const num = (s: string) => Number(s.replace(",", "."));

/** Delene i «70 % kid mohair, 30 % silke», eller null når noe ikke er en kjent fiber eller summen ikke er 100. */
function fibre(v: string): string[][] | null {
  let sum = 0;
  const grupper: string[][] = [];
  for (const del of v.split(", ")) {
    const m = /^(\d{1,3}) % (.+)$/.exec(del);
    const treff = m && FIBRE.find(([re]) => re.test(m[2]));
    if (!m || !treff) return null;
    sum += Number(m[1]);
    grupper.push(treff[1]);
  }
  return sum === 100 ? grupper : null;
}

/** Hvorfor verdien ikke kan skrives, eller null når den er i orden. */
export function valueProblem(fact: YarnFact, v: string): string | null {
  if (fact === "fiber") return fibre(v) ? null : "Fiber må være «70 % kid mohair, 30 % silke» med kjente fibre og sum 100.";
  if (fact === "vaskerad") return VASK.test(v) ? null : "Ukjent vaskeråd.";
  const m = (fact === "pinner" ? PINNER : fact === "strikkefasthet" ? FASTHET : LENGDE).exec(v);
  if (!m) return `Feil form på ${fact}: «${v}».`;
  const a = num(m[1]);
  const b = m[2] ? num(m[2]) : null;
  const ok = fact === "lopelengde"
    ? a >= 10 && a <= 2000 && b !== null && b >= 5 && b <= 500
    : fact === "pinner"
    ? a >= 1.5 && (b ?? a) <= 25 && (b === null || b > a)
    : a >= 4 && (b ?? a) <= 45 && (b === null || b > a);
  return ok ? null : `Usannsynlig verdi: «${v}».`;
}

/** Filterverdiene i butikken: hver halve pinne og hver hele maske i spennet. */
export function steps(fact: "pinner" | "strikkefasthet", v: string): string[] {
  const m = (fact === "pinner" ? PINNER : FASTHET).exec(v);
  if (!m) return [];
  const step = fact === "pinner" ? 0.5 : 1;
  const unit = fact === "pinner" ? " mm" : " m = 10 cm";
  const a = num(m[1]);
  const b = m[2] ? num(m[2]) : a;
  const ut: number[] = [];
  for (let x = a; x < b; x += step) ut.push(x);
  ut.push(b);
  return ut.map((x) => String(Math.round(x * 100) / 100).replace(".", ",") + unit);
}

/** Hva som mangler, lest av metafeltene. Løpelengden mangler når lengden eller nøstevekten mangler. */
export function missingFacts(mf: Map<string, string>): YarnFact[] {
  const tom = (k: string) => !(mf.get(k) ?? "").trim();
  return YARN_FACTS.filter((f) => (f === "lopelengde" ? tom("lopelengde_m") || tom("vekt_g") : tom(f)));
}

/** Metafeltene som skal skrives for verdiene. Et felt som alt har noe, tas ikke med. */
export function metafieldsFor(values: YarnValues, mf: Map<string, string>): MetafieldInput[] {
  const ut: MetafieldInput[] = [];
  const add = (key: string, type: string, value: string) => {
    if (value && !(mf.get(key) ?? "").trim()) ut.push({ namespace: "garnly", key, type, value });
  };
  const LISTE = "list.single_line_text_field";
  if (values.fiber) {
    add("fiber", "single_line_text_field", values.fiber);
    add("fibertype", LISTE, JSON.stringify([...new Set((fibre(values.fiber) ?? []).flat())]));
  }
  const l = values.lopelengde ? LENGDE.exec(values.lopelengde) : null;
  if (l) {
    add("lopelengde_m", "number_integer", l[1]);
    add("vekt_g", "number_integer", l[2]);
  }
  if (values.pinner) {
    add("pinner", "single_line_text_field", values.pinner);
    add("pinne_mm", LISTE, JSON.stringify(steps("pinner", values.pinner)));
  }
  if (values.strikkefasthet) {
    add("strikkefasthet", "single_line_text_field", values.strikkefasthet);
    add("masker_10cm", LISTE, JSON.stringify(steps("strikkefasthet", values.strikkefasthet)));
  }
  if (values.vaskerad) add("vaskerad", "multi_line_text_field", values.vaskerad);
  return ut;
}

export type Lang = "nb" | "da" | "de" | "en" | "es" | "fi" | "fr" | "nl" | "sv";
/** Språkene butikken er oversatt til (10.12.2026). Norsk er hovedspråket og ligger på selve produktet. */
export const TRANSLATED: Exclude<Lang, "nb">[] = ["da", "de", "en", "es", "fi", "fr", "nl", "sv"];

/** Etikettene slik de står i beskrivelsene i dag. Den første brukes når linja er ny. */
const LABELS: Record<Lang, Record<YarnFact, string[]>> = {
  nb: { fiber: ["Fiber"], lopelengde: ["Løpelengde"], pinner: ["Pinne"], strikkefasthet: ["Strikkefasthet"], vaskerad: ["Vask"] },
  da: { fiber: ["Fiber"], lopelengde: ["Løbelængde"], pinner: ["Pinde", "Pind"], strikkefasthet: ["Strikkefasthed"], vaskerad: ["Vask"] },
  de: { fiber: ["Faser"], lopelengde: ["Lauflänge"], pinner: ["Nadelstärke"], strikkefasthet: ["Maschenprobe"], vaskerad: ["Pflege"] },
  en: { fiber: ["Fibre", "Fiber"], lopelengde: ["Length"], pinner: ["Needles", "Needle"], strikkefasthet: ["Gauge"], vaskerad: ["Care"] },
  es: { fiber: ["Fibra"], lopelengde: ["Metraje"], pinner: ["Agujas"], strikkefasthet: ["Muestra"], vaskerad: ["Lavado"] },
  fi: { fiber: ["Materiaali"], lopelengde: ["Juoksevuus"], pinner: ["Puikot"], strikkefasthet: ["Neuletiheys"], vaskerad: ["Hoito"] },
  fr: { fiber: ["Composition"], lopelengde: ["Métrage"], pinner: ["Aiguilles"], strikkefasthet: ["Échantillon"], vaskerad: ["Entretien"] },
  nl: { fiber: ["Vezel"], lopelengde: ["Looplengte"], pinner: ["Naalden"], strikkefasthet: ["Stekenverhouding"], vaskerad: ["Wassen"] },
  sv: { fiber: ["Material"], lopelengde: ["Löplängd"], pinner: ["Stickor"], strikkefasthet: ["Masktäthet"], vaskerad: ["Tvätt"] },
};

/**
 * Legger linjene som mangler inn i faktaavsnittet, i den faste rekkefølgen (fiber, løpelengde, pinne,
 * strikkefasthet, vask). Resten av beskrivelsen står tegn for tegn som før. En linje som alt finnes, røres ikke.
 */
export function insertFacts(html: string, values: YarnValues, lang: Lang = "nb"): string {
  const labels = LABELS[lang];
  // Fransk har mellomrom foran kolon, vanlig eller hardt. Det teksten alt bruker, gjelder.
  const space = lang !== "fr" ? "" : html.includes("\u00a0:</strong>") ? "\u00a0" : " ";
  const tag = (l: string) => `<strong>${l}${space}:</strong>`;
  let out = html;
  YARN_FACTS.forEach((fact, i) => {
    const v = values[fact];
    if (!v || labels[fact].some((l) => out.includes(tag(l)))) return;
    const linje = `${tag(labels[fact][0])} ${v}`;
    // Foran den første linja som skal stå etter denne …
    for (const senere of YARN_FACTS.slice(i + 1)) {
      const l = labels[senere].find((x) => out.includes(tag(x)));
      if (l) {
        out = out.replace(tag(l), () => `${linje}<br>${tag(l)}`);
        return;
      }
    }
    // … ellers sist i faktaavsnittet …
    const start = Math.max(...YARN_FACTS.flatMap((f) => labels[f].map((l) => out.lastIndexOf(tag(l)))));
    const slutt = start >= 0 ? out.indexOf("</p>", start) : -1;
    // … eller i et nytt avsnitt når garnet ikke har noen fakta ennå.
    out = slutt >= 0 ? `${out.slice(0, slutt)}<br>${linje}${out.slice(slutt)}` : `${out}<p>${linje}</p>`;
  });
  return out;
}

/** Ordene i fiber og vaskeråd på de andre språkene, i rekkefølgen da, de, en, es, fi, fr, nl, sv. */
const WORDS: Record<string, string> = {
  "merinoull": "merinould|Merinowolle|merino wool|lana merino|merinovilla|laine mérinos|merinowol|merinoull",
  "ull": "uld|Wolle|wool|lana|villa|laine|wol|ull",
  "alpakka": "alpaka|Alpaka|alpaca|alpaca|alpakka|alpaga|alpaca|alpacka",
  "babyalpakka": "babyalpaka|Babyalpaka|baby alpaca|baby alpaca|baby alpakka|baby alpaga|babyalpaca|babyalpacka",
  "mohair": "mohair|Mohair|mohair|mohair|mohair|mohair|mohair|mohair",
  "kid mohair": "kid mohair|Kid Mohair|kid mohair|kid mohair|kid mohair|kid mohair|kid mohair|kid mohair",
  "silke": "silke|Seide|silk|seda|silkki|soie|zijde|silke",
  "kasjmir": "kashmir|Kaschmir|cashmere|cachemira|kashmir|cachemire|kasjmier|kashmir",
  "bomull": "bomuld|Baumwolle|cotton|algodón|puuvilla|coton|katoen|bomull",
  "lin": "hør|Leinen|linen|lino|pellava|lin|linnen|lin",
  "jute": "jute|Jute|jute|yute|juutti|jute|jute|jute",
  "viskose": "viskose|Viskose|viscose|viscosa|viskoosi|viscose|viscose|viskos",
  "polyamid": "polyamid|Polyamid|polyamide|poliamida|polyamidi|polyamide|polyamide|polyamid",
  "nylon": "nylon|Nylon|nylon|nailon|nailon|nylon|nylon|nylon",
  "polyester": "polyester|Polyester|polyester|poliéster|polyesteri|polyester|polyester|polyester",
  "akryl": "akryl|Acryl|acrylic|acrílico|akryyli|acrylique|acryl|akryl",
  "elastan": "elastan|Elasthan|elastane|elastano|elastaani|élasthanne|elastaan|elastan",
  "Håndvask": "Håndvask|Handwäsche|Hand wash|Lavado a mano|Käsinpesu|Lavage à la main|Handwas|Handtvätt",
  "Ullprogram": "Uldprogram|Wollwaschgang|Wool cycle|Programa de lana|Villapesuohjelma|Programme laine|Wolwasprogramma|Ullprogram",
  "Skånsom maskinvask": "Skånsom maskinvask|Schonwaschgang|Gentle machine wash|Lavado a máquina delicado|Hellävarainen konepesu|Lavage délicat en machine|Voorzichtige machinewas|Skonsam maskintvätt",
  "Maskinvask": "Maskinvask|Maschinenwäsche|Machine wash|Lavado a máquina|Konepesu|Lavage en machine|Machinewas|Maskintvätt",
  "ikke tørketrommel": "ikke tørretumbler|nicht im Trockner trocknen|do not tumble dry|no usar secadora|ei rumpukuivausta|pas de sèche-linge|niet in de droger|ej torktumling",
  "tørkes flatt": "tørres fladt|liegend trocknen|dry flat|secar en plano|kuivaus tasossa|sécher à plat|liggend drogen|plantorkas",
  "ikke stryk": "må ikke stryges|nicht bügeln|do not iron|no planchar|ei silitystä|ne pas repasser|niet strijken|ej strykning",
  "stryk på lav varme": "stryges ved lav varme|bei niedriger Temperatur bügeln|cool iron|planchar a baja temperatura|silitys alhaisella lämmöllä|repasser à basse température|op lage temperatuur strijken|stryks på låg värme",
  "ikke klor": "ikke klor|nicht bleichen|do not bleach|no usar lejía|ei valkaisua|pas de javel|niet bleken|ej blekning",
  "ikke tøymykner": "ikke skyllemiddel|kein Weichspüler|no fabric softener|sin suavizante|ei huuhteluainetta|pas d'adoucissant|geen wasverzachter|ej sköljmedel",
  "kan renses": "kan renses|chemische Reinigung möglich|can be dry cleaned|apto para limpieza en seco|kemiallinen pesu sallittu|nettoyage à sec possible|kan chemisch gereinigd worden|kan kemtvättas",
  "ikke rens": "må ikke renses|nicht chemisch reinigen|do not dry clean|no limpiar en seco|ei kemiallista pesua|pas de nettoyage à sec|niet chemisch reinigen|ej kemtvätt",
};
const STITCH: Record<Exclude<Lang, "nb">, string> = { da: "m", de: "M", en: "sts", es: "p", fi: "s", fr: "m", nl: "st", sv: "m" };

/**
 * Verdiene på et annet språk. Tall og mål er like. Et ord vi ikke har på språket (sjeldne fibre), gir null for hele
 * feltet, så det aldri står norsk midt i en oversatt tekst.
 */
export function translateValues(values: YarnValues, lang: Exclude<Lang, "nb">): YarnValues {
  const i = TRANSLATED.indexOf(lang);
  const ord = (nb: string) => WORDS[nb]?.split("|")[i] ?? null;
  const ut: YarnValues = { ...values };
  if (values.strikkefasthet) ut.strikkefasthet = values.strikkefasthet.replace(" m = ", ` ${STITCH[lang]} = `);
  if (values.fiber) {
    const deler = values.fiber.split(", ").map((d) => {
      const [, pst, navn] = /^(\d+) % (.+)$/.exec(d) ?? [];
      const v = navn ? ord(navn) : null;
      return v && `${pst}${lang === "en" ? "" : " "}% ${v}`;
    });
    if (deler.every(Boolean)) ut.fiber = deler.join(", ");
    else delete ut.fiber;
  }
  if (values.vaskerad) {
    const deler = values.vaskerad.split(", ").map((d) => {
      const [, start, temp] = /^(.*?)( \d0 °C)?$/.exec(d)!;
      const v = ord(start);
      return v && v + (temp ?? "");
    });
    if (deler.every(Boolean)) ut.vaskerad = deler.join(", ");
    else delete ut.vaskerad;
  }
  return ut;
}

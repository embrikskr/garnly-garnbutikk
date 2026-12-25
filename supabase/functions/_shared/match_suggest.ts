/**
 * REN logikk: forslag til kobling for varer sync-store ikke koblet (markedsplass trinn 1, del 1).
 *
 * Ingenting herfra kobles av seg selv. Et forslag blir en rad i match_items, og først når et
 * menneske har svart ja, lages aliaset (product_aliases) som synken alt bruker. Derfor kan
 * reglene her være litt romsligere enn i matching.ts, men ikke gjettende: er to farger like
 * gode, blir det ikke noe forslag.
 */
import type { ProductRow, StockLine } from "./types.ts";
import { brandHint, codeKey, foldKey, rensKassanavn, splitYarnColor } from "./matching.ts";

export type SuggestVia = "strekkode" | "garn+kode" | "garn+fargenavn" | "annen strekkode";
/**
 * forslag: Garnly har fargen. farge_mangler: Garnly har garnet, men ikke fargen. garn: et garn
 * Garnly ikke har. ikke_garn: pinner, stoff, oppskrifter. usikker: må ses på av et menneske.
 */
export type ItemKind = "forslag" | "farge_mangler" | "garn" | "ikke_garn" | "usikker";
export interface Suggestion { product: ProductRow; via: SuggestVia; score: number }
export interface SuggestedItem {
  line: StockLine;
  kind: ItemKind;
  suggestion: Suggestion | null;
  /** Det radene samles på i admin: «Rauma Finull», «Oppskrifter», «Mini Alpakka». */
  group: string;
}
type Product = ProductRow & { grams?: number | null };

/** Gyldig strekkode på lik form (EAN-13 eller EAN-8), ellers null. Butikkens egne koder (2…) teller ikke. */
export function normGtin(raw: string | null | undefined): string | null {
  let s = (raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 14 && s[0] === "0") s = s.slice(1);
  if (s.length === 12) s = "0" + s;
  if (![8, 13, 14].includes(s.length) || /^0+$/.test(s)) return null;
  if (s.length === 13 && s[0] === "2") return null;
  const t = [...s].map(Number), check = t.pop()!;
  const sum = t.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check ? s : null;
}

/** Ord som ikke skiller ett garn fra et annet. */
const FYLL = new Set(["garn", "yarn", "farge", "farger", "farve", "fg", "nr", "g", "gr", "gram", "fra", "design"]);

/** Vekten i navnet: «Snefnug 25 g». Ikke \b etter «gr»: å og ø er ikke bokstaver for den, og «41 Grå» ble 41 gram. */
const VEKT = /(\d+)\s*(?:g|gr|gram)(?![\p{L}\p{N}])/giu;

function words(s: string): string[] {
  return s.toLowerCase().replace(VEKT, " ").split(/[^\p{L}\p{N}]+/u).map(foldKey).filter((o) => o && !FYLL.has(o));
}

/** «Snefnug 25 g» → 25. */
function gramsOf(s: string): number | null {
  const m = [...s.matchAll(VEKT)].map((x) => x[1]).find((x) => x.length >= 2 && x.length <= 4);
  return m ? Number(m) : null;
}

/**
 * Varer som ikke er garn, med navnet gruppen får i admin. Første treff gjelder. Ordene er lest
 * av de ekte varene i de tre kassene (desember 2026), på norsk, dansk og engelsk.
 */
const IKKE_GARN: Array<[RegExp, string]> = [
  [/gavekort|gift ?card/, "Gavekort"],
  [/strikkekit|hæklekit|heklekit|garnkit|garnpakke|strikkepakke|\bkit\b/, "Strikkekit"],
  [/sypakke|symønster|snitmønster|\bmønster\b|stofpakke/, "Sypakker og mønstre"],
  [/kursus|\bkurs\b|undervisning|workshop|adventskalender|pakkekalender/, "Kurs og kalendere"],
  [/opp?skrift|petiteknit -|leknit -|\bhefte\b|katalog|\bbok\b|\bbog\b|magasin|weknit|knitting stories|norske ikoner|\bmodell(?:er)?\b|genser|jakke|kofta?\b|kofte|sweater|cardigan|\bbluse|t-shirt|kjole/, "Oppskrifter og bøker"],
  [/pinne|strømpepind|rundpind|jumperpind|strikkepind|heklenål|hæklenål|chiaogoo|knit ?pro|maskewire|\bwire\b|\bkabel\b|nålesett|nåleetui/, "Pinner og nåler"],
  [/knapp?(?:er|e)?\b|knapper|\bspenne|hekte|hægte|lynlås|glidelås|trykknap|trykklås|trykl[åa]s|velcro|borrel[åa]s/, "Knapper og lukking"],
  [/sytr[åa]d|knappetr[åa]d|gütermann|gutermann|mouline|moulin[eé]|broderi|\bdmc\b|overlock/, "Sytråd og broderi"],
  [/jersey|isoli|\bvelour|\bfrench terry|\bstof\b|\bstoff\b|\bdenim\b|canvas|poplin|musselin|muslin|viscose|softshell|\brib\b|fleece|voile|bouclé|vævet|sweatshirt|\bfilt\b|vlies|\bfor\b.*polyester|bomuld med|bomuld i |hør i |kunstpels|kunstlæder/, "Stoff"],
  [/b[åa]nd\b|elastik|strikk\b.*mm|snor\b|skråbånd|blonde/, "Bånd og elastikk"],
  [/merke\b|merker\b|\blapp\b|reparationslap|strygem|dusk|pompon/, "Merker, lapper og dusker"],
  [/\bsaks|måleb[åa]nd|omgangst|maskem|maskeh|strikkenett|prosjekt(?:pung|veske|pose)|projekttaske|\bveske|\bpose\b|taske|etui|\bnål|ringperm|\bprym\b|fingerbøl|re:designed|\bproject\b|clutch|karabin|d-ring|spænde|læder|garnholder|knappenål|universalnål/, "Tilbehør"],
];

/** Gruppenavnet for en vare som ikke er garn, ellers null. */
export function notYarnGroup(name: string): string | null {
  const n = name.toLowerCase();
  return IKKE_GARN.find(([re]) => re.test(n))?.[1] ?? null;
}

/** Fargen delt i kode og ord: «314-Rød» → 314 og rød. */
interface Color { code: string | null; words: string[] }
interface Yarn { words: string[]; brand: string[]; brandKey: string; label: string; family: string; colors: Array<{ product: Product; color: Color }> }

/** `linked`: fargene butikken alt har koblet (product.id). */
export function suggestLines(lines: StockLine[], products: Product[], linked: Set<string> = new Set()): SuggestedItem[] {
  const byGtin = new Map<string, Set<Product>>();
  for (const p of products) {
    const g = normGtin(p.ean);
    if (g) (byGtin.get(g) ?? byGtin.set(g, new Set()).get(g)!).add(p);
  }
  const { byWord, brands } = indexYarns(products);

  return lines.map((line): SuggestedItem => {
    const name = fullName(line);
    const gtin = normGtin(line.ean);
    const hits = gtin ? byGtin.get(gtin) : undefined;
    if (hits?.size === 1) {
      const product = [...hits][0];
      return { line, kind: "forslag", suggestion: { product, via: "strekkode", score: 1 }, group: labelOf(product) };
    }
    const other = notYarnGroup(name);
    if (other) return { line, kind: "ikke_garn", suggestion: null, group: other };

    const brand = brandHint(line.brand, brands);
    const known = name ? findYarns(name, byWord, brand) : [];
    if (known.length) {
      const suggestion = findColor(line, name, known, linked);
      if (suggestion) return { line, kind: "forslag", suggestion, group: labelOf(suggestion.product) };
      // Uten kode eller fargenavn etter garnet er det ofte noe annet («Finull modeller»).
      if (known.length === 1 || brand) return { line, kind: "farge_mangler", suggestion: null, group: known[0].label };
    }
    const split = splitYarnColor(line);
    const label = (split?.yarn || name || "Uten navn").trim();
    const looksLikeYarn = brand !== null || brands.some((b) => b.length > 3 && foldKey(name).startsWith(b)) ||
      /garn\b|\bull\b|\buld\b|alpa(?:kk?|c)a|mohair|merino|cashmere/i.test(name);
    return { line, kind: split && looksLikeYarn ? "garn" : "usikker", suggestion: null, group: label };
  });
}

/** Garnene etter første ord i navnet, og merkene Garnly har. */
function indexYarns(products: Product[]): { byWord: Map<string, Yarn[]>; brands: string[] } {
  const yarns = new Map<string, Yarn>();
  for (const p of products) {
    const w = words(p.yarn_name ?? "");
    if (!w.length) continue;
    const key = `${p.brand}|${p.yarn_name}`;
    if (!yarns.has(key)) {
      yarns.set(key, { words: w, brand: words(p.brand ?? ""), brandKey: foldKey(p.brand ?? ""), label: labelOf(p), family: familyOf(p), colors: [] });
    }
    yarns.get(key)!.colors.push({ product: p, color: productColor(p) });
  }
  const byWord = new Map<string, Yarn[]>();
  const add = (y: Yarn) => (byWord.get(y.words[0]) ?? byWord.set(y.words[0], []).get(y.words[0])!).push(y);
  for (const y of yarns.values()) {
    add(y);
    if (y.words.length > 1) add({ ...y, words: [y.words.join("")] }); // «BabyMerino» er Baby Merino
  }
  return { byWord, brands: [...new Set(products.map((p) => p.brand ? foldKey(p.brand) : "").filter(Boolean))] };
}

/** Sandnes og Garnly skriver utgaven i garnnavnet, kassa gjør det ofte ikke: «Sunday 9581» er SUNDAY PetiteKnit 9581. */
function familyOf(p: Product): string {
  return `${foldKey(p.brand ?? "")}|${words(p.yarn_name ?? "").filter((x) => x !== "petiteknit" && x !== "klompelompe").join(" ")}`;
}

function fullName(line: StockLine): string {
  return [line.yarn && !line.name?.includes(line.yarn) ? line.yarn : "", line.name ?? ""].join(" ").trim();
}

function labelOf(p: Product): string {
  const yarn = p.yarn_name ?? p.name;
  return p.brand && !yarn.startsWith(p.brand) ? `${p.brand} ${yarn}` : yarn;
}

/**
 * Garnene navnet begynner med. Foran og inni garnnavnet får det bare stå ord fra merket:
 * «Double Sunday» er ikke Sunday, og «432 Finull dame» er en oppskrift. Det lengste garnnavnet
 * vinner, så «Tynn Merinoull» aldri blir Merinoull.
 */
function findYarns(name: string, byWord: Map<string, Yarn[]>, brand: string | null): Yarn[] {
  const text = words(rensKassanavn(name));
  const out: Yarn[] = [];
  for (const w of new Set(text)) {
    for (const y of byWord.get(w) ?? []) {
      if (brand && y.brandKey && !sameBrand(brand, y.brandKey)) continue;
      const at = text.findIndex((_, i) => y.words.every((x, n) => text[i + n] === x));
      if (at < 0 || !text.slice(0, at).every((x) => y.brand.includes(x))) continue;
      out.push(y);
    }
  }
  const longest = Math.max(0, ...out.map((y) => y.words.length));
  return out.filter((y) => y.words.length === longest);
}

/** Sandnes bruker samme kode på to ulike farger: Merinoull 2650 finnes som vanlig farge og som KlompeLOMPE. */
const UTGAVE = /klompelompe/i;

function findColor(line: StockLine, name: string, yarns: Yarn[], linked: Set<string>): Suggestion | null {
  const text = words(rensKassanavn(name)), grams = gramsOf(name), gtin = normGtin(line.ean);
  const cands: Suggestion[] = [];
  for (const y of yarns) {
    const at = text.findIndex((_, i) => y.words.every((x, n) => text[i + n] === x));
    // «Finull PT2 4306»: PT2 er garnets nummer hos Rauma, ikke fargen.
    const rest = text.slice(at + y.words.length).filter((x) => !y.brand.includes(x) && !/^pt\d+$/.test(x));
    const codeAt = rest.findIndex((x) => /\d/.test(x));
    // Et ord mellom garnet og koden er et annet garn: «Alpakka Wool 512» er ikke Alpakka 512.
    const code = codeAt >= 0 && rest.slice(0, codeAt).every((x) => x === "utgående") ? codeKey(rest[codeAt]) : null;
    const color = rest.filter((x) => !/\d/.test(x));
    const codes = y.colors.map((c) => c.color.code);
    for (const { product: p, color: own } of y.colors) {
      if (grams && p.grams && grams !== p.grams) continue; // 25 g og 50 g er ulike varer
      if (UTGAVE.test(name) !== UTGAVE.test(p.name)) continue;
      const sameColor = own.words.length > 0 && sameWords(own.words, color);
      const same = code !== null && own.code !== null && sameCode(code, own.code, codes);
      if (!same && !(sameColor && (code === null || own.code === null || !/\d/.test(own.code)))) continue;
      const ean = normGtin(p.ean);
      if (gtin && ean && gtin !== ean) {
        // En farge kan ha fått ny strekkode, men koden kan også være brukt om igjen på en annen farge.
        // Har butikken alt fargen koblet, er dette trolig en annen farge, med mindre fargenavnet også er likt.
        if (same && (sameColor || !linked.has(p.id))) cands.push({ product: p, via: "annen strekkode", score: sameColor ? 0.8 : 0.5 });
      } else if (same) cands.push({ product: p, via: "garn+kode", score: sameColor ? 0.95 : 0.85 });
      else cands.push({ product: p, via: "garn+fargenavn", score: 0.8 });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  if (!cands.length || (cands[1] && cands[1].score === cands[0].score)) return null; // to like gode: ikke gjett
  return cands[0];
}

/** «314-Rød» → kode 314 og ordet rød. */
function colorOf(text: string): Color {
  const w = words(text), code = w.find((x) => /\d/.test(x));
  return { code: code ? codeKey(code) : null, words: w.filter((x) => !/\d/.test(x)) };
}

/** Hver fjerde farge hos Garnly har koden bare i fargenavnet: «SFN41 Grå melert», «B57 Blå». */
function productColor(p: Product): Color {
  const c = colorOf(p.color_name ?? "");
  return p.color_code ? { ...c, code: codeKey(p.color_code) } : c;
}

/** Fargen i kassa, uten garnnavnet når det står der en gang til («Cotton 8/4 Multi 620»). «7/61» er 761. */
function tillColor(line: StockLine, product: Product): Color {
  const text = rensKassanavn(splitYarnColor(line)?.color ?? ""), yarn = product.yarn_name ?? "";
  const color = yarn && text.toLowerCase().startsWith(yarn.toLowerCase()) ? text.slice(yarn.length) : text;
  return colorOf(color.replace(/(\d)\/(?=\d)/g, "$1"));
}

/** «57» i kassa er «B57» hos Garnly, med mindre garnet også har en farge som bare heter 57. `codes`: alle kodene i garnet. */
function sameCode(till: string, own: string, codes: Array<string | null>): boolean {
  return till === own || (till === codeKey(own.replace(/^[a-z]+/, "")) && !codes.includes(till));
}

function sameWords(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function sameBrand(a: string, b: string): boolean {
  return a === b || a.startsWith(b) || b.startsWith(a);
}

// ---------------------------------------------------------------- navnekontroll av det som alt er koblet
//
// Synken kobler på strekkoden. Står strekkoden på feil farge hos Garnly, kobles nøstet til den fargen, og
// ingenting ser galt ut: Line 9312 lå som Tynn Line 9312 fram til desember 2026. Kassa har et navn også, og
// det er skrevet uten å vite hva Garnly har. Sier det noe annet, skal et menneske se på det.

export type MismatchReason = "annet garn" | "annen fargekode" | "annet fargenavn";
export interface NameMismatch { line: StockLine; product: Product; reason: MismatchReason }

/** Garn som er koblet, der navnet i kassa peker på et annet garn eller en annen farge. Endrer ingenting. */
export function checkNames(matched: Array<{ line: StockLine; product: Product }>, products: Product[]): NameMismatch[] {
  const { byWord, brands } = indexYarns(products);
  const families = new Map<string, Color[]>();
  for (const y of new Set([...byWord.values()].flat())) {
    families.set(y.family, [...families.get(y.family) ?? [], ...y.colors.map((c) => c.color)]);
  }
  const out: NameMismatch[] = [];
  for (const { line, product } of matched) {
    const family = families.get(familyOf(product)), name = fullName(line);
    if (!name || !family) continue;
    const known = findYarns(name, byWord, brandHint(line.brand, brands));
    if (known.length && !known.some((y) => y.family === familyOf(product))) {
      out.push({ line, product, reason: "annet garn" });
      continue;
    }
    const till = tillColor(line, product), own = productColor(product);
    const codes = family.map((c) => c.code);
    if (till.code) {
      // «V00» i kassa er 00 hos Garnly, med mindre garnet også har en farge som heter V00.
      const bare = codes.includes(till.code) ? till.code : codeKey(till.code.replace(/^[a-z]+/, ""));
      const same = own.code ? sameCode(till.code, own.code, codes) || bare === own.code : !codes.includes(till.code);
      if (!same) out.push({ line, product, reason: "annen fargekode" });
    } else if (till.words.length && !sameWords(till.words, own.words) && family.some((c) => sameWords(till.words, c.words))) {
      out.push({ line, product, reason: "annet fargenavn" });
    }
  }
  return out;
}

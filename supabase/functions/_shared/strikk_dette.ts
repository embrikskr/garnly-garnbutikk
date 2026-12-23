/**
 * «Strikk dette» for én butikk: plaggene kundene ser i Garnly-appen, og om butikken har garnet til dem.
 *
 * REN logikk, uten I/O. Reglene er rutingens: hele antallet av én farge kommer fra samme butikk, så hver farge måles for seg.
 * Tar bare imot lageret til én butikk, så svaret aldri kan røpe hva en annen butikk har. Admin.garnly.no har den samme
 * utregningen for alle butikker (`web/lib/strikkDetteDekning.ts` i garnlyno); endres reglene ett sted, må det andre følge med.
 *
 * Formen på garnet (`yarn`) er den appen og admin bruker:
 *   storrelser     ["S", "M"]
 *   versjoner      [{ navn, gram[del][størrelse] }]
 *   kombinasjoner  [{ navn, deler: [{ variant_id, noste_g, garn, merke, farge, bilde }], gram? }]
 */
export type Grad = "alle" | "noen" | "ingen";
export interface Farge {
  variant: string;
  garn: string;
  merke: string;
  farge: string;
  bilde: string | null;
  har: number;
  /** Nøster per størrelse. Har plagget flere versjoner, gjelder den som trenger mest. */
  trenger: number[];
}

export interface Garnvalg {
  navn: string;
  grad: Grad;
  farger: Farge[];
}

export interface Plagg {
  id: string;
  tittel: string;
  designer: string;
  kategori: string;
  bilde: string | null;
  storrelser: string[];
  grad: Grad;
  valg: Garnvalg[];
}

/** Det butikken har på lager av garnene i plaggene. */
export interface Lagervare {
  variant: string;
  antall: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {});
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const tekst = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const tall = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const bilde = (v: unknown): string | null => (typeof v === "string" && v.startsWith("https://") ? v : null);

/** «gid://shopify/ProductVariant/123» og «123» → «123». */
export const idNr = (gid: unknown): string => tekst(gid).match(/(\d+)$/)?.[1] ?? "";

const samlet = (antall: number, av: number): Grad => (antall === 0 ? "ingen" : antall === av ? "alle" : "noen");

/** Fargene i ett garnvalg, eller null når garn eller mengder mangler på plagget. */
function fargene(yarn: Obj, valg: Obj, storrelser: string[], har: Map<string, number>): Farge[] | null {
  const biter = liste(valg.deler).map(obj);
  if (biter.length === 0 || storrelser.length === 0) return null;
  const ut = new Map<string, Farge>();
  for (let d = 0; d < biter.length; d++) {
    const variant = idNr(biter[d].variant_id);
    const vekt = tall(biter[d].noste_g);
    const egne = liste(liste(valg.gram)[d]).map(tall);
    const rader = egne.some((g) => g > 0) ? [egne] : liste(yarn.versjoner).map((v) => liste(liste(obj(v).gram)[d]).map(tall));
    const trenger = storrelser.map((_, s) => {
      const gram = Math.max(0, ...rader.map((r) => r[s] ?? 0));
      return vekt > 0 ? Math.ceil(gram / vekt - 1e-9) : 0;
    });
    if (!variant || trenger.some((n) => n <= 0)) return null;
    const fra = ut.get(variant);
    if (fra) fra.trenger = fra.trenger.map((n, s) => n + trenger[s]);
    else {
      ut.set(variant, {
        variant,
        garn: tekst(biter[d].garn),
        merke: tekst(biter[d].merke),
        farge: tekst(biter[d].farge),
        bilde: bilde(biter[d].bilde),
        har: har.get(variant) ?? 0,
        trenger,
      });
    }
  }
  return [...ut.values()];
}

export function strikkDette(rader: Obj[], lager: Lagervare[]): Plagg[] {
  const har = new Map(lager.filter((l) => l.antall > 0).map((l) => [idNr(l.variant), l.antall]));
  return rader.flatMap((rad): Plagg[] => {
    const yarn = obj(rad.yarn);
    const storrelser = liste(yarn.storrelser).map(tekst);
    const valg = liste(yarn.kombinasjoner).map(obj).flatMap((k, i): Garnvalg[] => {
      // Et garnvalg uten garn eller mengder er Garnlys feil, ikke noe butikken mangler.
      const farger = fargene(yarn, k, storrelser, har);
      if (!farger) return [];
      const nok = storrelser.filter((_, s) => farger.every((f) => f.har >= f.trenger[s])).length;
      return [{ navn: tekst(k.navn) || `Garnvalg ${i + 1}`, grad: samlet(nok, storrelser.length), farger }];
    });
    if (valg.length === 0) return [];
    return [{
      id: tekst(rad.id),
      tittel: tekst(rad.title),
      designer: tekst(rad.designer),
      kategori: tekst(rad.category),
      bilde: bilde(rad.image_url),
      storrelser,
      grad: valg.every((v) => v.grad === "alle") ? "alle" : valg.every((v) => v.grad === "ingen") ? "ingen" : "noen",
      valg,
    }];
  });
}

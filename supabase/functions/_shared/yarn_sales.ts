/**
 * Hva som selger i hele Garnly, og hva én butikk bør ha mer av. REN logikk, uten I/O.
 *
 * Embrik 23.12.2026: «Vi skal ikke pushe ting i butikken vår som ikke selger». Et råd krever derfor at fargen faktisk er
 * kjøpt. Reglene er de samme som på admin.garnly.no › Garn og plagg (`web/lib/garnOgPlagg.ts` i garnlyno); endres de ett
 * sted, må det andre følge med.
 *
 * Ordrene sier ikke hvilket plagg kunden skal strikke. Et plagg regnes som solgt når ordren har alle fargene i ett av
 * garnvalgene, i nøyaktig så mange nøster som en av størrelsene trenger.
 */
import type { Plagg } from "./strikk_dette.ts";

export const SALGSDAGER = 90;
const UKER = 8;
const BUFFER_DAGER = 14;
const MIN_ORDRER = 2;

/** Innlegg i appen per plagg 23.12.2026. Avgjør bare hvilket plagg en ordre hører til når flere passer like godt. */
const INNLEGG: Record<string, number> = {
  "Tilla Sweater": 69, "Betty Scarf": 65, "Juni Sweater": 57, "Milotté Cardi": 51, "Carla Tee": 43, "Elle Tee": 38, "Alma Cardi": 34,
  "Jolie Scarf": 34, "Marie Cardi": 34, "Milotté Scarf": 16, "Carla Cardi": 10, "All Day Tee": 4, "Luna Set": 4, "Alva Scarf": 3,
  "Annabel Sweater": 3, "Alva Votter": 2, "Inga Sweater": 1,
};

export interface Ordre {
  /** Dager siden ordren kom inn, 0 = i dag. */
  dager: number;
  /** variant → nøster */
  linjer: Map<string, number>;
}
export interface Salg {
  ordrer: number;
  noster: number;
  /** Nøster per uke, eldste først. En uke er sju dager som slutter i dag. */
  uker: number[];
  /** Det butikken minst bør ha: to ukers salg, og nok til det største plagget som er solgt i fargen. */
  bor: number;
}

export function solgt(plagg: Plagg[], ordrer: Ordre[]): { plagg: Record<string, number>; farger: Record<string, Salg> } {
  const kandidater = plagg
    .flatMap((p) => p.valg.map((v) => ({ id: p.id, innlegg: INNLEGG[p.tittel] ?? 0, antallValg: p.valg.length, farger: v.farger })))
    .sort((a, b) => b.farger.length - a.farger.length || b.innlegg - a.innlegg || a.antallValg - b.antallValg);

  const antall: Record<string, number> = {};
  const farger = new Map<string, Salg & { plagg: number }>();
  for (const { dager, linjer } of ordrer) {
    for (const [variant, n] of linjer) {
      const f = farger.get(variant) ?? { ordrer: 0, noster: 0, uker: Array<number>(UKER).fill(0), bor: 0, plagg: 0 };
      f.ordrer++;
      f.noster += n;
      const uke = UKER - 1 - Math.floor(dager / 7);
      if (uke >= 0) f.uker[uke] += n;
      farger.set(variant, f);
    }
    const igjen = new Map(linjer);
    for (const k of kandidater) {
      if (!k.farger[0].trenger.some((_, s) => k.farger.every((f) => igjen.get(f.variant) === f.trenger[s]))) continue;
      antall[k.id] = (antall[k.id] ?? 0) + 1;
      for (const f of k.farger) {
        igjen.delete(f.variant);
        const rad = farger.get(f.variant)!;
        rad.plagg = Math.max(rad.plagg, ...f.trenger);
      }
    }
  }

  const ut: Record<string, Salg> = {};
  for (const [variant, { plagg, ...f }] of farger) {
    // En farge kjøpt i bare én ordre, og ikke til et plagg, er ikke et salg som gjentar seg.
    const selger = f.ordrer >= MIN_ORDRER || plagg > 0;
    f.bor = selger ? Math.max(plagg, Math.ceil(f.noster / f.ordrer), Math.ceil((f.noster * BUFFER_DAGER) / SALGSDAGER)) : 0;
    ut[variant] = f;
  }
  return { plagg: antall, farger: ut };
}

/** Fargene som selger, og som butikken har for lite av. Mest solgt først. */
export function raad(farger: Record<string, Salg>, har: Map<string, number>): string[] {
  return Object.entries(farger)
    .filter(([variant, f]) => (har.get(variant) ?? 0) < f.bor)
    .sort(([, a], [, b]) => b.ordrer - a.ordrer || b.noster - a.noster)
    .map(([variant]) => variant);
}

type Obj = Record<string, unknown>;
const liste = (v: unknown): Obj[] => (Array.isArray(v) ? v as Obj[] : []);
const adresse = (v: unknown): string | null => {
  const src = (v as { src?: unknown } | null)?.src;
  return typeof src === "string" && src.startsWith("https://") ? src : null;
};

/** Bildet av hver farge (variant-id → adresse), fra nettbutikkens products.json. Uten eget bilde brukes garnets. */
export function fargebilder(produkter: unknown): Map<string, string> {
  const ut = new Map<string, string>();
  for (const p of liste(produkter)) {
    const bilder = liste(p.images);
    const egne = new Map<string, string>();
    for (const b of bilder) {
      const src = adresse(b);
      if (src && Array.isArray(b.variant_ids)) for (const id of b.variant_ids) egne.set(String(id), src);
    }
    for (const v of liste(p.variants)) {
      const src = adresse(v.featured_image) ?? egne.get(String(v.id)) ?? adresse(bilder[0]);
      if (src) ut.set(String(v.id), src);
    }
  }
  return ut;
}

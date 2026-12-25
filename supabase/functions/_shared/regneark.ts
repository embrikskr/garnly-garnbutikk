/**
 * Leser lageret fra et regneark butikken laster opp: CSV eller Excel (.xlsx). REN logikk, ingen pakker.
 *
 * Hver linje som ikke kan brukes, meldes med linjenummer og grunn, så butikken kan rette den selv.
 */
import { normalizeEan } from "./adapters/types.ts";
import type { StockLine } from "./types.ts";

export interface ArkFeil {
  linje: number;
  hva: FeilKode;
}
export type FeilKode = "mangler_kolonner" | "odelagt_strekkode" | "ugyldig_strekkode" | "mangler_antall" | "mangler_id" | "tomt";
export interface ArkSvar {
  lines: StockLine[];
  feil: ArkFeil[];
}

export class ArkError extends Error {
  constructor(public readonly kode: "gammel_excel" | "for_stort" | "kan_ikke_leses") {
    super(kode);
  }
}

const MAKS_UTPAKKET = 60 * 1024 * 1024;

const KOLONNER: Record<string, RegExp> = {
  ean: /^(ean|gtin|strekkode|stregkode|streckkod|barcode|viivakoodi|ean ?-?1?3?( ?kode)?|ean\/gtin)$/,
  sku: /^(sku|varenr\.?|varenummer|artikkelnummer|artikelnummer|artikelnr\.?|art\.? ?nr\.?|artnr|article( number)?|item number|product_number)$/,
  name: /^(navn|varenavn|produkt|produktnavn|produktnamn|tittel|titel|name|title|vare|benevnelse|beskrivelse|bezeichnung|benämning|nimi)$/,
  qty: /^(antall|antal|lager|lagerbeholdning|lagersaldo|beholdning|på lager|antall på lager|antal på lager|disponibelt|stock|quantity|qty|in stock|bestand|lagerbestand|saldo|määrä|varastosaldo)$/,
};

const rens = (s: string) => s.replace(/^\uFEFF/, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Rader av tekst → lagerlinjer. Overskriften kan stå under noen linjer med tittel og dato. */
export function lesRader(rader: string[][]): ArkSvar {
  let hode = -1;
  let kol: Record<string, number> = {};
  for (let i = 0; i < Math.min(rader.length, 20); i++) {
    const celler = rader[i].map(rens);
    const k = Object.fromEntries(Object.entries(KOLONNER).map(([navn, re]) => [navn, celler.findIndex((c) => re.test(c))]));
    if (k.qty >= 0 && (k.ean >= 0 || k.sku >= 0)) {
      hode = i;
      kol = k;
      break;
    }
  }
  if (hode < 0) return { lines: [], feil: [{ linje: 1, hva: "mangler_kolonner" }] };

  const lines: StockLine[] = [];
  const feil: ArkFeil[] = [];
  for (let i = hode + 1; i < rader.length; i++) {
    const rad = rader[i];
    if (!rad.some((c) => c.trim())) continue;
    const felt = (n: string) => (kol[n] >= 0 ? (rad[kol[n]] ?? "").trim() : "");
    const nei = (hva: FeilKode) => void feil.push({ linje: i + 1, hva });
    const kode = felt("ean");
    // Excel gjør lange strekkoder om til 7,07E+12 i en CSV. Da er sifrene borte.
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(kode)) { nei("odelagt_strekkode"); continue; }
    const ean = normalizeEan(kode.replace(/[.,]0+$/, ""));
    if (kode && !ean) { nei("ugyldig_strekkode"); continue; }
    const sku = felt("sku") || null;
    if (!ean && !sku) { nei("mangler_id"); continue; }
    // Et tomt antall er ikke null: butikken har ikke telt varen, og da skal den ikke selges.
    const tall = felt("qty").replace(/[\s\u00a0]/g, "").replace(",", ".");
    if (!tall || !Number.isFinite(Number(tall))) { nei("mangler_antall"); continue; }
    lines.push({ ean, sku, name: felt("name") || null, qty: Math.max(0, Math.floor(Number(tall))), external_id: `r:${ean ?? sku}` });
  }
  if (!lines.length && !feil.length) feil.push({ linje: hode + 1, hva: "tomt" });
  return { lines, feil };
}

/** Deler CSV i rader. Tåler sitattegn, skilletegn i felt og linjeskift i felt. */
export function csvRader(tekst: string): string[][] {
  const t = tekst.replace(/^\uFEFF/, "");
  const topp = t.split(/\r?\n/).slice(0, 20).join("\n");
  const skille = [";", "\t", ","].sort((a, b) => topp.split(b).length - topp.split(a).length)[0];
  const rader: string[][] = [];
  let rad: string[] = [], felt = "", sitat = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (sitat) {
      if (c === '"' && t[i + 1] === '"') { felt += '"'; i++; } else if (c === '"') sitat = false;
      else felt += c;
    } else if (c === '"' && !felt) sitat = true;
    else if (c === skille) { rad.push(felt); felt = ""; } else if (c === "\n") {
      rad.push(felt.replace(/\r$/, ""));
      rader.push(rad);
      rad = [];
      felt = "";
    } else felt += c;
  }
  if (felt || rad.length) rader.push([...rad, felt.replace(/\r$/, "")]);
  return rader;
}

/** Fil → lagerlinjer. */
export async function lesArk(fil: Uint8Array): Promise<ArkSvar> {
  if (fil[0] === 0x50 && fil[1] === 0x4b) return lesRader(await xlsxRader(fil));
  if (fil[0] === 0xd0 && fil[1] === 0xcf) throw new ArkError("gammel_excel");
  let tekst: string;
  try {
    tekst = fil[0] === 0xff && fil[1] === 0xfe ? new TextDecoder("utf-16le").decode(fil) : new TextDecoder("utf-8", { fatal: true }).decode(fil);
  } catch {
    // Excel på Windows lagrer CSV i Windows-1252 når man ikke velger UTF-8.
    tekst = new TextDecoder("windows-1252").decode(fil);
  }
  return lesRader(csvRader(tekst));
}

// ---- Excel ---------------------------------------------------------------------------------------

/** Første ark i en .xlsx som rader av tekst. En .xlsx er en zip med XML; vi leser bare det vi trenger. */
export async function xlsxRader(fil: Uint8Array): Promise<string[][]> {
  const filer = zipFiler(fil);
  const les = async (navn: string) => {
    const f = filer.get(navn);
    return f ? new TextDecoder().decode(await pakkUt(fil, f)) : null;
  };
  const bok = await les("xl/workbook.xml");
  const rel = await les("xl/_rels/workbook.xml.rels");
  const rid = bok?.match(/<(?:\w+:)?sheet\b[^>]*?\br:id="([^"]+)"/)?.[1];
  const mal = rid && rel ? [...rel.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${rid}"`))?.match(/Target="([^"]+)"/)?.[1] : null;
  const ark = await les(mal ? (mal.startsWith("/") ? mal.slice(1) : `xl/${mal}`) : "xl/worksheets/sheet1.xml");
  if (!ark) throw new ArkError("kan_ikke_leses");
  const delt = [...((await les("xl/sharedStrings.xml")) ?? "").matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => tekstAv(m[1] ?? ""));

  const rader: string[][] = [];
  for (const r of ark.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const nr = Number(r[1].match(/\br="(\d+)"/)?.[1] ?? rader.length + 1);
    if (nr > 200_000) throw new ArkError("for_stort");
    while (rader.length < nr - 1) rader.push([]);
    const rad: string[] = [];
    for (const c of (r[2] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const bokstaver = c[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      const kol = bokstaver ? [...bokstaver].reduce((n, b) => n * 26 + b.charCodeAt(0) - 64, 0) - 1 : rad.length;
      if (kol > 500) continue;
      const type = c[1].match(/\bt="(\w+)"/)?.[1];
      const v = (c[2] ?? "").match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let ut = "";
      if (type === "s") ut = delt[Number(v)] ?? "";
      else if (type === "inlineStr") ut = tekstAv(c[2] ?? "");
      else if (type === "e") ut = "";
      else if (v !== undefined) {
        // Et tall har alle sifrene i fila selv om skjermen viser 7,07E+12.
        const n = Number(v);
        ut = type === "str" || !Number.isFinite(n) ? avkod(v) : Number.isInteger(n) && Math.abs(n) < 1e15 ? n.toFixed(0) : String(n);
      }
      while (rad.length < kol) rad.push("");
      rad[kol] = ut;
    }
    rader.push(rad);
  }
  return rader;
}

const avkod = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d, h, n) =>
    d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[n.toLowerCase()]);
const tekstAv = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => avkod(m[1])).join("");

interface ZipFil {
  start: number;
  pakket: number;
  metode: number;
}

function zipFiler(b: Uint8Array): Map<string, ZipFil> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let slutt = b.length - 22;
  while (slutt >= 0 && v.getUint32(slutt, true) !== 0x06054b50) slutt--;
  if (slutt < 0) throw new ArkError("kan_ikke_leses");
  const ut = new Map<string, ZipFil>();
  let p = v.getUint32(slutt + 16, true);
  try {
    for (let i = v.getUint16(slutt + 10, true); i > 0; i--) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const navn = v.getUint16(p + 28, true);
      ut.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + navn)), {
        metode: v.getUint16(p + 10, true),
        pakket: v.getUint32(p + 20, true),
        start: v.getUint32(p + 42, true),
      });
      p += 46 + navn + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
  } catch {
    throw new ArkError("kan_ikke_leses");
  }
  return ut;
}

async function pakkUt(b: Uint8Array, f: ZipFil): Promise<Uint8Array> {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const fra = f.start + 30 + v.getUint16(f.start + 26, true) + v.getUint16(f.start + 28, true);
    const data = b.slice(fra, fra + f.pakket);
    if (f.metode === 0) return data;
    if (f.metode !== 8) throw new ArkError("kan_ikke_leses");
    const leser = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const deler: Uint8Array[] = [];
    let sum = 0;
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      sum += value.length;
      // En liten fil kan pakkes ut til mange gigabyte.
      if (sum > MAKS_UTPAKKET) {
        await leser.cancel();
        throw new ArkError("for_stort");
      }
      deler.push(value);
    }
    const ut = new Uint8Array(sum);
    let i = 0;
    for (const d of deler) {
      ut.set(d, i);
      i += d.length;
    }
    return ut;
  } catch (e) {
    throw e instanceof ArkError ? e : new ArkError("kan_ikke_leses");
  }
}

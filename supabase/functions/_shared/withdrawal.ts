/**
 * REN logikk for angrefunksjonen: les skjemaet, kjenn igjen samme melding, og skriv kvitteringen.
 *
 * Svaret til kunden er likt uansett om ordren finnes: skjemaet skal aldri røpe et ordrenummer eller en e-post.
 */
import { type Sprak, TEKSTER } from "./withdrawal_texts.ts";

export type Angring = { navn: string; ordre: string; epost: string; hele: boolean; varer: string; sprak: Sprak; domene: string };

const linje = (v: unknown, maks: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maks) : "");
const EPOST = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

export function sprakFor(v: unknown): Sprak {
  const s = linje(v, 10).toLowerCase().split("-")[0];
  if (s === "no" || s === "nn") return "nb";
  return s in TEKSTER ? (s as Sprak) : "en";
}

/** null = skjemaet er ikke fylt ut. Hvilke varer må stå når det ikke er hele ordren. */
export function lesAngring(body: unknown): Angring | null {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const a: Angring = {
    navn: linje(b.navn, 120), ordre: linje(b.ordre, 40), epost: linje(b.epost, 200).toLowerCase(), hele: b.hele === true,
    varer: linje(b.varer, 1000), sprak: sprakFor(b.sprak), domene: linje(b.domene, 80).toLowerCase(),
  };
  if (a.hele) a.varer = "";
  if (!a.navn || !a.ordre || !EPOST.test(a.epost) || (!a.hele && !a.varer)) return null;
  return a;
}

/** «#1105», «1105» og «Ordre 1105» er samme ordre. Tom når det ikke står noe tall. */
export const ordretall = (ordre: string): string => ordre.match(/\d{3,}/)?.[0] ?? "";

/** Samme melding sendt to ganger gir samme nøkkel, og dermed én sak. */
export async function angreNokkel(a: Angring): Promise<string> {
  const tekst = [ordretall(a.ordre) || a.ordre.toLowerCase(), a.epost, a.hele ? "alt" : a.varer.toLowerCase()].join("|");
  return await hash(tekst);
}

export async function hash(tekst: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tekst));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Dato og klokkeslett på kundens språk, i norsk og sentraleuropeisk tid. */
export function tidspunkt(d: Date, sprak: Sprak): string {
  return d.toLocaleString(sprak === "en" ? "en-GB" : sprak, { timeZone: "Europe/Oslo", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Kvitteringen: innholdet i meldingen, dato og klokkeslett (kravet om varig medium). */
export function kvittering(a: Angring, mottatt: Date): { subject: string; html: string; text: string } {
  const { side, epost } = TEKSTER[a.sprak];
  const rader: [string, string][] = [
    [epost.mottatt, tidspunkt(mottatt, a.sprak)], [side.name, a.navn], [side.order, a.ordre], [side.email, a.epost], [side.review, a.hele ? side.whole : a.varer],
  ];
  return {
    subject: `${epost.emne} (${a.ordre})`,
    text: [epost.tittel, "", epost.tekst, "", ...rader.map(([k, v]) => `${k}: ${v}`), "", epost.videre, "", "Garnly", "support@garnly.no"].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#2a2420;max-width:560px"><h1 style="font-size:22px;color:#5F0B09">${esc(epost.tittel)}</h1><p>${esc(epost.tekst)}</p>` +
      `<table style="border-collapse:collapse;margin:16px 0">${rader.map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#6b625b;vertical-align:top">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`).join("")}</table>` +
      `<p>${esc(epost.videre)}</p><p>Garnly<br>support@garnly.no</p></div>`,
  };
}

/** Beskjeden til kundeservice, på norsk. */
export function kundeserviceBeskjed(a: Angring, mottatt: Date, ordrenavn: string | null): { subject: string; text: string } {
  return {
    subject: `${ordrenavn ? `Angret: ${ordrenavn}` : `Må sjekkes: angring på «${a.ordre}»`}`,
    text: [
      ordrenavn ? `Kunden har angret ${a.hele ? "hele ordren" : "noen av varene"} i ${ordrenavn}.` : "Vi fant ingen ordre med dette nummeret og denne e-posten. Finn riktig ordre.",
      "", `Mottatt: ${tidspunkt(mottatt, "nb")}`, `Navn: ${a.navn}`, `Ordrenummer: ${a.ordre}`, `E-post: ${a.epost}`, `Angrer: ${a.hele ? "hele ordren" : a.varer}`, `Nettsted: ${a.domene || "ukjent"} (${a.sprak})`,
      "", "Kunden har fått kvittering. Ingen penger er betalt tilbake.", "Saken: https://admin.garnly.no/admin/garnbutikk/ordrer",
    ].join("\n"),
  };
}

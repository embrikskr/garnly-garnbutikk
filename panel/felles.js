/** Det alle sidene i panelet deler: koblingen til Supabase, tilstanden, arket, beskjedene og bildene av garnet. */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const CFG = window.GARNLY_CONFIG;
export const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const $ = (id) => document.getElementById(id);
export const V = $("visning");
export const ark = $("ark");

/**
 * `stores` er butikkene brukeren hører til, `alle` det hen får se (alle, for Garnly).
 * `storeId` er butikken ordrene gjelder. `rapportId` er butikken garnet og oppgjøret gjelder: Garnly velger fritt,
 * en butikkbruker er alltid sin egen.
 */
export const S = { stores: [], alle: [], erAdmin: false, storeId: null, rapportId: null, side: null };

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------- tall og datoer

export const antall = (v) => Number(v ?? 0).toLocaleString("nb-NO");
export const belop = (v) => Number(v ?? 0).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const flertall = (n, en, flere) => `${antall(n)} ${Number(n) === 1 ? en : flere}`;

/** Lokal dato som ÅÅÅÅ-MM-DD. toISOString() ville gitt gårsdagen hver natt etter kl. 22 om sommeren. */
export const isoDag = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const klokke = (iso) => new Date(iso).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });

/** «i dag 09:15», «i går 14:02» eller «19. des 12:30». */
export function naar(iso) {
  if (!iso) return "";
  const d = new Date(iso), i = new Date();
  if (isoDag(d) === isoDag(i)) return `i dag ${klokke(iso)}`;
  i.setDate(i.getDate() - 1);
  if (isoDag(d) === isoDag(i)) return `i går ${klokke(iso)}`;
  return `${d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" })} ${klokke(iso)}`;
}
/** «20. november», av en ren dato (ÅÅÅÅ-MM-DD) uten tidssone. */
export function dagMaaned(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("nb-NO", { day: "numeric", month: "long" });
}

// ---------------------------------------------------------------- ikoner: tynne streker på 24 × 24

const IKON = {
  pakke: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9M7.7 5.3l8.5 4.5",
  henger: "M12 8.5V7.3a2 2 0 1 0-2-2M12 8.5 3.2 15a1.6 1.6 0 0 0 1 2.8h15.6a1.6 1.6 0 0 0 1-2.8z",
  ark: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  konto: "M3.5 7h15a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2zM3.5 7a2 2 0 0 1 2-2H17v2M16.5 13.2h.1",
  hjul: "M4 7h10M18 7h2M16 5a2 2 0 1 0 .1 0M4 17h2M10 17h10M8 15a2 2 0 1 0 .1 0",
  innboks: "M3.5 13 6 5h12l2.5 8v6h-17zM3.5 13h5a3.5 3.5 0 0 0 7 0h5",
  bil: "M2.5 6h11v11h-11zM13.5 10h4l4 3.5V17h-8M7 15.2a2 2 0 1 0 .1 0M17.5 15.2a2 2 0 1 0 .1 0",
  hake: "M5 12.5 10 17.5 19.5 7",
  skriver: "M7 8V3h10v5M7 17H4V9.5A1.5 1.5 0 0 1 5.5 8h13A1.5 1.5 0 0 1 20 9.5V17h-3M7 14h10v7H7z",
  oversikt: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
};
export const ikon = (n) => `<svg class="ikon" viewBox="0 0 24 24" aria-hidden="true"><path d="${IKON[n]}"/></svg>`;

/** Knapperekke der ett valg er på. `valg` er [verdi, tekst]. */
export const knapperekke = (navn, valgt, valg, etikett) =>
  `<div class="valg" role="group" aria-label="${esc(etikett)}">${valg.map(([v, t]) =>
    `<button data-${navn}="${esc(v)}" class="${String(v) === String(valgt) ? "paa" : ""}" aria-pressed="${String(v) === String(valgt)}">${esc(t)}</button>`).join("")}</div>`;

export const arkhode = (tittel, midt = "") =>
  `<div class="arkhode"><h2>${esc(tittel)}</h2>${midt}<button class="lukk" data-lukk aria-label="Lukk">×</button></div>`;

// ---------------------------------------------------------------- arket og beskjedene

export function visArk(html) {
  const rull = ark.open ? ark.scrollTop : 0, t = $("toast");
  document.body.append(t); // ellers forsvinner beskjeden med det gamle innholdet
  ark.innerHTML = html;
  if (!t.hidden) ark.append(t);
  if (!ark.open) ark.showModal();
  ark.scrollTop = rull;
  fyllBilder(ark);
}

let toastTimer = null;
export function toast(msg, kind = "") {
  const e = $("toast");
  // Et åpent ark ligger over alt annet på siden, også beskjeden, hvis den ikke ligger inni arket.
  (ark.open ? ark : document.body).append(e);
  e.textContent = msg;
  e.dataset.kind = kind;
  e.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (e.hidden = true), kind === "error" ? 7000 : 4000);
}
ark.addEventListener("close", () => document.body.append($("toast")));

// ---------------------------------------------------------------- kall til serveren

/** Kaller en Edge Function med brukerens innlogging. Gir Response, eller null når økta er borte. */
export async function funksjon(navn, body, ms = 30000) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { document.dispatchEvent(new Event("utlogget")); return null; }
  return await fetch(`${CFG.SUPABASE_URL}/functions/v1/${navn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
    // AbortSignal.timeout mangler i Safari under 16. Uten sjekken kaster selve oppsettet, og det ser ut som nettverksfeil.
    signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(ms) : undefined,
  });
}
/** Grunnen skal stå: CORS, avbrutt kall og nedlagt nett gir alle samme unntak. */
export const grunn = (err) => (err?.name === "TimeoutError" ? "Svaret tok for lang tid." : String(err?.message ?? err));

// ---------------------------------------------------------------- bildene av garnet

/**
 * Bildene kommer fra nettbutikken gjennom `store-yarn` og huskes på nettbrettet i en uke. Siden tegnes først, med
 * forbokstaven, og bildene legges inn etterpå: en treg eller død bildehenting skal aldri stå i veien for en ordre.
 */
const LAGER = "garnly.bilder.v1", UKE = 7 * 86400_000;
let bilder = {}, hentet = Date.now();
try {
  const l = JSON.parse(localStorage.getItem(LAGER) ?? "null");
  if (l && Date.now() - l.at < UKE) ({ bilder, at: hentet } = l);
} catch { /* tomt lager */ }
const spurt = new Set();
let venter = new Set(), bildeTimer = null;

export const variantNr = (gid) => String(gid ?? "").match(/(\d+)$/)?.[1] ?? "";
export const foto = (variant, tekst = "", kl = "") =>
  `<span class="foto ${kl}" data-v="${variantNr(variant)}"><b aria-hidden="true">${esc(String(tekst ?? "").replace(/^[\d\s]+/, "").charAt(0).toUpperCase())}</b></span>`;
export const plaggbilde = (url, kl = "") => (url ? `<img class="${kl}" src="${esc(liten(url, 700))}" alt="" loading="lazy">` : `<span class="ubilde ${kl}"></span>`);

/** Shopify lager bildet i riktig størrelse selv. Andre adresser står som de er. */
function liten(url, bredde) {
  try {
    const u = new URL(url);
    if (!/(^|\.)shopify\.com$/.test(u.hostname) && !u.pathname.includes("/cdn/shop/")) return url;
    u.searchParams.set("width", bredde);
    return u.href;
  } catch { return url; }
}

export function fyllBilder(rot) {
  for (const f of rot.querySelectorAll(".foto[data-v]:not([data-ok])")) {
    const v = f.dataset.v;
    if (!v) continue;
    if (bilder[v]) settInn(f, bilder[v]);
    else if (!spurt.has(v)) venter.add(v);
  }
  if (venter.size && !bildeTimer) bildeTimer = setTimeout(hentBilder, 30);
}
function settInn(f, url) {
  f.dataset.ok = "1";
  const img = new Image();
  img.alt = "";
  img.loading = "lazy";
  img.onerror = () => img.remove();
  img.src = liten(url, f.classList.contains("stor") || f.classList.contains("fargefoto") ? 600 : 300);
  f.append(img);
}
async function hentBilder() {
  bildeTimer = null;
  const v = [...venter].slice(0, 250);
  v.forEach((x) => { venter.delete(x); spurt.add(x); });
  try {
    const svar = await (await funksjon("store-yarn", { action: "bilder", variants: v }))?.json();
    if (svar?.ok) {
      Object.assign(bilder, svar.bilder);
      localStorage.setItem(LAGER, JSON.stringify({ at: hentet, bilder }));
    } else v.forEach((x) => spurt.delete(x));
  } catch (err) {
    console.error("[bilder]", err);
    v.forEach((x) => spurt.delete(x)); // prøves igjen neste gang fargen tegnes
  }
  // Bare det som alt er hentet, settes inn her. Feilet det, spør vi ikke om igjen i ring.
  for (const f of document.querySelectorAll(".foto[data-v]:not([data-ok])")) if (bilder[f.dataset.v]) settInn(f, bilder[f.dataset.v]);
  if (venter.size) bildeTimer = setTimeout(hentBilder, 30);
}

/** Tegner siden, men bare når den fortsatt er framme: et svar kan komme etter at butikken har gått videre. */
export function tegn(side, html) {
  if (S.side !== side) return false;
  V.innerHTML = html;
  fyllBilder(V);
  return true;
}
export const tom = (tittel, mer = "") => `<div class="kort tom"><h2>${esc(tittel)}</h2>${mer}</div>`;
export const laster = '<div class="laster" role="status" aria-label="Henter"></div>';
export const provIgjen = (tekst) => tom(tekst, '<button class="knapp lys" data-provigjen>Prøv igjen</button>');

/**
 * Oppskrifter solgt i butikken: +1 per solgt, − hvis de trykket feil. Bare telling, ingen beløp (047). Tellingen og
 * sjekkene står i databasen, og bare den inneværende måneden kan endres.
 */
import { $, antall, esc, funksjon, laster, plaggbilde, provIgjen, S, sb, tegn, toast, tom } from "./felles.js";

let maaned = forste(new Date()), rader = null, feil = false, sok = "", opptatt = false, forsider = null, nr = 0;
export const nullstill = () => { rader = null; nr++; };

function forste(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; }
function flytt(iso, n) { const [y, m] = iso.split("-").map(Number); return forste(new Date(y, m - 1 + n, 1)); }
function navn(iso, medAar) {
  const [y, m] = iso.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("nb-NO", medAar ? { month: "long", year: "numeric" } : { month: "long" });
}
const nokkel = (t) => String(t).toLocaleLowerCase("nb-NO").replace(/[^a-z0-9æøå]/g, "");

export async function oppskrifter() {
  const min = ++nr, butikk = S.storeId;
  tegnSiden();
  if (!forsider) hentForsider();
  const { data, error } = await sb.rpc("pattern_sales_overview", { p_store: butikk, p_month: maaned });
  if (min !== nr) return;
  if (error) console.error("[oppskrifter]", error);
  feil = !!error;
  if (!error) rader = data ?? [];
  tegnSiden();
}
async function hentForsider() {
  forsider = new Map();
  try {
    const s = await (await funksjon("store-yarn", { action: "oppskriftbilder" }))?.json();
    if (!s?.ok) throw new Error(s?.melding);
    forsider = new Map(s.bilder.map(([t, url]) => [nokkel(t), url]));
    if (rader) tegnSiden();
  } catch (err) {
    console.error("[oppskriftbilder]", err);
    forsider = null;
  }
}
function tegnSiden() {
  const denne = forste(new Date()), sum = (f) => rader.reduce((a, r) => a + Number(r[f] ?? 0), 0);
  const maanedsnavn = navn(maaned, true);
  const felt = document.activeElement?.id === "oppsok";
  const ute = tegn("oppskrifter", `<div class="linje"><h1>Oppskrifter</h1><div class="bla"><button class="rund" data-maaned="-1" aria-label="Forrige måned">‹</button><b>${esc(maanedsnavn.charAt(0).toUpperCase() + maanedsnavn.slice(1))}</b><button class="rund" data-maaned="1" aria-label="Neste måned" ${maaned >= denne ? "disabled" : ""}>›</button></div></div>${
    rader === null ? (feil ? provIgjen("Fikk ikke hentet oppskriftene") : laster)
      : `<section class="kort tre"><p><b>${antall(sum("solgt_maned"))}</b>solgt i ${esc(navn(maaned))}</p><p><b>${antall(sum("solgt_forrige"))}</b>i ${esc(navn(flytt(maaned, -1)))}</p><p><b>${antall(sum("solgt_aar"))}</b>i ${maaned.slice(0, 4)}</p></section>
        <input id="oppsok" class="felt" type="search" placeholder="Søk etter oppskrift" aria-label="Søk etter oppskrift" autocapitalize="none" spellcheck="false" value="${esc(sok)}"><div class="opp" id="opp">${kort()}</div>`}`);
  if (ute && felt) { const f = $("oppsok"); f?.focus(); f?.setSelectionRange(sok.length, sok.length); }
}
function kort() {
  const kanEndre = maaned === forste(new Date()), q = sok.trim().toLocaleLowerCase("nb-NO");
  return rader.filter((r) => r.name.toLocaleLowerCase("nb-NO").includes(q)).map((r) => {
    const n = Number(r.solgt_maned ?? 0);
    return `<div class="kort">${plaggbilde(forsider?.get(nokkel(r.name)))}<div><strong>${esc(r.name)}</strong></div>${kanEndre ? `<button class="minus" data-oppskrift="${esc(r.pattern_id)}" data-antall="-1" ${n > 0 ? "" : "disabled"} aria-label="Trekk fra én ${esc(r.name)}">−</button>` : ""}<span class="n">${antall(n)}</span>${kanEndre ? `<button class="pluss" data-oppskrift="${esc(r.pattern_id)}" data-antall="1" aria-label="Solgt én ${esc(r.name)}">+1</button>` : ""}</div>`;
  }).join("") || tom("Ingen treff");
}
export function sokOppskrift(verdi) { sok = verdi; $("opp").innerHTML = kort(); }

export async function trykk(b, d) {
  if ("maaned" in d) {
    maaned = flytt(maaned, Number(d.maaned));
    rader = null;
    oppskrifter();
  } else if ("oppskrift" in d) {
    if (opptatt) return true;
    opptatt = true;
    b.disabled = true;
    const n = Number(d.antall), r = rader.find((x) => x.pattern_id === d.oppskrift);
    const { error } = await sb.rpc("log_pattern_sale", { p_store: S.storeId, p_pattern: d.oppskrift, p_qty: n });
    opptatt = false;
    if (error) {
      console.error("[oppskrifter]", error);
      toast(error.message?.includes("Ingen solgt") ? "Det står ingen solgt denne måneden å trekke fra." : "Fikk ikke lagret. Prøv igjen.", "error");
    } else toast(n > 0 ? `+1 ${r?.name ?? ""}` : `Trakk fra én ${r?.name ?? ""}`);
    await oppskrifter();
  } else return false;
  return true;
}

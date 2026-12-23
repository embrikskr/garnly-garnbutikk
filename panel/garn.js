/**
 * Garn og plagg: hva som selger og butikken bør ta inn, plaggene kundene kan strikke, lageret og butikkens eget salg.
 * Bare en oversikt: butikken bestiller ikke herfra. Alt er regnet på serveren (`store-yarn` og sales_report_*).
 */
import {
  $, antall, ark, arkhode, dagMaaned, esc, flertall, foto, funksjon, fyllBilder, knapperekke, laster, plaggbilde, provIgjen, S, sb, tegn, tom, visArk,
} from "./felles.js";

const VISNING = { inn: "Bør ta inn", plagg: "Alle plagg", lager: "Lageret", salg: "Vårt salg" };
const GRAD = { alle: ["Har alt", "ok"], noen: ["Har noe", "gul"], ingen: ["Mangler garn", "rod"] };
const GARN_SIDE = 12, FEM_MIN = 5 * 60_000;
let vis = "inn", filter = "", periode = 30, sok = "", vist = GARN_SIDE;
/** Svarene per visning, for butikken som er valgt. */
let svar = {};
export const nullstill = () => { svar = {}; vist = GARN_SIDE; };

async function hent(nokkel, kall) {
  const butikk = S.rapportId, fra = svar[nokkel];
  if (fra?.data && Date.now() - fra.at < FEM_MIN) return;
  const min = (svar[nokkel] = { ...fra, at: Date.now() });
  try {
    min.data = await kall(butikk);
    delete min.feil;
  } catch (err) {
    console.error("[garn]", nokkel, err);
    if (!min.data) min.feil = true;
    min.at = 0;
  }
  if (svar[nokkel] === min) garnside(false);
}
async function yarn(action, butikk, mer = {}) {
  const res = await funksjon("store-yarn", { action, store_id: butikk, ...mer }, 40000);
  const s = await res?.json();
  if (!s?.ok) throw new Error(s?.melding ?? "ikke innlogget");
  return s;
}
async function salget(butikk, dager) {
  const [topp, manglet] = await Promise.all([
    sb.rpc("sales_report_top", { p_days: dager, p_store: butikk }),
    sb.rpc("sales_report_missed", { p_days: dager, p_store: butikk }),
  ]);
  if (topp.error || manglet.error) throw topp.error ?? manglet.error;
  const varer = [...new Set([...topp.data, ...manglet.data].map((r) => r.product_id))].slice(0, 100);
  // Rapportene har vare-id, bildene ligger på varianten. Uten svar vises tallene uten bilder.
  const v = varer.length ? await yarn("varianter", butikk, { products: varer }).catch(() => null) : null;
  return { topp: topp.data.slice(0, 50), manglet: manglet.data.slice(0, 50), variant: new Map(Object.entries(v?.varianter ?? {})) };
}

export function garnside(hentNytt = true) {
  const nokkel = { inn: "oversikt", plagg: "oversikt", lager: "lager", salg: `salg${periode}` }[vis];
  if (hentNytt) hent(nokkel, vis === "salg" ? (b) => salget(b, periode) : (b) => yarn(nokkel, b));
  const s = svar[nokkel];
  const inn = s?.data ? { inn: borTaInn, plagg: allePlagg, lager, salg }[vis](s.data) : s?.feil ? provIgjen("Fikk ikke hentet garnet") : laster;
  tegn("garn", `<div class="linje"><h1>Garn og plagg</h1>${knapperekke("vis", vis, Object.entries(VISNING), "Vis")}</div>${inn}`);
}
export function provIgjenGarn() { svar = {}; garnside(); }

const plaggFarger = (p) => [...new Map(p.valg.flatMap((v) => v.farger).map((f) => [f.variant, f])).values()];
const storst = (f) => Math.max(...f.trenger);

// ---------------------------------------------------------------- bør ta inn

function borTaInn(d) {
  const selger = d.plagg.filter((p) => p.solgt).sort((a, b) => b.solgt - a.solgt).slice(0, 6);
  // Bare farger som selv selger: et plagg som selger i hvitt, er ikke et råd om å ta det inn i grønt.
  const mangler = (p) => plaggFarger(p).filter((f) => d.raad.includes(f.variant));
  const maks = Math.max(1, ...d.raad.flatMap((v) => [d.farger[v].noster, d.farger[v].har]));
  return `${selger.length ? `<h2>Selger mest nå</h2><div class="selger">${selger.map((p, i) => {
    const m = mangler(p);
    return `<article class="kort"><button class="pbilde" data-plagg="${esc(p.id)}" aria-label="${esc(p.tittel)}">${plaggbilde(p.bilde)}<span class="plass">${i + 1}</span></button><div><strong>${esc(p.tittel)}</strong><p>${antall(p.solgt)} solgt siste ${d.dager} dager</p>${
      m.length ? `<small>Dere bør ta inn</small><ul>${m.slice(0, 4).map((f) => `<li><button data-farge="${f.variant}">${foto(f.variant, f.farge)}<span><b>${esc(f.farge || f.garn)}</b><small>Har ${antall(f.har)}, bør ha ${antall(d.farger[f.variant].bor)}</small></span></button></li>`).join("")}</ul>`
        : '<span class="merke ok">Dere har garnet som selger</span>'}</div></article>`;
  }).join("")}</div>` : ""}
  <h2>Farger dere bør ha flere av</h2>
  ${d.raad.length ? `<div class="kort rader"><div class="forkl"><span><i class="s"></i>Nøster solgt i Garnly siste ${d.dager} dager</span><span><i class="h"></i>Dere har</span></div>${d.raad.map((v) => {
    const f = d.farger[v];
    return `<button class="rad farge" data-farge="${v}">${foto(v, f.farge, "mellom")}<div><strong>${esc(f.farge || f.garn)}</strong><small>${esc(`${f.merke} ${f.garn}`)}</small>${f.spurt ? `<span class="merke rod">${flertall(f.spurt, "kunde", "kunder")} fikk den ikke hos dere</span>` : ""}</div>
      <span class="mot"><span><i class="s" style="width:${f.noster / maks * 100}%"></i><b>${antall(f.noster)}</b></span><span><i class="h" style="width:${f.har / maks * 100}%"></i><b>${antall(f.har)}</b></span></span></button>`;
  }).join("")}</div>` : tom("Dere har nok av det som selger")}`;
}
const soyler = (uker) => {
  const topp = Math.max(1, ...uker), i = new Date();
  return `<div class="soyler">${uker.map((n, u) => {
    const fra = new Date(i.getFullYear(), i.getMonth(), i.getDate() - (uker.length - 1 - u) * 7 - 6);
    return `<div><b>${antall(n)}</b><i style="height:${n / topp * 120}px"></i><small>${fra.toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}</small></div>`;
  }).join("")}</div>`;
};
function fargeark(v) {
  const d = svar.oversikt?.data, l = svar.lager?.data?.garn.flatMap((g) => g.farger.map((f) => [g, f])).find(([, f]) => f[0] === v);
  const f = d?.farger[v] ?? (l && { garn: l[0].garn, merke: l[0].merke, farge: l[1][1], har: l[1][2], noster: l[1][3], spurt: 0, uker: [] });
  const bruk = (d?.plagg ?? []).filter((p) => plaggFarger(p).some((x) => x.variant === v));
  const x = f ?? plaggFarger(bruk[0]).find((y) => y.variant === v);
  visArk(`${arkhode(`${x.garn} ${x.farge}`)}<div class="ark"><div class="scene">${foto(v, x.farge, "fargefoto")}<div class="fakta"><p><b>${antall(x.har)}</b>har dere</p><p><b>${antall(x.noster)}</b>solgt i Garnly siste ${d?.dager ?? 90} dager</p>${x.bor ? `<p><b>${antall(x.bor)}</b>bør dere minst ha</p>` : ""}${x.spurt ? `<p><b>${antall(x.spurt)}</b>${x.spurt === 1 ? "kunde" : "kunder"} fikk den ikke hos dere</p>` : ""}</div></div>
    ${x.uker?.some(Boolean) ? `<section class="kort"><h3>Solgt i Garnly, uke for uke</h3>${soyler(x.uker)}</section>` : ""}
    ${bruk.length ? `<section class="kort"><h3>Brukes til</h3><div class="smaa">${bruk.map((p) => `<div>${plaggbilde(p.bilde)}<strong>${esc(p.tittel)}</strong><small>Opptil ${flertall(storst(plaggFarger(p).find((y) => y.variant === v)), "nøste", "nøster")}</small></div>`).join("")}</div></section>` : ""}</div>`);
}

// ---------------------------------------------------------------- alle plagg

function allePlagg(d) {
  const n = (g) => d.plagg.filter((p) => p.grad === g).length;
  const kort = d.plagg.filter((p) => !filter || p.grad === filter).sort((a, b) => b.solgt - a.solgt);
  return `${knapperekke("filter", filter, [["", `Alle ${d.plagg.length}`], ...Object.entries(GRAD).filter(([g]) => n(g) || g === filter).map(([g, [t]]) => [g, `${t} ${n(g)}`])], "Status")}
    ${kort.length ? `<div class="plaggene">${kort.map((p) => `<button class="plagg" data-plagg="${esc(p.id)}"><span class="bilde">${plaggbilde(p.bilde)}<span class="merke ${GRAD[p.grad][1]}">${GRAD[p.grad][0]}</span></span><strong>${esc(p.tittel)}</strong><small>${esc(p.designer)}</small><span class="prikker">${p.valg.map((v) => `<span class="${v.grad === "alle" ? "" : "uten"}" title="${esc(v.navn)}: ${GRAD[v.grad][0].toLowerCase()}">${foto(v.farger[0].variant, v.farger[0].farge, "prikk")}</span>`).join("")}</span></button>`).join("")}</div>` : tom("Ingen plagg her")}`;
}
let ap = null;
function plaggark() {
  const { p, s } = ap;
  visArk(`${arkhode(p.tittel, `<span class="merke ${GRAD[p.grad][1]}">${GRAD[p.grad][0]}</span>`)}<div class="ark">${plaggbilde(p.bilde, "plaggfoto")}
    ${p.storrelser.length > 1 ? knapperekke("str", s, [[-1, "Alle størrelser"], ...p.storrelser.map((t, i) => [i, t])], "Størrelse") : ""}
    ${p.valg.map((v) => {
      const nok = p.storrelser.map((_, i) => v.farger.every((f) => f.har >= f.trenger[i]));
      const g = s < 0 ? v.grad : nok[s] ? "alle" : "ingen";
      const t = g === "alle" ? "Nok garn" : g === "noen" ? `Nok til ${p.storrelser.filter((_, i) => nok[i]).join(", ")}` : "Ikke nok";
      return `<section class="kort valgkort"><div class="hode"><h3>${esc(v.navn)}</h3><span class="merke ${GRAD[g][1]}">${esc(t)}</span></div>${v.farger.map((f) => {
        const n = s < 0 ? storst(f) : f.trenger[s];
        return `<button class="behov ${f.har < n ? "mangler" : ""}" data-farge="${f.variant}">${foto(f.variant, f.farge)}<strong>${esc(`${f.garn} ${f.farge}`)}</strong><b>Har ${antall(f.har)}, trenger ${antall(n)}</b><span class="maaler"><i style="width:${Math.min(100, f.har / n * 100)}%"></i></span></button>`;
      }).join("")}</section>`;
    }).join("")}</div>`);
}

// ---------------------------------------------------------------- lageret

const lager = (d) => `<input id="lagersok" class="felt" type="search" placeholder="Søk etter garn eller farge" aria-label="Søk i lageret" autocapitalize="none" spellcheck="false" value="${esc(sok)}"><div id="lager">${lagerliste(d)}</div>`;
function lagerliste(d) {
  const ord = sok.toLocaleLowerCase("nb-NO").split(/\s+/).filter(Boolean);
  const treff = d.garn.map((g) => {
    const navn = `${g.merke} ${g.garn}`.toLocaleLowerCase("nb-NO");
    return { ...g, farger: g.farger.filter((f) => ord.every((o) => `${navn} ${f[1]}`.toLocaleLowerCase("nb-NO").includes(o))) };
  }).filter((g) => g.farger.length);
  if (!treff.length) return tom(sok ? "Ingen treff" : "Lageret er tomt");
  return treff.slice(0, vist).map((g) => `<section><h3>${esc(g.garn)} <small>${esc(g.merke)}</small></h3><div class="fliser">${g.farger.map(([v, farge, har]) =>
    `<button data-farge="${v}" class="${har ? "" : "tomt"}">${foto(v, farge)}<b>${antall(har)}</b><small>${esc(farge || g.garn)}</small></button>`).join("")}</div></section>`).join("") +
    (treff.length > vist ? `<button class="knapp lys" data-flergarn>Vis flere garn</button>` : "");
}
export function sokLager(verdi) {
  sok = verdi;
  vist = GARN_SIDE;
  $("lager").innerHTML = lagerliste(svar.lager.data);
  fyllBilder($("lager"));
}

// ---------------------------------------------------------------- vårt salg

function salg({ topp, manglet, variant }) {
  const rad = (r, tall, under) => `<div class="rad">${foto(variant.get(r.product_id), r.vare)}<div><strong>${esc(r.vare)}</strong><small>${under}</small></div><b class="n">${antall(tall)}<small>nøster</small></b></div>`;
  const paaLager = (r) => (r.lager_na === null ? "Ikke på lager" : `${antall(r.lager_na)} på lager`);
  return `${knapperekke("periode", periode, [[7, "7 dager"], [30, "30 dager"], [90, "90 dager"]], "Periode")}
    <h2>Mest solgt hos dere</h2>${topp.length ? `<div class="kort rader">${topp.map((r) => rad(r, r.antall, `${flertall(r.ordrer, "ordre", "ordrer")} · ${antall(Math.round(r.belop))} kr · ${paaLager(r)}`)).join("")}</div>` : tom("Ingen salg i perioden")}
    <h2>Dette hadde dere ikke nok av</h2>${manglet.length ? `<div class="kort rader">${manglet.map((r) => rad(r, r.antall, `${flertall(r.ganger, "ordre", "ordrer")}, sist ${dagMaaned(naarDag(r.sist))} · ${paaLager(r)}`)).join("")}</div>` : tom("Dere hadde nok til alle")}`;
}
const naarDag = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

export function trykk(b, d) {
  if ("vis" in d) { vis = d.vis; garnside(); }
  else if ("filter" in d) { filter = d.filter; garnside(false); }
  else if ("periode" in d) { periode = Number(d.periode); garnside(); }
  else if ("plagg" in d) { ap = { p: svar.oversikt.data.plagg.find((p) => p.id === d.plagg), s: -1 }; ark.scrollTop = 0; plaggark(); }
  else if ("str" in d) { ap.s = Number(d.str); plaggark(); }
  else if ("farge" in d) { ark.scrollTop = 0; fargeark(d.farge); ark.scrollTop = 0; }
  else if ("flergarn" in d) { vist += GARN_SIDE; $("lager").innerHTML = lagerliste(svar.lager.data); fyllBilder($("lager")); }
  else return false;
  return true;
}

/**
 * Oppgjør, én periode om gangen (1.–15. og 16.–siste, etter dagen ordren ble sendt). Alt er regnet i databasen
 * (`settlement_period_detail`, 040/042). Panelet viser tallene og summerer ingenting noen betaler etter. Er perioden
 * avregnet, er tallene de som står på avregningen.
 */
import { arkhode, belop, dagMaaned, esc, flertall, isoDag, knapperekke, laster, provIgjen, S, sb, tegn, tom, visArk } from "./felles.js";

let periode = periodeFor(new Date()), vis = 4, data = null, feil = false, nr = 0;
export const nullstill = () => { data = null; nr++; };

function periodeFor(d) { return isoDag(new Date(d.getFullYear(), d.getMonth(), d.getDate() <= 15 ? 1 : 16)); }
function forrige(p) {
  const [y, m, d] = p.split("-").map(Number);
  return isoDag(d === 1 ? new Date(y, m - 2, 16) : new Date(y, m - 1, 1));
}
function navn(p) {
  const [y, m, d] = p.split("-").map(Number), i = new Date();
  const mnd = new Date(y, m - 1, 1).toLocaleDateString("nb-NO", { month: "long", ...(y === i.getFullYear() ? {} : { year: "numeric" }) });
  return `${d}.–${d === 1 ? 15 : new Date(y, m, 0).getDate()}. ${mnd}`;
}
function perioder() {
  const ut = [periodeFor(new Date())];
  while (ut.length < vis) ut.push(forrige(ut.at(-1)));
  return ut;
}

export async function oppgjor() {
  const min = ++nr;
  tegnSiden();
  const { data: d, error } = await sb.rpc("settlement_period_detail", { p_store: S.rapportId, p_period: periode });
  if (min !== nr) return;
  if (error || !d) console.error("[oppgjør]", error);
  feil = !!error || !d;
  data = d ?? null;
  tegnSiden();
}

const tall = (n) => Number(n ?? 0).toLocaleString("nb-NO");
/** Tekstene for butikken som er selger selv, er på dansk: der er det den danske butikken som leser dem. */
const erSelger = (d) => d.totals?.butikken_er_selger || d.selger?.butikken_er_selger;
const valuta = (d) => d.totals?.valuta ?? d.selger?.valuta ?? "NOK";
const sum = (d) => (v) => (valuta(d) === "NOK" ? `${belop(v)} kr` : `${belop(v)} ${valuta(d)}`);

function tegnSiden() {
  tegn("oppgjor", `<h1>Oppgjør</h1><div class="linje">${knapperekke("oppgjor", periode, perioder().map((p) => [p, navn(p)]), "Periode")}<button class="lenke" data-eldre>Vis eldre</button></div>${
    data ? innhold(data) : feil ? provIgjen("Fikk ikke hentet oppgjøret") : laster}`);
}

function innhold(d) {
  const t = d.totals ?? {}, l = d.lines ?? [], r = d.returns ?? [], dansk = erSelger(d), kr = sum(d), a = d.avregning;
  const T = dansk
    ? { fikk: "I fik", faar: "I får", hittil: "I får indtil videre", betalt: "Udbetalt", innen: "Udbetales senest", steg: ["Solgt", "Afregnet", "Udbetalt"], senest: "senest", tomt: "Ingen ordrer sendt i perioden", ordrer: "Ordrerne", sendt: "Sendt", mangler: "beløb mangler" }
    : { fikk: "Dere fikk", faar: "Dere får", hittil: "Så langt får dere", betalt: "Betalt", innen: "Kommer innen", steg: ["Solgt", "Avregnet", "Utbetalt"], senest: "innen", tomt: "Ingen ordrer sendt i perioden", ordrer: "Ordrene", sendt: "Sendt", mangler: "gebyr mangler" };
  const betalt = d.status === "utbetalt", avregnet = betalt || d.status === "avregnet";
  // Ble avregningen laget etter fristen i avtalen, loves ingen dato som alt har vært.
  const forSent = !betalt && String(a?.dato ?? isoDag(new Date())) > String(d.utbetales_innen);
  const naar = betalt ? `${T.betalt} ${dagMaaned(a.utbetalt_dato)}` : forSent ? (dansk ? "Ikke udbetalt endnu" : "Ikke utbetalt ennå") : `${T.innen} ${dagMaaned(d.utbetales_innen)}`;
  const merknader = [
    Number(t.gebyr_mangler) && (dansk ? `Beløbet i ${esc(valuta(d))} mangler for ${tall(t.gebyr_mangler)} ordre(r), så tallene er foreløbige.` : `Betalingsgebyret er ikke hentet for ${flertall(t.gebyr_mangler, "ordre", "ordrer")} ennå, så tallene er foreløpige.`),
    Number(d.ikke_sendt) && (dansk ? `${tall(d.ikke_sendt)} ordre(r) er ikke sendt endnu og kommer med, når de sendes.` : `${flertall(d.ikke_sendt, "ordre er ikke sendt ennå og kommer med når den", "ordrer er ikke sendt ennå og kommer med når de")} sendes.`),
  ].filter(Boolean).map((m) => `<p class="beskjed gul">${m}</p>`).join("");
  if (!l.length && !r.length) return `${merknader}${tom(T.tomt)}`;
  return `<section class="gull"><span>${betalt ? T.fikk : avregnet ? T.faar : T.hittil}</span><b>${kr(t.til_utbetaling)}</b><span class="merke ${betalt ? "ok" : "gul"}">${naar}</span></section>
    <ol class="vei kort"><li class="paa">${T.steg[0]}<small>${flertall(t.ordrer, dansk ? "ordre" : "ordre", "ordrer")}</small></li><li class="${avregnet ? "paa" : ""}">${T.steg[1]}<small>${avregnet ? `${esc(a.nummer)}, ${dagMaaned(a.dato)}` : `${T.senest} ${dagMaaned(d.avregnes_innen)}`}</small></li><li class="${betalt ? "paa" : ""}">${T.steg[2]}<small>${betalt ? dagMaaned(a.utbetalt_dato) : `${T.senest} ${dagMaaned(d.utbetales_innen)}`}</small></li></ol>
    ${merknader}<section class="kort"><ul class="regn">${regnestykke(d, t, l, kr)}</ul></section>
    ${l.length ? `<h2>${T.ordrer}</h2><div class="kort rader">${l.map((x, i) => `<button class="rad" data-linje="${i}"><div><strong>${esc(x.order_name ?? "Ordre")}</strong><small>${T.sendt} ${dagMaaned(x.sendt)}${x.gebyr_mangler ? `, ${T.mangler}` : ""}</small></div><b>${kr(x.butikk)}</b><span aria-hidden="true">›</span></button>`).join("")}</div>` : ""}
    ${r.length ? `<h2>${dansk ? "Returer" : "Returer og justeringer"}</h2><div class="kort rader">${r.map((x) => `<div class="rad"><div><strong>${esc(x.order_name ?? "")} ${x.art === "retur" ? "" : esc(x.beskrivelse ?? "Justering")}</strong><small>${dagMaaned(x.dato)}${x.refundert == null ? "" : `, ${dansk ? "refunderet" : "refundert"} ${kr(x.refundert)}`}</small></div><b>${kr(x.trekk)}</b></div>`).join("")}</div>` : ""}
    ${dansk ? '<p class="svak">Momsen af salget er jeres og indberettes af jer. Valutagebyret deles efter aftalen med Garnly.</p>' : ""}
    ${S.erAdmin ? '<p class="svak">Avregning og utbetaling gjøres på admin.garnly.no.</p>' : ""}`;
}

/** Postene i regnestykket: [tekst, beløp, −1 når det trekkes fra]. Samme rekkefølge for perioden og for én ordre. */
function poster(d, x, butikk) {
  const pct = d.lines?.[0]?.butikk_pct, garnly = pct == null ? "" : `, ${tall(100 - Number(pct))} %`;
  if (erSelger(d)) return [["Varer inkl. moms", x.varesalg], ["Fragt", x.fraktinntekt], ["Valutagebyr", x.gebyr, -1], [`Garnlys provision${garnly}`, x.garnly_andel ?? x.garnly, -1]];
  return [
    ["Garn dere solgte, uten mva", x.varesalg], ["Frakt kundene betalte", x.fraktinntekt], ["Porto", x.fraktkostnad, -1],
    ["Betalingsgebyr", x.gebyr, -1], [`Garnlys del${garnly}`, x.garnly_andel ?? x.garnly, -1], ...(butikk ? butikk : []),
  ];
}
function regnestykke(d, t, l, kr) {
  const dansk = erSelger(d);
  const p = [
    ...poster(d, t, [[`Mva på deres del${Number(t.mva_pct) ? `, ${tall(t.mva_pct)} %` : ""}`, t.mva]]),
    // Returene er alt negative fra databasen; en justering kan gå begge veier.
    ...(Number(t.returer) ? [[dansk ? "Returer" : "Returer og justeringer", Math.abs(t.returer), Math.sign(t.returer)]] : []),
    [dansk ? "Til jer" : "Til dere", t.til_utbetaling, 0],
  ].filter(([, v]) => Number(v) !== 0);
  const maks = Math.max(1, ...p.map(([, v]) => Math.abs(v)));
  return p.map(([tekst, v, f]) => `<li class="${f === 0 ? "sum" : f < 0 ? "trekk" : ""}"><span>${esc(tekst)}</span><i style="width:${Math.max(1.5, Math.abs(v) / maks * 100)}%"></i><span>${f < 0 ? "− " : ""}${kr(v)}</span></li>`).join("");
}
function linjeark(x) {
  const d = data, kr = sum(d), dansk = erSelger(d);
  const rad = (t, v, k = "") => `<div class="regnlinje ${k}"><span>${esc(t)}</span><span>${v}</span></div>`;
  visArk(`${arkhode(x.order_name ?? "Ordre")}<div class="ark"><div class="kort">${poster(d, x).filter(([, v]) => Number(v) !== 0).map(([t, v, f]) => rad(t, `${f < 0 ? "− " : ""}${kr(v)}`)).join("")}${x.gebyr_mangler ? rad(dansk ? "Beløb mangler" : "Betalingsgebyr", dansk ? "ikke hentet" : "ikke hentet ennå") : ""}${rad(dansk ? "Til jer" : "Til dere, uten mva", kr(x.butikk), "sum")}</div></div>`);
}

export function trykk(b, d) {
  if ("oppgjor" in d) { periode = d.oppgjor; data = null; oppgjor(); }
  else if ("eldre" in d) { vis += 6; tegnSiden(); }
  else if ("linje" in d) linjeark(data.lines[Number(d.linje)]);
  else return false;
  return true;
}

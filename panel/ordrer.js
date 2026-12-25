/** Ordrer: nye, skal pakkes og sendt. Panelet viser og trykker; lagersjekk, frakt og Shopify gjøres på serveren. */
import {
  $, antall, ark, arkhode, belop, esc, foto, funksjon, fyllBilder, grunn, ikon, laster, naar, provIgjen, S, sb, tegn, toast, tom, V, visArk,
} from "./felles.js";

const HISTORIKK_SIDE = 25;
let ko = [], pakkes = [], hentet = false, hentefeil = false;
let steg = "ny", sok = "", grense = HISTORIKK_SIDE, dager = 30, sendte = null, sendteNr = 0;
let auto = false, signatur = null;
const opptatt = new Set();
let kjente = new Set(), forste = true;

export const aapne = () => ko.length + pakkes.length;
export const settAuto = (paa) => { auto = paa; if (S.side === "ordrer") { signatur = null; ordrer(); } };
export function nullstill() {
  ko = []; pakkes = []; hentet = false; hentefeil = false; kjente = new Set(); forste = true; sendte = null; signatur = null; sok = ""; sendteNr++;
}

/** Henter køen og pakkelista. `varsle` får antallet helt nye ordrer. */
export async function hent(varsle, ferdig) {
  const butikk = S.storeId;
  if (!butikk) return;
  const [q, a] = await Promise.all([
    sb.from("v_panel_queue").select("*").eq("store_id", butikk).order("deadline_at", { ascending: true }),
    sb.from("v_panel_assigned").select("*").eq("store_id", butikk).order("assigned_at", { ascending: false }),
  ]);
  if (butikk !== S.storeId) return;
  // Et brudd på nettet skal ikke se ut som «ingen ordrer»: det som sto der, blir stående.
  if (q.error || a.error) {
    console.error("[ordrer]", q.error ?? a.error);
    hentefeil = true;
  } else {
    hentefeil = false;
    hentet = true;
    ko = q.data ?? [];
    pakkes = a.data ?? [];
    const nye = ko.filter((r) => !kjente.has(r.offer_id)).length;
    if (!forste && nye) varsle(nye);
    kjente = new Set(ko.map((r) => r.offer_id));
    forste = false;
  }
  ferdig();
  if (S.side === "ordrer") ordrer();
  if (pk && pk.s < 3 && !opptatt.has(pk.r.group_id)) {
    const r = pakkes.find((x) => x.group_id === pk.r.group_id);
    if (r) { if (JSON.stringify(r) !== JSON.stringify(pk.r)) { pk.r = r; pakking(); } }
    else if (hentet && !hentefeil) { ark.close(); toast("Ordren skal ikke pakkes lenger.", "error"); }
  }
}
const oppdater = () => document.dispatchEvent(new Event("hent"));

// ---------------------------------------------------------------- varelinjene

/**
 * Varelinjene butikken plukker: bilde, farge, garn, strekkode og antall. Leverandøren står med garnet, for samme navn og
 * farge finnes hos flere. Garnpakker har ingen strekkode, så der vises innholdet. Feltene kan mangle på gamle ordrer.
 */
const garnnavn = (i) => [i.brand, i.title].filter(Boolean).join(" ");
const koder = (i) => (i.barcode ? `<code>${esc(i.barcode)}</code>` : i.sku ? `<code>SKU ${esc(i.sku)}</code>` : "");
const innhold = (i) => ((i.kit_contents ?? []).length ? `<ul class="innhold">${i.kit_contents.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>` : "");
const tittel = (i) => esc(i.variant_title || i.title || "Vare");
export function linjer(items) {
  return `<ul class="linjer">${(items ?? []).map((i) =>
    `<li>${foto(i.variant_id, i.variant_title || i.title)}<span><strong>${tittel(i)}</strong><small>${esc(garnnavn(i))}</small>${koder(i)}${innhold(i)}</span><b class="n">${antall(i.qty)}<small>stk</small></b></li>`).join("")}</ul>`;
}
const test = (r) => (r.is_test ? '<span class="merke">Test</span>' : "");
const adresse = (r, medLand = false) =>
  [r.ship_name, r.ship_address1, r.ship_address2, [r.ship_zip, r.ship_city].filter(Boolean).join(" "), medLand && r.ship_country !== "NO" ? r.ship_country : ""].filter(Boolean).map(esc).join("<br>");

// ---------------------------------------------------------------- kortene

function frist(iso) {
  if (!iso) return ["", ""];
  const min = Math.floor((new Date(iso) - Date.now()) / 60000);
  const tid = min >= 60 ? `${Math.floor(min / 60)} t ${min % 60} min` : `${Math.max(1, min)} min`;
  return min < 0 ? ["Fristen er ute", "rod"] : [`Svar innen ${tid}`, min < 30 ? "rod" : min < 60 ? "gul" : ""];
}
/** Bare når fristen er flyttet: dagen, klokkeslettet og hvorfor. Ellers holder «Svar innen …» øverst på kortet. */
function fristlinje(r) {
  if (!r.deadline_note) return "";
  const d = new Date(r.deadline_at), tz = { timeZone: "Europe/Oslo" };
  const dag = d.toLocaleDateString("nb-NO", { ...tz, weekday: "long", day: "numeric", month: "numeric" }).replace(/\.$/, "");
  const kl = d.toLocaleTimeString("nb-NO", { ...tz, hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  return `<small>Svarfrist ${dag} kl. ${kl}. ${esc(r.deadline_note)}</small>`;
}
const kortNy = (r) => `<article class="kort ordre" data-offer="${esc(r.offer_id)}">
  <div class="hode"><b>${esc(r.order_name ?? "Ordre")}</b><span class="merke" data-frist="${esc(r.deadline_at ?? "")}"></span></div>
  ${fristlinje(r)}${linjer(r.line_items)}${r.ship_city ? `<small>Sendes til ${esc(r.ship_zip ?? "")} ${esc(r.ship_city)}</small>` : ""}
  <div class="to"><button class="knapp lys" data-svar="decline">Avslå</button><button class="knapp" data-svar="accept">Godta</button></div></article>`;

/** Kortet i «Skal pakkes». En ordre som er sendt, men ikke slått ut i kassa, blir stående her til den er det. */
function kortPakk(r) {
  const sendt = !!r.fulfilled_at;
  const status = sendt ? '<span class="merke ok">Sendt</span>' : r.label_printed_at ? '<span class="merke ok">Etikett skrevet ut</span>' : `<small>${naar(r.assigned_at)}</small>`;
  return `<article class="kort ordre" data-group="${esc(r.group_id)}">
    <div class="hode"><b>${esc(r.order_name ?? "Ordre")} ${test(r)}</b>${status}</div>
    ${linjer(r.line_items)}
    ${r.partner_order_name
      ? `<p>${adresse(r, true)}</p>${partnerordre(r)}`
      : `<small>Til ${esc(r.ship_name ?? "")}, ${esc(r.ship_zip ?? "")} ${esc(r.ship_city ?? "")}</small>`}
    ${sporing(r)}${fraktStatus(r)}${feilboks(r)}
    ${sendt ? kassaStatus(r) : r.partner_order_name ? "" : `<div class="pakkerad"><button class="knapp" data-pakk>${r.ship_error ? "Prøv igjen" : r.label_printed_at ? "Pakk ferdig" : "Pakk ordren"}</button>${etikettknapp(r)}</div>`}
  </article>`;
}
const etikettknapp = (r) => `<button class="knapp lys firkant" data-etikett title="Skriv ut fraktetikett" aria-label="${r.label_printed_at ? "Skriv ut fraktetiketten på nytt" : "Skriv ut fraktetikett"}">${ikon("skriver")}</button>`;

/** Butikk med egen Shopify (KreStoffer): ordren ligger der, og de sender den derfra med sitt eget fraktoppsett. */
const partnerordre = (r) => (r.partner_order_name ? `<p class="beskjed">Ordren ligger i Shopify-en deres som <b>${esc(r.partner_order_name)}</b>. Send den derfra, så kommer sporingen hit av seg selv.</p>` : "");
const sporing = (r) => {
  if (!r.tracking_number) return "";
  const nr = esc(r.tracking_number);
  return `<small>Sporing ${/^https:\/\//.test(r.tracking_url ?? "") ? `<a href="${esc(r.tracking_url)}" target="_blank" rel="noopener">${nr}</a>` : nr}</small>`;
};
/** Overføringen til transportøren skjer i samme minutt som sendingen. Står den igjen etter et kvarter, skal butikken vite det. */
function fraktStatus(r) {
  if (r.transferred_at || r.manually_shipped_at || !r.fulfilled_at || Date.now() - new Date(r.fulfilled_at) < 15 * 60000) return "";
  return '<p class="beskjed gul">Ikke overført til transportøren ennå. Garnly prøver videre. Sporingen virker ikke før den er det.</p>';
}
function feilboks(r) {
  if (!r.ship_error) return "";
  const hvor = { uttrekk: "kassauttrekket", sending: "fraktsendingen", fulfillment: "Shopify", etikett: "etiketten" };
  return `<p class="feil" role="alert"><b>Stoppet på ${hvor[r.ship_step] ?? "et steg"}</b>${esc(r.ship_error)}</p>`;
}
/** Til uttrekket er bekreftet, holder Garnly igjen varene på lageret. Ellers ville vi solgt garn som alt er sendt. */
function kassaStatus(r) {
  if (r.pos_deducted_at) return `<small>Slått ut i kassa ${naar(r.pos_deducted_at)}</small>`;
  const purr = r.fulfilled_at && Date.now() - new Date(r.fulfilled_at) > 86400_000;
  return `${purr ? '<p class="beskjed gul">Sendt for over et døgn siden. Garnly holder igjen varene på lageret til dette er slått ut i kassa.</p>' : ""}<button class="knapp" data-uttrekk>Slått ut i kassa</button>`;
}

// ---------------------------------------------------------------- siden

export function ordrer() {
  const T = { ny: ["Nye", "innboks", ko.length], pakk: ["Skal pakkes", "pakke", pakkes.length], sendt: ["Sendt", "bil", null] };
  const rader = steg === "ny" ? ko : pakkes;
  let inn;
  if (steg === "sendt") {
    inn = `<input id="sok" class="felt" type="search" placeholder="Søk på ordrenummer eller navn" aria-label="Søk i sendte ordrer" autocapitalize="none" spellcheck="false" value="${esc(sok)}"><div id="treff">${sendteliste()}</div>`;
  } else if (!hentet) inn = hentefeil ? provIgjen("Fikk ikke hentet ordrene") : laster;
  else if (rader.length) inn = `<div class="ordrer">${rader.map(steg === "ny" ? kortNy : kortPakk).join("")}</div>`;
  else {
    inn = `<div class="kort tom"><img class="stemning" src="bilder/bord.jpg" alt=""><h2>${steg === "ny" ? "Ingen nye ordrer" : "Alt er pakket"}</h2>${
      steg === "ny" && pakkes.length ? '<button class="knapp" data-steg="pakk">Gå til pakking</button>'
        : steg === "ny" && auto ? "<p>Nye ordrer godtas av seg selv og går rett til pakking.</p>" : ""}</div>`;
  }
  const html = `<h1>Ordrer</h1>${hentefeil && hentet ? '<p class="beskjed gul">Får ikke kontakt med Garnly. Ordrene under kan være utdaterte.</p>' : ""}
    <div class="steg">${Object.entries(T).map(([k, [t, i, n]]) => `<button data-steg="${k}" class="${k === steg ? "paa" : ""}" aria-pressed="${k === steg}">${ikon(i)}<span>${t}</span>${n === null ? "" : `<b>${n}</b>`}</button>`).join("")}</div>${inn}`;
  // Bare bytt ut nodene når innholdet er endret. Skjer det mellom museknapp ned og opp, forsvinner trykket sporløst, og
  // et søkefelt mister markøren.
  if (html !== signatur || !V.querySelector(".steg")) {
    signatur = html;
    tegn("ordrer", html);
  }
  tikk();
  for (const id of opptatt) V.querySelectorAll(`[data-offer="${id}"] button,[data-group="${id}"] button`).forEach((b) => (b.disabled = true));
}
export function apneOrdrer() {
  signatur = null;
  ordrer();
  if (steg === "sendt") hentSendte();
}
/** Fristene teller ned uten at kortene tegnes på nytt. */
export function tikk() {
  for (const m of V.querySelectorAll("[data-frist]")) {
    const [t, k] = frist(m.dataset.frist);
    if (m.textContent !== t) m.textContent = t;
    m.className = `merke ${k}`;
  }
}

async function svar(kort, action) {
  const id = kort.dataset.offer;
  if (opptatt.has(id)) return;
  opptatt.add(id);
  kort.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const res = await funksjon("offer-respond", { offer_id: id, action }, 20000);
    if (!res) return;
    const b = await res.json().catch(() => ({}));
    toast(b.message || (res.ok ? "Sendt." : "Noe gikk galt."), b.ok ? "" : "error");
  } catch (err) {
    console.error("[offer-respond]", err);
    toast(`Fikk ikke kontakt med Garnly: ${grunn(err)}`, "error");
  } finally {
    opptatt.delete(id);
    signatur = null;
    oppdater();
  }
}

async function uttrekk(id) {
  if (opptatt.has(id)) return false;
  opptatt.add(id);
  try {
    const { error } = await sb.rpc("mark_pos_deducted", { p_group_id: id });
    if (error) throw new Error(error.message);
    toast("Registrert. Lageret oppdateres ved neste synk.");
    return true;
  } catch (err) {
    console.error("[mark_pos_deducted]", err);
    toast(`Fikk ikke registrert uttrekket: ${grunn(err)}`, "error");
    return false;
  } finally {
    opptatt.delete(id);
    signatur = null;
    oppdater();
  }
}

/**
 * Fraktetiketten. Finnes ingen sending, lager serveren den og melder den inn til PostNord før etiketten kommer. Har Garnly
 * satt opp en skriver for butikken, går den dit og svaret er JSON. Ellers kommer PDF-en, som åpnes i en ny fane.
 */
async function etikett(id, knapp) {
  if (knapp.disabled) return false;
  knapp.disabled = true;
  knapp.setAttribute("aria-busy", "true");
  let url = null;
  try {
    const res = await funksjon("shipping-label", { group_id: id });
    if (!res) return false;
    if (!res.ok) {
      toast((await res.json().catch(() => ({}))).message || "Fikk ikke hentet etiketten.", "error");
      return false;
    }
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      if ((await res.json().catch(() => ({}))).etikett === "skriver") toast("Etiketten skrives ut.");
      return true;
    }
    url = URL.createObjectURL(await res.blob());
    // Blokkerer nettleseren den nye fanen, lastes fila ned i stedet for å forsvinne sporløst.
    if (!window.open(url, "_blank")) Object.assign(document.createElement("a"), { href: url, download: `fraktetikett-${id.slice(0, 8)}.pdf` }).click();
    return true;
  } catch (err) {
    console.error("[shipping-label]", err);
    toast(`Fikk ikke hentet etiketten: ${grunn(err)}`, "error");
    return false;
  } finally {
    knapp.disabled = false;
    knapp.removeAttribute("aria-busy");
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
    oppdater();
  }
}

// ---------------------------------------------------------------- pakking, steg for steg

/** Ordren som pakkes: r = raden, s = steget, funnet = linjene som er krysset av. */
let pk = null;
const funnetFor = new Map(); // huskes om arket lukkes midt i

function pakking() {
  const { r, s } = pk, funnet = funnetFor.get(r.group_id) ?? new Set(), varer = r.line_items ?? [];
  const alt = varer.every((_, i) => funnet.has(i)), p = r.service_partner;
  const hode = arkhode(r.order_name ?? "Ordre", `${test(r)}<div class="spor" role="img" aria-label="Steg ${Math.min(s + 1, 3)} av 3">${[0, 1, 2].map((i) => `<i class="${i <= s ? "paa" : ""}"></i>`).join("")}</div>`);
  const tilbake = '<button class="knapp lys" data-tilbake>Tilbake</button>';
  const S4 = [
    () => `<h1>Finn garnet</h1><div class="plukk">${varer.map((v, i) => `<button data-funnet="${i}" aria-pressed="${funnet.has(i)}">${foto(v.variant_id, v.variant_title || v.title, "stor")}<div><strong>${tittel(v)}</strong><span>${esc(garnnavn(v))}</span>${koder(v)}${innhold(v)}</div><b class="n">${antall(v.qty)}</b><span class="hake">${ikon("hake")}</span></button>`).join("")}</div>
      <button class="knapp stor" data-neste ${alt ? "" : "disabled"}>${alt ? "Videre" : "Trykk på garnet når du har funnet det"}</button>`,
    () => `<h1>Sett på etiketten</h1><div class="etikett"><small>Til</small><strong>${esc(r.ship_name ?? "")}</strong><span>${adresse({ ...r, ship_name: "" }, true)}</span>${p?.name ? `<small>Hentes på ${esc(p.name)}${p.city ? `, ${esc(p.city)}` : ""}</small>` : ""}${sporing(r)}</div>${feilboks(r)}
      ${r.label_printed_at ? '<button class="knapp stor" data-neste>Videre</button><button class="knapp lys" data-etikett>Skriv ut på nytt</button>' : '<button class="knapp stor" data-etikett>Skriv ut etikett</button><button class="knapp lys" data-neste>Vent med etiketten</button>'}${tilbake}`,
    () => `<h1>Slå det ut i kassa</h1><div class="kort rader">${varer.map((v) => `<div class="rad">${foto(v.variant_id, v.variant_title || v.title)}<div><strong>${tittel(v)}</strong><small>${esc(garnnavn(v))}</small>${koder(v)}</div><b class="n">${antall(v.qty)}</b></div>`).join("")}</div>${feilboks(r)}
      <button class="knapp stor" data-send>Slått ut og klar til sending</button>${tilbake}`,
    () => `<div class="tom"><span class="ferdig">${ikon("hake")}</span><h1>Klar til sending</h1>${pk.etikett === "skriver" ? "<p>Etiketten skrives ut nå.</p>" : pk.etikett === "pdf" ? '<p>Pakken mangler etikett.</p><button class="knapp" data-etikett>Skriv ut etikett</button>' : ""}
      <button class="knapp ${pk.etikett === "pdf" ? "lys" : ""}" data-nestepakk>${pk.flere ? "Pakk neste ordre" : "Tilbake til ordrene"}</button></div>`,
  ];
  visArk(`${hode}<div class="ark">${S4[s]()}</div>`);
  if (opptatt.has(r.group_id)) ark.querySelectorAll(".ark button").forEach((b) => (b.disabled = true));
}
const kanPakkes = () => pakkes.filter((r) => !r.fulfilled_at && !r.partner_order_name);
function start(r) {
  if (!funnetFor.has(r.group_id)) funnetFor.set(r.group_id, new Set());
  // Har de alt funnet alt og skrevet ut etiketten, er det bare kassa som gjenstår.
  const funnet = (r.line_items ?? []).every((_, i) => funnetFor.get(r.group_id).has(i));
  pk = { r, s: r.label_printed_at && funnet ? 2 : 0 };
  pakking();
}

/**
 * «Slått ut og klar til sending»: kassauttrekk, frakt, overføring til PostNord og Shopify, alt i `ship-order`.
 * Svaret er 200 også når et steg feilet, så `ok` leses, ikke HTTP-statusen.
 */
async function send(knapp) {
  const { r } = pk, id = r.group_id;
  if (opptatt.has(id)) return;
  opptatt.add(id);
  ark.querySelectorAll(".ark button").forEach((b) => (b.disabled = true));
  knapp.textContent = "Sender …";
  try {
    const res = await funksjon("ship-order", { group_id: id }, 60000);
    if (!res) return;
    const b = await res.json().catch(() => ({}));
    if (!b.ok) { toast(b.melding || "Noe stoppet. Prøv igjen.", "error"); return; }
    funnetFor.delete(id);
    $("toast").hidden = true; // en feil fra forrige forsøk skal ikke stå over «Klar til sending»
    if (pk?.r.group_id === id) Object.assign(pk, { s: 3, etikett: b.etikett, flere: kanPakkes().some((x) => x.group_id !== id) });
    if (!ark.open) toast("Sendt. Du finner den under Sendt.");
  } catch (err) {
    console.error("[ship-order]", err);
    toast(`Fikk ikke sendt ordren: ${grunn(err)}${err?.name === "TimeoutError" ? " Sjekk ordren før du prøver igjen." : ""}`, "error");
  } finally {
    opptatt.delete(id);
    if (ark.open && pk?.r.group_id === id) pakking();
    signatur = null;
    oppdater();
  }
}

// ---------------------------------------------------------------- sendt

const STATUS = { sendt: ["Sendt", "ok"], slatt_ut: ["Sendt", "ok"], kansellert: ["Kansellert", "rod"], avslatt: ["Avslått", ""], til_pakking: ["Skal pakkes", "gul"] };
const merke = (r) => `<span class="merke ${STATUS[r.status]?.[1] ?? ""}">${esc(STATUS[r.status]?.[0] ?? r.status)}</span>`;

async function hentSendte() {
  const nr = ++sendteNr, q0 = sok.trim();
  let q = sb.from("v_panel_history").select("*").eq("store_id", S.storeId);
  // Søk går forbi datovinduet: leter butikken etter et ordrenummer, skal de finne det uansett hvor gammelt det er.
  if (q0) {
    const m = q0.replace(/[%,()]/g, " ");
    q = q.or(`order_name.ilike.%${m}%,ship_name.ilike.%${m}%`);
  } else q = q.neq("status", "til_pakking").gte("order_created_at", new Date(Date.now() - dager * 86400_000).toISOString());
  const { data, error } = await q.order("order_created_at", { ascending: false }).limit(grense + 1);
  if (nr !== sendteNr) return; // et nyere søk er på vei
  if (error) console.error("[historikk]", error);
  sendte = error ? { feil: true, rader: [] } : { rader: data.slice(0, grense), flere: data.length > grense };
  const t = $("treff");
  if (S.side !== "ordrer" || !t) return;
  t.innerHTML = sendteliste();
  fyllBilder(t);
  signatur = null;
}
function sendteliste() {
  if (!sendte) return laster;
  if (sendte.feil) return provIgjen("Fikk ikke hentet ordrene");
  const flere = sendte.flere || !sok.trim() ? '<button class="knapp lys" data-flere>Vis eldre</button>' : "";
  if (!sendte.rader.length) return tom(sok.trim() ? "Ingen treff" : `Ingen ordrer siste ${dager} dager`, flere);
  return `<div class="kort rader">${sendte.rader.map((r) => {
    const i = r.line_items?.[0];
    return `<button class="rad" data-ordre="${esc(r.group_id)}">${foto(i?.variant_id, i?.variant_title || i?.title)}<div><strong>${esc(r.order_name ?? "Ordre")} ${test(r)}</strong><small>${[r.ship_name, naar(r.fulfilled_at ?? r.order_created_at)].filter(Boolean).map(esc).join(" · ")}</small></div>${r.refundert ? '<span class="merke gul">Refundert</span>' : ""}${merke(r)}</button>`;
  }).join("")}</div>${flere}`;
}
function detalj(r) {
  pk = null;
  const egen = r.kind === "tildelt" && r.status !== "kansellert" && !r.partner_order_name, p = r.service_partner;
  const tider = [
    r.assigned_at && ["Godtatt", naar(r.assigned_at)],
    r.fulfilled_at && ["Sendt", naar(r.fulfilled_at)],
    r.transferred_at && ["Overført", naar(r.transferred_at) + (r.carrier ? `, ${r.carrier}` : "")],
    r.manually_shipped_at && ["Sendt manuelt", naar(r.manually_shipped_at) + (r.carrier ? `, ${r.carrier}` : "")],
    r.pos_deducted_at && ["Slått ut i kassa", naar(r.pos_deducted_at) + (r.pos_deducted_by ? `, ${r.pos_deducted_by}` : "")],
    // Varene kunden har fått pengene tilbake for. Trekkes i oppgjøret; frakten er ikke med.
    r.refundert && ["Refundert", `${belop(r.refundert)} kr${r.refundert_at ? `, ${naar(r.refundert_at)}` : ""}`],
  ].filter(Boolean);
  visArk(`${arkhode(r.order_name ?? "Ordre", test(r) + merke(r))}<div class="ark" data-group="${esc(r.group_id)}">${linjer(r.line_items)}
    ${r.ship_address1 ? `<div class="kort">${adresse(r, true)}${p?.name ? `<br><small>Hentes på ${esc(p.name)}${p.city ? `, ${esc(p.city)}` : ""}</small>` : ""}${sporing(r) ? `<br>${sporing(r)}` : ""}</div>` : "<p>Ordren gikk videre, så kunden vises ikke.</p>"}
    ${partnerordre(r)}
    ${tider.length ? `<dl class="tider">${tider.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
    ${r.kind === "tildelt" && r.fulfilled_at && !r.pos_deducted_at ? '<button class="knapp" data-uttrekk>Slått ut i kassa</button>' : ""}
    ${egen ? '<button class="knapp lys" data-etikett>Skriv ut etiketten</button>' : ""}</div>`);
}

// ---------------------------------------------------------------- trykk

let sokTimer = null;
export function sokEndret(verdi) {
  sok = verdi;
  grense = HISTORIKK_SIDE;
  clearTimeout(sokTimer);
  sokTimer = setTimeout(hentSendte, 300);
}
/** Gir true når trykket hørte til ordrene. */
export async function trykk(b, d) {
  const id = b.closest("[data-group]")?.dataset.group;
  if ("steg" in d) {
    steg = d.steg;
    apneOrdrer();
  } else if ("svar" in d) await svar(b.closest("[data-offer]"), d.svar);
  else if ("pakk" in d) start(pakkes.find((r) => r.group_id === id));
  else if ("ordre" in d) detalj(sendte.rader.find((r) => r.group_id === d.ordre));
  else if ("flere" in d) {
    // Utvider både antallet og datovinduet: «Vis eldre» skal også nå lenger bak enn 30 dager.
    grense += HISTORIKK_SIDE;
    dager += 60;
    b.disabled = true;
    await hentSendte();
  } else if ("uttrekk" in d) {
    b.disabled = true;
    const ok = await uttrekk(id);
    b.disabled = false;
    if (ok && ark.open) { ark.close(); hentSendte(); }
  } else if ("etikett" in d) {
    if (id) await etikett(id, b);
    else {
      const p = pk;
      const ok = await etikett(p.r.group_id, b);
      if (ok && pk === p && ark.open) {
        if (p.s === 3) p.etikett = "allerede";
        else p.r = { ...p.r, label_printed_at: p.r.label_printed_at ?? new Date().toISOString() };
        pakking();
      }
    }
  } else if ("funnet" in d) {
    const f = funnetFor.get(pk.r.group_id), i = Number(d.funnet);
    f.has(i) ? f.delete(i) : f.add(i);
    pakking();
    ark.querySelector(`[data-funnet="${i}"]`).focus({ preventScroll: true });
  } else if ("neste" in d || "tilbake" in d) {
    pk.s += "neste" in d ? 1 : -1;
    ark.scrollTop = 0;
    pakking();
  } else if ("send" in d) await send(b);
  else if ("nestepakk" in d) {
    const neste = pk.flere && kanPakkes().find((r) => r.group_id !== pk.r.group_id);
    if (neste) start(neste);
    else ark.close();
  } else return false;
  return true;
}
ark.addEventListener("close", () => { pk = null; });
export const provIgjenOrdrer = () => { if (steg === "sendt") { sendte = null; signatur = null; ordrer(); hentSendte(); } else oppdater(); };

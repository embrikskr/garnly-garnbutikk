/**
 * Garnly: bare for brukere i `garnly_admins`. Alt kommer fra v_admin_*-viewene, som gir en butikkbruker null rader.
 * Handlingene går til `admin-actions`, som sjekker rollen på nytt. Det samme finnes på admin.garnly.no.
 */
import { $, antall, arkhode, CFG, esc, funksjon, grunn, laster, naar, provIgjen, S, sb, tegn, toast, tom, V, visArk } from "./felles.js";
import { linjer } from "./ordrer.js";

const STATUS = { routing: "Ute på tilbud", assigned: "Til pakking", fulfilled: "Sendt", escalated: "Trenger handling", cancelled: "Kansellert" };
const SVAR = { declined: "avslo", declined_stock: "ikke nok på lager", expired: "svarte ikke innen fristen", cancelled: "tilbudet ble trukket" };
let data = null, feil = false, butikk = "", status = "", medTest = false;

export async function garnly() {
  if (!data) tegn("garnly", `<h1>Garnly</h1>${laster}`);
  const [tall, handling, ordrer, synk] = await Promise.all([
    sb.from("v_admin_stats").select("*").maybeSingle(),
    sb.from("v_admin_action_needed").select("*").order("ventet_siden", { ascending: true }),
    sb.from("v_admin_orders").select("*").order("order_created_at", { ascending: false }).limit(200),
    sb.from("v_admin_sync").select("*").order("butikk"),
  ]);
  const e = [tall, handling, ordrer, synk].find((x) => x.error)?.error;
  if (e) console.error("[garnly]", e);
  feil = !!e;
  if (!e) data = { tall: tall.data ?? {}, handling: handling.data ?? [], ordrer: ordrer.data ?? [], synk: synk.data ?? [] };
  // Tegnes ikke om mens noen holder i et filter: da lukker valglista seg.
  if (document.activeElement?.matches("#filter-butikk, #filter-status")) return;
  tegnSiden();
}
function tegnSiden() {
  if (!data) return tegn("garnly", `<h1>Garnly</h1>${feil ? provIgjen("Fikk ikke hentet oversikten") : laster}`);
  const t = data.tall;
  const tall = [["Trenger handling", t.trenger_handling, true], ["Ute på tilbud", t.ute_pa_tilbud], ["Til pakking", t.til_pakking], ["Venter kassauttrekk", t.venter_kassauttrekk], ["Tildelt i dag", t.tildelt_i_dag], ["Butikker med synkfeil", t.butikker_med_synkfeil, true]];
  const valg = (v, par) => par.map(([k, n]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(n)}</option>`).join("");
  tegn("garnly", `<div class="linje"><h1>Garnly</h1><a class="lenke" href="https://admin.garnly.no/admin/garnbutikk" target="_blank" rel="noopener">Åpne admin.garnly.no</a></div>
    <div class="tall">${tall.map(([n, v, a]) => `<div class="kort ${a && v > 0 ? "alarm" : ""}"><b>${antall(v)}</b><span>${n}</span></div>`).join("")}</div>
    <h2>Trenger handling</h2>${data.handling.length ? `<div class="ordrer">${data.handling.map(handling).join("")}</div>` : tom("Ingenting venter på Garnly")}
    <h2>Lagersynk</h2><div class="kort rader">${data.synk.map(synk).join("")}</div>
    <h2>Alle ordrer</h2><div class="valg"><select id="filter-butikk" class="felt" aria-label="Butikk">${valg(butikk, [["", "Alle butikker"], ...S.alle.map((b) => [b.id, b.name])])}</select><select id="filter-status" class="felt" aria-label="Status">${valg(status, [["", "Alle statuser"], ...Object.entries(STATUS)])}</select><button data-test class="${medTest ? "paa" : ""}" aria-pressed="${medTest}">Vis testordrer</button></div>${ordrer()}`);
}
function handling(r) {
  const slettes = r.arsak === "sending_ma_slettes", feilet = r.arsak === "sending_feilet" || slettes, b = esc(r.store_name ?? "");
  const hva = r.arsak === "eskalert" ? "Ingen butikk kunne ta den" : slettes ? `Kansellert. Sendingen hos ${b} må slettes i Cargonizer` : feilet ? `Sendingen stoppet hos ${b}` : `Fristen gikk ut hos ${b}`;
  const id = String(r.shopify_order_id ?? "").split("/").pop();
  // En feilet sending er alt butikkens: den skal sendes manuelt og fulfilles i Shopify, ikke gis bort eller rutes på nytt.
  return `<article class="kort ordre" data-gruppe="${esc(r.group_id)}"><div class="hode"><b>${esc(r.order_name ?? "Ordre")}${r.is_test ? ' <span class="merke">Test</span>' : ""}</b><small>${ventet(r.ventet_siden)}</small></div>
    <p class="beskjed gul">${hva}</p>${linjer(r.line_items)}<small>${esc(r.kunde ?? "")}${r.kunde_postnr ? `, ${esc(r.kunde_postnr)} ${esc(r.kunde_sted ?? "")}` : ""}</small>
    ${feilet && r.feilmelding ? `<p class="feil" role="alert">${esc(r.feilmelding)}</p>` : ""}
    ${(r.svar ?? []).map((s) => `<small>${esc(s.butikk)}: ${esc(SVAR[s.status] ?? s.status)}${s.begrunnelse ? `, ${esc(s.begrunnelse)}` : ""}</small>`).join("")}
    ${feilet ? "" : '<div class="to"><button class="knapp lys" data-ruting>Prøv ruting på nytt</button><button class="knapp" data-gi>Gi til butikk</button></div>'}
    ${id ? `<a class="lenke" href="https://admin.shopify.com/store/${esc(CFG.SHOPIFY_STORE)}/orders/${esc(id)}" target="_blank" rel="noopener">Åpne i Shopify</a>` : ""}</article>`;
}
function ventet(fra) {
  if (!fra) return "";
  const min = Math.round((Date.now() - new Date(fra)) / 60000), t = Math.floor(min / 60);
  return `Ventet ${min < 60 ? `${min} min` : t < 48 ? `${t} t` : `${Math.floor(t / 24)} døgn`}`;
}
function synk(r) {
  const f = r.consecutive_sync_failures > 0 || r.last_sync_status !== "ok", gammel = r.last_sync_at && Date.now() - new Date(r.last_sync_at) > 90 * 60000;
  const [t, k] = f ? [`Feilet ${antall(r.consecutive_sync_failures)} på rad`, "rod"] : gammel ? ["Over en time siden", "gul"] : ["Oppdatert", "ok"];
  return `<div class="rad"><div><strong>${esc(r.butikk)}</strong><small>${antall(r.last_sync_rows)} varer, ${r.last_sync_at ? naar(r.last_sync_at) : "aldri"}${r.feil_siste_uke > 0 ? ` · ${antall(r.feil_siste_uke)} feil siste uke` : ""}</small>${r.siste_feil?.feil ? `<small>Siste feil ${naar(r.siste_feil.nar)}: ${esc(String(r.siste_feil.feil).slice(0, 180))}</small>` : ""}</div><span class="merke ${k}">${t}</span></div>`;
}
function ordrer() {
  const r = data.ordrer.filter((x) => (medTest || !x.is_test) && (!butikk || x.store_id === butikk) && (!status || x.group_status === status));
  return r.length ? `<div class="kort rader">${r.map((x) => `<div class="rad"><div><strong>${esc(x.order_name ?? "")}${x.is_test ? ' <span class="merke">Test</span>' : ""}</strong><small>${[x.kunde, x.store_name ?? x.tilbudt_butikk, x.deadline_at && `frist ${naar(x.deadline_at)}`].filter(Boolean).map(esc).join(" · ")}</small>${x.tracking_number ? `<small>Sporing ${/^https:\/\//.test(x.tracking_url ?? "") ? `<a href="${esc(x.tracking_url)}" target="_blank" rel="noopener">${esc(x.tracking_number)}</a>` : esc(x.tracking_number)}</small>` : ""}</div><span class="merke ${x.ship_error || x.group_status === "escalated" ? "rod" : x.group_status === "fulfilled" ? "ok" : ""}">${x.ship_error ? "Stoppet ved sending" : esc(STATUS[x.group_status] ?? x.group_status)}</span></div>`).join("")}</div>` : tom("Ingen ordrer i utvalget");
}
async function utfor(body, b) {
  b.disabled = true;
  try {
    const s = await (await funksjon("admin-actions", body, 45000))?.json();
    toast(s?.melding || (s?.ok ? "Gjort." : "Noe gikk galt."), s?.ok ? "" : "error");
    await garnly();
    return s?.ok === true;
  } catch (err) {
    console.error("[admin-actions]", err);
    toast(`Handlingen feilet: ${grunn(err)}`, "error");
    return false;
  } finally { b.disabled = false; }
}
V.addEventListener("change", (e) => {
  if (e.target.id === "filter-butikk") butikk = e.target.value;
  else if (e.target.id === "filter-status") status = e.target.value;
  else return;
  e.target.blur();
  tegnSiden();
});

export async function trykk(b, d) {
  const id = b.closest("[data-gruppe]")?.dataset.gruppe;
  if ("test" in d) { medTest = !medTest; tegnSiden(); }
  else if ("ruting" in d) await utfor({ action: "prov_ruting", group_id: id }, b);
  else if ("gi" in d) {
    const r = data.handling.find((x) => x.group_id === id);
    visArk(`${arkhode(`Gi ${r.order_name ?? "ordren"} til en butikk`)}<div class="ark" data-gruppe="${esc(id)}"><select id="gi-butikk" class="felt" aria-label="Butikk">${S.alle.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select><p>Tilbudet sendes selv om lageret viser 0. Avslår de, går ordren videre som vanlig.</p><button class="knapp stor" data-gisend>Send tilbud</button></div>`);
  } else if ("gisend" in d) {
    if (await utfor({ action: "gi_til_butikk", group_id: id, store_id: $("gi-butikk").value }, b)) $("ark").close();
  } else return false;
  return true;
}

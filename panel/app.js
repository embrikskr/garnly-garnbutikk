/**
 * Garnly butikkpanel: innlogging, meny og sanntid. Hver side har sin egen fil.
 *
 * Leser Supabase direkte (RLS gjør at butikken bare ser sine egne rader). Alt som endrer noe, går til Edge Functions eller
 * RPC-er på serveren. Sanntid er postgres_changes på offers, med henting hvert 30. sekund som reserve i tilfelle nettbrettet
 * har sovet eller tilkoblingen har falt ut.
 */
import { $, ark, arkhode, CFG, esc, flertall, funksjon, grunn, ikon, S, sb, toast, V, visArk } from "./felles.js";
import * as ordrer from "./ordrer.js";
import * as garn from "./garn.js";
import * as oppskrifter from "./oppskrifter.js";
import * as oppgjor from "./oppgjor.js";
import * as garnly from "./garnly.js";

/** navn, ikon, tegn, og hvilken butikk siden gjelder («butikk» = butikkens egen, «rapport» = Garnly kan velge). */
const SIDER = {
  ordrer: ["Ordrer", "pakke", ordrer.apneOrdrer, "butikk"],
  garn: ["Garn og plagg", "henger", garn.garnside, "rapport"],
  oppskrifter: ["Oppskrifter", "ark", oppskrifter.oppskrifter, "butikk"],
  oppgjor: ["Oppgjør", "konto", oppgjor.oppgjor, "rapport"],
  garnly: ["Garnly", "oversikt", garnly.garnly, null],
};
let startet = false, visningFor = null, kanal = null, tidtakere = [], lyd = localStorage.getItem("garnly.sound") !== "off";

// ---------------------------------------------------------------- oppstart

// Hendelsene kommer flere ganger (INITIAL_SESSION, SIGNED_IN, TOKEN_REFRESHED), så start() tåler å bli kalt om igjen.
// setTimeout: et kall mot Supabase inne i denne lytteren kan låse klienten.
sb.auth.onAuthStateChange((_hendelse, session) => setTimeout(() => (session ? start(session) : visInnlogging()), 0));
document.addEventListener("utlogget", visInnlogging);
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !startet) return;
  hentOrdrer();
  holdVaaken();
});

function visInnlogging() {
  startet = false;
  if (kanal) { sb.removeChannel(kanal); kanal = null; }
  tidtakere.forEach(clearInterval);
  tidtakere = [];
  if (ark.open) ark.close();
  $("app").hidden = true;
  $("login").hidden = false;
}
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target), knapp = e.target.querySelector("button"), feil = $("login-error");
  knapp.disabled = true;
  feil.hidden = true;
  klarForLyd();
  const { error } = await sb.auth.signInWithPassword({ email: String(fd.get("email")).trim(), password: String(fd.get("password")) });
  knapp.disabled = false;
  if (error) {
    feil.textContent = error.status === 400 ? "Feil e-post eller passord." : "Fikk ikke kontakt. Prøv igjen.";
    feil.hidden = false;
  }
});

async function start(session) {
  if (startet) return;
  startet = true;
  // Et nettbrett deles gjerne. Logger en ANNEN bruker inn etter at økta er utløpt, lastes siden på nytt før noe tegnes.
  if (visningFor && session.user.id !== visningFor) { location.reload(); return; }
  visningFor = session.user.id;
  const [alle, medlem, admin] = await Promise.all([
    sb.from("stores").select("id, name, pattern_publishers, pos_system").order("name"),
    sb.from("store_users").select("store_id"),
    sb.from("garnly_admins").select("user_id").maybeSingle(),
  ]);
  if (!startet) return;
  $("login").hidden = true;
  $("app").hidden = false;
  if (alle.error || medlem.error) {
    // Ingen kontakt er ikke det samme som ingen butikk. Prøves igjen av seg selv.
    console.error("[start]", alle.error ?? medlem.error);
    V.innerHTML = '<div class="kort tom"><h2>Får ikke kontakt med Garnly</h2><p>Prøver igjen om litt.</p></div>';
    setTimeout(() => { if (startet) { startet = false; start(session); } }, 10000);
    return;
  }
  // Garnly ser alle butikker, men er ikke selv en butikk: sidene styres av medlemskapet, ikke av butikklista.
  S.erAdmin = !!admin.data;
  S.alle = alle.data ?? [];
  const mine = new Set((medlem.data ?? []).map((r) => r.store_id)), husket = localStorage.getItem("garnly.store");
  S.stores = S.alle.filter((s) => mine.has(s.id));
  if (!S.stores.length && !S.erAdmin) {
    $("meny").innerHTML = "<b>Garnly</b>";
    V.innerHTML = '<div class="kort tom"><h2>Brukeren er ikke koblet til en butikk</h2><p>Ta kontakt med Garnly.</p></div>';
    return;
  }
  S.storeId = (S.stores.find((s) => s.id === husket) ?? S.stores[0])?.id ?? null;
  S.rapportId = S.storeId ?? S.alle[0]?.id ?? null;

  const onsket = location.hash.slice(1);
  gaa(synlige().includes(onsket) ? onsket : S.storeId ? "ordrer" : "garnly");
  if (S.storeId) {
    abonner();
    hentOrdrer();
    funksjon("store-settings", { action: "les", store_id: S.storeId }).then((r) => r?.json()).then((s) => s?.ok && ordrer.settAuto(s.auto_accept === true)).catch(() => {});
    tidtakere.push(setInterval(hentOrdrer, CFG.POLL_MS ?? 30000), setInterval(ordrer.tikk, 10000));
  }
  tidtakere.push(setInterval(() => { if (S.side === "garnly" && !document.hidden) garnly.garnly(); }, 60000));
  holdVaaken();
}

// ---------------------------------------------------------------- meny og butikkvalg

const synlige = () => Object.keys(SIDER).filter((k) =>
  k === "garnly" ? S.erAdmin
    : k === "ordrer" ? !!S.storeId
    : k === "oppskrifter" ? !!S.stores.find((s) => s.id === S.storeId)?.pattern_publishers?.length
    : true);
function meny() {
  const n = ordrer.aapne();
  $("meny").innerHTML = `<b>Garnly</b>${synlige().map((k) => `<button data-side="${k}" class="${k === S.side ? "paa" : ""}" ${k === S.side ? 'aria-current="page"' : ""}>${ikon(SIDER[k][1])}<span>${SIDER[k][0]}</span>${k === "ordrer" && n ? `<i class="teller">${n}</i>` : ""}</button>`).join("")}`;
  document.title = `${n ? `(${n}) ` : ""}Garnly butikkpanel`;
  // Butikken ser navnet sitt. Den som har flere, og Garnly på garnet og oppgjøret, velger.
  const hvem = SIDER[S.side]?.[3], liste = hvem === "rapport" && S.erAdmin ? S.alle : hvem ? S.stores : [];
  const valgt = hvem === "rapport" ? S.rapportId : S.storeId, velg = liste.length > 1;
  $("butikknavn").textContent = velg || !hvem ? "" : S.alle.find((s) => s.id === valgt)?.name ?? "";
  $("butikkvalg").hidden = !velg;
  if (velg) {
    const html = liste.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    if ($("butikkvalg").innerHTML !== html) $("butikkvalg").innerHTML = html;
    $("butikkvalg").value = valgt;
  }
}
$("butikkvalg").addEventListener("change", (e) => {
  const id = e.target.value;
  S.rapportId = id;
  // Velger Garnly en butikk hen ikke hører til, gjelder det bare garnet og oppgjøret, ikke ordrene.
  if (S.stores.some((s) => s.id === id) && id !== S.storeId) {
    S.storeId = id;
    localStorage.setItem("garnly.store", id);
    ordrer.nullstill();
    oppskrifter.nullstill();
    abonner();
    hentOrdrer();
  }
  garn.nullstill();
  oppgjor.nullstill();
  gaa(synlige().includes(S.side) ? S.side : "ordrer");
});
function gaa(side) {
  S.side = side;
  if (location.hash !== `#${side}`) history.pushState(null, "", `#${side}`);
  meny();
  SIDER[side][2]();
  scrollTo(0, 0);
}
addEventListener("popstate", () => { const s = location.hash.slice(1); if (startet && synlige().includes(s)) { if (ark.open) ark.close(); gaa(s); } });

// ---------------------------------------------------------------- ordrene og sanntid

function hentOrdrer() { if (S.storeId) ordrer.hent(varsle, meny); }
document.addEventListener("hent", hentOrdrer);

let live = true;
function abonner() {
  if (kanal) sb.removeChannel(kanal);
  kanal = sb.channel(`offers:${S.storeId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "offers", filter: `store_id=eq.${S.storeId}` }, hentOrdrer)
    .subscribe((status) => {
      live = status === "SUBSCRIBED";
      // Et kort brudd er ikke verdt en beskjed; kanalen kobler seg opp igjen selv.
      setTimeout(() => ($("tilkobling").hidden = live), live ? 0 : 15000);
      if (live) hentOrdrer();
    });
}

function varsle(n) {
  const tekst = `${flertall(n, "ny ordre", "nye ordrer")}`;
  pip();
  toast(`${tekst} kom inn.`);
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification("Garnly", { body: `${tekst} venter på svar` }); } catch { /* Android tillater det bare fra en service worker */ }
  }
}
let lydkilde = null;
function klarForLyd() {
  try {
    lydkilde ??= new (window.AudioContext || window.webkitAudioContext)();
    lydkilde.resume();
  } catch { /* lyd er en bonus, ikke et krav */ }
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
}
// Et nettbrett som har stått innlogget, har aldri fått et trykk på innloggingen. Lyden må vekkes av det første trykket.
document.addEventListener("pointerdown", klarForLyd, { once: true });
function pip() {
  if (!lyd) return;
  try {
    lydkilde ??= new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((hz, i) => {
      const o = lydkilde.createOscillator(), g = lydkilde.createGain(), t = lydkilde.currentTime + i * 0.18;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(lydkilde.destination);
      o.start(t);
      o.stop(t + 0.18);
    });
  } catch { /* ignorer */ }
}
async function holdVaaken() {
  try { await navigator.wakeLock?.request("screen"); } catch { /* ikke kritisk */ }
}

// ---------------------------------------------------------------- innstillinger

/** Lagres på serveren, ikke rett på tabellen: panelet har ikke skriverett på `stores`, og endringen skal i loggen. */
let auto = null;
async function innstilling(body) {
  try {
    const s = await (await funksjon("store-settings", { ...body, store_id: S.storeId }))?.json();
    if (s?.ok) { auto = s.auto_accept === true; ordrer.settAuto(auto); return true; }
    toast(s?.melding || "Fikk ikke hentet innstillingene.", "error");
  } catch (err) {
    console.error("[store-settings]", err);
    toast(`Fikk ikke hentet innstillingene: ${grunn(err)}`, "error");
  }
  return false;
}
function tegnInnstillinger() {
  const b = (id, paa, t, s) => `<button class="bryter" role="switch" aria-checked="${!!paa}" data-bryter="${id}" ${paa === null ? "disabled" : ""}><span><strong>${t}</strong>${s ? `<small>${s}</small>` : ""}</span><i></i></button>`;
  visArk(`${arkhode("Innstillinger")}<div class="ark" data-innstillinger>${S.storeId ? b("auto", auto, "Godta nye ordrer automatisk", "Ordrene går rett til pakking. De kan ikke avslås etterpå.") + b("lyd", lyd, "Lyd når det kommer en ordre") : ""}${S.stores.find((s) => s.id === S.storeId)?.pos_system === "csv" ? `<a class="knapp" href="koble-til.html?butikk=${esc(S.storeId)}">Last opp nytt lager</a>` : ""}<button class="knapp lys" data-loggut>Logg ut</button></div>`);
}
$("innstillinger").innerHTML = ikon("hjul");
$("innstillinger").addEventListener("click", async () => {
  auto = null;
  tegnInnstillinger();
  if (S.storeId && await innstilling({ action: "les" }) && ark.querySelector("[data-innstillinger]")) tegnInnstillinger();
});
async function bryter(b, hvilken) {
  if (hvilken === "lyd") {
    lyd = !lyd;
    localStorage.setItem("garnly.sound", lyd ? "on" : "off");
    pip();
  } else {
    // Å skru det PÅ betyr at ordrer blir butikkens uten at noen ser på dem. Det skal ikke skje med et uhell.
    if (!auto && !confirm("Skru på automatisk godkjenning?\n\nOrdrer dere får tilbud om, blir deres med en gang, og dere kan ikke avslå dem etterpå.")) return;
    b.disabled = true;
    if (await innstilling({ action: "lagre", auto_accept: !auto })) toast(auto ? "Nye ordrer godtas automatisk." : "Nye ordrer må godtas for hånd.");
  }
  if (ark.querySelector("[data-innstillinger]")) tegnInnstillinger();
}

// ---------------------------------------------------------------- trykk

document.addEventListener("click", async (e) => {
  if (e.target === ark) { ark.close(); return; }
  const b = e.target.closest("button");
  if (!b || b.id === "innstillinger" || b.type === "submit" && b.form) return;
  const d = b.dataset;
  if ("side" in d) gaa(d.side);
  else if ("lukk" in d) ark.close();
  else if ("provigjen" in d) (S.side === "ordrer" ? ordrer.provIgjenOrdrer : S.side === "garn" ? garn.provIgjenGarn : SIDER[S.side][2])();
  else if ("bryter" in d) await bryter(b, d.bryter);
  else if ("loggut" in d) { b.disabled = true; await sb.auth.signOut({ scope: "local" }); location.reload(); }
  else await { ordrer, garn, oppskrifter, oppgjor, garnly }[S.side]?.trykk(b, d);
});
document.addEventListener("input", ({ target: t }) => {
  if (t.id === "sok") ordrer.sokEndret(t.value);
  else if (t.id === "lagersok") garn.sokLager(t.value);
  else if (t.id === "oppsok") oppskrifter.sokOppskrift(t.value);
});

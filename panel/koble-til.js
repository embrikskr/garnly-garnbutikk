/**
 * Butikken kobler til lageret sitt selv. Lenken lages av Garnly i admin og har nøkkelen etter #, så den aldri havner i en
 * serverlogg. Uten nøkkel er siden for en butikk som alt er i gang med regneark og er logget inn i panelet (?butikk=).
 * All logikk ligger i Edge Function `koble-til`; her vises svarene.
 */
const CFG = window.GARNLY_CONFIG;
const ut = document.getElementById("koble");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const TEKST = {
  nb: {
    hei: (n) => `Koble ${n} til Garnly`,
    velg: "Hvor ligger lageret deres?",
    woo: "WooCommerce", woo2: "Lageret følger med av seg selv",
    ark: "Regneark", ark2: "Excel eller CSV. Må lastes opp på nytt hver dag",
    annet: "Noe annet?", annet2: "Skriv til",
    tilbake: "Tilbake", adresse: "Adressen til nettbutikken", neste: "Gå til nettbutikken",
    woo3: "Du logger inn i nettbutikken og trykker «Godkjenn». Garnly kan bare lese, ikke endre noe.",
    kolonner: "Fila må ha disse kolonnene i første rad", ean: "Strekkode", navn: "Navn", antall: "Antall", velgfil: "Velg fil",
    leser: "Vi leser varene deres", leser2: "Det kan ta noen minutter. Du kan lukke siden.",
    ferdig: "Lageret er koblet til", ferdigFil: "Fila er lest",
    lest: "varer med lager", hosGarnly: "selges hos Garnly i dag", medKode: "har strekkode", utenTelling: "telles ikke, og blir aldri solgt",
    videre: "Garnly gjør resten og sier fra når dere er i gang.", igjen: "Koble til på nytt", nyFil: "Last opp en ny fil", sist: "Sist lastet opp",
    ikkeLest: (n) => (n === 1 ? "1 linje kunne ikke leses" : `${n} linjer kunne ikke leses`), linje: "Linje", flere: (n) => `og ${n} til`,
    laster: "Leser fila …", sjekker: "Finner nettbutikken …", avbrutt: "Tilgangen ble ikke godkjent. Prøv igjen når du er klar.",
    feil: {
      ugyldig_lenke: "Lenken virker ikke. Be Garnly om en ny.", utlopt_lenke: "Lenken er gått ut. Be Garnly om en ny.",
      ingen_tilgang: "Logg inn i butikkpanelet først.", ugyldig_adresse: "Adressen er ikke riktig. Skriv den slik: butikken.no",
      svarer_ikke: "Nettbutikken svarer ikke. Sjekk adressen, og prøv igjen.", ikke_woocommerce: "Vi fant ikke WooCommerce på denne adressen.",
      i_drift: "Butikken er alt i gang. Kontakt Garnly for å bytte.", nokkel: "Nettbutikken godtok ikke nøkkelen. Koble til på nytt.",
      lesing_feilet: "Vi fikk ikke lest varene. Prøv igjen, eller kontakt Garnly.", ikke_lagret: "Noe gikk galt hos oss. Prøv igjen.",
      ingen_telling: "Ingen av varene har lagertelling i nettbutikken. Slå på «Lagerstyring» på varene, og prøv igjen.",
      gammel_excel: "Dette er en gammel Excel-fil. Lagre den som .xlsx, og prøv igjen.", for_stort: "Fila er for stor. Den kan være på 5 MB.",
      kan_ikke_leses: "Vi kan ikke lese denne fila. Bruk .xlsx eller .csv.", tomt: "Fila er tom.", ingen_linjer: "Ingen av linjene kunne leses.",
      mangler_kolonner: "Vi fant ikke kolonnene for strekkode og antall.", nett: "Fikk ikke kontakt. Sjekk nettet, og prøv igjen.",
    },
    rad: { odelagt_strekkode: "Excel har ødelagt strekkoden. Last opp Excel-fila, ikke CSV", ugyldig_strekkode: "Strekkoden er ikke gyldig", mangler_antall: "Antallet mangler",
      mangler_id: "Mangler strekkode og varenummer", tomt: "Ingen varer" },
  },
  da: {
    hei: (n) => `Forbind ${n} med Garnly`,
    velg: "Hvor ligger jeres lager?",
    woo: "WooCommerce", woo2: "Lageret følger med af sig selv",
    ark: "Regneark", ark2: "Excel eller CSV. Skal uploades igen hver dag",
    annet: "Noget andet?", annet2: "Skriv til",
    tilbake: "Tilbage", adresse: "Webshoppens adresse", neste: "Gå til webshoppen",
    woo3: "Du logger ind i webshoppen og trykker «Godkend». Garnly kan kun læse, ikke ændre noget.",
    kolonner: "Filen skal have disse kolonner i første række", ean: "Stregkode", navn: "Navn", antall: "Antal", velgfil: "Vælg fil",
    leser: "Vi læser jeres varer", leser2: "Det kan tage nogle minutter. Du kan lukke siden.",
    ferdig: "Lageret er forbundet", ferdigFil: "Filen er læst",
    lest: "varer med lager", hosGarnly: "sælges hos Garnly i dag", medKode: "har stregkode", utenTelling: "tælles ikke og bliver aldrig solgt",
    videre: "Garnly klarer resten og giver besked, når I er i gang.", igjen: "Forbind igen", nyFil: "Upload en ny fil", sist: "Sidst uploadet",
    ikkeLest: (n) => (n === 1 ? "1 linje kunne ikke læses" : `${n} linjer kunne ikke læses`), linje: "Linje", flere: (n) => `og ${n} mere`,
    laster: "Læser filen …", sjekker: "Finder webshoppen …", avbrutt: "Adgangen blev ikke godkendt. Prøv igen, når du er klar.",
    feil: {
      ugyldig_lenke: "Linket virker ikke. Bed Garnly om et nyt.", utlopt_lenke: "Linket er udløbet. Bed Garnly om et nyt.",
      ingen_tilgang: "Log ind i butikspanelet først.", ugyldig_adresse: "Adressen er ikke rigtig. Skriv den sådan: butikken.dk",
      svarer_ikke: "Webshoppen svarer ikke. Tjek adressen, og prøv igen.", ikke_woocommerce: "Vi fandt ikke WooCommerce på denne adresse.",
      i_drift: "Butikken er allerede i gang. Kontakt Garnly for at skifte.", nokkel: "Webshoppen godtog ikke nøglen. Forbind igen.",
      lesing_feilet: "Vi kunne ikke læse varerne. Prøv igen, eller kontakt Garnly.", ikke_lagret: "Noget gik galt hos os. Prøv igen.",
      ingen_telling: "Ingen af varerne har lagerstyring i webshoppen. Slå «Lagerstyring» til på varerne, og prøv igen.",
      gammel_excel: "Det er en gammel Excel-fil. Gem den som .xlsx, og prøv igen.", for_stort: "Filen er for stor. Den må være på 5 MB.",
      kan_ikke_leses: "Vi kan ikke læse filen. Brug .xlsx eller .csv.", tomt: "Filen er tom.", ingen_linjer: "Ingen af linjerne kunne læses.",
      mangler_kolonner: "Vi fandt ikke kolonnerne for stregkode og antal.", nett: "Ingen forbindelse. Tjek nettet, og prøv igen.",
    },
    rad: { odelagt_strekkode: "Excel har ødelagt stregkoden. Upload Excel-filen, ikke CSV", ugyldig_strekkode: "Stregkoden er ikke gyldig", mangler_antall: "Antallet mangler",
      mangler_id: "Mangler stregkode og varenummer", tomt: "Ingen varer" },
  },
  en: {
    hei: (n) => `Connect ${n} to Garnly`,
    velg: "Where do you keep your stock?",
    woo: "WooCommerce", woo2: "Stock updates by itself",
    ark: "Spreadsheet", ark2: "Excel or CSV. Must be uploaded again every day",
    annet: "Something else?", annet2: "Write to",
    tilbake: "Back", adresse: "Your shop's address", neste: "Go to your shop",
    woo3: "Log in to your shop and press “Approve”. Garnly can only read, never change anything.",
    kolonner: "The file needs these columns in the first row", ean: "Barcode", navn: "Name", antall: "Quantity", velgfil: "Choose file",
    leser: "We are reading your products", leser2: "This can take a few minutes. You can close this page.",
    ferdig: "Your stock is connected", ferdigFil: "The file has been read",
    lest: "products with stock", hosGarnly: "sold at Garnly today", medKode: "have a barcode", utenTelling: "not counted, and never sold",
    videre: "Garnly does the rest and tells you when you are live.", igjen: "Connect again", nyFil: "Upload a new file", sist: "Last uploaded",
    ikkeLest: (n) => (n === 1 ? "1 row could not be read" : `${n} rows could not be read`), linje: "Row", flere: (n) => `and ${n} more`,
    laster: "Reading the file …", sjekker: "Finding your shop …", avbrutt: "Access was not approved. Try again when you are ready.",
    feil: {
      ugyldig_lenke: "This link does not work. Ask Garnly for a new one.", utlopt_lenke: "This link has expired. Ask Garnly for a new one.",
      ingen_tilgang: "Log in to the shop panel first.", ugyldig_adresse: "That address is not right. Write it like this: yourshop.com",
      svarer_ikke: "Your shop is not responding. Check the address and try again.", ikke_woocommerce: "We could not find WooCommerce at this address.",
      i_drift: "Your shop is already live. Contact Garnly to change this.", nokkel: "Your shop did not accept the key. Connect again.",
      lesing_feilet: "We could not read your products. Try again, or contact Garnly.", ikke_lagret: "Something went wrong on our side. Try again.",
      ingen_telling: "None of your products have stock counts. Turn on “Stock management” on the products and try again.",
      gammel_excel: "This is an old Excel file. Save it as .xlsx and try again.", for_stort: "The file is too big. The limit is 5 MB.",
      kan_ikke_leses: "We cannot read this file. Use .xlsx or .csv.", tomt: "The file is empty.", ingen_linjer: "None of the rows could be read.",
      mangler_kolonner: "We could not find the columns for barcode and quantity.", nett: "No connection. Check your internet and try again.",
    },
    rad: { odelagt_strekkode: "Excel has damaged the barcode. Upload the Excel file, not CSV", ugyldig_strekkode: "The barcode is not valid", mangler_antall: "Quantity is missing",
      mangler_id: "Barcode and item number are missing", tomt: "No products" },
  },
};

const LAND = { NO: "nb", DK: "da" };
const sprakFraNettleser = () => (/^(nb|nn|no)/i.test(navigator.language) ? "nb" : /^da/i.test(navigator.language) ? "da" : "en");
let T = TEKST[sprakFraNettleser()];
let info = null, venter = null, sb = null;

const sok = new URLSearchParams(location.search);
const butikk = sok.get("butikk");
const retur = sok.get("success");
let token = location.hash.slice(1);
// WooCommerce sender butikken tilbake uten nøkkelen. Den huskes i fanen til den lukkes.
try {
  if (token) sessionStorage.setItem("garnly-koble", token);
  else if (!butikk) token = sessionStorage.getItem("garnly-koble") ?? "";
} catch { /* privat vindu: lenken må åpnes på nytt */ }
history.replaceState(null, "", location.pathname + (butikk ? `?butikk=${encodeURIComponent(butikk)}` : ""));

async function kall(handling, mer = {}) {
  const headers = { "Content-Type": "application/json" };
  if (sb) headers.Authorization = `Bearer ${(await sb.auth.getSession()).data.session?.access_token ?? ""}`;
  try {
    const r = await fetch(`${CFG.SUPABASE_URL}/functions/v1/koble-til`, {
      method: "POST", headers, body: JSON.stringify({ ...(sb ? { store_id: butikk } : { token }), handling, ...mer }),
    });
    return await r.json();
  } catch {
    return { ok: false, kode: "nett" };
  }
}

const feilTekst = (kode) => T.feil[kode] ?? T.feil.ikke_lagret;
const vis = (html) => { ut.innerHTML = html; };
const topp = (tilbake) => `${tilbake ? `<button class="lenke" data-til="velg">← ${T.tilbake}</button>` : '<b class="logo">Garnly</b>'}<h1>${esc(T.hei(info.navn))}</h1>`;
const beskjed = (kode) => (kode ? `<p class="feil" role="alert">${esc(kode === "avbrutt" ? T.avbrutt : feilTekst(kode))}</p>` : "");

function velg() {
  vis(`${topp()}<h2>${T.velg}</h2>
    <div class="systemer"><button class="kort" data-til="woo"><strong>${T.woo}</strong><small>${T.woo2}</small></button>
    <button class="kort" data-til="ark"><strong>${T.ark}</strong><small>${T.ark2}</small></button></div>
    <p class="svak">${T.annet} ${T.annet2} <a href="mailto:support@garnly.no">support@garnly.no</a></p>`);
}

function woo(kode, adresse = info.adresse ?? "") {
  vis(`${topp(true)}${beskjed(kode)}<form class="kort" data-skjema="woo">
    <label>${T.adresse}<input class="felt" name="url" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" required value="${esc(adresse)}"></label>
    <p class="svak">${T.woo3}</p><button class="knapp stor">${T.neste}</button></form>`);
}

function radfeil(r) {
  if (!r?.antall_feil) return "";
  const rest = r.antall_feil - r.feil.length;
  return `<details class="kort" ${r.antall_feil <= 5 || !r.ok ? "open" : ""}><summary>${T.ikkeLest(r.antall_feil)}</summary><ul class="radfeil">${
    r.feil.map((f) => `<li><b>${T.linje} ${Number(f.linje)}</b> ${esc(T.rad[f.hva] ?? "")}</li>`).join("")}${rest > 0 ? `<li>${T.flere(rest)}</li>` : ""}</ul></details>`;
}

function ark(kode, svar) {
  vis(`${topp(!sb)}${beskjed(kode)}${svar && svar.kode !== "mangler_kolonner" ? radfeil(svar) : ""}<div class="kort skjema">
    ${info.fil ? `<p class="svak">${T.sist} ${esc(new Date(info.fil.tid).toLocaleString(document.documentElement.lang, { dateStyle: "medium", timeStyle: "short" }))}</p>` : ""}
    <p>${T.kolonner}</p>
    <table class="mal"><tr><th>${T.ean}</th><th>${T.navn}</th><th>${T.antall}</th></tr><tr><td>7072993002511</td><td>Tynn Silk Mohair 1012</td><td>14</td></tr></table>
    <label class="knapp stor">${T.velgfil}<input type="file" accept=".xlsx,.csv,.txt,.xls" hidden></label></div>`);
}

const jobber = (tekst, under = "") => vis(`${topp()}<div class="tom kort"><i class="snurr"></i><h2>${tekst}</h2>${under ? `<p class="svak">${under}</p>` : ""}</div>`);

function koblet(svar) {
  const t = info.tall ?? {}, fil = info.system === "csv";
  const tall = (n, tekst) => `<li><b>${Number(n ?? 0).toLocaleString("nb-NO")}</b> ${tekst}</li>`;
  vis(`${topp()}<div class="tom kort"><span class="ferdig"><svg class="ikon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19.5 7"/></svg></span>
    <h2>${fil ? T.ferdigFil : T.ferdig}</h2><ul class="telling">${tall(t.lest, T.lest)}${tall(t.med_strekkode, T.medKode)}${tall(t.hos_garnly, T.hosGarnly)}${
    !fil && t.uten_telling ? tall(t.uten_telling, T.utenTelling) : ""}</ul>${sb ? "" : `<p class="svak">${T.videre}</p>`}</div>
    ${radfeil(svar)}<button class="lenke" data-til="${fil ? "ark" : "velg"}">${fil ? T.nyFil : T.igjen}</button>`);
}

const LESETID = 7 * 60_000;
function folg() {
  clearTimeout(venter);
  if (info.status === "leser" && Date.now() - Date.parse(info.endret) > LESETID) return woo("lesing_feilet");
  if (info.status === "leser") {
    jobber(T.leser, T.leser2);
    venter = setTimeout(hent, 4000);
  } else if (info.status === "koblet") koblet();
  else if (info.status === "feil") info.system === "csv" ? ark(info.feil) : woo(info.feil);
  else if (retur === "0") woo("avbrutt");
  // Nøkkelen kommer rett før butikken sendes tilbake. Er den ikke her ennå, ser vi etter en gang til.
  else if (info.status === "godkjennes" && retur === "1" && forsok++ < 5) {
    jobber(T.leser, T.leser2);
    venter = setTimeout(hent, 2000);
  } else if (info.status === "godkjennes") woo(retur === "1" ? "nokkel" : undefined);
  else velg();
}
let forsok = 0;

async function hent() {
  const r = await kall("status");
  if (!r.ok) {
    if (r.kode === "nett" && info) { venter = setTimeout(hent, 5000); return; }
    return vis(`<b class="logo">Garnly</b>${beskjed(r.kode)}`);
  }
  info = r;
  const sprak = LAND[r.land] ?? sprakFraNettleser();
  T = TEKST[sprak];
  document.documentElement.lang = sprak;
  folg();
}

ut.addEventListener("click", (e) => {
  const til = e.target.closest("[data-til]")?.dataset.til;
  if (til === "velg") velg();
  if (til === "woo") woo();
  if (til === "ark") ark();
});
ut.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = new FormData(e.target).get("url");
  jobber(T.sjekker);
  const r = await kall("woo_start", { url });
  if (!r.ok) return woo(r.kode, url);
  location.assign(r.url);
});
ut.addEventListener("change", async (e) => {
  const fil = e.target.files?.[0];
  if (!fil) return;
  if (fil.size > 5 * 1024 * 1024) return ark("for_stort");
  jobber(T.laster);
  const innhold = await new Promise((ok) => {
    const l = new FileReader();
    l.onload = () => ok(String(l.result).split(",")[1] ?? "");
    l.onerror = () => ok("");
    l.readAsDataURL(fil);
  });
  const r = await kall("regneark", { filnavn: fil.name, innhold });
  if (!r.ok) return ark(r.kode, r);
  info = { ...info, status: "koblet", system: "csv", tall: r.tall, fil: { navn: fil.name, tid: new Date().toISOString() } };
  koblet(r);
});

if (!token && butikk) {
  ({ sb } = await import("./felles.js"));
  if (!(await sb.auth.getSession()).data.session) location.replace("index.html");
}
if (token || sb) {
  await hent();
  // En innlogget butikk er her for å laste opp en ny fil, ikke for å lese om den forrige.
  if (sb && info) ark();
} else vis(`<b class="logo">Garnly</b>${beskjed("ugyldig_lenke")}`);

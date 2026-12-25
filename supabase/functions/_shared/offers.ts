/**
 * Felles tilbudslogikk brukt av order-intake, offer-respond og timeout-sweeper.
 */
import { adminClient, audit } from "./db.ts";
import {
  apneForst, finnStengte, kanDeles, kortDato, nesteDag, nyFristTil, planMedStengte, replanIsUseful, routingCountry, senderTil, type Stengte, storesToReoffer, svarfrist,
} from "./routing.ts";
import { hashToken, newToken, offerLinks } from "./tokens.ts";
import { notifyOps, notifyStoreOffer } from "./notify.ts";
import { splitHeldFulfillmentOrder } from "./shopify.ts";
import type { LineItem, RoutingGroupRow, StoreRow } from "./types.ts";

/**
 * Sender tilbud til neste kandidat for en gruppe. Re-sorterer gjenværende
 * pending-kandidater på gjeldende verdier (Ordrefordeling_Logikk §3).
 * Returnerer true hvis et tilbud ble sendt, false hvis køen var tom (→ eskalert).
 * `taken` er butikker der en annen ordre rakk å holde av garnet først (056).
 */
export async function makeNextOffer(groupId: string, taken: Set<string> = new Set()): Promise<boolean> {
  const db = adminClient();
  const { data: group } = await db.from("routing_groups").select("*, routing_orders!inner(shopify_order_name, status, ship_country)").eq("id", groupId).single();
  if (!group || group.status !== "routing") return false;

  // Aktiv (offered) finnes allerede? Da gjør vi ingenting.
  const { data: open } = await db.from("offers").select("id").eq("routing_group_id", groupId).eq("status", "offered").limit(1);
  if (open?.length) return true;

  // Kandidater: pending-tilbud, re-sortert etter fordelingsregelen NÅ, og med lager re-sjekket fra siste synk.
  // Bare butikker i ordrens land (039): et pending-tilbud til en butikk i et annet land blir aldri sendt.
  const { data: qualifiedNow } = await db.rpc("qualified_stores", {
    p_line_items: group.line_items,
    p_country: routingCountry(group.routing_orders.ship_country),
  });
  const qualifiedIds: string[] = (qualifiedNow ?? []).map((r: { store_id: string }) => r.store_id);
  const { data: pending } = await db.from("offers").select("*").eq("routing_group_id", groupId).eq("status", "pending");
  const pendingByStore = new Map((pending ?? []).map((o: any) => [o.store_id, o]));

  // En butikk som har stengt, får bare tilbudet når ingen åpne har garnet (060).
  const stengte = await stengteButikker();
  const nextStoreId = apneForst(qualifiedIds, stengte).find((id) => pendingByStore.has(id) && !taken.has(id));
  if (!nextStoreId) {
    // Kandidater som ikke lenger kvalifiserer (lager endret), eller har stengt lenge, markeres
    for (const o of pending ?? []) {
      const s = qualifiedIds.includes(o.store_id) ? stengte.get(o.store_id) : undefined;
      await db.from("offers").update({
        status: s ? "cancelled" : "declined_stock",
        responded_at: new Date().toISOString(),
        response_note: s ? `har stengt til og med ${kortDato(s.til)}` : "ikke lenger på lager, eller for gammelt lager, ved re-sortering",
      }).eq("id", o.id);
    }
    // Lot en butikk fristen gå ut, og har den fortsatt garnet, får den en ny frist neste åpne dag i stedet for at ordren
    // stopper (060) – men bare hvis de andre ikke kan levere alt.
    const { data: tilbud } = await db.from("offers").select("store_id, status, deadline_at, extended_at, stores!inner(holiday_deadlines)").eq("routing_group_id", groupId);
    const igjen = nyFristTil((tilbud ?? []).map((o: any) => ({ ...o, holiday_deadlines: o.stores.holiday_deadlines })), qualifiedIds, stengte);
    // Ingen enkeltbutikk kan ta hele gruppa. Før vi sender den til et menneske:
    // prøv å dele den opp mot dagens lager. To butikker som tar hver sin del er
    // langt bedre enn en ordre som blir liggende.
    if (await replanGroup(group, igjen !== null)) return true;
    if (igjen) {
      if (await giNyFrist(group, igjen)) return true;
      if (await replanGroup(group)) return true;
    }
    const toGanger = (tilbud ?? []).some((o: any) => o.extended_at && o.status === "expired");
    await escalateGroup(group, toGanger ? "Butikken svarte ikke innen fristen to ganger, og ingen andre har garnet" : "Ingen kvalifiserte butikker igjen i køen");
    return false;
  }

  const offer = pendingByStore.get(nextStoreId)!;
  const { data: store } = await db.from("stores").select("*").eq("id", nextStoreId).single();
  if (!store) return false;

  const sent = await sendOffer(groupId, offer.id, store as StoreRow, group.line_items as LineItem[], group.routing_orders.shopify_order_name ?? "", true);
  return sent || await makeNextOffer(groupId, new Set([...taken, nextStoreId]));
}

/** Samme butikk får tilbudet en gang til, med frist fra neste åpne dag. False hvis garnet er tatt av en annen ordre i mellomtiden. */
async function giNyFrist(group: any, storeId: string): Promise<boolean> {
  const db = adminClient();
  const { data: store } = await db.from("stores").select("*").eq("id", storeId).single();
  if (!store) return false;
  const offerId = await pendingTilbud(group.id, storeId);
  await db.from("offers").update({ extended_at: new Date().toISOString() }).eq("id", offerId);
  if (await sendOffer(group.id, offerId, store as StoreRow, group.line_items as LineItem[], group.routing_orders?.shopify_order_name ?? "", true, true)) return true;
  await db.from("offers").update({ status: "declined_stock", responded_at: new Date().toISOString(), response_note: "garnet ble tatt av en annen ordre" }).eq("id", offerId);
  return false;
}

/** Butikkene som har stengt nå (`closed_from`/`closed_to`, 060). Tomt for butikker uten `holiday_deadlines`. */
export async function stengteButikker(): Promise<Stengte> {
  const { data } = await adminClient().from("stores")
    .select("id, offer_ttl_hours, business_hours, country, holiday_deadlines, closed_from, closed_to")
    .eq("holiday_deadlines", true).not("closed_to", "is", null);
  return finnStengte(data ?? [], new Date());
}

/**
 * Sender ett konkret tilbud: token, frist, varsling, logg – og auto-godkjenning hvis butikken
 * har skrudd den på.
 *
 * Skilt ut fordi admin kan tildele manuelt (se tildelManuelt). Hadde den delen vært duplisert,
 * ville en manuell tildeling fort mistet enten fristen, engangslenka eller auto-godkjenningen.
 *
 * `onlyIfFree`: for butikker med `hold_yarn` på sendes tilbudet bare hvis garnet fortsatt er ledig,
 * sjekket og holdt av i ett i basen (`offer_if_free`, 056). Returnerer false hvis det ikke var det.
 * Admins manuelle tildeling går utenom, for den hopper over lagersjekken med vilje.
 *
 * `nyFrist`: butikken lot den forrige fristen gå ut. Den nye løper fra neste dag, og det står på ordren.
 */
export async function sendOffer(
  groupId: string,
  offerId: string,
  store: StoreRow,
  lineItems: LineItem[],
  orderName: string,
  onlyIfFree = false,
  nyFrist = false,
): Promise<boolean> {
  const db = adminClient();
  const token = newToken();
  const now = new Date();
  const { frist: deadline, merknad } = svarfrist(nyFrist ? nesteDag(now) : now, store);
  const deadlineNote = [nyFrist && "Den forrige fristen gikk ut uten svar.", merknad].filter(Boolean).join(" ") || null;
  const { count } = await db.from("offers").select("id", { count: "exact", head: true }).eq("routing_group_id", groupId).neq("status", "pending");
  const tokenHash = await hashToken(token);
  const sequenceNo = (count ?? 0) + 1;
  if (onlyIfFree && store.hold_yarn) {
    await db.from("offers").update({ deadline_note: deadlineNote }).eq("id", offerId);
    const { data: free, error } = await db.rpc("offer_if_free", {
      p_offer: offerId, p_token_hash: tokenHash, p_deadline: deadline.toISOString(), p_sequence: sequenceNo,
    });
    if (error) throw new Error("offer_if_free: " + error.message);
    if (!free) {
      await audit("offer", offerId, "yarn_taken", { store_id: store.id, group_id: groupId });
      return false;
    }
  } else {
    await db.from("offers").update({
      status: "offered",
      token_hash: tokenHash,
      offered_at: now.toISOString(),
      deadline_at: deadline.toISOString(),
      deadline_note: deadlineNote,
      sequence_no: sequenceNo,
    }).eq("id", offerId);
  }

  await notifyStoreOffer(store, orderName, lineItems, deadline, offerLinks(token));
  await audit("offer", offerId, "offered", { store_id: store.id, deadline_at: deadline.toISOString(), group_id: groupId, ...(deadlineNote ? { merknad: deadlineNote } : {}) });

  if (store.auto_accept) {
    // Auto-godta: kall offer-respond internt med token
    const { callFunction } = await import("./db.ts");
    await callFunction("offer-respond", { token, action: "accept", auto: true });
  }
  return true;
}

/**
 * Admin gir gruppen til en butikk hen velger selv, uten lagersjekk.
 *
 * Lageret i Supabase er maks 15 minutter gammelt og kan være feil på nettopp den varen –
 * butikken kan ha bestilt inn, eller ha noe stående som kassa ikke teller. Når rutingen har
 * gitt opp, er et menneske som ringer butikken en bedre kilde enn tallet vårt. Derfor
 * omgås `qualified_stores` med vilje her, og bare her.
 *
 * Gruppen settes tilbake til `routing`, så avslår butikken likevel, går den videre i køen
 * som normalt.
 */
export async function tildelManuelt(groupId: string, storeId: string, av: string): Promise<{ ok: boolean; melding: string }> {
  const db = adminClient();
  const { data: group } = await db
    .from("routing_groups")
    .select("*, routing_orders!inner(shopify_order_name, ship_country)")
    .eq("id", groupId).single();
  if (!group) return { ok: false, melding: "Fant ikke gruppen" };
  if (!["escalated", "routing"].includes(group.status)) {
    return { ok: false, melding: `Gruppen er ${group.status} og kan ikke tilbys på nytt.` };
  }

  const { data: store } = await db.from("stores").select("*").eq("id", storeId).single();
  if (!store) return { ok: false, melding: "Fant ikke butikken" };
  if (!store.active) return { ok: false, melding: `${store.name} er ikke aktiv.` };
  // Lagersjekken kan omgås her, landet kan ikke: Garnly sender aldri over tollgrensen.
  if (!senderTil(store, group.routing_orders?.ship_country)) {
    const land = routingCountry(group.routing_orders?.ship_country);
    return { ok: false, melding: `${store.name} sender ikke til ${land}. Garnly sender aldri over tollgrensen.` };
  }

  // Et åpent tilbud på samme gruppe ville gitt to butikker samme ordre.
  const { data: apent } = await db.from("offers").select("id").eq("routing_group_id", groupId).eq("status", "offered").limit(1);
  if (apent?.length) return { ok: false, melding: "Gruppen har alt et tilbud ute. Vent til fristen går ut." };

  let offerId: string;
  try {
    offerId = await pendingTilbud(groupId, storeId);
  } catch (e) {
    return { ok: false, melding: e instanceof Error ? e.message : "Fikk ikke opprettet tilbudet" };
  }

  await db.from("routing_groups").update({ status: "routing" }).eq("id", groupId);
  await refreshOrderStatus(group.routing_order_id);
  await audit("routing_group", groupId, "manual_assign", {
    av,
    store_id: storeId,
    butikk: store.name,
    order: group.routing_orders?.shopify_order_name ?? null,
    // Lagersjekken er bevisst hoppet over. Det skal stå i loggen.
    uten_lagersjekk: true,
  });
  await sendOffer(groupId, offerId!, store as StoreRow, group.line_items as LineItem[], group.routing_orders?.shopify_order_name ?? "");
  return { ok: true, melding: `Tilbudet er sendt til ${store.name}.` };
}

/**
 * Admin ber om ny ruting mot dagens lager. Brukes når en butikk har synket inn nytt lager
 * etter at gruppen ble eskalert.
 */
export async function provRutingPaNytt(groupId: string, av: string): Promise<{ ok: boolean; melding: string }> {
  const db = adminClient();
  const { data: group } = await db.from("routing_groups").select("id, status").eq("id", groupId).single();
  if (!group) return { ok: false, melding: "Fant ikke gruppen" };
  if (!["escalated", "routing"].includes(group.status)) {
    return { ok: false, melding: `Gruppen er ${group.status} og kan ikke rutes på nytt.` };
  }
  // makeNextOffer ser bare på pending-tilbud. Uten nye pending-rader ville en butikk der fristen
  // gikk ut aldri blitt spurt igjen, selv med varene på lager (se storesToReoffer).
  const { data: full } = await db.from("routing_groups").select("line_items, routing_orders!inner(ship_country)").eq("id", groupId).single();
  const land = routingCountry((full?.routing_orders as { ship_country?: string | null } | null)?.ship_country);
  const { data: kvalifisert } = await db.rpc("qualified_stores", { p_line_items: full?.line_items ?? [], p_country: land });
  const { data: tidligere } = await db.from("offers").select("store_id, status").eq("routing_group_id", groupId);
  const nye = storesToReoffer(((kvalifisert ?? []) as Array<{ store_id: string }>).map((r) => r.store_id), tidligere ?? []);
  for (const storeId of nye) await pendingTilbud(groupId, storeId);

  await db.from("routing_groups").update({ status: "routing" }).eq("id", groupId);
  await audit("routing_group", groupId, "manual_reroute", { av, nye_kandidater: nye.length });
  const sendt = await makeNextOffer(groupId);
  return sendt
    ? { ok: true, melding: "Tilbudet er sendt til neste butikk i køen." }
    : { ok: false, melding: `Ingen butikk i ${land} har varene på lager nå. Ordren står fortsatt som eskalert.` };
}

/**
 * Et pending-tilbud til butikken for gruppen, klart for sendOffer.
 *
 * `offers` har én rad per gruppe og butikk (unik nøkkel). Har butikken hatt tilbudet før (frist
 * gått ut, tom for lager), settes den samme raden tilbake til pending, og det den sto som,
 * havner i revisjonsloggen. Før prøvde «Gi ordren til butikk» å lage en rad til, og feilet på
 * nøkkelen for nettopp de butikkene admin oftest vil gi ordren til.
 */
async function pendingTilbud(groupId: string, storeId: string): Promise<string> {
  const db = adminClient();
  const { data: finnes } = await db.from("offers").select("id, status, responded_at, response_note")
    .eq("routing_group_id", groupId).eq("store_id", storeId).maybeSingle();
  if (finnes?.status === "pending") return finnes.id;
  if (finnes) {
    if (["offered", "accepted"].includes(finnes.status)) throw new Error(`Butikken har alt tilbudet (${finnes.status}).`);
    const { error } = await db.from("offers").update({
      status: "pending", token_hash: null, offered_at: null, deadline_at: null, deadline_note: null, extended_at: null, responded_at: null, response_note: null,
    }).eq("id", finnes.id);
    if (error) throw new Error(error.message);
    await audit("offer", finnes.id, "reopened", { var: finnes.status, svart: finnes.responded_at, merknad: finnes.response_note });
    return finnes.id;
  }
  const { count } = await db.from("offers").select("id", { count: "exact", head: true }).eq("routing_group_id", groupId);
  const { data: ny, error } = await db.from("offers")
    .insert({ routing_group_id: groupId, store_id: storeId, sequence_no: (count ?? 0) + 1, status: "pending" })
    .select("id").single();
  if (error || !ny) throw new Error(error?.message ?? "Fikk ikke opprettet tilbudet");
  return ny.id;
}

export async function escalateGroup(group: RoutingGroupRow & { routing_orders?: { shopify_order_name?: string } }, reason: string) {
  const db = adminClient();
  await db.from("routing_groups").update({ status: "escalated" }).eq("id", group.id);
  await refreshOrderStatus(group.routing_order_id);
  await audit("routing_group", group.id, "escalated", { reason });
  const name = group.routing_orders?.shopify_order_name ?? group.routing_order_id;
  await notifyOps(`Ordre ${name} trenger manuell håndtering`, `${reason}\n\nVarelinjer:\n${(group.line_items as LineItem[]).map((l) => `  ${l.qty} × ${l.title}`).join("\n")}\n\nOrdren står på hold i Shopify.`);
}

/** Oppdaterer routing_orders.status ut fra gruppene. */
export async function refreshOrderStatus(orderId: string) {
  const db = adminClient();
  const { data: groups } = await db.from("routing_groups").select("status").eq("routing_order_id", orderId);
  // 'resplit' er historikk: gruppa er erstattet av delgrupper og skal verken telle
  // som åpen eller som eskalert. 'archived' er rader fra den gamle Shopify-butikken.
  const st = (groups ?? []).map((g: { status: string }) => g.status).filter((s) => s !== "resplit" && s !== "archived");
  // En sendt gruppe ('fulfilled') er like tildelt som en som fortsatt skal pakkes.
  const tildelt = (s: string) => s === "assigned" || s === "fulfilled";
  let status: string;
  if (st.every((s) => s === "cancelled")) status = "cancelled";
  else if (st.every(tildelt)) status = "assigned";
  else if (st.some((s) => s === "escalated")) status = "escalated";
  else if (st.some(tildelt)) status = "partially_assigned";
  else status = "routing";
  await db.from("routing_orders").update({ status }).eq("id", orderId);
}


/**
 * Deler en gruppe opp på nytt når ingen enkeltbutikk kan ta hele.
 *
 * Ved inntak bestemmes oppdelingen én gang. Avslår butikken som hadde alt, sto ordren
 * før dette igjen uten mottaker selv om to andre butikker kunne tatt hver sin del.
 * Med få butikker skjer det ofte nok til at manuell håndtering ikke er en farbar vei.
 *
 * Vi planlegger derfor på nytt mot dagens lager, splitter fulfillment orderen i Shopify
 * på samme måte som ved inntak, og tilbyr hver del for seg. Regelen om at hele antallet
 * av én varelinje kommer fra samme butikk står: planGroups deler bare per varelinje,
 * aldri inni en.
 *
 * Butikker som allerede har avslått holdes ikke utenfor. De sa nei til hele ordren, og
 * to av fem linjer er et annet spørsmål. Delgruppene er nye grupper, så det kolliderer
 * ikke med tilbudet de alt har svart på.
 *
 * Returnerer true hvis gruppa faktisk ble delt opp. Med `bareAlt` bare hvis de andre butikkene kan levere alt.
 */
async function replanGroup(group: RoutingGroupRow & { routing_orders?: { shopify_order_name?: string } }, bareAlt = false): Promise<boolean> {
  const db = adminClient();
  const lines = group.line_items as LineItem[];
  // Én varelinje kan ikke deles. Da finnes det ingenting å planlegge om.
  if (lines.length < 2) return false;

  // Butikker som allerede har sagt nei til denne ORDREN holdes utenfor. Ikke bare denne
  // gruppa: delgruppene er nye grupper, så uten dette kunne to butikker sendt de samme
  // linjene fram og tilbake mellom seg i det uendelige.
  const { data: sagtNei } = await db
    .from("offers")
    .select("store_id, routing_groups!inner(routing_order_id)")
    .eq("routing_groups.routing_order_id", group.routing_order_id)
    .in("status", ["declined", "declined_stock", "expired", "cancelled"]);
  const utelatt = new Set((sagtNei ?? []).map((o: { store_id: string }) => o.store_id));

  const { data: ro } = await db.from("routing_orders").select("ship_country").eq("id", group.routing_order_id).single();
  const land = routingCountry(ro?.ship_country);
  // Utenfor Norge deles ingen ordre (byggeplan §15c).
  if (!kanDeles(land)) return false;
  const { data: cov } = await db.rpc("store_coverage", { p_line_items: lines, p_country: land });
  const dekning = (cov ?? []).filter((c: { store_id: string }) => !utelatt.has(c.store_id));
  const rekkefolge = (await butikkerSomSenderTil(land)).filter((id: string) => !utelatt.has(id));
  const { groups: subs, uncovered } = planMedStengte(lines, dekning, rekkefolge, await stengteButikker(), true);

  if (!replanIsUseful(subs, uncovered, lines.length) || (bareAlt && uncovered.length)) return false;

  // Splitt fulfillment orderen. Som ved inntak beholder siste del den opprinnelige.
  let remainingFoId = group.shopify_fulfillment_order_id as string | null;
  const foIds: (string | null)[] = [];
  for (let i = 0; i < subs.length; i++) {
    const isLast = i === subs.length - 1 && uncovered.length === 0;
    if (isLast || !remainingFoId) { foIds.push(remainingFoId); break; }
    const { newId, remainingId } = await splitHeldFulfillmentOrder(remainingFoId, subs[i].line_items.map((l) => ({ id: l.line_item_id, quantity: l.qty })));
    foIds.push(newId);
    remainingFoId = remainingId ?? remainingFoId;
  }

  const { data: siblings } = await db.from("routing_groups").select("group_no").eq("routing_order_id", group.routing_order_id);
  let nextNo = Math.max(0, ...(siblings ?? []).map((g: { group_no: number }) => g.group_no)) + 1;

  // Den opprinnelige gruppa blir historikk. Åpne tilbud på den lukkes.
  await db.from("offers").update({ status: "cancelled", responded_at: new Date().toISOString(), response_note: "gruppa ble delt opp på nytt" })
    .eq("routing_group_id", group.id).in("status", ["pending", "offered"]);
  await db.from("routing_groups").update({ status: "resplit" }).eq("id", group.id);
  await audit("routing_group", group.id, "resplit", { deler: subs.length, udekket: uncovered.length, linjer: lines.length, utelatt: [...utelatt] });

  for (let i = 0; i < subs.length; i++) {
    const { data: row } = await db.from("routing_groups").insert({
      routing_order_id: group.routing_order_id, group_no: nextNo++, line_items: subs[i].line_items, shopify_fulfillment_order_id: foIds[i],
    }).select().single();
    await db.from("offers").insert(subs[i].candidates.map((storeId, idx) => ({ routing_group_id: row.id, store_id: storeId, sequence_no: idx + 1, status: "pending" })));
    await audit("routing_group", row.id, "planned", { candidates: subs[i].candidates, lines: subs[i].line_items.length, split: true, fra_gruppe: group.id });
    await makeNextOffer(row.id);
  }

  if (uncovered.length) {
    const { data: row } = await db.from("routing_groups").insert({
      routing_order_id: group.routing_order_id, group_no: nextNo++, line_items: uncovered, shopify_fulfillment_order_id: remainingFoId, status: "escalated",
    }).select().single();
    await escalateGroup({ ...row, routing_orders: group.routing_orders }, "Ingen butikk har hele antallet av disse linjene");
  }

  await refreshOrderStatus(group.routing_order_id);
  return true;
}

/**
 * Aktive butikker som sender til landet, i fordelingsrekkefølge (sist tildelt først). Eget land
 * eller et av `ship_countries` (byggeplan §15c).
 */
export async function butikkerSomSenderTil(land: string): Promise<string[]> {
  const { data } = await adminClient().from("stores").select("id").eq("active", true)
    .or(`country.eq.${land},ship_countries.cs.{${land}}`)
    .order("last_assigned_at", { ascending: true, nullsFirst: true }).order("created_at", { ascending: true });
  return (data ?? []).map((s: { id: string }) => s.id);
}

/**
 * angre: mottaket for angrefunksjonen i nettbutikken (temaets seksjon `garnly-angre`).
 *
 *   POST { navn, ordre, epost, hele, varer?, sprak, domene, nettside? }
 *
 * Åpent for alle, uten innlogging. Svaret er likt enten ordren finnes eller ikke. Meldingen lagres (én sak per melding),
 * kunden får kvittering med dato og klokkeslett, og support@garnly.no får beskjed. Butikken varsles IKKE: hvordan
 * KreStoffer skal få beskjed, er ikke avklart (23.12.2026). Ingen penger betales tilbake.
 *
 * `nettside` er et felt mennesker ikke ser. Er det fylt ut, er det en robot: den får samme svar, og ingenting lagres.
 */
import { adminClient, audit, json } from "../_shared/db.ts";
import { sendEmail } from "../_shared/notify.ts";
import { angreNokkel, hash, kundeserviceBeskjed, kvittering, lesAngring, ordretall, tidspunkt } from "../_shared/withdrawal.ts";

const KUNDESERVICE = "support@garnly.no";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type" };
const svar = (body: unknown, status = 200) => json(body, status, CORS);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return svar({ error: "method_not_allowed" }, 405);
  const body = await req.json().catch(() => null);
  const a = lesAngring(body);
  if (!a) return svar({ error: "ugyldig" }, 422);
  if ((body as { nettside?: unknown }).nettside) return svar({ ok: true, tid: tidspunkt(new Date(), a.sprak) });

  const db = adminClient();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const { data, error } = await db.rpc("register_withdrawal", {
    p_dedupe: await angreNokkel(a), p_name: a.navn, p_order_ref: a.ordre, p_order_number: ordretall(a.ordre), p_email: a.epost, p_whole: a.hele,
    p_items: a.varer, p_locale: a.sprak, p_domain: a.domene, p_ip_hash: await hash(`${ip}|${Deno.env.get("CRON_SECRET") ?? ""}`),
  });
  const rad = (data as { id: string | null; received_at: string; order_name: string | null; ny: boolean; kvittert: boolean; sperret: boolean }[] | null)?.[0];
  if (error || !rad) {
    console.error("angre: kunne ikke lagre", error?.message);
    return svar({ error: "ikke_lagret" }, 500);
  }
  if (rad.sperret) return svar({ error: "for_mange" }, 429);

  const mottatt = new Date(rad.received_at);
  // Kvitteringen sendes én gang per sak. Gikk den ikke, prøves den igjen når kunden sender på nytt, og admin viser det.
  if (!rad.kvittert) {
    const k = kvittering(a, mottatt);
    if (await sendEmail(a.epost, k.subject, k.html, k.text, KUNDESERVICE)) {
      await db.from("withdrawals").update({ receipt_sent_at: new Date().toISOString() }).eq("id", rad.id);
    }
  }
  if (rad.ny) {
    const b = kundeserviceBeskjed(a, mottatt, rad.order_name);
    await sendEmail(KUNDESERVICE, b.subject, `<pre>${b.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`, b.text, a.epost);
    await audit("withdrawal", rad.id, "withdrawal_received", { order: rad.order_name, whole: a.hele });
  }
  return svar({ ok: true, tid: tidspunkt(mottatt, a.sprak) });
});

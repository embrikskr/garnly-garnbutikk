/**
 * Varsling til butikker og Garnly ops.
 * E-post via Resend (RESEND_API_KEY, NOTIFY_FROM), SMS via Twilio (TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM).
 * Mangler nøkler, logges meldingen bare (nyttig i test).
 */
import type { LineItem, StoreRow } from "./types.ts";

/** true når Resend tok imot e-posten. */
export async function sendEmail(to: string, subject: string, html: string, text?: string, replyTo?: string): Promise<boolean> {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("NOTIFY_FROM") ?? "Garnly <ordre@garnly.no>";
  if (!key) { console.log(`[email→${to}] ${subject}\n${text ?? html}`); return false; }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) console.error("Resend feilet:", res.status, await res.text());
  return res.ok;
}

export async function sendSms(to: string, body: string) {
  const sid = Deno.env.get("TWILIO_SID"), token = Deno.env.get("TWILIO_TOKEN"), from = Deno.env.get("TWILIO_FROM");
  if (!sid || !token || !from) { console.log(`[sms→${to}] ${body}`); return; }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${sid}:${token}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!res.ok) console.error("Twilio feilet:", res.status, await res.text());
}

/**
 * Én varelinje i tilbudet, slik butikken plukker den: antall, garn, farge, merke og strekkode.
 * «4 × Tynn Merinoull – 3161 Mellombrun (Sandnes Garn, EAN 7039560720069)». Fargen manglet i
 * e-posten til KreStoffer på den første EU-ordren (#1104, 18.12.2026). REN logikk.
 */
export function tilbudslinje(i: Pick<LineItem, "qty" | "title" | "variant_title" | "brand" | "barcode" | "kit_contents">): string {
  const farge = (i.variant_title ?? "").trim();
  const navn = farge && farge !== "Default Title" ? `${i.title} – ${farge}` : i.title;
  const ekstra = [(i.brand ?? "").trim(), i.barcode ? `EAN ${i.barcode}` : ""].filter(Boolean).join(", ");
  const innhold = i.kit_contents?.length ? ` [${i.kit_contents.join("; ")}]` : "";
  return `${i.qty} × ${navn}${ekstra ? ` (${ekstra})` : ""}${innhold}`;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function notifyStoreOffer(store: StoreRow, orderName: string, items: LineItem[], deadline: Date, links: { accept: string; decline: string }) {
  const deadlineStr = deadline.toLocaleString("nb-NO", { timeZone: "Europe/Oslo", weekday: "short", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  const lines = items.map(tilbudslinje);
  const subject = `Ny Garnly-ordre ${orderName} – svar innen ${deadlineStr}`;
  const text = [
    `Hei ${store.name}!`, "",
    `Dere har fått tilbud om Garnly-ordre ${orderName}:`, ...lines.map((l) => "  • " + l), "",
    `Sjekk at dere har alt på lager, og svar innen ${deadlineStr}.`, "",
    `GODTA:  ${links.accept}`, `AVSLÅ:  ${links.decline}`, "",
    "Svarer dere ikke innen fristen, går ordren videre til neste butikk.",
  ].join("\n");
  const htmlBody = `<p>Hei ${store.name}!</p><p>Dere har fått tilbud om Garnly-ordre <b>${orderName}</b>:</p><ul>${lines.map((l) => `<li>${escHtml(l)}</li>`).join("")}</ul>
<p>Sjekk at dere har alt på lager, og svar innen <b>${deadlineStr}</b>.</p>
<p><a href="${links.accept}" style="background:#5F0B09;color:#F7F2EA;padding:12px 24px;border-radius:10px;text-decoration:none;display:inline-block">Godta ordren</a>
&nbsp; <a href="${links.decline}" style="color:#5F0B09;padding:12px 24px;display:inline-block">Avslå</a></p>
<p style="color:#666">Svarer dere ikke innen fristen, går ordren videre til neste butikk.</p>`;

  // Butikkene svarer normalt i butikkpanelet (butikk.garnly.no). Varsel per tilbud
  // er derfor av som standard, og slås bare på for butikker uten nettbrett.
  if (!store.notify_offers) {
    console.log(`[panel] tilbud til ${store.name} for ${orderName}, ingen e-post/SMS (notify_offers = false)`);
    return;
  }

  const tasks: Promise<unknown>[] = [];
  if ((store.notify_channel === "email" || store.notify_channel === "both") && store.contact_email) tasks.push(sendEmail(store.contact_email, subject, htmlBody, text));
  if ((store.notify_channel === "sms" || store.notify_channel === "both") && store.contact_phone) {
    tasks.push(sendSms(store.contact_phone, `Garnly-ordre ${orderName}: ${lines.join(", ")}. Svar innen ${deadlineStr}. Godta: ${links.accept}`));
  }
  await Promise.all(tasks);
}

export async function notifyOps(subject: string, text: string) {
  const to = Deno.env.get("OPS_EMAIL");
  if (!to) { console.warn("[ops] " + subject + "\n" + text); return; }
  await sendEmail(to, "[Garnly ops] " + subject, `<pre>${text}</pre>`, text);
}

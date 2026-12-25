/**
 * Butikken kobler til selv (058). REN logikk: adressen butikken skriver inn, lenken til WooCommerce og svaret derfra.
 */

/** «butikken.no», «http://www.butikken.no/shop/» → «https://www.butikken.no/shop». Null når det ikke er en nettbutikk ute på nettet. */
export function butikkUrl(inn: unknown): string | null {
  const s = String(inn ?? "").trim();
  if (!s || s.length > 200 || /\s/.test(s)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[\w.-]+:\d/.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port) return null;
  // Vi henter fra adressen på serveren: aldri en IP-adresse eller et navn som bare finnes på et internt nett.
  const vert = u.hostname.toLowerCase();
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(vert)) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|supabase\.co)$/.test(vert)) return null;
  const sti = u.pathname.replace(/\/wp-(admin|login\.php|json).*$/i, "").replace(/\/+$/, "");
  return `https://${vert}${sti}`;
}

export function wooLenke(o: { shopUrl: string; state: string; retur: string; mottak: string }): string {
  const q = new URLSearchParams({ app_name: "Garnly", scope: "read", user_id: o.state, return_url: o.retur, callback_url: o.mottak });
  return `${o.shopUrl}/wc-auth/v1/authorize?${q}`;
}

export interface WooTilbakekall {
  state: string;
  key: string;
  secret: string;
}

/** Svaret fra WooCommerce. Bare en nøkkel med lesetilgang godtas: det er alt vi ber om. */
export function lesTilbakekall(b: unknown): WooTilbakekall | "ugyldig" | "for_mye_tilgang" {
  const r = (b ?? {}) as Record<string, unknown>;
  const { user_id: state, consumer_key: key, consumer_secret: secret } = r;
  if (typeof state !== "string" || typeof key !== "string" || typeof secret !== "string") return "ugyldig";
  if (!/^ck_[\w]{10,100}$/.test(key) || !/^cs_[\w]{10,100}$/.test(secret) || !/^[\w-]{20,100}$/.test(state)) return "ugyldig";
  return r.key_permissions === "read" ? { state, key, secret } : "for_mye_tilgang";
}

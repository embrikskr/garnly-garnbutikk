export type PosSystem = "duell" | "mystore" | "csv" | "manual" | "shopify" | "woocommerce";

export interface StoreRow {
  id: string;
  name: string;
  slug: string;
  pos_system: PosSystem;
  pos_config: Record<string, unknown>;
  shopify_location_id: string | null;
  shipping_sender_id: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  notify_channel: "email" | "sms" | "both";
  /** Varsel per tilbud. Av som standard, butikkene svarer i butikkpanelet. */
  notify_offers: boolean;
  business_hours: Record<string, [string, string] | null>;
  offer_ttl_hours: number;
  safety_stock: number;
  auto_accept: boolean;
  /** Hold av garn butikken har fått tilbud om eller sagt ja til (056). */
  hold_yarn?: boolean;
  /** Svarfristen står stille på helligdager og når butikken har stengt (060). */
  holiday_deadlines?: boolean;
  /** Første og siste dag butikken har stengt (ÅÅÅÅ-MM-DD). Begge eller ingen. */
  closed_from?: string | null;
  closed_to?: string | null;
  last_assigned_at: string | null;
  assigned_count: number;
  timeout_streak: number;
  weight: number;
  active: boolean;
  /** ISO 3166-1 alpha-2, «NO» for de norske (039). Rutingen holder seg innenfor landet. */
  country: string;
  /** Land butikken sender til i tillegg til sitt eget (byggeplan §15c). */
  ship_countries?: string[] | null;
  /** Butikken er selger (042) og gjøres opp i denne valutaen (DKK for KreStoffer). */
  is_seller?: boolean | null;
  settlement_currency?: string | null;
  last_sync_at: string | null;
  last_sync_status: string | null;
  consecutive_sync_failures: number;
}

export interface ProductRow {
  id: string;
  ean: string | null;
  sku: string | null;
  name: string;
  brand: string | null;
  yarn_name: string | null;
  color_code: string | null;
  color_name: string | null;
  shopify_product_id: string | null;
  shopify_variant_id: string | null;
  shopify_inventory_item_id: string | null;
  active: boolean;
  exclude_from_sync: boolean;
}

/** Én lagerrad fra et kassesystem. Adapteren normaliserer alt til dette. */
export interface StockLine {
  ean: string | null;
  sku: string | null;
  name: string | null;
  qty: number;
  /** Kassesystemets egen nøkkel (Duell product_number, Mystore "v:<id>"/"p:<id>"). Brukes av product_aliases. */
  external_id?: string | null;
  /**
   * Garnnavn og farge hver for seg, når kassesystemet har dem (Mystore: produktnavn + fargeopsjon).
   * Brukes av matchsteget garnnavn + fargekode. Uten dem leses de av `name`.
   */
  yarn?: string | null;
  color?: string | null;
  /** Merket kassesystemet oppgir (Mystore: «Farger Filcolana», Duell: leverandør). Bare et filter, aldri en nøkkel. */
  brand?: string | null;
}

export interface LineItem {
  line_item_id: string;
  variant_id: string;
  product_id: string; // Garnly products.id
  qty: number;
  /** Shopifys produktnavn, f.eks. «Merinoull». */
  title: string;
  // Feltene under ble lagt til 30.09.2026, etter at butikken sto med «Merinoull» på kortet
  // og måtte gjette hvilket nøste av tretti. Valgfrie fordi ordrer rutet før den datoen
  // ikke har dem – se _shared/lines.ts og backfill-lines.
  /** Variantnavnet, f.eks. «8581 Dyp skoggrønn». Null for produkter uten varianter. */
  variant_title?: string | null;
  /** Leverandøren (Shopify `vendor`): samme garnnavn og farge kan finnes hos flere (Garnkilden 01.12.2026). */
  brand?: string | null;
  sku?: string | null;
  /** Strekkoden butikken skanner i kassa. */
  barcode?: string | null;
  /** Bare garnpakker: hvilke garn og farger pakken består av (metafelt garnly.garn_innhold). */
  kit_contents?: string[];
  /** Linjesum inkl. mva etter rabatt, i butikkens valuta. Grunnlag for oppgjør. */
  amount_inc_vat?: number;
  /** Mva-beløpet i linjesummen over. */
  vat_amount?: number;
}

export interface RoutingGroupRow {
  id: string;
  routing_order_id: string;
  group_no: number;
  line_items: LineItem[];
  shopify_fulfillment_order_id: string | null;
  status: "routing" | "assigned" | "fulfilled" | "escalated" | "cancelled" | "resplit" | "archived";
  assigned_store_id: string | null;
}

export interface OfferRow {
  id: string;
  routing_group_id: string;
  store_id: string;
  sequence_no: number;
  status: "pending" | "offered" | "accepted" | "declined" | "declined_stock" | "expired" | "cancelled";
  token_hash: string | null;
  offered_at: string | null;
  deadline_at: string | null;
}

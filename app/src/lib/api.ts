import { supabase } from "./supabase";

export type Category = "integratori" | "cosmesi" | "dispositivi" | "infanzia" | "igiene" | "alimenti" | "erboristeria" | "veterinaria";
export interface Offer {
  offer_id: string; product_id: string; ean: string; name: string; brand: string | null; category: Category | null; image_url: string | null;
  info: [string, string][]; lot_code: string; expiry_date: string; expiry_precision: "day" | "month";
  price_cents: number; full_price_cents: number; lowest_30d_cents: number | null; available: number;
  business_id: string; business_name: string; business_kind: string; address: string; city: string;
  lat: number | null; lng: number | null; pickup_hours: string; distance_km: number | null;
}
export interface Shop { business_id: string; name: string; kind: string; address: string; city: string; lat: number | null; lng: number | null; pickup_hours: string; offers: number; distance_km: number | null }
export type OrderStatus = "pending_payment" | "reserved" | "ready" | "collected" | "cancelled" | "expired" | "payment_failed";
export interface Order {
  id: string; number: number; pickup_code: string; status: OrderStatus; total_cents: number; created_at: string;
  pickup_deadline: string | null; payment_deadline: string; cancel_reason: string | null; business_id: string;
  businesses: { display_name: string; address: string; city: string; pickup_hours: string } | null;
  order_items: { product_name: string; quantity: number; unit_price_cents: number; full_price_cents: number; expiry_date: string }[];
}

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(friendly(error.message));
  return data as T;
}

export async function callFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") msg = (await ctx.json()).error ?? msg;
    } catch { /* risposta non JSON */ }
    throw new Error(friendly(msg));
  }
  return data as T;
}

const friendly = (m: string) => (/Network request failed|Failed to fetch/i.test(m) ? "Connessione assente: riprova." : m);

export function searchOffers(p: { lat?: number; lng?: number; radiusKm?: number; category?: Category | null; q?: string; business?: string; ids?: string[]; offset?: number }) {
  return rpc<Offer[]>("search_offers", {
    p_lat: p.lat ?? null, p_lng: p.lng ?? null, p_radius_km: p.radiusKm ?? 25, p_category: p.category ?? null, p_q: p.q || null,
    p_business: p.business ?? null, p_ids: p.ids ?? null, p_limit: 40, p_offset: p.offset ?? 0,
  });
}

export const euro = (c: number) => (c / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
export const discount = (o: { price_cents: number; full_price_cents: number }) => Math.round((1 - o.price_cents / o.full_price_cents) * 100);
export const expiryText = (d: string, precision: "day" | "month") => {
  const dt = new Date(d + "T12:00:00");
  return precision === "month" ? dt.toLocaleDateString("it-IT", { month: "long", year: "numeric" }) : dt.toLocaleDateString("it-IT");
};
export const dateTime = (d: string) => new Date(d).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const km = (d: number | null) => (d === null ? "" : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1).replace(".", ",")} km`);

export const CATEGORIES: { key: Category; label: string }[] = [
  { key: "integratori", label: "Integratori" }, { key: "cosmesi", label: "Cosmesi" }, { key: "igiene", label: "Igiene" },
  { key: "infanzia", label: "Infanzia" }, { key: "dispositivi", label: "Dispositivi" }, { key: "alimenti", label: "Alimenti" },
  { key: "erboristeria", label: "Erboristeria" }, { key: "veterinaria", label: "Veterinaria" },
];
export const STATUS: Record<OrderStatus, { label: string; tone: "ok" | "lav" | "muted" | "bad" }> = {
  pending_payment: { label: "Pagamento in corso", tone: "muted" }, reserved: { label: "Prenotato · in preparazione", tone: "lav" },
  ready: { label: "Pronto per il ritiro", tone: "ok" }, collected: { label: "Ritirato", tone: "muted" },
  cancelled: { label: "Annullato", tone: "bad" }, expired: { label: "Scaduto, non ritirato", tone: "bad" }, payment_failed: { label: "Pagamento non riuscito", tone: "bad" },
};

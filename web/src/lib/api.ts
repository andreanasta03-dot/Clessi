import { supabase } from "./supabase";

export type Category = "integratori" | "cosmesi" | "dispositivi" | "infanzia" | "igiene" | "alimenti" | "erboristeria" | "veterinaria" | "medicinale";
export type OrderStatus = "pending_payment" | "reserved" | "ready" | "collected" | "cancelled" | "expired" | "payment_failed";

export interface Business {
  id: string; kind: string; legal_name: string; display_name: string; vat_number: string; owner_name: string;
  email: string | null; phone: string | null; address: string; city: string; postal_code: string | null; province: string | null;
  lat: number | null; lng: number | null; pickup_hours: string; status: "pending" | "approved" | "suspended" | "rejected";
  status_note: string | null; stripe_account_id: string | null; stripe_charges_enabled: boolean; stripe_payouts_enabled: boolean;
  created_at: string;
}
export interface Product { id: string; ean: string; name: string; brand: string | null; category: Category | null; is_medicine: boolean; image_url: string | null; reviewed: boolean }
export interface Offer { id: string; lot_id: string; price_cents: number; full_price_cents: number; lowest_30d_cents: number | null; max_quantity: number | null; status: "active" | "paused" | "sold_out" | "withdrawn" }
export interface Lot {
  id: string; product_id: string; lot_code: string; expiry_date: string; expiry_precision: "day" | "month";
  quantity: number; reserved: number; list_price_cents: number | null; cost_cents: number | null; last_seen_at: string;
  products: Product; offers: Offer | Offer[] | null;
}
export interface OrderItem { product_name: string; lot_code: string; expiry_date: string; quantity: number; unit_price_cents: number }
export interface Order {
  id: string; number: number; pickup_code: string; customer_name: string | null; business_id: string; status: OrderStatus;
  total_cents: number; commission_cents: number; payment_deadline: string; pickup_deadline: string | null;
  created_at: string; ready_at: string | null; collected_at: string | null; cancel_reason: string | null; stripe_sync_error: string | null;
  order_items: OrderItem[];
}

/** Funzione del database (le regole d'accesso valgono per l'utente collegato). */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(cleanError(error.message));
  return data as T;
}

/** Funzione server (Stripe, notifiche): risponde { error } con un messaggio leggibile. */
export async function callFn<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") msg = (await ctx.json()).error ?? msg;
    } catch { /* risposta non JSON */ }
    throw new Error(cleanError(msg));
  }
  return data as T;
}

function cleanError(m: string) {
  if (/permission denied|42501/i.test(m)) return "Non hai i permessi per questa operazione.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Connessione assente: riprova tra poco.";
  return m;
}

export const offerOf = (l: Lot): Offer | null => (Array.isArray(l.offers) ? l.offers[0] ?? null : l.offers);

// ---------------------------------------------------------------------------
// Formati
// ---------------------------------------------------------------------------
export const euro = (c: number | null | undefined) =>
  c === null || c === undefined ? "—" : (c / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
export const toCents = (s: string): number | null => {
  const n = Number(s.replace(/[€\s]/g, "").replace(/\./g, "").replace(",", "."));
  return isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};
export const centsInput = (c: number | null | undefined) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
export const date = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("it-IT") : "—");
export const dateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
export const expiryLabel = (l: Pick<Lot, "expiry_date" | "expiry_precision">) =>
  l.expiry_precision === "month"
    ? new Date(l.expiry_date + "T12:00:00").toLocaleDateString("it-IT", { month: "2-digit", year: "numeric" })
    : date(l.expiry_date);
export const daysTo = (d: string) => {
  const t = new Date(); t.setHours(12, 0, 0, 0);
  return Math.round((new Date(d + "T12:00:00").getTime() - t.getTime()) / 864e5);
};
export const isoIn = (days: number) => {
  const d = new Date(); d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: "In attesa di pagamento", reserved: "Da preparare", ready: "Pronto al ritiro", collected: "Ritirato",
  cancelled: "Annullato", expired: "Scaduto", payment_failed: "Pagamento non riuscito",
};
export const CATEGORY_LABEL: Record<Category, string> = {
  integratori: "Integratori", cosmesi: "Cosmesi", dispositivi: "Dispositivi", infanzia: "Infanzia", igiene: "Igiene",
  alimenti: "Alimenti", erboristeria: "Erboristeria", veterinaria: "Veterinaria", medicinale: "Medicinale",
};
export const BUSINESS_STATUS: Record<Business["status"], string> = {
  pending: "In verifica", approved: "Attivo", suspended: "Sospeso", rejected: "Non approvato",
};

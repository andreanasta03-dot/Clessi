// Strumenti comuni alle funzioni server di Clessi (Supabase Edge Functions, Deno).
import Stripe from "npm:stripe@16.12.0";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const env = (k: string, required = true): string => {
  const v = Deno.env.get(k) ?? "";
  if (required && !v) throw new Error(`Variabile d'ambiente mancante: ${k}`);
  return v;
};

export const stripe = new Stripe(env("STRIPE_SECRET_KEY"), {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});
export const cryptoProvider = Stripe.createSubtleCryptoProvider();

// Origini web ammesse (area farmacia, pannello). L'app mobile non usa CORS.
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const ok = ALLOWED.length === 0 || ALLOWED.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? (origin || "*") : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

/** Errore da mostrare all'utente così com'è (messaggi del database in italiano). */
export function fail(req: Request, e: unknown, status = 400): Response {
  const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
  console.error(msg);
  return json(req, { error: msg }, status);
}

/** Client che agisce come l'utente che chiama: valgono le sue regole di accesso. */
export function userClient(req: Request): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}

/** Client di servizio: solo per le funzioni "service_" e per l'amministrazione. */
export const admin: SupabaseClient = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

export async function requireUser(req: Request) {
  const { data, error } = await userClient(req).auth.getUser();
  if (error || !data.user) throw Object.assign(new Error("Accedi per continuare"), { status: 401 });
  return data.user;
}

export async function rpc<T = unknown>(client: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function handler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
    if (req.method !== "POST") return json(req, { error: "Metodo non consentito" }, 405);
    try {
      return await fn(req);
    } catch (e) {
      return fail(req, e, (e as { status?: number })?.status ?? 400);
    }
  };
}

/** Sblocca un pagamento non ancora addebitato; se Stripe non risponde lo segna da riprovare. */
export async function releasePayment(orderId: string, pi: string | null | undefined) {
  if (!pi) return;
  try {
    const cur = await stripe.paymentIntents.retrieve(pi);
    if (["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action", "processing"].includes(cur.status)) {
      await stripe.paymentIntents.cancel(pi);
    }
  } catch (e) {
    await admin.rpc("service_set_stripe_error", { p_order: orderId, p_error: `Sblocco non riuscito: ${(e as Error).message}` });
  }
}

/** Notifica push (Expo) al cliente dell'ordine. Non blocca mai l'operazione principale. */
export async function pushToCustomer(orderId: string, title: string, body: string) {
  try {
    const { data } = await admin.rpc("service_order_contacts", { p_order: orderId });
    const tokens = ((data ?? []) as { push_token: string | null }[]).map((r) => r.push_token).filter(Boolean);
    if (!tokens.length) return;
    await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokens.map((to) => ({ to, title, body, sound: "default", data: { orderId } }))),
    });
  } catch (e) {
    console.error("push", e);
  }
}

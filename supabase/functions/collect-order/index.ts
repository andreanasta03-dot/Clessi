// Ritiro al banco: il negozio legge il QR (o scrive il codice), Clessi addebita la carta
// e registra la consegna. Se l'addebito non riesce, l'ordine resta aperto.
// Corpo: { code, confirm?: boolean }  — senza confirm restituisce solo l'anteprima dell'ordine.
import { admin, handler, json, requireUser, rpc, stripe, userClient } from "../_shared/common.ts";

type Pickup = { order_id: string; number: number; customer_name: string; total_cents: number; payment_intent: string | null; items: unknown[] };

Deno.serve(handler(async (req) => {
  await requireUser(req);
  const { code, confirm } = await req.json();
  const order = await rpc<Pickup>(userClient(req), "lookup_pickup", { p_code: code });
  if (!confirm) return json(req, { order });
  if (!order.payment_intent) throw new Error("Pagamento non trovato per questo ordine");

  const pi = await stripe.paymentIntents.retrieve(order.payment_intent);
  if (pi.status === "requires_capture") {
    await stripe.paymentIntents.capture(pi.id, {}, { idempotencyKey: `capture-${order.order_id}` });
  } else if (pi.status !== "succeeded") {
    throw new Error("La carta del cliente non risulta bloccata: non consegnare il prodotto e contatta Clessi.");
  }
  await rpc(admin, "service_complete_pickup", { p_order: order.order_id });
  return json(req, { ok: true, order });
}));

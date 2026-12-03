// Annulla un ordine (cliente, negozio o Clessi) e sblocca l'importo sulla carta.
// Corpo: { order_id, reason? }
import { handler, json, pushToCustomer, releasePayment, requireUser, rpc, userClient } from "../_shared/common.ts";

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { order_id, reason } = await req.json();
  const client = userClient(req);
  const { data: before } = await client.from("orders").select("customer_id").eq("id", order_id).maybeSingle();
  const pi = await rpc<string | null>(client, "cancel_order", { p_order: order_id, p_reason: reason ?? null });
  await releasePayment(order_id, pi);
  if (before && before.customer_id !== user.id) {
    await pushToCustomer(order_id, "Ordine annullato", "Il negozio ha annullato la prenotazione. L'importo è stato sbloccato.");
  }
  return json(req, { ok: true });
}));

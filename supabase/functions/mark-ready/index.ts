// Il negozio segna l'ordine come pronto; il cliente riceve una notifica.
// Corpo: { order_id }
import { handler, json, pushToCustomer, requireUser, rpc, userClient } from "../_shared/common.ts";

Deno.serve(handler(async (req) => {
  await requireUser(req);
  const { order_id } = await req.json();
  await rpc(userClient(req), "mark_ready", { p_order: order_id });
  await pushToCustomer(order_id, "Pronto per il ritiro", "Il tuo ordine Clessi ti aspetta in negozio. Mostra il QR al banco.");
  return json(req, { ok: true });
}));

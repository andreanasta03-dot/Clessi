// Elimina l'account del cliente (obbligatorio per App Store e Google Play).
// Annulla prima le prenotazioni aperte e sblocca gli importi.
// Gli ordini già ritirati restano, senza collegamento alla persona, per gli obblighi fiscali del negozio.
import { admin, handler, json, releasePayment, requireUser } from "../_shared/common.ts";

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { data: members } = await admin.from("business_members").select("business_id").eq("user_id", user.id).eq("role", "owner");
  if (members && members.length) throw new Error("Sei titolare di un negozio: scrivi a Clessi per chiudere l'attività prima di eliminare l'account.");
  const { data } = await admin.rpc("service_cancel_open_orders", { p_user: user.id });
  for (const o of (data ?? []) as { order_id: string; payment_intent: string | null }[]) await releasePayment(o.order_id, o.payment_intent);
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw new Error(error.message);
  return json(req, { ok: true });
}));

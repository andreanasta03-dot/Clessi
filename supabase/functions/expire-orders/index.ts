// Lavoro automatico ogni 5 minuti (vedi supabase/schedules.sql):
//  - ordini non pagati in tempo o non ritirati entro 48 ore → scaduti, importo sbloccato
//  - offerte con scadenza ormai sotto i 30 giorni → tolte dalla vetrina
// Protetto da CRON_SECRET nell'intestazione Authorization.
import { admin, env, pushToCustomer, releasePayment } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.headers.get("Authorization") !== `Bearer ${env("CRON_SECRET")}`) return new Response("non autorizzato", { status: 401 });
  const { data, error } = await admin.rpc("service_expire_due");
  if (error) return new Response(error.message, { status: 500 });
  const due = (data ?? []) as { order_id: string; payment_intent: string | null }[];
  for (const o of due) {
    await releasePayment(o.order_id, o.payment_intent);
    if (o.payment_intent) await pushToCustomer(o.order_id, "Prenotazione scaduta", "Non è stata ritirata in tempo: l'importo è stato sbloccato.");
  }
  const { data: withdrawn } = await admin.rpc("service_withdraw_out_of_window");
  return new Response(JSON.stringify({ expired: due.length, withdrawn }), { headers: { "Content-Type": "application/json" } });
});

// Messaggi da Stripe: carta bloccata, pagamento fallito, stato dei conti dei negozi.
// Configurare in Stripe due endpoint verso questa funzione:
//  - eventi dell'account Clessi  → STRIPE_WEBHOOK_SECRET
//  - eventi dei conti collegati (Connect) → STRIPE_CONNECT_WEBHOOK_SECRET
import { admin, cryptoProvider, pushToCustomer, stripe } from "../_shared/common.ts";
import type Stripe from "npm:stripe@16.12.0";

const SECRETS = [Deno.env.get("STRIPE_WEBHOOK_SECRET"), Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET")].filter(Boolean) as string[];

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  let event: Stripe.Event | null = null;
  for (const secret of SECRETS) {
    try {
      event = await stripe.webhooks.constructEventAsync(body, sig ?? "", secret, undefined, cryptoProvider);
      break;
    } catch { /* prova il segreto successivo */ }
  }
  if (!event) return new Response("firma non valida", { status: 400 });

  // Ogni evento una sola volta
  const { error: dup } = await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  if (dup) return new Response("già elaborato", { status: 200 });

  try {
    switch (event.type) {
      case "payment_intent.amount_capturable_updated": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const { data: orderId } = await admin.rpc("service_payment_held", { p_pi: pi.id });
        if (orderId) await pushToCustomer(orderId as string, "Prenotazione confermata", "Hai 48 ore per ritirare. L'addebito avviene al banco.");
        break;
      }
      case "payment_intent.payment_failed":
      case "payment_intent.canceled": {
        const pi = event.data.object as Stripe.PaymentIntent;
        await admin.rpc("service_payment_failed", { p_pi: pi.id });
        break;
      }
      case "account.updated": {
        const acct = event.data.object as Stripe.Account;
        await admin.rpc("service_update_stripe_status", {
          p_account: acct.id, p_charges: acct.charges_enabled, p_payouts: acct.payouts_enabled,
        });
        break;
      }
    }
  } catch (e) {
    // Si cancella il segno di "elaborato" così Stripe può riprovare
    await admin.from("stripe_events").delete().eq("id", event.id);
    console.error(e);
    return new Response("errore", { status: 500 });
  }
  return new Response("ok", { status: 200 });
});

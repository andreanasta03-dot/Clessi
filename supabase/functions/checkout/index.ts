// Prenotazione con pagamento: crea l'ordine (pezzi bloccati) e il pagamento Stripe.
// La carta viene solo bloccata (capture manuale); l'addebito avviene al ritiro (collect-order).
// Corpo: { items: [{ offer_id, quantity }] }
// Risposta: { order_id, pickup_code, total_cents, client_secret, publishable_key }
import { admin, env, handler, json, requireUser, rpc, stripe, userClient } from "../_shared/common.ts";

type Created = { order_id: string; pickup_code: string; total_cents: number; commission_cents: number; stripe_account_id: string; business_name: string };

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { items } = await req.json();
  const order = await rpc<Created>(userClient(req), "create_order", { p_items: items });

  try {
    const pi = await stripe.paymentIntents.create({
      amount: order.total_cents,
      currency: "eur",
      capture_method: "manual",                       // blocca, non addebita
      automatic_payment_methods: { enabled: true },
      application_fee_amount: order.commission_cents, // commissione Clessi
      on_behalf_of: order.stripe_account_id,          // il venditore è il negozio
      transfer_data: { destination: order.stripe_account_id },
      description: `Clessi · ritiro da ${order.business_name}`,
      statement_descriptor_suffix: "CLESSI",
      receipt_email: user.email ?? undefined,
      metadata: { order_id: order.order_id, pickup_code: order.pickup_code },
    }, { idempotencyKey: `order-${order.order_id}` });

    await rpc(admin, "service_attach_payment_intent", { p_order: order.order_id, p_pi: pi.id });
    return json(req, {
      order_id: order.order_id,
      pickup_code: order.pickup_code,
      total_cents: order.total_cents,
      client_secret: pi.client_secret,
      publishable_key: env("STRIPE_PUBLISHABLE_KEY", false) || undefined,
    });
  } catch (e) {
    await admin.rpc("service_release_order", { p_order: order.order_id, p_reason: "Pagamento non avviato" });
    throw new Error("Il pagamento non è partito. Riprova tra poco.", { cause: e });
  }
}));

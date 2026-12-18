// Pagamenti del negozio con Stripe Connect (Express).
// Corpo: { business_id, action: "onboard" | "dashboard" | "refresh", return_url }
//  onboard   → link alla procedura guidata di Stripe (dati, documento, IBAN)
//  dashboard → link alla dashboard Stripe del negozio (versamenti, documenti)
//  refresh   → rilegge lo stato da Stripe
import { admin, handler, json, requireUser, rpc, stripe, userClient } from "../_shared/common.ts";

Deno.serve(handler(async (req) => {
  await requireUser(req);
  const { business_id, action, return_url } = await req.json();
  // Solo il titolare (o Clessi): la lettura con le regole dell'utente lo verifica
  const client = userClient(req);
  const { data: b, error } = await client.from("businesses").select("*").eq("id", business_id).maybeSingle();
  if (error || !b) throw new Error("Negozio non trovato");
  const owner = await rpc<boolean>(client, "is_owner", { b: business_id });
  const isAdmin = await rpc<boolean>(client, "is_admin");
  if (!owner && !isAdmin) throw new Error("Solo il titolare gestisce i pagamenti");

  let account = b.stripe_account_id as string | null;
  if (!account) {
    const a = await stripe.accounts.create({
      type: "express",
      country: "IT",
      email: b.email ?? undefined,
      // forma giuridica (ditta individuale o società), documenti e IBAN li chiede Stripe nella procedura guidata
      business_profile: { name: b.display_name, mcc: b.kind === "farmacia" ? "5912" : "5499", product_description: "Vendita con ritiro in negozio tramite Clessi" },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      settings: { payouts: { schedule: { interval: "weekly", weekly_anchor: "monday" } } },
      metadata: { business_id },
    }, { idempotencyKey: `acct-${business_id}` });
    account = a.id;
    await rpc(admin, "service_set_stripe_account", { p_business: business_id, p_account: account });
  }

  if (action === "dashboard") {
    const l = await stripe.accounts.createLoginLink(account);
    return json(req, { url: l.url });
  }
  if (action === "refresh") {
    const a = await stripe.accounts.retrieve(account);
    await rpc(admin, "service_update_stripe_status", { p_account: account, p_charges: a.charges_enabled, p_payouts: a.payouts_enabled });
    return json(req, { charges_enabled: a.charges_enabled, payouts_enabled: a.payouts_enabled, requirements: a.requirements?.currently_due ?? [] });
  }
  const link = await stripe.accountLinks.create({
    account,
    type: "account_onboarding",
    refresh_url: return_url,
    return_url,
  });
  return json(req, { url: link.url });
}));

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { callFn, date, rpc } from "../lib/api";
import { Alert, Badge, Card, Page, useAction, useLoad } from "../components/ui";

interface Member { user_id: string; email: string; full_name: string | null; role: "owner" | "staff"; created_at: string }

export default function Impostazioni() {
  const { business, role, reload, session } = useSession();
  const owner = role === "owner";
  const [f, setF] = useState({ display_name: "", email: "", phone: "", address: "", city: "", postal_code: "", province: "", pickup_hours: "" });
  const [saved, setSaved] = useState(false);
  const [invite, setInvite] = useState("");
  const save = useAction(); const pay = useAction(); const team = useAction();
  const members = useLoad(() => rpc<Member[]>("business_team", { p_business: business!.id }), [business?.id]);
  const [stripeInfo, setStripeInfo] = useState<string[] | null>(null);

  useEffect(() => {
    if (!business) return;
    setF({ display_name: business.display_name, email: business.email ?? "", phone: business.phone ?? "", address: business.address, city: business.city,
      postal_code: business.postal_code ?? "", province: business.province ?? "", pickup_hours: business.pickup_hours });
  }, [business]);

  // Ritorno dalla procedura Stripe: rilegge lo stato
  useEffect(() => {
    if (!business?.stripe_account_id || !owner || !window.location.hash.includes("stripe=1")) return;
    pay.run(async () => {
      const r = await callFn<{ requirements: string[] }>("stripe-connect", { business_id: business.id, action: "refresh" });
      setStripeInfo(r.requirements); await reload();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setSaved(false); setF({ ...f, [k]: e.target.value }); };
  const submit = (e: React.FormEvent) => { e.preventDefault(); save.run(async () => {
    const { error } = await supabase.from("businesses").update({ ...f, email: f.email || null, phone: f.phone || null, province: f.province.toUpperCase() }).eq("id", business!.id);
    if (error) throw new Error(error.message);
    await reload(); setSaved(true);
  }); };

  const stripe = (action: "onboard" | "refresh" | "dashboard") => pay.run(async () => {
    const ret = window.location.origin + window.location.pathname + "#/impostazioni?stripe=1";
    const r = await callFn<{ url?: string; requirements?: string[] }>("stripe-connect", { business_id: business!.id, action, return_url: ret });
    if (r.url) window.location.href = r.url;
    else { setStripeInfo(r.requirements ?? []); await reload(); }
  });

  const add = (e: React.FormEvent) => { e.preventDefault(); team.run(async () => {
    await rpc("add_member", { p_business: business!.id, p_email: invite, p_role: "staff" });
    setInvite(""); members.reload();
  }); };
  const remove = (m: Member) => team.run(async () => {
    if (!window.confirm(`Togliere ${m.email} dal negozio?`)) return;
    const { error } = await supabase.from("business_members").delete().eq("business_id", business!.id).eq("user_id", m.user_id);
    if (error) throw new Error(error.message);
    members.reload();
  });

  if (!business) return null;
  const payOk = business.stripe_charges_enabled && business.stripe_payouts_enabled;

  return (
    <Page title="Impostazioni" actions={<Link className="btn btn-ghost" to="/nuovo-negozio">Aggiungi un altro negozio</Link>}>
      <Card title="Pagamenti">
        <p>Clessi usa <strong>Stripe</strong> per incassare: la carta del cliente viene bloccata alla prenotazione e addebitata al ritiro; il denaro arriva sul conto del negozio ogni lunedì, al netto della commissione.</p>
        <div className="row">
          {payOk ? <Badge tone="ok">Pagamenti attivi</Badge> : business.stripe_account_id ? <Badge tone="warn">Configurazione da completare</Badge> : <Badge>Non configurati</Badge>}
        </div>
        {stripeInfo && stripeInfo.length > 0 && <Alert kind="warn">Stripe chiede ancora: {stripeInfo.join(", ")}.</Alert>}
        {pay.error && <Alert kind="error">{pay.error}</Alert>}
        {owner ? (
          <div className="row">
            {!payOk && <button className="btn" disabled={pay.busy} onClick={() => stripe("onboard")}>{business.stripe_account_id ? "Completa la configurazione" : "Attiva i pagamenti"}</button>}
            {business.stripe_account_id && <button className="btn btn-ghost" disabled={pay.busy} onClick={() => stripe("refresh")}>Aggiorna stato</button>}
            {business.stripe_account_id && <button className="btn btn-ghost" disabled={pay.busy} onClick={() => stripe("dashboard")}>Apri Stripe</button>}
          </div>
        ) : <p className="muted small">Solo il titolare può configurare i pagamenti.</p>}
        <p className="muted small">Ti serviranno: documento del legale rappresentante, IBAN del negozio, dati dell'attività. Ci vogliono circa 10 minuti.</p>
      </Card>

      <Card title="Dati del negozio">
        <form onSubmit={submit} className="form-grid">
          <label>Nome mostrato ai clienti<input required value={f.display_name} onChange={set("display_name")} disabled={!owner} /></label>
          <label>Orari di ritiro<input value={f.pickup_hours} onChange={set("pickup_hours")} disabled={!owner} /></label>
          <label className="span2">Indirizzo<input required value={f.address} onChange={set("address")} disabled={!owner} /></label>
          <label>Città<input required value={f.city} onChange={set("city")} disabled={!owner} /></label>
          <label>CAP<input value={f.postal_code} onChange={set("postal_code")} disabled={!owner} /></label>
          <label>Provincia<input value={f.province} onChange={set("province")} maxLength={2} disabled={!owner} /></label>
          <label>Email<input type="email" value={f.email} onChange={set("email")} disabled={!owner} /></label>
          <label>Telefono<input value={f.phone} onChange={set("phone")} disabled={!owner} /></label>
          <div className="span2 muted small">Ragione sociale: {business.legal_name} · P. IVA {business.vat_number} · registrato il {date(business.created_at)}. Per cambiarli scrivi a Clessi.</div>
          {save.error && <div className="span2"><Alert kind="error">{save.error}</Alert></div>}
          {saved && <div className="span2"><Alert kind="ok">Salvato.</Alert></div>}
          {owner && <div className="span2"><button className="btn" disabled={save.busy}>Salva</button></div>}
        </form>
      </Card>

      <Card title="Colleghi">
        <p className="muted small">I colleghi possono importare il magazzino, gestire la vetrina, gli ordini e i ritiri. Pagamenti e dati del negozio restano al titolare.</p>
        <ul className="members">
          {(members.data ?? []).map((m) => (
            <li key={m.user_id}>
              <span><strong>{m.full_name || m.email}</strong> <span className="muted small">{m.email}</span></span>
              <span className="row"><Badge tone={m.role === "owner" ? "lav" : "neutral"}>{m.role === "owner" ? "Titolare" : "Collega"}</Badge>
                {owner && m.user_id !== session?.user.id && <button className="btn-small danger" onClick={() => remove(m)}>Togli</button>}</span>
            </li>
          ))}
        </ul>
        {owner && (
          <form className="row" onSubmit={add}>
            <input type="email" required placeholder="email del collega" value={invite} onChange={(e) => setInvite(e.target.value)} />
            <button className="btn" disabled={team.busy}>Aggiungi</button>
          </form>
        )}
        <p className="muted small">Il collega deve prima creare un account da questa stessa pagina (“Registra il tuo negozio” → crea account), senza registrare un nuovo negozio.</p>
        {team.error && <Alert kind="error">{team.error}</Alert>}
      </Card>
    </Page>
  );
}

import { useSession } from "../lib/session";
import { callFn, euro, rpc } from "../lib/api";
import { Alert, Card, Empty, Page, Spinner, Stat, useAction, useLoad } from "../components/ui";

interface Month { month: string; orders: number; gross_cents: number; commission_cents: number; net_cents: number }

export default function Incassi() {
  const { business, role } = useSession();
  const data = useLoad(() => rpc<Month[]>("business_earnings", { p_business: business!.id }), [business?.id]);
  const { busy, error, run } = useAction();
  const months = data.data ?? [];
  const tot = months.reduce((a, m) => ({ g: a.g + Number(m.gross_cents), c: a.c + Number(m.commission_cents), n: a.n + Number(m.net_cents), o: a.o + m.orders }), { g: 0, c: 0, n: 0, o: 0 });

  const dashboard = () => run(async () => {
    const r = await callFn<{ url: string }>("stripe-connect", { business_id: business!.id, action: "dashboard" });
    window.open(r.url, "_blank", "noopener");
  });

  return (
    <Page title="Incassi" sub="I pagamenti arrivano sul conto del negozio tramite Stripe, ogni lunedì, già al netto della commissione Clessi."
      actions={role === "owner" && business?.stripe_account_id ? <button className="btn btn-ghost" disabled={busy} onClick={dashboard}>Versamenti e fatture su Stripe</button> : undefined}>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="stats">
        <Stat label="Venduto con Clessi" value={euro(tot.g)} hint={`${tot.o} ordini ritirati`} />
        <Stat label="Commissione Clessi" value={euro(tot.c)} />
        <Stat label="Netto per il negozio" value={euro(tot.n)} tone="ok" />
      </div>
      <Card title="Mese per mese">
        {!data.data ? <Spinner /> : months.length === 0 ? <Empty>Ancora nessun ordine ritirato.</Empty> : (
          <table>
            <thead><tr><th>Mese</th><th className="num">Ordini</th><th className="num">Venduto</th><th className="num">Commissione</th><th className="num">Netto</th></tr></thead>
            <tbody>{months.map((m) => (
              <tr key={m.month}>
                <td>{new Date(m.month + "T12:00:00").toLocaleDateString("it-IT", { month: "long", year: "numeric" })}</td>
                <td className="num">{m.orders}</td><td className="num">{euro(Number(m.gross_cents))}</td>
                <td className="num">{euro(Number(m.commission_cents))}</td><td className="num"><strong>{euro(Number(m.net_cents))}</strong></td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p className="muted small">La commissione Clessi viene fatturata a parte ogni mese. Il venduto è comprensivo di IVA, che resta a carico del negozio come per ogni vendita.</p>
      </Card>
    </Page>
  );
}

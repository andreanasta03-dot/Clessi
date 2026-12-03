import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { callFn, date, dateTime, euro, STATUS_LABEL, type Order, type OrderStatus } from "../lib/api";
import { Alert, Badge, Card, Empty, Page, Spinner, useAction, useLoad } from "../components/ui";

const TABS: { key: string; label: string; statuses: OrderStatus[] }[] = [
  { key: "aperti", label: "Da gestire", statuses: ["reserved", "ready"] },
  { key: "ritirati", label: "Ritirati", statuses: ["collected"] },
  { key: "chiusi", label: "Annullati e scaduti", statuses: ["cancelled", "expired", "payment_failed"] },
];

export default function Ordini() {
  const { business } = useSession();
  const [tab, setTab] = useState(TABS[0]);
  const { busy, error, run } = useAction();
  const orders = useLoad(async () => {
    const { data, error } = await supabase.from("orders").select("*, order_items(*)").eq("business_id", business!.id)
      .in("status", tab.statuses).order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return data as Order[];
  }, [business?.id, tab.key]);

  // Aggiornamento automatico ogni 30 secondi
  useEffect(() => { const t = setInterval(orders.reload, 30000); return () => clearInterval(t); }, [orders.reload]);

  const ready = (o: Order) => run(async () => { await callFn("mark-ready", { order_id: o.id }); orders.reload(); });
  const cancel = (o: Order) => run(async () => {
    const reason = window.prompt("Perché annulli l'ordine? Il cliente riceverà una notifica e l'importo verrà sbloccato.", "Prodotto non più disponibile");
    if (reason === null) return;
    await callFn("cancel-order", { order_id: o.id, reason });
    orders.reload();
  });

  return (
    <Page title="Ordini" sub="Prepara i prodotti prenotati e segnali come pronti: il cliente riceve una notifica. L'addebito avviene solo al ritiro."
      actions={<Link className="btn" to="/ritiro">Ritiro al banco</Link>}>
      <div className="seg">{TABS.map((t) => <button key={t.key} className={tab.key === t.key ? "on" : ""} onClick={() => setTab(t)}>{t.label}</button>)}</div>
      {error && <Alert kind="error">{error}</Alert>}
      {orders.error && <Alert kind="error">{orders.error}</Alert>}
      {!orders.data ? <Spinner /> : orders.data.length === 0 ? <Card><Empty>Nessun ordine qui.</Empty></Card> : (
        <div className="orders">
          {orders.data.map((o) => (
            <Card key={o.id} className="order">
              <div className="row spread">
                <div><strong>Ordine C-{o.number}</strong> · {o.customer_name ?? "Cliente"}<div className="muted small">{dateTime(o.created_at)}</div></div>
                <Badge tone={o.status === "ready" ? "ok" : o.status === "reserved" ? "lav" : o.status === "collected" ? "neutral" : "bad"}>{STATUS_LABEL[o.status]}</Badge>
              </div>
              <ul className="items">
                {o.order_items.map((i, k) => <li key={k}><span>{i.quantity} × {i.product_name}</span><span className="muted small">lotto {i.lot_code || "—"} · scad. {date(i.expiry_date)}</span></li>)}
              </ul>
              <div className="row spread">
                <div><strong>{euro(o.total_cents)}</strong>
                  {(o.status === "reserved" || o.status === "ready") && o.pickup_deadline && <span className="muted small"> · ritiro entro {dateTime(o.pickup_deadline)}</span>}
                  {o.cancel_reason && <span className="muted small"> · {o.cancel_reason}</span>}
                </div>
                <div className="row">
                  {o.status === "reserved" && <button className="btn-small" disabled={busy} onClick={() => ready(o)}>Pronto per il ritiro</button>}
                  {(o.status === "reserved" || o.status === "ready") && <button className="btn-small danger" disabled={busy} onClick={() => cancel(o)}>Annulla</button>}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Page>
  );
}

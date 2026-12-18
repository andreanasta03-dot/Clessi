import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { CATEGORY_LABEL, daysTo, euro, expiryLabel, offerOf, rpc, type Lot } from "../lib/api";
import { Alert, Badge, Card, Empty, Page, Spinner, Stat, useLoad } from "../components/ui";

type Bucket = "scaduti" | "entro_30_giorni" | "da_1_a_6_mesi" | "oltre_6_mesi";
const BUCKETS: { key: Bucket; label: string; hint: string; tone?: "bad" | "warn" | "ok" }[] = [
  { key: "scaduti", label: "Già scaduti", hint: "da togliere dallo scaffale", tone: "bad" },
  { key: "entro_30_giorni", label: "Entro 30 giorni", hint: "solo vendita al banco", tone: "warn" },
  { key: "da_1_a_6_mesi", label: "Da 1 a 6 mesi", hint: "si possono mettere in vetrina", tone: "ok" },
  { key: "oltre_6_mesi", label: "Oltre 6 mesi", hint: "nessuna urgenza" },
];
const bucketOf = (d: number): Bucket => (d < 0 ? "scaduti" : d < 30 ? "entro_30_giorni" : d <= 182 ? "da_1_a_6_mesi" : "oltre_6_mesi");

/** Tutti i lotti con pezzi a magazzino (a pagine da 1000, il massimo del server). */
export async function loadLots(businessId: string, maxDays?: number): Promise<Lot[]> {
  const out: Lot[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    let q = supabase.from("lots").select("*, products(*), offers(*)").eq("business_id", businessId).gt("quantity", 0);
    if (maxDays !== undefined) {
      const d = new Date(); d.setDate(d.getDate() + maxDays);
      q = q.lte("expiry_date", d.toISOString().slice(0, 10));
    }
    const { data, error } = await q.order("expiry_date").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Lot[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default function Scadenze() {
  const { business } = useSession();
  const [filter, setFilter] = useState<Bucket | "tutti">("da_1_a_6_mesi");
  const [q, setQ] = useState("");
  const overview = useLoad(() => rpc<{ bucket: Bucket; lots: number; pieces: number; value_cents: number }[]>("expiry_overview", { p_business: business!.id }), [business?.id]);
  const lots = useLoad(() => loadLots(business!.id), [business?.id]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (lots.data ?? []).filter((l) => {
      if (filter !== "tutti" && bucketOf(daysTo(l.expiry_date)) !== filter) return false;
      return !s || l.products.name.toLowerCase().includes(s) || l.products.ean.includes(s) || l.lot_code.toLowerCase().includes(s);
    });
  }, [lots.data, filter, q]);

  const exportCsv = () => {
    const head = ["EAN", "Prodotto", "Lotto", "Scadenza", "Giorni", "Pezzi", "Prenotati online", "Prezzo", "Valore"];
    const lines = rows.map((l) => [l.products.ean, l.products.name, l.lot_code, expiryLabel(l), daysTo(l.expiry_date), l.quantity, l.reserved,
      ((l.list_price_cents ?? 0) / 100).toFixed(2).replace(".", ","), ((l.quantity * (l.list_price_cents ?? l.cost_cents ?? 0)) / 100).toFixed(2).replace(".", ",")]);
    const csv = [head, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `scadenze-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const ov = Object.fromEntries((overview.data ?? []).map((o) => [o.bucket, o]));
  const lastImport = (lots.data ?? []).reduce((m, l) => (l.last_seen_at > m ? l.last_seen_at : m), "");

  return (
    <Page title="Scadenze" sub={lastImport ? `Dati dal gestionale aggiornati al ${new Date(lastImport).toLocaleString("it-IT")}` : "Importa il magazzino dal gestionale per vedere le scadenze."}
      actions={<><Link className="btn btn-ghost" to="/importa">Aggiorna dal gestionale</Link><button className="btn btn-ghost" onClick={exportCsv} disabled={!rows.length}>Esporta CSV</button></>}>
      {overview.error && <Alert kind="error">{overview.error}</Alert>}
      <div className="stats">
        {BUCKETS.map((b) => (
          <button key={b.key} className={`stat-btn ${filter === b.key ? "on" : ""}`} onClick={() => setFilter(b.key)}>
            <Stat label={b.label} tone={b.tone} value={`${ov[b.key]?.pieces ?? 0} pz`}
              hint={<>{ov[b.key]?.lots ?? 0} lotti · {euro(Number(ov[b.key]?.value_cents ?? 0))}<br />{b.hint}</>} />
          </button>
        ))}
      </div>

      <Card>
        <div className="row spread">
          <input className="search" placeholder="Cerca per nome, EAN o lotto" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="seg">
            {(["tutti", ...BUCKETS.map((b) => b.key)] as const).map((k) => (
              <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{k === "tutti" ? "Tutti" : BUCKETS.find((b) => b.key === k)!.label}</button>
            ))}
          </div>
        </div>
        {lots.error && <Alert kind="error">{lots.error}</Alert>}
        {!lots.data ? <Spinner /> : rows.length === 0 ? (
          <Empty>{lots.data.length ? "Nessun lotto in questa fascia." : <>Nessun dato. <Link to="/importa">Importa il magazzino dal gestionale</Link>.</>}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Prodotto</th><th>Lotto</th><th>Scadenza</th><th className="num">Pezzi</th><th className="num">Prezzo</th><th>Vetrina</th></tr></thead>
              <tbody>
                {rows.slice(0, 500).map((l) => {
                  const d = daysTo(l.expiry_date); const o = offerOf(l);
                  return (
                    <tr key={l.id}>
                      <td><strong>{l.products.name}</strong><div className="muted small">{l.products.ean}{l.products.category ? " · " + CATEGORY_LABEL[l.products.category] : ""}</div></td>
                      <td>{l.lot_code || <span className="muted">—</span>}</td>
                      <td>{expiryLabel(l)}<div className={`small ${d < 0 ? "t-bad" : d < 30 ? "t-warn" : "muted"}`}>{d < 0 ? `scaduto da ${-d} gg` : `tra ${d} gg`}</div></td>
                      <td className="num">{l.quantity}{l.reserved > 0 && <div className="small t-lav">{l.reserved} prenotati</div>}</td>
                      <td className="num">{euro(l.list_price_cents)}</td>
                      <td>
                        {l.products.is_medicine ? <Badge>Medicinale</Badge>
                          : o?.status === "active" ? <Badge tone="ok">In vetrina {euro(o.price_cents)}</Badge>
                          : o?.status === "paused" ? <Badge tone="warn">In pausa</Badge>
                          : d >= 30 && d <= 182 ? <Link to={`/vetrina?lot=${l.id}`} className="badge badge-lav">Pubblica</Link>
                          : <span className="muted small">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length > 500 && <p className="muted small">Mostrati i primi 500 lotti su {rows.length}: usa la ricerca o esporta il CSV.</p>}
          </div>
        )}
      </Card>
    </Page>
  );
}

import { useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { BUSINESS_STATUS, CATEGORY_LABEL, dateTime, euro, rpc, type Business, type Category, type Product } from "../lib/api";
import { Alert, Badge, Card, Empty, Page, Spinner, Stat, useAction, useLoad } from "../components/ui";

export default function Admin() {
  return (
    <Page title="Pannello Clessi" sub="Approvazione dei negozi, controllo del catalogo e dei pagamenti.">
      <div className="seg">
        <NavLink to="/admin/numeri">Numeri</NavLink>
        <NavLink to="/admin/negozi">Negozi</NavLink>
        <NavLink to="/admin/prodotti">Catalogo</NavLink>
        <NavLink to="/admin/pagamenti">Errori pagamento</NavLink>
        <NavLink to="/admin/regole">Regole</NavLink>
      </div>
      <Routes>
        <Route path="numeri" element={<Numeri />} />
        <Route path="negozi" element={<Negozi />} />
        <Route path="prodotti" element={<Prodotti />} />
        <Route path="pagamenti" element={<Pagamenti />} />
        <Route path="regole" element={<Regole />} />
        <Route path="*" element={<Navigate to="numeri" replace />} />
      </Routes>
    </Page>
  );
}

function Numeri() {
  const s = useLoad(() => rpc<Record<string, number>>("admin_stats"), []);
  if (s.error) return <Alert kind="error">{s.error}</Alert>;
  if (!s.data) return <Spinner />;
  const d = s.data;
  return (
    <div className="stats">
      <Stat label="Negozi da approvare" value={d.businesses_pending} tone={d.businesses_pending ? "warn" : undefined} />
      <Stat label="Negozi attivi" value={d.businesses_approved} />
      <Stat label="Offerte in vetrina" value={d.offers_active} />
      <Stat label="Ordini aperti" value={d.orders_open} />
      <Stat label="Ritirati (30 gg)" value={d.orders_collected_30d} />
      <Stat label="Venduto (30 gg)" value={euro(d.gmv_30d_cents)} />
      <Stat label="Commissioni (30 gg)" value={euro(d.commission_30d_cents)} tone="ok" />
      <Stat label="Errori Stripe" value={d.stripe_errors} tone={d.stripe_errors ? "bad" : undefined} />
      <Stat label="Utenti" value={d.customers} />
    </div>
  );
}

function Negozi() {
  const [filter, setFilter] = useState<Business["status"]>("pending");
  const list = useLoad(async () => {
    const { data, error } = await supabase.from("businesses").select("*").eq("status", filter).order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data as Business[];
  }, [filter]);
  const { busy, error, run } = useAction();
  const setStatus = (b: Business, status: Business["status"]) => run(async () => {
    const note = status === "approved" ? null : window.prompt("Motivo (lo vede il negozio)") ;
    if (status !== "approved" && note === null) return;
    await rpc("admin_set_business_status", { p_business: b.id, p_status: status, p_note: note });
    list.reload();
  });
  const setCoords = (b: Business) => run(async () => {
    const v = window.prompt("Coordinate per la mappa (lat, lng) — da Google Maps: tasto destro sul punto", b.lat ? `${b.lat}, ${b.lng}` : "");
    if (!v) return;
    const [lat, lng] = v.split(",").map((x) => Number(x.trim()));
    if (!isFinite(lat) || !isFinite(lng)) throw new Error("Formato: 45.4642, 9.1900");
    const { error } = await supabase.from("businesses").update({ lat, lng }).eq("id", b.id);
    if (error) throw new Error(error.message);
    list.reload();
  });

  return (
    <>
      <div className="seg">{(["pending", "approved", "suspended", "rejected"] as const).map((s) => <button key={s} className={filter === s ? "on" : ""} onClick={() => setFilter(s)}>{BUSINESS_STATUS[s]}</button>)}</div>
      {error && <Alert kind="error">{error}</Alert>}
      {!list.data ? <Spinner /> : list.data.length === 0 ? <Card><Empty>Nessun negozio.</Empty></Card> : list.data.map((b) => (
        <Card key={b.id}>
          <div className="row spread">
            <div><strong>{b.display_name}</strong> <span className="muted">({b.kind})</span>
              <div className="small">{b.legal_name} · P. IVA {b.vat_number} · {b.owner_name}</div>
              <div className="small muted">{b.address}, {b.postal_code} {b.city} ({b.province}) · {b.email ?? "—"} · {b.phone ?? "—"}</div>
              <div className="small">{b.lat ? <Badge tone="ok">Sulla mappa</Badge> : <Badge tone="warn">Senza coordinate</Badge>}{" "}
                {b.stripe_charges_enabled ? <Badge tone="ok">Stripe attivo</Badge> : <Badge>Stripe non attivo</Badge>}</div>
            </div>
            <div className="row">
              <a className="btn-small" target="_blank" rel="noopener" href={`https://www.google.com/search?q=${encodeURIComponent(b.vat_number + " " + b.legal_name)}`}>Verifica</a>
              <button className="btn-small" disabled={busy} onClick={() => setCoords(b)}>Coordinate</button>
              {b.status !== "approved" && <button className="btn-small" disabled={busy} onClick={() => setStatus(b, "approved")}>Approva</button>}
              {b.status === "pending" && <button className="btn-small danger" disabled={busy} onClick={() => setStatus(b, "rejected")}>Rifiuta</button>}
              {b.status === "approved" && <button className="btn-small danger" disabled={busy} onClick={() => setStatus(b, "suspended")}>Sospendi</button>}
            </div>
          </div>
        </Card>
      ))}
      <p className="muted small">Prima di approvare controlla: partita IVA attiva (servizio VIES o registro imprese), per le farmacie il codice nell'elenco del Ministero della Salute, indirizzo corretto.</p>
    </>
  );
}

function Prodotti() {
  const [q, setQ] = useState("");
  const list = useLoad(async () => {
    let req = supabase.from("products").select("*").order("created_at", { ascending: false }).limit(100);
    req = q.trim() ? req.or(`name.ilike.%${q.trim().replace(/[%,()]/g, "")}%,ean.eq.${q.trim().replace(/\D/g, "") || "0"}`) : req.eq("reviewed", false);
    const { data, error } = await req;
    if (error) throw new Error(error.message);
    return data as Product[];
  }, [q]);
  const { busy, error, run } = useAction();
  const save = (p: Product, patch: Partial<Product>) => run(async () => {
    const { error } = await supabase.from("products").update({ ...patch, reviewed: true }).eq("id", p.id);
    if (error) throw new Error(error.message);
    list.reload();
  });

  return (
    <Card>
      <div className="row spread">
        <input className="search" placeholder="Cerca per nome o EAN (vuoto = da controllare)" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted small">I nomi arrivano dai gestionali: correggili, scegli la categoria e segna i medicinali (non vanno mai in vetrina).</span>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!list.data ? <Spinner /> : list.data.length === 0 ? <Empty>Tutto controllato.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>EAN</th><th>Nome</th><th>Marca</th><th>Categoria</th><th>Medicinale</th><th>Immagine (URL)</th><th></th></tr></thead>
          <tbody>{list.data.map((p) => <ProductRow key={p.id} p={p} busy={busy} onSave={(patch) => save(p, patch)} />)}</tbody>
        </table></div>
      )}
    </Card>
  );
}

function ProductRow({ p, busy, onSave }: { p: Product; busy: boolean; onSave: (patch: Partial<Product>) => void }) {
  const [x, setX] = useState({ name: p.name, brand: p.brand ?? "", category: p.category ?? "", is_medicine: p.is_medicine, image_url: p.image_url ?? "" });
  return (
    <tr>
      <td className="small">{p.ean}{p.reviewed && <div><Badge tone="ok">Controllato</Badge></div>}</td>
      <td><input value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} /></td>
      <td><input className="w-m" value={x.brand} onChange={(e) => setX({ ...x, brand: e.target.value })} /></td>
      <td><select value={x.category} onChange={(e) => setX({ ...x, category: e.target.value })}>
        <option value="">—</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></td>
      <td><input type="checkbox" checked={x.is_medicine} onChange={(e) => setX({ ...x, is_medicine: e.target.checked })} aria-label="Medicinale" /></td>
      <td><input value={x.image_url} onChange={(e) => setX({ ...x, image_url: e.target.value })} placeholder="https://…" /></td>
      <td><button className="btn-small" disabled={busy} onClick={() => onSave({ name: x.name.trim(), brand: x.brand.trim() || null, category: (x.category || null) as Category | null, is_medicine: x.is_medicine, image_url: x.image_url.trim() || null })}>Salva</button></td>
    </tr>
  );
}

interface ErrOrder { id: string; number: number; status: string; total_cents: number; stripe_payment_intent_id: string | null; stripe_sync_error: string; created_at: string; businesses: { display_name: string } }
function Pagamenti() {
  const list = useLoad(async () => {
    const { data, error } = await supabase.from("orders").select("id, number, status, total_cents, stripe_payment_intent_id, stripe_sync_error, created_at, businesses(display_name)")
      .not("stripe_sync_error", "is", null).order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data as unknown as ErrOrder[];
  }, []);
  const { busy, error, run } = useAction();
  const clear = (o: ErrOrder) => run(async () => { await rpc("admin_clear_stripe_error", { p_order: o.id }); list.reload(); });
  return (
    <Card>
      <p className="muted small">Ordini chiusi in Clessi per cui Stripe non ha risposto (es. importo da sbloccare). Sistemali dalla dashboard Stripe (Pagamenti → cerca l'ID), poi segna come risolto.</p>
      {error && <Alert kind="error">{error}</Alert>}
      {!list.data ? <Spinner /> : list.data.length === 0 ? <Empty>Nessun errore.</Empty> : (
        <table>
          <thead><tr><th>Ordine</th><th>Negozio</th><th>Stato</th><th className="num">Importo</th><th>Errore</th><th></th></tr></thead>
          <tbody>{list.data.map((o) => (
            <tr key={o.id}><td>C-{o.number}<div className="muted small">{dateTime(o.created_at)}</div></td><td>{o.businesses?.display_name}</td><td>{o.status}</td>
              <td className="num">{euro(o.total_cents)}</td><td className="small">{o.stripe_sync_error}<div className="muted">{o.stripe_payment_intent_id}</div></td>
              <td><button className="btn-small" disabled={busy} onClick={() => clear(o)}>Risolto</button></td></tr>
          ))}</tbody>
        </table>
      )}
    </Card>
  );
}

interface Settings { commission_bps: number; window_min_days: number; window_max_days: number; hold_hours: number; payment_timeout_minutes: number }
function Regole() {
  const s = useLoad(async () => {
    const { data, error } = await supabase.from("settings").select("*").single();
    if (error) throw new Error(error.message);
    return data as Settings;
  }, []);
  const [x, setX] = useState<Settings | null>(null);
  const { busy, error, run } = useAction();
  const [ok, setOk] = useState(false);
  const v = x ?? s.data;
  if (!v) return <Spinner />;
  const set = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setX({ ...v, [k]: Number(e.target.value) }); };
  const save = () => run(async () => {
    const { error } = await supabase.from("settings").update(v).eq("id", true);
    if (error) throw new Error(error.message);
    setOk(true);
  });
  return (
    <Card>
      <div className="form-grid">
        <label>Commissione (centesimi di punto: 1200 = 12%)<input type="number" value={v.commission_bps} onChange={set("commission_bps")} /></label>
        <label>Ore per il ritiro<input type="number" value={v.hold_hours} onChange={set("hold_hours")} /></label>
        <label>Vetrina: giorni minimi alla scadenza<input type="number" value={v.window_min_days} onChange={set("window_min_days")} /></label>
        <label>Vetrina: giorni massimi alla scadenza<input type="number" value={v.window_max_days} onChange={set("window_max_days")} /></label>
        <label>Minuti per completare il pagamento<input type="number" value={v.payment_timeout_minutes} onChange={set("payment_timeout_minutes")} /></label>
      </div>
      <Alert kind="warn">Le modifiche valgono subito per tutti i negozi. La commissione nuova vale per gli ordini futuri; aggiornala anche nelle condizioni per le attività.</Alert>
      {error && <Alert kind="error">{error}</Alert>}
      {ok && <Alert kind="ok">Salvato.</Alert>}
      <button className="btn" disabled={busy} onClick={save}>Salva</button>
    </Card>
  );
}

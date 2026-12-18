import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { centsInput, daysTo, euro, expiryLabel, offerOf, rpc, toCents, type Lot } from "../lib/api";
import { Alert, Badge, Card, Empty, Page, Spinner, useAction, useLoad } from "../components/ui";
import { loadLots } from "./Scadenze";

/** Prezzo consigliato: più sconto quanto più la scadenza è vicina. */
export function suggestedDiscount(days: number) {
  return days < 60 ? 40 : days < 90 ? 30 : days < 120 ? 25 : 20;
}

export default function Vetrina() {
  const { business } = useSession();
  const [params] = useSearchParams();
  const focus = params.get("lot");
  const [tab, setTab] = useState<"da_pubblicare" | "in_vetrina">(focus ? "da_pubblicare" : "in_vetrina");
  const lots = useLoad(async () => (await loadLots(business!.id, 182)).filter((l) => daysTo(l.expiry_date) >= 30 || offerOf(l)), [business?.id]);
  const [draft, setDraft] = useState<Record<string, { price: string; full: string; max: string }>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPct, setBulkPct] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const all = lots.data ?? [];
  const unpublished = useMemo(() => all.filter((l) => !l.products.is_medicine && (!offerOf(l) || offerOf(l)!.status === "withdrawn") && l.quantity - l.reserved > 0 && daysTo(l.expiry_date) >= 30)
    .sort((a, b) => (a.id === focus ? -1 : b.id === focus ? 1 : 0)), [all, focus]);
  const published = all.filter((l) => offerOf(l) && offerOf(l)!.status !== "withdrawn");

  const d = (l: Lot) => draft[l.id] ?? {
    price: centsInput(l.list_price_cents ? Math.round(l.list_price_cents * (1 - suggestedDiscount(daysTo(l.expiry_date)) / 100)) : null),
    full: centsInput(l.list_price_cents), max: "",
  };
  const setD = (l: Lot, k: "price" | "full" | "max", v: string) => setDraft({ ...draft, [l.id]: { ...d(l), [k]: v } });

  const publish = (l: Lot) => run(async () => {
    const x = d(l);
    const price = toCents(x.price); const full = toCents(x.full);
    if (!price) throw new Error(`${l.products.name}: indica il prezzo riservato.`);
    await rpc("publish_lot", { p_lot: l.id, p_price_cents: price, p_full_price_cents: full, p_max_quantity: x.max ? Number(x.max) : null });
    setMsg(`${l.products.name} è in vetrina a ${euro(price)}.`);
    lots.reload();
  });

  const publishSelected = () => run(async () => {
    const pct = Number(bulkPct);
    const chosen = unpublished.filter((l) => selected.has(l.id));
    let ok = 0; const errs: string[] = [];
    for (const l of chosen) {
      const full = toCents(d(l).full) ?? l.list_price_cents;
      if (!full) { errs.push(`${l.products.name}: manca il prezzo pieno`); continue; }
      const price = pct > 0 && pct < 90 ? Math.round(full * (1 - pct / 100)) : toCents(d(l).price);
      try { await rpc("publish_lot", { p_lot: l.id, p_price_cents: price, p_full_price_cents: full, p_max_quantity: null }); ok++; }
      catch (e) { errs.push(`${l.products.name}: ${(e as Error).message}`); }
    }
    setSelected(new Set());
    setMsg(`${ok} prodotti pubblicati.` + (errs.length ? " Non pubblicati: " + errs.join("; ") : ""));
    lots.reload();
  });

  const setStatus = (l: Lot, status: "active" | "paused" | "withdrawn") => run(async () => {
    const o = offerOf(l)!;
    const { error } = await supabase.from("offers").update({ status }).eq("id", o.id);
    if (error) throw new Error(error.message);
    lots.reload();
  });
  const changePrice = (l: Lot) => run(async () => {
    const o = offerOf(l)!;
    const v = window.prompt(`Nuovo prezzo riservato per ${l.products.name} (prezzo pieno ${euro(o.full_price_cents)})`, centsInput(o.price_cents));
    if (v === null) return;
    const c = toCents(v);
    if (!c || c >= o.full_price_cents) throw new Error("Il prezzo riservato deve essere sotto il prezzo pieno.");
    const { error } = await supabase.from("offers").update({ price_cents: c }).eq("id", o.id);
    if (error) throw new Error(error.message);
    lots.reload();
  });

  const ready = business?.status === "approved" && business.stripe_charges_enabled;

  return (
    <Page title="Vetrina" sub="Su Clessi vanno solo prodotti da banco (non medicinali) che scadono tra 30 giorni e 6 mesi, a un prezzo più basso di quello pieno. Fuori da questa finestra escono da soli.">
      {!ready && <Alert kind="info">La vetrina sarà visibile ai clienti quando il negozio sarà approvato e i pagamenti attivati (Impostazioni → Pagamenti). Puoi già prepararla.</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      <div className="seg">
        <button className={tab === "in_vetrina" ? "on" : ""} onClick={() => setTab("in_vetrina")}>In vetrina ({published.length})</button>
        <button className={tab === "da_pubblicare" ? "on" : ""} onClick={() => setTab("da_pubblicare")}>Da pubblicare ({unpublished.length})</button>
      </div>
      {!lots.data ? <Spinner /> : tab === "in_vetrina" ? (
        <Card>
          {published.length === 0 ? <Empty>Nessun prodotto in vetrina. Vai su “Da pubblicare”.</Empty> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Prodotto</th><th>Scadenza</th><th className="num">Prezzo</th><th className="num">Disponibili</th><th>Stato</th><th></th></tr></thead>
              <tbody>{published.map((l) => {
                const o = offerOf(l)!;
                const free = Math.min(l.quantity - l.reserved, o.max_quantity ?? Infinity);
                return (
                  <tr key={l.id}>
                    <td><strong>{l.products.name}</strong><div className="muted small">{l.products.ean} · lotto {l.lot_code || "—"}</div></td>
                    <td>{expiryLabel(l)}<div className="muted small">tra {daysTo(l.expiry_date)} gg</div></td>
                    <td className="num"><strong>{euro(o.price_cents)}</strong><div className="muted small"><s>{euro(o.full_price_cents)}</s> −{Math.round((1 - o.price_cents / o.full_price_cents) * 100)}%</div></td>
                    <td className="num">{free}{l.reserved > 0 && <div className="small t-lav">{l.reserved} prenotati</div>}</td>
                    <td>{o.status === "active" ? <Badge tone="ok">Visibile</Badge> : o.status === "sold_out" ? <Badge tone="lav">Esaurito</Badge> : <Badge tone="warn">In pausa</Badge>}</td>
                    <td className="row nowrap">
                      <button className="btn-small" disabled={busy} onClick={() => changePrice(l)}>Prezzo</button>
                      {o.status === "paused"
                        ? <button className="btn-small" disabled={busy} onClick={() => setStatus(l, "active")}>Riattiva</button>
                        : <button className="btn-small" disabled={busy} onClick={() => setStatus(l, "paused")}>Pausa</button>}
                      <button className="btn-small danger" disabled={busy} onClick={() => setStatus(l, "withdrawn")}>Togli</button>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </Card>
      ) : (
        <Card>
          {unpublished.length === 0 ? <Empty>Nessun lotto pubblicabile: tutti i prodotti tra 30 giorni e 6 mesi sono già in vetrina, oppure importa il magazzino aggiornato.</Empty> : (
            <>
              <div className="row bulk">
                <span>{selected.size} selezionati</span>
                <label className="inline">Sconto uguale per tutti <input className="w-s" inputMode="numeric" placeholder="%" value={bulkPct} onChange={(e) => setBulkPct(e.target.value.replace(/\D/g, ""))} /></label>
                <button className="btn" disabled={busy || selected.size === 0} onClick={publishSelected}>Pubblica selezionati</button>
              </div>
              <div className="table-wrap"><table>
                <thead><tr>
                  <th><input type="checkbox" aria-label="Seleziona tutti" checked={selected.size === unpublished.length} onChange={(e) => setSelected(e.target.checked ? new Set(unpublished.map((l) => l.id)) : new Set())} /></th>
                  <th>Prodotto</th><th>Scadenza</th><th className="num">Liberi</th><th>Prezzo pieno</th><th>Prezzo Clessi</th><th>Max pezzi</th><th></th>
                </tr></thead>
                <tbody>{unpublished.map((l) => {
                  const x = d(l); const days = daysTo(l.expiry_date);
                  return (
                    <tr key={l.id} className={l.id === focus ? "focus" : ""}>
                      <td><input type="checkbox" aria-label="Seleziona" checked={selected.has(l.id)} onChange={(e) => { const s = new Set(selected); e.target.checked ? s.add(l.id) : s.delete(l.id); setSelected(s); }} /></td>
                      <td><strong>{l.products.name}</strong><div className="muted small">{l.products.ean} · lotto {l.lot_code || "—"}</div></td>
                      <td>{expiryLabel(l)}<div className="muted small">tra {days} gg · consigliato −{suggestedDiscount(days)}%</div></td>
                      <td className="num">{l.quantity - l.reserved}</td>
                      <td><input className="w-m" inputMode="decimal" value={x.full} onChange={(e) => setD(l, "full", e.target.value)} placeholder="€" /></td>
                      <td><input className="w-m" inputMode="decimal" value={x.price} onChange={(e) => setD(l, "price", e.target.value)} placeholder="€" /></td>
                      <td><input className="w-s" inputMode="numeric" value={x.max} onChange={(e) => setD(l, "max", e.target.value.replace(/\D/g, ""))} placeholder="tutti" /></td>
                      <td><button className="btn-small" disabled={busy} onClick={() => publish(l)}>Pubblica</button></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            </>
          )}
        </Card>
      )}
    </Page>
  );
}

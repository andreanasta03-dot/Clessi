import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSession } from "../lib/session";
import { rpc, dateTime } from "../lib/api";
import { supabase } from "../lib/supabase";
import { buildRows, FIELDS, findHeaderRow, guessColumns, readFile, summarize, type Cell, type ColumnMap, type Field } from "../lib/importParser";
import { Alert, Card, Page, Stat, useAction, useLoad } from "../components/ui";

const GESTIONALI = ["Wingesfar", "Farmasafe", "Elifarma", "Infarma", "Farmaclick", "Sirio", "Winfarm", "Altro"];
interface Result { rows_total: number; rows_imported: number; rows_skipped: number; skipped: { row: number; ean: string; msg: string }[]; warnings: { row: number; ean: string; lot: string; msg: string }[] }
interface ImportRow { id: string; file_name: string | null; source_system: string | null; mode: string; rows_total: number; rows_imported: number; rows_skipped: number; created_at: string }

export default function Importa() {
  const { business } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [cells, setCells] = useState<Cell[][] | null>(null);
  const [header, setHeader] = useState(0);
  const [map, setMap] = useState<ColumnMap>({});
  const [mode, setMode] = useState<"snapshot" | "delta">("snapshot");
  const [source, setSource] = useState(() => { try { return localStorage.getItem("clessi.gestionale") ?? ""; } catch { return ""; } });
  const [result, setResult] = useState<Result | null>(null);
  const { busy, error, setError, run } = useAction();
  const history = useLoad(async () => {
    const { data, error } = await supabase.from("imports").select("*").eq("business_id", business!.id).order("created_at", { ascending: false }).limit(10);
    if (error) throw new Error(error.message);
    return data as ImportRow[];
  }, [business?.id, result]);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setResult(null); setFile(f); setCells(null);
    run(async () => {
      const c = await readFile(f);
      if (c.length < 2) throw new Error("Il file sembra vuoto.");
      const h = findHeaderRow(c);
      setCells(c); setHeader(h); setMap(guessColumns(c[h]));
    });
  };

  const built = useMemo(() => (cells ? buildRows(cells, header, map) : null), [cells, header, map]);
  const summary = useMemo(() => (built ? summarize(built.rows) : null), [built]);
  const missing = FIELDS.filter((f) => f.required && map[f.key] === undefined);
  const columns = cells ? cells[header].map((c, i) => String(c ?? "").trim() || `Colonna ${i + 1}`) : [];

  const send = () => run(async () => {
    if (!built || !business) return;
    if (missing.length) throw new Error("Indica quali colonne contengono: " + missing.map((m) => m.label).join(", "));
    if (!built.rows.length) throw new Error("Nessuna riga valida da importare.");
    if (mode === "snapshot" && built.rows.length > 20000) throw new Error("Oltre 20.000 lotti: usa “Aggiorna solo le righe del file”, oppure dividi l'esportazione.");
    try { localStorage.setItem("clessi.gestionale", source); } catch { /* ignora */ }
    const chunks = mode === "snapshot" ? [built.rows] : Array.from({ length: Math.ceil(built.rows.length / 5000) }, (_, i) => built.rows.slice(i * 5000, i * 5000 + 5000));
    const total: Result = { rows_total: 0, rows_imported: 0, rows_skipped: 0, skipped: [], warnings: [] };
    const columnMap = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, columns[v as number]]));
    for (const chunk of chunks) {
      const r = await rpc<Result>("import_lots", { p_business: business.id, p_rows: chunk, p_file_name: file?.name ?? null, p_source: source || null, p_column_map: columnMap, p_mode: mode });
      total.rows_total += r.rows_total; total.rows_imported += r.rows_imported; total.rows_skipped += r.rows_skipped;
      total.skipped.push(...r.skipped); total.warnings.push(...r.warnings);
    }
    setResult(total); setCells(null); setFile(null);
  });

  return (
    <Page title="Importa dal gestionale" sub="Nessun doppio lavoro: le scadenze le hai già registrate al carico merce. Esporta il magazzino dal gestionale e caricalo qui.">
      <Card title="1 · Esporta dal gestionale">
        <p>Nel tuo gestionale cerca la stampa o l'esportazione del <strong>magazzino per lotto e scadenza</strong> (spesso “Giacenze per lotto”, “Scadenzario” o “Inventario con scadenze”) e salvala in <strong>Excel (.xlsx)</strong> o <strong>CSV</strong>.
          Servono almeno: codice prodotto (EAN o minsan), scadenza e quantità. Utili anche descrizione, lotto, prezzo al pubblico e reparto.</p>
        <p className="muted small">Consiglio: fallo ogni giorno a fine giornata (o ogni volta che carichi merce). Il file resta sul tuo computer finché non premi “Importa”.</p>
      </Card>

      <Card title="2 · Carica il file">
        <div className="row">
          <label className="file-drop">
            <input type="file" accept=".csv,.txt,.xlsx,.xls" onChange={(e) => onFile(e.target.files?.[0])} />
            <span>{file ? file.name : "Scegli o trascina qui il file (.xlsx, .csv)"}</span>
          </label>
          <label>Gestionale
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">— scegli —</option>
              {GESTIONALI.map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>
        </div>
        {error && <Alert kind="error">{error}</Alert>}
      </Card>

      {cells && built && summary && (
        <>
          <Card title="3 · Controlla le colonne">
            <p className="muted small">Le colonne sono state riconosciute in automatico: correggi se serve. Riga di intestazione: {header + 1}.</p>
            <div className="form-grid">
              {FIELDS.map((f) => (
                <label key={f.key}>{f.label}{f.required && " *"}
                  <select value={map[f.key] ?? ""} onChange={(e) => setMap({ ...map, [f.key]: e.target.value === "" ? undefined : Number(e.target.value) } as ColumnMap)}>
                    <option value="">— non presente —</option>
                    {columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="table-wrap">
              <table className="compact">
                <thead><tr>{FIELDS.filter((f) => map[f.key] !== undefined).map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
                <tbody>
                  {built.rows.slice(0, 6).map((r, i) => (
                    <tr key={i}>{FIELDS.filter((f) => map[f.key] !== undefined).map((f) => <td key={f.key}>{preview(r, f.key)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="4 · Importa">
            <div className="stats">
              <Stat label="Lotti letti" value={built.rows.length} hint={built.problems.length ? `${built.problems.length} righe scartate` : "nessuna riga scartata"} tone={built.problems.length ? "warn" : "ok"} />
              <Stat label="Già scaduti" value={summary.scaduti} tone={summary.scaduti ? "bad" : undefined} />
              <Stat label="Entro 30 giorni" value={summary.entro30} tone={summary.entro30 ? "warn" : undefined} />
              <Stat label="Da 1 a 6 mesi" value={summary.da1a6mesi} hint="pubblicabili" tone="ok" />
            </div>
            {built.problems.length > 0 && (
              <details><summary>Righe scartate</summary>
                <ul className="small">{built.problems.slice(0, 50).map((p) => <li key={p.row}>Riga {p.row}: {p.msg}</li>)}</ul>
              </details>
            )}
            <fieldset className="radio">
              <label><input type="radio" checked={mode === "snapshot"} onChange={() => setMode("snapshot")} />
                <span><strong>Il file è tutto il magazzino</strong> — i lotti che non ci sono più (venduti al banco) vanno a zero. Consigliato per l'esportazione completa di fine giornata.</span></label>
              <label><input type="radio" checked={mode === "delta"} onChange={() => setMode("delta")} />
                <span><strong>Aggiorna solo le righe del file</strong> — per un carico merce o un'esportazione parziale.</span></label>
            </fieldset>
            <button className="btn" disabled={busy || missing.length > 0} onClick={send}>{busy ? "Importazione…" : `Importa ${built.rows.length} lotti`}</button>
          </Card>
        </>
      )}

      {result && (
        <Card title="Importazione completata">
          <Alert kind={result.rows_skipped ? "warn" : "ok"}>{result.rows_imported} lotti aggiornati{result.rows_skipped ? `, ${result.rows_skipped} non importati` : ""}.</Alert>
          {result.warnings.length > 0 && (
            <Alert kind="warn">
              <strong>Attenzione ai prenotati online:</strong>
              <ul>{result.warnings.map((w, i) => <li key={i}>{w.ean} lotto {w.lot || "—"}: {w.msg}</li>)}</ul>
            </Alert>
          )}
          {result.skipped.length > 0 && <ul className="small">{result.skipped.map((s, i) => <li key={i}>Riga {s.row} ({s.ean}): {s.msg}</li>)}</ul>}
          <div className="row"><Link className="btn" to="/scadenze">Vedi le scadenze</Link><Link className="btn btn-ghost" to="/vetrina">Prepara la vetrina</Link>
            <button className="btn-link" onClick={() => { setResult(null); setError(null); }}>Importa un altro file</button></div>
        </Card>
      )}

      <Card title="Ultime importazioni">
        {(history.data ?? []).length === 0 ? <p className="muted">Ancora nessuna.</p> : (
          <table className="compact">
            <thead><tr><th>Quando</th><th>File</th><th>Gestionale</th><th>Tipo</th><th className="num">Righe</th><th className="num">Scartate</th></tr></thead>
            <tbody>{history.data!.map((h) => (
              <tr key={h.id}><td>{dateTime(h.created_at)}</td><td>{h.file_name ?? "—"}</td><td>{h.source_system ?? "—"}</td>
                <td>{h.mode === "snapshot" ? "Magazzino completo" : "Parziale"}</td><td className="num">{h.rows_imported}</td><td className="num">{h.rows_skipped}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </Page>
  );
}

function preview(r: ReturnType<typeof buildRows>["rows"][number], f: Field): string {
  switch (f) {
    case "expiry": return r.precision === "month" ? r.expiry.slice(5, 7) + "/" + r.expiry.slice(0, 4) : r.expiry.split("-").reverse().join("/");
    case "price": return r.price_cents ? (r.price_cents / 100).toFixed(2).replace(".", ",") + " €" : "—";
    case "cost": return r.cost_cents ? (r.cost_cents / 100).toFixed(2).replace(".", ",") + " €" : "—";
    case "quantity": return String(r.quantity);
    default: return String(r[f] ?? "—");
  }
}

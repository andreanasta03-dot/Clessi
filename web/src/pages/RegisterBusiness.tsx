import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { rpc } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { Alert, Card, Page, useAction } from "../components/ui";

const EMPTY = {
  kind: "farmacia", legal_name: "", display_name: "", vat: "", owner_name: "", address: "", city: "", postal_code: "",
  province: "", pickup_hours: "Lun–Sab 8:30–19:30", email: "", phone: "",
};

export default function RegisterBusiness({ first = false }: { first?: boolean }) {
  const { reload, selectBusiness, session } = useSession();
  const nav = useNavigate();
  const [f, setF] = useState({ ...EMPTY, email: session?.user.email ?? "" });
  const [terms, setTerms] = useState(false);
  const { busy, error, run } = useAction();
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (!/^\d{11}$/.test(f.vat.trim())) throw new Error("La partita IVA ha 11 cifre.");
      const geo = await geocode(`${f.address}, ${f.postal_code} ${f.city}, Italia`);
      const id = await rpc<string>("register_business", {
        p_kind: f.kind, p_legal_name: f.legal_name, p_display_name: f.display_name || f.legal_name, p_vat: f.vat.trim(),
        p_owner_name: f.owner_name, p_address: f.address, p_city: f.city, p_postal_code: f.postal_code, p_province: f.province.toUpperCase(),
        p_pickup_hours: f.pickup_hours, p_email: f.email || null, p_phone: f.phone || null,
        p_lat: geo?.lat ?? null, p_lng: geo?.lng ?? null, p_terms_accepted: terms,
      });
      selectBusiness(id);
      await reload();
      nav("/importa");
    });
  };

  const form = (
    <form onSubmit={submit} className="form-grid">
      <label>Tipo di attività
        <select value={f.kind} onChange={set("kind")}>
          <option value="farmacia">Farmacia</option>
          <option value="parafarmacia">Parafarmacia</option>
          <option value="integratori">Negozio di integratori</option>
          <option value="erboristeria">Erboristeria</option>
        </select>
      </label>
      <label>Ragione sociale<input required value={f.legal_name} onChange={set("legal_name")} /></label>
      <label>Nome mostrato ai clienti<input value={f.display_name} onChange={set("display_name")} placeholder="es. Farmacia Centrale" /></label>
      <label>Partita IVA<input required inputMode="numeric" value={f.vat} onChange={set("vat")} maxLength={11} /></label>
      <label>Titolare / legale rappresentante<input required value={f.owner_name} onChange={set("owner_name")} /></label>
      <label className="span2">Indirizzo<input required value={f.address} onChange={set("address")} placeholder="Via Roma 1" /></label>
      <label>Città<input required value={f.city} onChange={set("city")} /></label>
      <label>CAP<input required value={f.postal_code} onChange={set("postal_code")} maxLength={5} inputMode="numeric" /></label>
      <label>Provincia<input required value={f.province} onChange={set("province")} maxLength={2} placeholder="MI" /></label>
      <label>Orari di ritiro<input value={f.pickup_hours} onChange={set("pickup_hours")} /></label>
      <label>Email del negozio<input type="email" value={f.email} onChange={set("email")} /></label>
      <label>Telefono<input type="tel" value={f.phone} onChange={set("phone")} /></label>
      <label className="check span2">
        <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
        <span>Accetto le condizioni per le attività di Clessi (commissione sul venduto, regole sui prodotti in vetrina, trattamento dei dati come responsabile).</span>
      </label>
      {error && <div className="span2"><Alert kind="error">{error}</Alert></div>}
      <div className="span2 row">
        <button className="btn" disabled={busy}>{busy ? "Invio…" : "Registra il negozio"}</button>
        {first && <button type="button" className="btn-link" onClick={() => supabase.auth.signOut()}>Esci</button>}
      </div>
    </form>
  );

  return (
    <div className={first ? "center-screen" : ""}>
      <Page title="Registra il tuo negozio" sub="Clessi verifica i dati (partita IVA, autorizzazione) prima di rendere visibile la vetrina. Intanto puoi già importare il magazzino.">
        <Card>{form}</Card>
      </Page>
    </div>
  );
}

/** Coordinate per la mappa dei clienti (OpenStreetMap). Se non le trova, Clessi le aggiunge in verifica. */
async function geocode(q: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=it&q=${encodeURIComponent(q)}`, {
      headers: { "Accept-Language": "it" },
    });
    const j = await r.json();
    return j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
  } catch {
    return null;
  }
}

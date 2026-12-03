import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { configured, supabase } from "./lib/supabase";
import { useSession } from "./lib/session";
import { BUSINESS_STATUS } from "./lib/api";
import { Alert, Spinner } from "./components/ui";
import Login from "./pages/Login";
import RegisterBusiness from "./pages/RegisterBusiness";
import Scadenze from "./pages/Scadenze";
import Importa from "./pages/Importa";
import Vetrina from "./pages/Vetrina";
import Ordini from "./pages/Ordini";
import Ritiro from "./pages/Ritiro";
import Incassi from "./pages/Incassi";
import Impostazioni from "./pages/Impostazioni";
import Admin from "./pages/Admin";

export default function App() {
  const { session, loading, business, businesses, isAdmin, selectBusiness } = useSession();

  if (!configured) {
    return (
      <div className="center-screen">
        <div className="card narrow">
          <Logo />
          <Alert kind="warn">
            Manca il collegamento al server. Crea il file <code>web/.env</code> partendo da <code>web/.env.example</code> con
            l'indirizzo e la chiave pubblica del tuo progetto Supabase (vedi la guida <code>docs/MESSA-ONLINE.md</code>).
          </Alert>
        </div>
      </div>
    );
  }
  if (loading) return <div className="center-screen"><Spinner /></div>;
  if (!session) return <Login />;
  if (!business && !isAdmin) return <RegisterBusiness first />;

  const links: [string, string][] = business
    ? [["/scadenze", "Scadenze"], ["/importa", "Importa dal gestionale"], ["/vetrina", "Vetrina"], ["/ordini", "Ordini"],
       ["/ritiro", "Ritiro al banco"], ["/incassi", "Incassi"], ["/impostazioni", "Impostazioni"]]
    : [];
  if (isAdmin) links.push(["/admin", "Pannello Clessi"]);

  return (
    <div className="shell">
      <aside className="side">
        <Logo />
        {businesses.length > 1 && (
          <select aria-label="Negozio" value={business?.id} onChange={(e) => selectBusiness(e.target.value)}>
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.display_name}</option>)}
          </select>
        )}
        {business && (
          <div className="side-biz">
            <strong>{business.display_name}</strong>
            <span className={`dot dot-${business.status}`}>{BUSINESS_STATUS[business.status]}</span>
          </div>
        )}
        <nav>
          {links.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <div className="side-foot">
          <span className="muted small">{session.user.email}</span>
          <button className="btn-link" onClick={() => supabase.auth.signOut()}>Esci</button>
        </div>
      </aside>
      <main className="main">
        {business && business.status !== "approved" && (
          <Alert kind={business.status === "pending" ? "info" : "error"}>
            {business.status === "pending"
              ? "Il negozio è in verifica da parte di Clessi: puoi già importare il magazzino e preparare la vetrina, che diventerà visibile ai clienti dopo l'approvazione e l'attivazione dei pagamenti."
              : `Negozio ${BUSINESS_STATUS[business.status].toLowerCase()}. ${business.status_note ?? ""} Scrivi a Clessi per informazioni.`}
          </Alert>
        )}
        <Routes>
          <Route path="/scadenze" element={<Scadenze />} />
          <Route path="/importa" element={<Importa />} />
          <Route path="/vetrina" element={<Vetrina />} />
          <Route path="/ordini" element={<Ordini />} />
          <Route path="/ritiro" element={<Ritiro />} />
          <Route path="/incassi" element={<Incassi />} />
          <Route path="/impostazioni" element={<Impostazioni />} />
          <Route path="/nuovo-negozio" element={<RegisterBusiness />} />
          {isAdmin && <Route path="/admin/*" element={<Admin />} />}
          <Route path="*" element={<Navigate to={business ? "/scadenze" : "/admin"} replace />} />
        </Routes>
      </main>
    </div>
  );
}

function Logo() {
  return (
    <div className="logo">
      <span className="logo-mark">c</span>
      <span>clessi <em>gestione</em></span>
    </div>
  );
}

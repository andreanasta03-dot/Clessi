import { useState } from "react";
import { supabase } from "../lib/supabase";
import { Alert, useAction } from "../components/ui";

export default function Login() {
  const [mode, setMode] = useState<"login" | "signup" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const redirect = window.location.origin + window.location.pathname;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error(error.message === "Invalid login credentials" ? "Email o password non corretti." : error.message);
      } else if (mode === "signup") {
        if (password.length < 10) throw new Error("La password deve avere almeno 10 caratteri.");
        const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect, data: { full_name: name } } });
        if (error) throw new Error(error.message);
        setDone("Ti abbiamo mandato un'email: apri il link per confermare l'indirizzo, poi accedi.");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw new Error(error.message);
        setDone("Se l'indirizzo è registrato riceverai un'email per scegliere una nuova password.");
      }
    });
  };

  return (
    <div className="center-screen">
      <form className="card narrow" onSubmit={submit}>
        <div className="logo"><span className="logo-mark">c</span><span>clessi <em>gestione</em></span></div>
        <h1 className="h-small">{mode === "login" ? "Accedi all'area negozio" : mode === "signup" ? "Crea il tuo account" : "Recupera la password"}</h1>
        <p className="muted">Per farmacie, parafarmacie e negozi che vendono su Clessi.</p>
        {done ? <Alert kind="ok">{done}</Alert> : (
          <>
            {mode === "signup" && (
              <label>Nome e cognome<input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
            )}
            <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
            {mode !== "reset" && (
              <label>Password
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "signup" ? 10 : undefined} />
              </label>
            )}
            {error && <Alert kind="error">{error}</Alert>}
            <button className="btn" disabled={busy}>{busy ? "Attendi…" : mode === "login" ? "Accedi" : mode === "signup" ? "Crea account" : "Invia email"}</button>
          </>
        )}
        <div className="row spread small">
          {mode !== "login" && <button type="button" className="btn-link" onClick={() => { setMode("login"); setDone(null); }}>Ho già un account</button>}
          {mode !== "signup" && <button type="button" className="btn-link" onClick={() => { setMode("signup"); setDone(null); }}>Registra il tuo negozio</button>}
          {mode === "login" && <button type="button" className="btn-link" onClick={() => { setMode("reset"); setDone(null); }}>Password dimenticata?</button>}
        </div>
      </form>
    </div>
  );
}

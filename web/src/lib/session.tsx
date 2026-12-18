import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Business } from "./api";

interface Ctx {
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  businesses: Business[];
  business: Business | null;
  role: "owner" | "staff" | null;
  selectBusiness: (id: string) => void;
  reload: () => Promise<void>;
}
const SessionCtx = createContext<Ctx | null>(null);
const KEY = "clessi.gestione.business";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [roles, setRoles] = useState<Record<string, "owner" | "staff">>({});
  const [currentId, setCurrentId] = useState<string | null>(() => {
    try { return localStorage.getItem(KEY); } catch { return null; }
  });

  const load = useCallback(async (s: Session | null) => {
    if (!s) { setBusinesses([]); setIsAdmin(false); setRoles({}); setLoading(false); return; }
    const uid = s.user.id;
    const [p, m] = await Promise.all([
      supabase.from("profiles").select("is_admin").eq("id", uid).maybeSingle(),
      supabase.from("business_members").select("business_id, role").eq("user_id", uid),
    ]);
    const r: Record<string, "owner" | "staff"> = {};
    (m.data ?? []).forEach((x) => (r[x.business_id] = x.role));
    const ids = Object.keys(r);
    const b = ids.length ? await supabase.from("businesses").select("*").in("id", ids).order("display_name") : { data: [] };
    setIsAdmin(Boolean(p.data?.is_admin));
    setRoles(r);
    setBusinesses((b.data ?? []) as Business[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); load(data.session); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") load(s);
    });
    return () => data.subscription.unsubscribe();
  }, [load]);

  const business = businesses.find((b) => b.id === currentId) ?? businesses[0] ?? null;
  const selectBusiness = (id: string) => {
    setCurrentId(id);
    try { localStorage.setItem(KEY, id); } catch { /* navigazione privata */ }
  };

  return (
    <SessionCtx.Provider value={{
      session, loading, isAdmin, businesses, business, role: business ? roles[business.id] ?? null : null,
      selectBusiness, reload: () => load(session),
    }}>
      {children}
    </SessionCtx.Provider>
  );
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error("SessionProvider mancante");
  return c;
}

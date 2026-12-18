import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { registerPush } from "./push";

interface Profile { full_name: string | null; phone: string | null; terms_accepted_at: string | null; marketing_consent: boolean; analytics_consent: boolean }
interface Ctx { session: Session | null; ready: boolean; profile: Profile | null; reloadProfile: () => Promise<void> }
const AuthCtx = createContext<Ctx>({ session: null, ready: false, profile: null, reloadProfile: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);

  const loadProfile = async (s: Session | null) => {
    if (!s) { setProfile(null); return; }
    const { data } = await supabase.from("profiles").select("full_name, phone, terms_accepted_at, marketing_consent, analytics_consent").eq("id", s.user.id).maybeSingle();
    setProfile(data as Profile | null);
    registerPush(s.user.id).catch(() => { /* notifiche non concesse: l'app funziona lo stesso */ });
  };

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => { setSession(data.session); await loadProfile(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") loadProfile(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthCtx.Provider value={{ session, ready, profile, reloadProfile: () => loadProfile(session) }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

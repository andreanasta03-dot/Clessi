import { useEffect, useState } from "react";
import { Linking, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { callFn } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import { Button, confirm, ErrorText } from "../../components/ui";

const TERMS = process.env.EXPO_PUBLIC_TERMS_URL ?? "";
const PRIVACY = process.env.EXPO_PUBLIC_PRIVACY_URL ?? "";

export default function Profilo() {
  const { c, s } = useTheme();
  const { session, profile, reloadProfile } = useAuth();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => { setName(profile?.full_name ?? ""); setPhone(profile?.phone ?? ""); }, [profile]);

  const update = async (patch: Record<string, unknown>) => {
    setError(null); setSaved(false);
    const { error } = await supabase.from("profiles").update(patch).eq("id", session!.user.id);
    if (error) setError(error.message); else { await reloadProfile(); setSaved(true); }
  };

  const deleteAccount = async () => {
    if (!(await confirm("Eliminare l'account?", "Le prenotazioni aperte verranno annullate e gli importi sbloccati. L'operazione non si può annullare."))) return;
    setBusy(true);
    try { await callFn("delete-account", {}); await supabase.auth.signOut(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const links = (
    <View style={[s.row, { flexWrap: "wrap" }]}>
      {TERMS ? <Text style={{ color: c.viola }} onPress={() => Linking.openURL(TERMS)}>Termini e condizioni</Text> : null}
      {PRIVACY ? <Text style={{ color: c.viola }} onPress={() => Linking.openURL(PRIVACY)}>Informativa privacy</Text> : null}
    </View>
  );

  if (!session) return (
    <SafeAreaView style={[s.screen, s.pad]}>
      <Text style={s.h1}>Profilo</Text>
      <Text style={s.text}>Accedi per prenotare, salvare i preferiti e ricevere un avviso quando l'ordine è pronto.</Text>
      <Button title="Accedi o registrati" onPress={() => router.push("/accedi")} />
      {links}
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>Profilo</Text>
        <Text style={s.muted}>{session.user.email}</Text>
        {!profile?.terms_accepted_at && (
          <View style={[s.card, { borderColor: c.viola }]}>
            <Text style={s.text}>Per prenotare serve accettare termini e informativa privacy.</Text>
            {links}
            <Button title="Accetto" onPress={() => update({ terms_accepted_at: new Date().toISOString() })} />
          </View>
        )}
        <View style={s.card}>
          <Text style={s.muted}>Nome (lo vede il negozio al ritiro)</Text>
          <TextInput style={s.input} value={name} onChangeText={setName} autoComplete="name" />
          <Text style={s.muted}>Telefono (facoltativo)</Text>
          <TextInput style={s.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
          <Button title="Salva" onPress={() => update({ full_name: name.trim(), phone: phone.trim() || null })} />
          {saved && <Text style={[s.muted, { color: c.ok }]}>Salvato.</Text>}
        </View>
        <View style={s.card}>
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text style={[s.text, { flex: 1 }]}>Offerte e novità via email</Text>
            <Switch value={profile?.marketing_consent ?? false} onValueChange={(v) => update({ marketing_consent: v })} />
          </View>
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text style={[s.text, { flex: 1 }]}>Statistiche anonime di utilizzo</Text>
            <Switch value={profile?.analytics_consent ?? false} onValueChange={(v) => update({ analytics_consent: v })} />
          </View>
        </View>
        <Button ghost title="Preferiti" onPress={() => router.push("/preferiti")} />
        {links}
        <ErrorText>{error}</ErrorText>
        <Button ghost title="Esci" onPress={() => supabase.auth.signOut()} />
        <Button ghost title="Elimina account" onPress={deleteAccount} busy={busy} />
      </ScrollView>
    </SafeAreaView>
  );
}

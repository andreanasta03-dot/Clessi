import { useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "../lib/supabase";
import { useTheme } from "../lib/theme";
import { Button, ErrorText } from "../components/ui";

export default function Accedi() {
  const { c, s } = useTheme();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [terms, setTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error(error.message === "Invalid login credentials" ? "Email o password non corretti." : error.message);
        router.back();
      } else {
        if (!terms) throw new Error("Per registrarti accetta termini e informativa privacy.");
        if (password.length < 8) throw new Error("La password deve avere almeno 8 caratteri.");
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: "clessi://auth", data: { full_name: name.trim(), terms_accepted: true, marketing_consent: marketing } },
        });
        if (error) throw new Error(error.message);
        if (data.session) router.back();
        else setInfo("Ti abbiamo mandato un'email: apri il link per confermare, poi accedi qui.");
      }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const reset = async () => {
    if (!email.trim()) return setError("Scrivi prima la tua email.");
    await supabase.auth.resetPasswordForEmail(email.trim());
    setInfo("Se l'indirizzo è registrato riceverai un'email per scegliere una nuova password.");
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.screen}>
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>{mode === "login" ? "Bentornato" : "Crea il tuo account"}</Text>
        {mode === "signup" && <TextInput style={s.input} placeholder="Nome e cognome" placeholderTextColor={c.muted} value={name} onChangeText={setName} autoComplete="name" />}
        <TextInput style={s.input} placeholder="Email" placeholderTextColor={c.muted} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <TextInput style={s.input} placeholder="Password" placeholderTextColor={c.muted} value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === "login" ? "password" : "new-password"} />
        {mode === "signup" && (
          <>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={[s.text, { flex: 1 }]}>
                Accetto i <Text style={{ color: c.viola }} onPress={() => Linking.openURL(process.env.EXPO_PUBLIC_TERMS_URL ?? "")}>termini</Text> e ho letto l'
                <Text style={{ color: c.viola }} onPress={() => Linking.openURL(process.env.EXPO_PUBLIC_PRIVACY_URL ?? "")}>informativa privacy</Text>
              </Text>
              <Switch value={terms} onValueChange={setTerms} accessibilityLabel="Accetto termini e privacy" />
            </View>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={[s.text, { flex: 1 }]}>Voglio ricevere offerte via email (facoltativo)</Text>
              <Switch value={marketing} onValueChange={setMarketing} />
            </View>
          </>
        )}
        <ErrorText>{error}</ErrorText>
        {info && <Text style={[s.text, { color: c.ok }]}>{info}</Text>}
        <Button title={mode === "login" ? "Accedi" : "Registrati"} onPress={submit} busy={busy} />
        <Pressable onPress={() => { setMode(mode === "login" ? "signup" : "login"); setError(null); setInfo(null); }}>
          <Text style={{ color: c.viola, textAlign: "center", padding: 8 }}>{mode === "login" ? "Non hai un account? Registrati" : "Hai già un account? Accedi"}</Text>
        </Pressable>
        {mode === "login" && <Pressable onPress={reset}><Text style={{ color: c.muted, textAlign: "center" }}>Password dimenticata?</Text></Pressable>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

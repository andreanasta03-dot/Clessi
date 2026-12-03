import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { StripeProvider } from "@stripe/stripe-react-native";
import { Text, View } from "react-native";
import { AuthProvider } from "../lib/auth";
import { configured } from "../lib/supabase";
import { useTheme } from "../lib/theme";

const STRIPE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

export default function Root() {
  const { c, s } = useTheme();
  if (!configured) {
    return (
      <View style={[s.screen, s.pad, { justifyContent: "center" }]}>
        <Text style={s.h1}>Configurazione mancante</Text>
        <Text style={s.text}>Crea il file app/.env partendo da .env.example con l'indirizzo Supabase e le chiavi pubbliche (vedi docs/MESSA-ONLINE.md).</Text>
      </View>
    );
  }
  return (
    <StripeProvider publishableKey={STRIPE_KEY} merchantIdentifier={process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID ?? "merchant.it.clessi"} urlScheme="clessi">
      <AuthProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerTintColor: c.ink, headerStyle: { backgroundColor: c.bg }, contentStyle: { backgroundColor: c.bg }, headerBackTitle: "Indietro" }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="offerta/[id]" options={{ title: "" }} />
          <Stack.Screen name="ordine/[id]" options={{ title: "Il tuo ordine" }} />
          <Stack.Screen name="accedi" options={{ title: "Accedi", presentation: "modal" }} />
          <Stack.Screen name="preferiti" options={{ title: "Preferiti" }} />
        </Stack>
      </AuthProvider>
    </StripeProvider>
  );
}

import { useEffect, useState } from "react";
import { Image, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useStripe } from "@stripe/stripe-react-native";
import { callFn, discount, euro, expiryText, searchOffers, type Offer } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import { Button, Empty, ErrorText, Loading } from "../../components/ui";

interface Checkout { order_id: string; pickup_code: string; total_cents: number; client_secret: string }

export default function OfferDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c, s } = useTheme();
  const { session, profile } = useAuth();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [o, setO] = useState<Offer | null | undefined>(undefined);
  const [qty, setQty] = useState(1);
  const [fav, setFav] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    searchOffers({ ids: [id] }).then((r) => setO(r[0] ?? null)).catch((e) => { setError(e.message); setO(null); });
  }, [id]);
  useEffect(() => {
    if (!session) return;
    supabase.from("favorites").select("offer_id").eq("offer_id", id).maybeSingle().then(({ data }) => setFav(Boolean(data)));
  }, [id, session]);

  const toggleFav = async () => {
    if (!session) return router.push("/accedi");
    setFav(!fav);
    if (fav) await supabase.from("favorites").delete().eq("offer_id", id).eq("user_id", session.user.id);
    else await supabase.from("favorites").insert({ offer_id: id, user_id: session.user.id });
  };

  const book = async () => {
    if (!session) return router.push("/accedi");
    if (!profile?.terms_accepted_at) return router.push("/(tabs)/profilo");
    setBusy(true); setError(null);
    let orderId: string | null = null;
    try {
      const r = await callFn<Checkout>("checkout", { items: [{ offer_id: id, quantity: qty }] });
      orderId = r.order_id;
      const init = await initPaymentSheet({
        merchantDisplayName: "Clessi",
        paymentIntentClientSecret: r.client_secret,
        returnURL: "clessi://stripe-redirect",
        applePay: { merchantCountryCode: "IT" },
        googlePay: { merchantCountryCode: "IT", testEnv: (process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "").startsWith("pk_test") },
        defaultBillingDetails: { email: session.user.email },
        primaryButtonLabel: `Blocca ${euro(r.total_cents)}`,
      });
      if (init.error) throw new Error(init.error.message);
      const pay = await presentPaymentSheet();
      if (pay.error) {
        // Pagamento non completato: liberiamo subito i pezzi
        await callFn("cancel-order", { order_id: r.order_id, reason: "Pagamento non completato" }).catch(() => {});
        if (pay.error.code !== "Canceled") throw new Error(pay.error.message);
        return;
      }
      router.replace({ pathname: "/ordine/[id]", params: { id: r.order_id } });
    } catch (e) {
      setError((e as Error).message);
      if (orderId) callFn("cancel-order", { order_id: orderId, reason: "Errore nel pagamento" }).catch(() => {});
    } finally { setBusy(false); }
  };

  if (o === undefined) return <Loading />;
  if (o === null) return <View style={s.screen}><Empty title="Offerta non più disponibile" text="Qualcuno l'ha già prenotata o il negozio l'ha tolta." /><ErrorText>{error}</ErrorText></View>;

  const facts: [string, string][] = [
    ["Scadenza", expiryText(o.expiry_date, o.expiry_precision)],
    ["Lotto", o.lot_code || "—"],
    ["Disponibili", String(o.available)],
    ...(o.lowest_30d_cents ? [["Prezzo più basso ultimi 30 giorni", euro(o.lowest_30d_cents)] as [string, string]] : []),
    ...((o.info ?? []) as [string, string][]),
  ];

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ headerRight: () => (
        <Pressable onPress={toggleFav} hitSlop={12} accessibilityLabel={fav ? "Togli dai preferiti" : "Aggiungi ai preferiti"}>
          <Text style={{ fontSize: 22, color: fav ? c.viola : c.muted }}>{fav ? "♥" : "♡"}</Text>
        </Pressable>
      ) }} />
      <ScrollView contentContainerStyle={[s.pad, { paddingBottom: 140 }]}>
        <View style={{ height: 220, borderRadius: 20, backgroundColor: c.menta, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {o.image_url ? <Image source={{ uri: o.image_url }} style={{ width: "100%", height: 220 }} resizeMode="contain" />
            : <Text style={{ fontSize: 64, fontWeight: "800", color: c.bosco }}>{o.name.slice(0, 1)}</Text>}
        </View>
        <Text style={s.h1}>{o.name}</Text>
        {o.brand && <Text style={s.muted}>{o.brand}</Text>}
        <View style={s.row}>
          <Text style={[s.price, { fontSize: 28 }]}>{euro(o.price_cents)}</Text>
          <Text style={s.strike}>{euro(o.full_price_cents)}</Text>
          <View style={s.badge}><Text style={s.badgeText}>−{discount(o)}%</Text></View>
        </View>
        <View style={s.card}>
          {facts.map(([k, v]) => (
            <View key={k} style={[s.row, { justifyContent: "space-between" }]}><Text style={s.muted}>{k}</Text><Text style={[s.text, { flexShrink: 1, textAlign: "right" }]}>{v}</Text></View>
          ))}
        </View>
        <View style={s.card}>
          <Text style={s.h2}>{o.business_name}</Text>
          <Text style={s.muted}>{o.address}, {o.city}</Text>
          <Text style={s.muted}>Ritiro: {o.pickup_hours}</Text>
          <Pressable onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address + ", " + o.city)}`)}>
            <Text style={{ color: c.viola, fontWeight: "600" }}>Apri in Mappe</Text>
          </Pressable>
        </View>
        <Text style={s.muted}>Come funziona: blocchiamo l'importo sulla carta, il negozio prepara il prodotto e hai 48 ore per ritirarlo mostrando il QR. L'addebito avviene solo al ritiro; se non ritiri, l'importo viene sbloccato.</Text>
        <ErrorText>{error}</ErrorText>
      </ScrollView>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 32, backgroundColor: c.card, borderTopWidth: 1, borderColor: c.line, gap: 10 }}>
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <View style={s.row}>
            <Pressable style={s.chip} onPress={() => setQty(Math.max(1, qty - 1))} accessibilityLabel="Meno"><Text style={s.chipText}>−</Text></Pressable>
            <Text style={[s.h2, { minWidth: 24, textAlign: "center" }]}>{qty}</Text>
            <Pressable style={s.chip} onPress={() => setQty(Math.min(o.available, 20, qty + 1))} accessibilityLabel="Più"><Text style={s.chipText}>+</Text></Pressable>
          </View>
          <Text style={s.price}>{euro(o.price_cents * qty)}</Text>
        </View>
        <Button title={session ? "Prenota e ritira in negozio" : "Accedi per prenotare"} onPress={book} busy={busy} />
      </View>
    </View>
  );
}


import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { dateTime, euro, STATUS, type Order } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import { Button, Empty, ErrorText, Loading } from "../../components/ui";

export default function Ordini() {
  const { c, s } = useTheme();
  const { session } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    const { data, error } = await supabase.from("orders").select("*, businesses(display_name, address, city, pickup_hours), order_items(*)")
      .neq("status", "pending_payment").order("created_at", { ascending: false }).limit(50);
    if (error) setError(error.message); else setOrders(data as Order[]);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!session) return (
    <SafeAreaView style={[s.screen, s.pad]}>
      <Empty title="I tuoi ordini" text="Accedi per prenotare e vedere qui i codici di ritiro." />
      <Button title="Accedi" onPress={() => router.push("/accedi")} />
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <Text style={[s.h1, { padding: 16, paddingBottom: 4 }]}>Ordini</Text>
      <ErrorText>{error}</ErrorText>
      {!orders ? <Loading /> : (
        <FlatList data={orders} keyExtractor={(o) => o.id} contentContainerStyle={{ padding: 16, gap: 10 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Empty title="Ancora nessun ordine" text="Prenota un'offerta e ritirala in negozio." />}
          renderItem={({ item: o }) => {
            const st = STATUS[o.status];
            const tone = st.tone === "ok" ? c.ok : st.tone === "lav" ? c.viola : st.tone === "bad" ? c.bad : c.muted;
            return (
              <Pressable style={({ pressed }) => [s.card, { opacity: pressed ? 0.85 : 1 }]} onPress={() => router.push({ pathname: "/ordine/[id]", params: { id: o.id } })}>
                <View style={[s.row, { justifyContent: "space-between" }]}>
                  <Text style={[s.text, { fontWeight: "700", flex: 1 }]} numberOfLines={1}>{o.businesses?.display_name}</Text>
                  <Text style={{ color: tone, fontWeight: "700", fontSize: 13 }}>{st.label}</Text>
                </View>
                <Text style={s.muted} numberOfLines={2}>{o.order_items.map((i) => `${i.quantity}× ${i.product_name}`).join(", ")}</Text>
                <View style={[s.row, { justifyContent: "space-between" }]}>
                  <Text style={s.muted}>{dateTime(o.created_at)}</Text>
                  <Text style={[s.text, { fontWeight: "700" }]}>{euro(o.total_cents)}</Text>
                </View>
              </Pressable>
            );
          }} />
      )}
    </SafeAreaView>
  );
}

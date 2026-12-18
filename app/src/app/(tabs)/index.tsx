import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CATEGORIES, searchOffers, type Category, type Offer } from "../../lib/api";
import { usePosition } from "../../lib/location";
import { useTheme } from "../../lib/theme";
import { OfferCard } from "../../components/OfferCard";
import { Empty, ErrorText, Loading } from "../../components/ui";

export default function Home() {
  const { c, s } = useTheme();
  const { pos, asked } = usePosition();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category | null>(null);
  const [items, setItems] = useState<Offer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(true);

  const load = useCallback(async (offset = 0) => {
    try {
      setError(null);
      const r = await searchOffers({ lat: pos?.lat, lng: pos?.lng, radiusKm: 30, category: cat, q, offset });
      setItems((prev) => (offset ? [...(prev ?? []), ...r] : r));
      setMore(r.length === 40);
    } catch (e) { setError((e as Error).message); setItems((p) => p ?? []); }
  }, [pos, cat, q]);

  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => load(0), q ? 300 : 0);   // aspetta che si finisca di scrivere
    return () => clearTimeout(t);
  }, [asked, load, q]);

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 10 }}>
        <Text style={s.h1}>clessi</Text>
        <Text style={s.muted}>Prodotti di farmacia a prezzo ridotto perché vicini alla scadenza. Prenoti, ritiri in negozio, paghi solo al ritiro.</Text>
        <TextInput style={s.input} placeholder="Cerca un prodotto o un negozio" placeholderTextColor={c.muted} value={q} onChangeText={setQ}
          returnKeyType="search" clearButtonMode="while-editing" accessibilityLabel="Cerca" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, padding: 16, paddingBottom: 8 }}>
        {[{ key: null, label: "Tutto" }, ...CATEGORIES].map((x) => {
          const on = cat === x.key;
          return (
            <Pressable key={x.label} onPress={() => setCat(x.key as Category | null)} style={[s.chip, on && s.chipOn]} accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on && s.chipTextOn]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ErrorText>{error}</ErrorText>
      {!items ? <Loading /> : (
        <FlatList
          data={items}
          keyExtractor={(o) => o.offer_id}
          renderItem={({ item }) => <OfferCard o={item} />}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
          onEndReached={() => more && items.length && load(items.length)}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(0); setRefreshing(false); }} />}
          ListEmptyComponent={<Empty title="Nessuna offerta qui" text={pos ? "Prova un'altra categoria o allarga la ricerca: le farmacie aggiornano la vetrina ogni giorno." : "Attiva la posizione per vedere le offerte vicino a te."} />}
        />
      )}
    </SafeAreaView>
  );
}

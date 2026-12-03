import { useEffect, useState } from "react";
import { FlatList, Linking, Platform, Pressable, Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";
import { km, rpc, searchOffers, type Offer, type Shop } from "../../lib/api";
import { usePosition } from "../../lib/location";
import { useTheme } from "../../lib/theme";
import { OfferCard } from "../../components/OfferCard";
import { Button, ErrorText } from "../../components/ui";

const ITALIA = { latitude: 42.5, longitude: 12.5, latitudeDelta: 9, longitudeDelta: 9 };

export default function Mappa() {
  const { c, s } = useTheme();
  const { pos } = usePosition();
  const [shops, setShops] = useState<Shop[]>([]);
  const [sel, setSel] = useState<Shop | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    rpc<Shop[]>("public_businesses", { p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_radius_km: 50 })
      .then(setShops).catch((e) => setError(e.message));
  }, [pos]);
  useEffect(() => {
    if (!sel) return;
    searchOffers({ business: sel.business_id }).then(setOffers).catch((e) => setError(e.message));
  }, [sel]);

  const directions = (b: Shop) => {
    const q = encodeURIComponent(`${b.address}, ${b.city}`);
    Linking.openURL(Platform.OS === "ios" ? `maps:?daddr=${q}` : `geo:0,0?q=${q}`);
  };

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <MapView style={{ flex: sel ? 0.45 : 1 }} showsUserLocation
        initialRegion={ITALIA}
        region={pos ? { latitude: pos.lat, longitude: pos.lng, latitudeDelta: 0.08, longitudeDelta: 0.08 } : undefined}>
        {shops.filter((b) => b.lat && b.lng).map((b) => (
          <Marker key={b.business_id} coordinate={{ latitude: b.lat!, longitude: b.lng! }} title={b.name}
            description={`${b.offers} offerte`} pinColor={b.offers ? c.viola : c.muted} onPress={() => setSel(b)} />
        ))}
      </MapView>
      <ErrorText>{error}</ErrorText>
      {sel && (
        <View style={{ flex: 0.55 }}>
          <View style={[s.pad, { paddingBottom: 0 }]}>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.h2}>{sel.name}</Text>
                <Text style={s.muted}>{sel.address}, {sel.city}{sel.distance_km !== null ? ` · ${km(sel.distance_km)}` : ""}</Text>
                <Text style={s.muted}>Ritiro: {sel.pickup_hours}</Text>
              </View>
              <Pressable onPress={() => setSel(null)} accessibilityLabel="Chiudi" hitSlop={12}><Text style={[s.h2, { color: c.muted }]}>✕</Text></Pressable>
            </View>
            <Button ghost title="Indicazioni" onPress={() => directions(sel)} />
          </View>
          <FlatList data={offers} keyExtractor={(o) => o.offer_id} renderItem={({ item }) => <OfferCard o={item} />}
            contentContainerStyle={{ padding: 16, gap: 10 }} ListEmptyComponent={<Text style={s.muted}>Nessuna offerta in questo momento.</Text>} />
        </View>
      )}
    </SafeAreaView>
  );
}

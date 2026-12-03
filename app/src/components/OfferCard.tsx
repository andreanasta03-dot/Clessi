import { Image, Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { discount, euro, expiryText, km, type Offer } from "../lib/api";
import { useTheme } from "../lib/theme";

export function OfferCard({ o }: { o: Offer }) {
  const { c, s } = useTheme();
  return (
    <Pressable onPress={() => router.push({ pathname: "/offerta/[id]", params: { id: o.offer_id } })}
      style={({ pressed }) => [s.card, { flexDirection: "row", gap: 12, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
      accessibilityRole="button" accessibilityLabel={`${o.name}, ${euro(o.price_cents)} da ${o.business_name}`}>
      <View style={{ width: 76, height: 76, borderRadius: 12, backgroundColor: c.menta, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {o.image_url ? <Image source={{ uri: o.image_url }} style={{ width: 76, height: 76 }} resizeMode="contain" />
          : <Text style={{ fontSize: 28, fontWeight: "800", color: c.bosco }}>{o.name.slice(0, 1)}</Text>}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.text, { fontWeight: "700" }]} numberOfLines={2}>{o.name}</Text>
        <Text style={s.muted} numberOfLines={1}>{o.business_name}{o.distance_km !== null ? ` · ${km(o.distance_km)}` : ""}</Text>
        <Text style={s.muted}>Scade {expiryText(o.expiry_date, o.expiry_precision)}</Text>
        <View style={[s.row, { marginTop: 2 }]}>
          <Text style={s.price}>{euro(o.price_cents)}</Text>
          <Text style={s.strike}>{euro(o.full_price_cents)}</Text>
          <View style={s.badge}><Text style={s.badgeText}>−{discount(o)}%</Text></View>
        </View>
      </View>
    </Pressable>
  );
}

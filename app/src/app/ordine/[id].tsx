import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { callFn, dateTime, euro, expiryText, STATUS, type Order } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import { useTheme } from "../../lib/theme";
import { Button, confirm, ErrorText, Loading } from "../../components/ui";

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c, s } = useTheme();
  const [o, setO] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("orders").select("*, businesses(display_name, address, city, pickup_hours), order_items(*)").eq("id", id).maybeSingle();
    if (error) setError(error.message); else setO(data as Order);
  }, [id]);

  // Subito dopo il pagamento lo stato passa da "pagamento in corso" a "prenotato" (conferma di Stripe): ricontrolla
  useEffect(() => { load(); }, [load]);
  const status = o?.status;
  useEffect(() => {
    if (!status || !["pending_payment", "reserved", "ready"].includes(status)) return;
    const t = setInterval(load, status === "pending_payment" ? 3000 : 20000);
    return () => clearInterval(t);
  }, [status, load]);

  const cancel = async () => {
    if (!(await confirm("Annullare la prenotazione?", "L'importo bloccato sulla carta verrà sbloccato."))) return;
    setBusy(true);
    try { await callFn("cancel-order", { order_id: id, reason: "Annullato dal cliente" }); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!o) return <View style={s.screen}>{error ? <ErrorText>{error}</ErrorText> : <Loading />}</View>;
  const open = o.status === "reserved" || o.status === "ready";
  const st = STATUS[o.status];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{st.label}</Text>
      {o.status === "pending_payment" && <Text style={s.muted}>Stiamo aspettando la conferma della banca…</Text>}
      {open && (
        <View style={[s.card, { alignItems: "center", gap: 12, paddingVertical: 24 }]}>
          <View style={{ backgroundColor: "#FFFFFF", padding: 14, borderRadius: 16 }}>
            <QRCode value={`CLESSI:${o.pickup_code}`} size={200} color="#0B3B26" backgroundColor="#FFFFFF" />
          </View>
          <Text style={{ fontSize: 28, fontWeight: "800", letterSpacing: 3, color: c.ink }} selectable>{o.pickup_code}</Text>
          <Text style={[s.muted, { textAlign: "center" }]}>Mostra il QR al banco. Ritira entro {o.pickup_deadline ? dateTime(o.pickup_deadline) : "48 ore"}.</Text>
        </View>
      )}
      <View style={s.card}>
        <Text style={s.h2}>{o.businesses?.display_name}</Text>
        <Text style={s.muted}>{o.businesses?.address}, {o.businesses?.city}</Text>
        <Text style={s.muted}>Ritiro: {o.businesses?.pickup_hours}</Text>
        {o.businesses && <Text style={{ color: c.viola, fontWeight: "600" }} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.businesses!.address + ", " + o.businesses!.city)}`)}>Indicazioni</Text>}
      </View>
      <View style={s.card}>
        {o.order_items.map((i, k) => (
          <View key={k} style={{ gap: 2 }}>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={[s.text, { flex: 1 }]}>{i.quantity}× {i.product_name}</Text>
              <Text style={s.text}>{euro(i.unit_price_cents * i.quantity)}</Text>
            </View>
            <Text style={s.muted}>Scade {expiryText(i.expiry_date, "day")} · invece di {euro(i.full_price_cents * i.quantity)}</Text>
          </View>
        ))}
        <View style={[s.row, { justifyContent: "space-between", borderTopWidth: 1, borderColor: c.line, paddingTop: 8 }]}>
          <Text style={s.h2}>Totale</Text><Text style={s.h2}>{euro(o.total_cents)}</Text>
        </View>
        <Text style={s.muted}>{o.status === "collected" ? "Addebitato al ritiro." : open ? "Importo bloccato sulla carta: viene addebitato solo al ritiro." : o.status === "pending_payment" ? "" : "Nessun addebito: l'importo è stato sbloccato."}</Text>
        {o.cancel_reason && <Text style={s.muted}>Motivo: {o.cancel_reason}</Text>}
      </View>
      <ErrorText>{error}</ErrorText>
      {open && <Button ghost title="Annulla prenotazione" onPress={cancel} busy={busy} />}
      <Button ghost title="Torna alle offerte" onPress={() => router.replace("/")} />
    </ScrollView>
  );
}

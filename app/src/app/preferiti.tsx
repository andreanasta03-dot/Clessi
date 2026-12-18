import { useCallback, useState } from "react";
import { FlatList } from "react-native";
import { useFocusEffect } from "expo-router";
import { searchOffers, type Offer } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useTheme } from "../lib/theme";
import { OfferCard } from "../components/OfferCard";
import { Empty, ErrorText, Loading } from "../components/ui";

export default function Preferiti() {
  const { s } = useTheme();
  const [items, setItems] = useState<Offer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    (async () => {
      try {
        const { data, error } = await supabase.from("favorites").select("offer_id");
        if (error) throw new Error(error.message);
        const ids = (data ?? []).map((f) => f.offer_id as string);
        setItems(ids.length ? await searchOffers({ ids }) : []);
      } catch (e) { setError((e as Error).message); setItems([]); }
    })();
  }, []));
  if (!items) return <Loading />;
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <FlatList style={s.screen} data={items} keyExtractor={(o) => o.offer_id} renderItem={({ item }) => <OfferCard o={item} />}
        contentContainerStyle={{ padding: 16, gap: 10 }} ListEmptyComponent={<Empty title="Nessun preferito disponibile" text="Tocca il cuore su un'offerta per salvarla. Le offerte già prenotate da altri o scadute non compaiono più." />} />
    </>
  );
}

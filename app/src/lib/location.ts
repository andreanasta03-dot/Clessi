import { useEffect, useState } from "react";
import * as Location from "expo-location";

export interface Pos { lat: number; lng: number }

/** Posizione approssimativa, solo se l'utente la concede. Senza, si mostrano tutte le offerte. */
export function usePosition() {
  const [pos, setPos] = useState<Pos | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === "granted") {
          const last = await Location.getLastKnownPositionAsync();
          if (last) setPos({ lat: last.coords.latitude, lng: last.coords.longitude });
          const cur = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          setPos({ lat: cur.coords.latitude, lng: cur.coords.longitude });
        }
      } catch { /* posizione non disponibile */ }
      setAsked(true);
    })();
  }, []);
  return { pos, asked };
}

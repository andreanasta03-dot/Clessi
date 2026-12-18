import { ActivityIndicator, Alert, Pressable, Text, View, type ViewStyle } from "react-native";
import { useTheme } from "../lib/theme";

export function Button({ title, onPress, busy, ghost, disabled, style }: { title: string; onPress: () => void; busy?: boolean; ghost?: boolean; disabled?: boolean; style?: ViewStyle }) {
  const { c, s } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} accessibilityRole="button"
      style={({ pressed }) => [ghost ? s.btnGhost : s.btn, { opacity: disabled ? 0.5 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }, style]}>
      {busy ? <ActivityIndicator color={ghost ? c.ink : c.onPrimary} /> : <Text style={ghost ? s.btnGhostText : s.btnText}>{title}</Text>}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  const { s } = useTheme();
  return children ? <Text style={s.error} accessibilityRole="alert">{children}</Text> : null;
}

export function Loading() {
  const { c } = useTheme();
  return <View style={{ padding: 32 }}><ActivityIndicator color={c.viola} /></View>;
}

export function Empty({ title, text }: { title: string; text?: string }) {
  const { s } = useTheme();
  return (
    <View style={{ padding: 32, alignItems: "center", gap: 6 }}>
      <Text style={s.h2}>{title}</Text>
      {text && <Text style={[s.muted, { textAlign: "center" }]}>{text}</Text>}
    </View>
  );
}

/** Domanda Sì/No */
export const confirm = (title: string, text: string) =>
  new Promise<boolean>((res) => Alert.alert(title, text, [{ text: "No", style: "cancel", onPress: () => res(false) }, { text: "Sì", style: "destructive", onPress: () => res(true) }]));

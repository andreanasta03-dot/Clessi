import { StyleSheet, useColorScheme } from "react-native";

const light = { bg: "#F6F8F5", card: "#FFFFFF", ink: "#0F1F17", muted: "#5C6B63", line: "#E1E8E3", bosco: "#0B3B26", verde: "#9BD9B0", menta: "#DDF5E6", lav: "#B9A6FF", lavc: "#ECE6FF", viola: "#5B3FD0", bad: "#B42318", badBg: "#FDECEA", ok: "#146C43", okBg: "#E3F6EA", primary: "#0B3B26", onPrimary: "#FFFFFF" };
const dark: typeof light = { ...light, bg: "#0C1410", card: "#131D18", ink: "#E7F0EA", muted: "#9AAAA1", line: "#24322B", menta: "#173325", lavc: "#251F44", bad: "#F2867D", badBg: "#3A1512", ok: "#7FD6A4", okBg: "#123222", primary: "#9BD9B0", onPrimary: "#0B3B26" };
export type Colors = typeof light;

export function useTheme() {
  const c = useColorScheme() === "dark" ? dark : light;
  return { c, s: styles(c) };
}

const styles = (c: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  pad: { padding: 16, gap: 12 },
  card: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: 14, gap: 6 },
  h1: { fontSize: 24, fontWeight: "800", color: c.ink, letterSpacing: -0.3 },
  h2: { fontSize: 18, fontWeight: "700", color: c.ink },
  text: { fontSize: 15, color: c.ink, lineHeight: 21 },
  muted: { fontSize: 13, color: c.muted, lineHeight: 18 },
  price: { fontSize: 20, fontWeight: "800", color: c.ink },
  strike: { fontSize: 13, color: c.muted, textDecorationLine: "line-through" },
  btn: { backgroundColor: c.primary, borderRadius: 999, paddingVertical: 14, paddingHorizontal: 20, alignItems: "center" },
  btnText: { color: c.onPrimary, fontWeight: "700", fontSize: 16 },
  btnGhost: { borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, alignItems: "center", borderWidth: 1, borderColor: c.line },
  btnGhostText: { color: c.ink, fontWeight: "600", fontSize: 15 },
  input: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: c.ink },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
  chipOn: { backgroundColor: c.bosco, borderColor: c.bosco },
  chipText: { color: c.ink, fontSize: 14 },
  chipTextOn: { color: "#FFFFFF", fontWeight: "600" },
  badge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: c.lavc },
  badgeText: { fontSize: 12, fontWeight: "700", color: c.viola },
  error: { backgroundColor: c.badBg, color: c.bad, padding: 12, borderRadius: 12, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});

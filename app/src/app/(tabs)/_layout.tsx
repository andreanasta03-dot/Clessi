import { Tabs } from "expo-router/js-tabs";
import { Text, type ColorValue } from "react-native";
import { useTheme } from "../../lib/theme";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function TabsLayout() {
  const { c } = useTheme();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.viola, tabBarInactiveTintColor: c.muted,
      tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line }, sceneStyle: { backgroundColor: c.bg },
    }}>
      <Tabs.Screen name="index" options={{ title: "Offerte", tabBarIcon: icon("◆") }} />
      <Tabs.Screen name="mappa" options={{ title: "Mappa", tabBarIcon: icon("◎") }} />
      <Tabs.Screen name="ordini" options={{ title: "Ordini", tabBarIcon: icon("▣") }} />
      <Tabs.Screen name="profilo" options={{ title: "Profilo", tabBarIcon: icon("●") }} />
    </Tabs>
  );
}

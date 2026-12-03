import type { ExpoConfig } from "expo/config";

// I valori pubblici arrivano da variabili d'ambiente (file .env o EAS).
// Nessuna chiave segreta va qui: solo indirizzo Supabase, chiave "anon" e chiave Stripe "pk_".
const config: ExpoConfig = {
  name: "Clessi",
  slug: "clessi",
  scheme: "clessi",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? "it.clessi.app",
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription: "Clessi usa la tua posizione solo per mostrarti i negozi e le offerte vicino a te.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? "it.clessi.app",
    adaptiveIcon: {
      backgroundColor: "#0B3B26",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    permissions: ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"],
  },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 180, backgroundColor: "#0B3B26" }],
    ["expo-location", { locationWhenInUsePermission: "Clessi usa la tua posizione solo per mostrarti i negozi e le offerte vicino a te." }],
    ["expo-notifications", { color: "#0B3B26" }],
    ["react-native-maps", { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_KEY ?? "" }],
    ["@stripe/stripe-react-native", { merchantIdentifier: process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID ?? "merchant.it.clessi", enableGooglePay: true }],
    // Lo SDK Stripe per iOS richiede i framework dinamici
    ["expo-build-properties", { ios: { useFrameworks: "dynamic" } }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
};
export default config;

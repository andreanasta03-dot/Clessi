import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./": il sito funziona in qualsiasi cartella (es. GitHub Pages /Clessi/gestione/)
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { outDir: "dist" },
});

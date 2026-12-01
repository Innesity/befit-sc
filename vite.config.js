import { defineConfig } from "vite";

// base "./" so the build works from any sub-path (e.g. GitHub Pages /befit-sc/)
export default defineConfig({
  base: "./",
  build: { outDir: "dist", target: "es2020" },
});

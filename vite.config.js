import { defineConfig } from "vite";

// BASE_PATH is the URL prefix the site is served under, e.g. /oshidashi/ on GitHub Pages.
// onnxruntime-web loads its WASM glue itself; pre-bundling it breaks the URLs.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  optimizeDeps: { exclude: ["onnxruntime-web"] },
});

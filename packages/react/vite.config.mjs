import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  publicDir: false,
  plugins: [react()],
  build: {
    emptyOutDir: true,
    lib: {
      // `tours` is the production-safe player entry; it must not import the review overlay.
      entry: {
        index: fileURLToPath(new URL("./src/index.jsx", import.meta.url)),
        capture: fileURLToPath(new URL("./src/capture.js", import.meta.url)),
        tours: fileURLToPath(new URL("./src/tours.js", import.meta.url)),
        // `surveys` is the production-safe visitor survey player; like tours, no review overlay.
        surveys: fileURLToPath(new URL("./src/surveys.js", import.meta.url)),
        // Node-only `threadmark tours check`, run through bin/threadmark.mjs.
        cli: fileURLToPath(new URL("./src/cli/main.js", import.meta.url)),
        // Node-only dev-server plugin for Tour mode's "Save to code".
        vite: fileURLToPath(new URL("./src/vite/plugin.js", import.meta.url)),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    minify: false,
    sourcemap: true,
    rollupOptions: {
      // rrweb and rrweb-snapshot stay runtime dependencies; rrweb's stylesheet (imported with ?inline) is still bundled.
      external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", /^rrweb(-snapshot)?$/, /^node:/],
      output: {
        // Only modules that render or use React are client modules. The rest (the tours entry,
        // threadmarkTarget, validateTour, the CLI and Vite plugin) stay callable from Server
        // Components and Node; the tours entry re-exports the player from a "use client" chunk.
        banner: (chunk) => (chunk.name === "index" || chunk.imports.some((id) => /^react(?:-dom)?(?:\/|$)/.test(id)) ? '"use client";' : ""),
        // Name the code entries share, so no bundle appears to import another entry.
        manualChunks: (id) => {
          if (id.endsWith("/src/targetId.js")) return "targetId";
          if (id.endsWith("/src/tours/schema.js")) return "tourSchema";
          if (id.endsWith("/src/surveys/schema.js")) return "surveySchema";
          if (id.endsWith("/src/resolveStableTarget.js")) return "resolveStableTarget";
          return undefined;
        },
      },
    },
  },
});

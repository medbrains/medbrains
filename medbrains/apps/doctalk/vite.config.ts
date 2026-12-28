import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(() => {
  const workspaceRoot = path.resolve(import.meta.dirname, "../..");
  return {
    base: process.env.VITE_CDN_BASE || "/",
    plugins: [react()],
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: {
        react: path.resolve(workspaceRoot, "node_modules/react"),
        "react-dom": path.resolve(workspaceRoot, "node_modules/react-dom"),
      },
    },
    build: {
      target: "es2022",
      sourcemap: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: "vendor-react", test: /node_modules\/(react|react-dom|scheduler)\// },
              { name: "vendor-mantine", test: /node_modules\/@mantine\// },
              { name: "vendor-query", test: /node_modules\/@tanstack\// },
            ],
          },
        },
      },
    },
  };
});

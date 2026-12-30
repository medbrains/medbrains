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
      alias: [
        { find: "react", replacement: path.resolve(workspaceRoot, "node_modules/react") },
        { find: "react-dom", replacement: path.resolve(workspaceRoot, "node_modules/react-dom") },
        {
          find: /^@medbrains\/design-system\/styles\/(.*)$/,
          replacement: `${path.resolve(workspaceRoot, "packages/design-system/src/styles")}/$1`,
        },
        {
          find: /^@medbrains\/design-system\/assets\/(.*)$/,
          replacement: `${path.resolve(workspaceRoot, "packages/design-system/src/assets")}/$1`,
        },
        {
          find: /^@medbrains\/design-system\/tokens$/,
          replacement: path.resolve(workspaceRoot, "packages/design-system/src/theme/tokens.ts"),
        },
        {
          find: /^@medbrains\/design-system$/,
          replacement: path.resolve(workspaceRoot, "packages/design-system/src/index.ts"),
        },
      ],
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

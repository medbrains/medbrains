/**
 * DocTalk Mini-HIMS entry point — loads MedBrains Sans, IBM Plex Mono, and Mantine 9 theme.
 */
import "@medbrains/design-system/styles/fonts.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@medbrains/design-system/styles/global.scss";
import "./styles/app.scss";

import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { createMedBrainsTheme, cssVariableResolver } from "@medbrains/design-system";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const theme = createMedBrainsTheme();
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <MantineProvider
        theme={theme}
        cssVariablesResolver={cssVariableResolver}
        defaultColorScheme="light"
      >
        <Notifications position="top-right" autoClose={3500} />
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MantineProvider>
    </StrictMode>,
  );
}

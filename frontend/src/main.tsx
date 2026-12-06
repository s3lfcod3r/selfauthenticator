import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LangProvider } from "./lib/i18n";
// Schriften selbst ausliefern (statt Google Fonts): keine IP-Weitergabe an Google.
import "@fontsource/exo-2/400.css";
import "@fontsource/exo-2/500.css";
import "@fontsource/exo-2/600.css";
import "@fontsource/exo-2/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/orbitron/700.css";
import "@fontsource/orbitron/800.css";
import "./styles/app.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LangProvider>
      <App />
    </LangProvider>
  </React.StrictMode>,
);

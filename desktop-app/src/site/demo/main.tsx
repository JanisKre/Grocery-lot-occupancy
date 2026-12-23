import "./policy"; // first: the app's schemas are built on import
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "@renderer/components/ui/sonner";
import { TooltipProvider } from "@renderer/components/ui/tooltip";
import i18n from "@renderer/i18n";
import { notify } from "@renderer/lib/notify";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { readDemoQuery } from "../protocol";
import "../site.css";
import { DEMO_WATCHLIST, demoApi } from "./api";
import { DemoScene } from "./scenes";
import { DEMO_TEXTS } from "./texts";

const { scene, lang, dark } = readDemoQuery(window.location.search);
document.documentElement.classList.toggle("dark", dark);
void i18n.changeLanguage(lang);

window.api = demoApi(() => {
  const text = DEMO_TEXTS[lang].unavailable;
  notify.info(text);
  return text;
});
useWatchlistStore.setState({ list: [], active: DEMO_WATCHLIST });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <DemoScene scene={scene} />
      <Toaster position="bottom-left" closeLabel={i18n.t("common.close")} />
    </TooltipProvider>
  </StrictMode>,
);

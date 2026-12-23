import { registerSW } from "virtual:pwa-register";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./ui/App";
import { AppProvider } from "./ui/state";

const root = document.getElementById("root");
if (!root) throw new Error("No #root element");

createRoot(root).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);

// Offline from the second visit. A new version is found as the page loads, takes
// over at once and reloads it, before the old one could ask for files gone from
// the server.
if (import.meta.env.PROD) registerSW({ immediate: true });

// The better-choice lists' cache before its name carried the app's. The name says nothing of whose
// it is, on an origin every maxgfr.github.io page shares: only the lists of this very site go.
// The photos had an "off-images" too, left alone: their servers are anyone's, so nothing in it
// tells this site's photos from another's.
async function dropOldCache(name: string, ours: (url: string) => boolean) {
  if (!(await caches.has(name))) return;
  const cache = await caches.open(name);
  const old = (await cache.keys()).filter((request) => ours(request.url));
  for (const request of old) await cache.delete(request);
  // Emptied by this: it was ours. One found empty can be another site's, about to fill it.
  if (old.length && !(await cache.keys()).length) await caches.delete(name);
}
if ("caches" in window) {
  const lists = new URL("alternatives/", location.href).href;
  void dropOldCache("alternatives", (url) => url.startsWith(lists)).catch(() => undefined);
}

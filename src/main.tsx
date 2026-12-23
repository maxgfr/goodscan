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

// The runtime caches' names before they carried the app's: the photos one held opaque
// responses, each counted as megabytes of the origin's quota, shared by every maxgfr.github.io page.
// The names say nothing of whose they are: only what this site put there goes.
async function dropOldCache(name: string, ours: (url: string) => boolean) {
  if (!(await caches.has(name))) return;
  const cache = await caches.open(name);
  for (const request of await cache.keys()) if (ours(request.url)) await cache.delete(request);
  if (!(await cache.keys()).length) await caches.delete(name);
}
if ("caches" in window) {
  const lists = new URL("alternatives/", location.href).href;
  void dropOldCache("off-images", (url) =>
    /^https:\/\/images\.open\w+facts\.org\//.test(url),
  ).catch(() => undefined);
  void dropOldCache("alternatives", (url) => url.startsWith(lists)).catch(() => undefined);
}

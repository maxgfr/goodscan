/** What every view shares: language, region, food preferences, the AI model, the history. */
import type { LlmSettings } from "llm-connect";
import { useLlmSettings } from "llm-connect/react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { canSearchWeb } from "../ai/call";
import { LLM_KEY, llm, loadLlmSettings, savedSettings } from "../ai/settings";
import { clearAll, type HistoryItem, history as readHistory } from "../data/db";
import {
  askedLang,
  detectLang,
  detectRegion,
  forgetAskedLang,
  LANGS,
  type Lang,
  type Region,
  type Translate,
  translator,
} from "../i18n";
import { DEFAULT_PREFERENCES, IMPORTANCES, type Preferences } from "../score/match";
import { parseRoute } from "./router";
import { readItem, removeItem, WEB_KEY, writeItem } from "./storage";

const KEY = "goodscan-prefs";

/** Tells the other tabs that everything was erased: the history and the products are in IndexedDB, which says nothing. */
const tabs = "BroadcastChannel" in globalThis ? new BroadcastChannel("goodscan") : null;

interface Stored {
  /** "auto" follows the browser; English when nothing was picked. */
  lang?: Lang | "auto";
  region?: Region | "auto";
  preferences?: Preferences;
}

/** What was saved; a value this version does not know is left out, it would stop every page. */
function readStored(): Stored {
  try {
    const { lang, region, preferences } = (JSON.parse(readItem(KEY) ?? "{}") ?? {}) as Stored;
    const stored: Stored = {};
    if (lang === "auto" || (lang && Object.hasOwn(LANGS, lang))) stored.lang = lang;
    if (region === "us" || region === "eu" || region === "auto") stored.region = region;
    if (preferences && typeof preferences === "object" && !Array.isArray(preferences)) {
      stored.preferences = Object.fromEntries(
        Object.entries(preferences).filter(([, v]) => IMPORTANCES.includes(v)),
      );
    }
    return stored;
  } catch {
    return {};
  }
}

interface App {
  ready: boolean;
  lang: Lang;
  /** "auto" follows the browser (English when it speaks none of ours). */
  langSetting: Lang | "auto";
  setLang(lang: Lang | "auto"): void;
  region: Region;
  regionSetting: Region | "auto";
  setRegion(region: Region | "auto"): void;
  preferences: Preferences;
  setPreferences(p: Preferences): void;
  /** False once the browser refused to keep a change (storage full or blocked). */
  prefsPersisted: boolean;
  t: Translate;
  settings: LlmSettings | null;
  /** The model has its provider's web search; null while the catalog that says so loads. */
  webSearch: boolean | null;
  history: HistoryItem[];
  refreshHistory(): Promise<void>;
  /** Everything this site keeps in this browser: history, products, preferences, the AI model and its key. */
  eraseAll(): Promise<void>;
}

const Ctx = createContext<App | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [{ stored, persisted }, setStored] = useState(() => ({
    stored: readStored(),
    persisted: true,
  }));
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const llmState = useLlmSettings(llm);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the saved settings change
  const settings = useMemo(() => savedSettings(), [llmState.saved]);
  // What a provider's model takes comes from the catalog, fetched once one is connected.
  const needsCatalog = Boolean(settings?.providerId);
  const catalogLoading =
    needsCatalog && (llmState.catalogStatus === "idle" || llmState.catalogStatus === "loading");
  useEffect(() => {
    if (needsCatalog) llm.retryCatalog();
  }, [needsCatalog]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the catalog arrives
  const webSearch = useMemo(
    () => (settings ? (canSearchWeb({ settings }) ? true : catalogLoading ? null : false) : false),
    [settings, llmState.catalog, catalogLoading],
  );

  const langSetting = askedLang() ?? stored.lang ?? "en";
  const lang = langSetting === "auto" ? detectLang() : langSetting;
  const regionSetting = stored.region ?? "auto";
  const region = regionSetting === "auto" ? detectRegion() : regionSetting;
  const preferences = stored.preferences ?? DEFAULT_PREFERENCES;

  const update = useCallback((patch: Stored) => {
    setStored(({ stored: s, persisted: kept }) => {
      // On top of what is saved now: another tab may have changed the rest.
      const next: Stored = { ...(kept ? readStored() : s), ...patch };
      for (const k of Object.keys(next) as (keyof Stored)[])
        if (next[k] === undefined) delete next[k];
      // A full storage keeps the change for this page only, and the settings say so.
      return { stored: next, persisted: writeItem(KEY, JSON.stringify(next)) };
    });
  }, []);

  // Changed or erased in another tab: the same here.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === KEY) setStored({ stored: readStored(), persisted: true });
      if (e.key === LLM_KEY && e.newValue === null) void llm.clear();
    };
    // Reloaded, nothing is left on screen. Not on a product or a search: looking that up again would keep it anew.
    const erased = () => {
      if (/^(product|search)$/.test(parseRoute(location.hash).name))
        window.history.replaceState(null, "", "#/");
      location.reload();
    };
    window.addEventListener("storage", on);
    tabs?.addEventListener("message", erased);
    return () => {
      window.removeEventListener("storage", on);
      tabs?.removeEventListener("message", erased);
    };
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistory(await readHistory().catch(() => []));
  }, []);

  const eraseAll = useCallback(async () => {
    try {
      await clearAll();
      for (const key of [KEY, WEB_KEY]) removeItem(key);
      setStored({ stored: {}, persisted: true });
      await llm.clear();
    } finally {
      tabs?.postMessage("erased");
      await refreshHistory();
    }
  }, [refreshHistory]);

  useEffect(() => {
    // Start even if a store never answers (another tab holding it): the views cope with nothing.
    void Promise.race([
      Promise.all([loadLlmSettings(), refreshHistory()]),
      new Promise((r) => setTimeout(r, 5000)),
    ]).finally(() => setReady(true));
  }, [refreshHistory]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<App>(
    () => ({
      ready,
      lang,
      langSetting,
      setLang: (l) => {
        forgetAskedLang();
        update({ lang: l });
      },
      region,
      regionSetting,
      setRegion: (r) => update({ region: r }),
      preferences,
      setPreferences: (p) => update({ preferences: p }),
      prefsPersisted: persisted,
      t: translator(lang),
      settings,
      webSearch,
      history,
      refreshHistory,
      eraseAll,
    }),
    [
      ready,
      lang,
      langSetting,
      region,
      regionSetting,
      preferences,
      persisted,
      settings,
      webSearch,
      history,
      refreshHistory,
      eraseAll,
      update,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): App {
  const app = useContext(Ctx);
  if (!app) throw new Error("useApp outside AppProvider");
  return app;
}

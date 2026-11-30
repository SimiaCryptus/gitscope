import { useEffect, useState } from "react";

export type ResolvedTheme =
  | "dark"
  | "synthwave"
  | "cyber-amber"
  | "nordic"
  | "emerald"
  | "crimson"
  | "high-contrast"
  | "light"
  | "warm"
  | "sakura"
  | "oceanic"
  | "solarized"
  | "lavender";

export type ThemePreference = "system" | ResolvedTheme;

export interface ThemeOption {
  id: ThemePreference;
  label: string;
  description: string;
  group: "dark" | "light" | "auto";
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: "dark",
    label: "Midnight",
    description: "Observed dark slate & lime",
    group: "dark",
  },
  {
    id: "synthwave",
    label: "Synthwave",
    description: "Neon magenta & mint on deep plum",
    group: "dark",
  },
  {
    id: "cyber-amber",
    label: "Cyber Amber",
    description: "Molten gold & cobalt on espresso",
    group: "dark",
  },
  {
    id: "nordic",
    label: "Nordic Frost",
    description: "Glacial cyan & coral on arctic steel",
    group: "dark",
  },
  {
    id: "emerald",
    label: "Forest Canopy",
    description: "Luminous jade & orchid on deep pine",
    group: "dark",
  },
  {
    id: "crimson",
    label: "Volcanic",
    description: "Fiery vermilion & aqua on garnet",
    group: "dark",
  },
  {
    id: "high-contrast",
    label: "High Contrast",
    description: "Obsidian WCAG AAA+ dark",
    group: "dark",
  },
  {
    id: "light",
    label: "Daylight",
    description: "Cool light slate & forest lime",
    group: "light",
  },
  {
    id: "warm",
    label: "Warm Paper",
    description: "Warm ivory & botanical lime",
    group: "light",
  },
  {
    id: "sakura",
    label: "Sakura Blossom",
    description: "Cherry rose & jade on petal blush",
    group: "light",
  },
  {
    id: "oceanic",
    label: "Ocean Breeze",
    description: "Cerulean & tangerine on coastal sky",
    group: "light",
  },
  {
    id: "solarized",
    label: "Solarized Cream",
    description: "Teal & magenta on golden parchment",
    group: "light",
  },
  {
    id: "lavender",
    label: "Lavender Mist",
    description: "Royal violet & gold on soft lilac",
    group: "light",
  },
  {
    id: "system",
    label: "System",
    description: "Follow OS light/dark mode",
    group: "auto",
  },
] as const;

const STORAGE_KEY = "gitscope:theme";
const VALID_PREFS = new Set<string>(THEME_OPTIONS.map((t) => t.id));

const LIGHT_THEMES = new Set<ResolvedTheme>([
  "light",
  "warm",
  "sakura",
  "oceanic",
  "solarized",
  "lavender",
]);

const META_THEME_COLOR: Record<ResolvedTheme, string> = {
  dark: "#0f131a",
  synthwave: "#130c20",
  "cyber-amber": "#180d07",
  nordic: "#0b1b26",
  emerald: "#04160d",
  crimson: "#1d0a0b",
  "high-contrast": "#040406",
  light: "#f6f8fa",
  warm: "#f8f5ef",
  sakura: "#ffeff6",
  oceanic: "#e6f7fe",
  solarized: "#f8f2dd",
  lavender: "#f4f1ff",
};

type Listener = () => void;
const listeners = new Set<Listener>();
let currentPreference: ThemePreference = "dark";
let initialized = false;

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "dark";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && VALID_PREFS.has(raw)) {
      return raw as ThemePreference;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return "dark";
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref !== "system") return pref;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

export function getThemePreference(): ThemePreference {
  return currentPreference;
}

export function getResolvedTheme(): ResolvedTheme {
  return resolveTheme(currentPreference);
}

export function getMonacoTheme(
  resolved: ResolvedTheme = getResolvedTheme(),
): "vs-dark" | "vs" | "hc-black" {
  if (resolved === "high-contrast") return "hc-black";
  if (LIGHT_THEMES.has(resolved)) return "vs";
  return "vs-dark";
}

function applyThemeToDocument(pref: ThemePreference): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (pref === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", pref);
  }
  const resolved = resolveTheme(pref);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", META_THEME_COLOR[resolved]);
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function initTheme(): ThemePreference {
  if (!initialized) {
    initialized = true;
    currentPreference = readStoredPreference();
    applyThemeToDocument(currentPreference);
    if (typeof window !== "undefined" && window.matchMedia) {
      const mql = window.matchMedia("(prefers-color-scheme: light)");
      const onChange = () => {
        if (currentPreference === "system") {
          applyThemeToDocument("system");
          notify();
        }
      };
      mql.addEventListener?.("change", onChange);
    }
  }
  return currentPreference;
}

export function setThemePreference(pref: ThemePreference): void {
  if (!VALID_PREFS.has(pref)) return;
  currentPreference = pref;
  initialized = true;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      // Ignore storage access errors.
    }
  }
  applyThemeToDocument(pref);
  notify();
}

export function subscribeTheme(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setTheme: (pref: ThemePreference) => void;
} {
  const [preference, setPreference] = useState<ThemePreference>(() =>
    initTheme(),
  );
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(initTheme()),
  );

  useEffect(() => {
    return subscribeTheme(() => {
      setPreference(currentPreference);
      setResolved(resolveTheme(currentPreference));
    });
  }, []);

  return {
    preference,
    resolved,
    setTheme: setThemePreference,
  };
}

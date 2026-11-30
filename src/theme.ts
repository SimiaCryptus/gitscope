import { useEffect, useState } from "react";

export type ResolvedTheme =
  | "dark"
  | "synthwave"
  | "cyberAmber"
  | "nordic"
  | "emerald"
  | "crimson"
  | "highContrast"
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

export interface ThemeSwatch {
  canvas: string;
  surface: string;
  brand: string;
  accent: string;
  text: string;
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
    description: "Neon magenta & mint on royal ultraviolet",
    group: "dark",
  },
  {
    id: "cyberAmber",
    label: "Cyber Amber",
    description: "Molten gold & cobalt on roasted umber",
    group: "dark",
  },
  {
    id: "nordic",
    label: "Nordic Frost",
    description: "Glacial cyan & coral on deep fjord blue",
    group: "dark",
  },
  {
    id: "emerald",
    label: "Forest Canopy",
    description: "Sunlit jade & orchid on botanical pine",
    group: "dark",
  },
  {
    id: "crimson",
    label: "Volcanic",
    description: "Blazing tangerine & aqua on burgundy velvet",
    group: "dark",
  },
  {
    id: "highContrast",
    label: "High Contrast",
    description: "Obsidian WCAG AAA+ dark",
    group: "dark",
  },
  {
    id: "light",
    label: "Daylight",
    description: "Crisp sky-slate & forest emerald",
    group: "light",
  },
  {
    id: "warm",
    label: "Warm Paper",
    description: "Pine & plum on antique linen",
    group: "light",
  },
  {
    id: "sakura",
    label: "Sakura Blossom",
    description: "Crimson cherry & matcha on petal pink",
    group: "light",
  },
  {
    id: "oceanic",
    label: "Ocean Breeze",
    description: "Deep cobalt & tangerine on coastal lagoon",
    group: "light",
  },
  {
    id: "solarized",
    label: "Solarized Cream",
    description: "Cyan-teal & rose on golden parchment",
    group: "light",
  },
  {
    id: "lavender",
    label: "Lavender Mist",
    description: "Royal amethyst & gold on wisteria lilac",
    group: "light",
  },
  {
    id: "system",
    label: "System",
    description: "Follow OS light/dark mode",
    group: "auto",
  },
] as const;

export const THEME_SWATCHES: Record<ResolvedTheme, ThemeSwatch> = {
  dark: {
    canvas: "#101319",
    surface: "#171d27",
    brand: "#b5f477",
    accent: "#b4a1ea",
    text: "#d9e1ed",
  },
  synthwave: {
    canvas: "#291257",
    surface: "#321e6d",
    brand: "#ff47c0",
    accent: "#89e1ab",
    text: "#eae5ff",
  },
  cyberAmber: {
    canvas: "#431a02",
    surface: "#522600",
    brand: "#fbba00",
    accent: "#69bdff",
    text: "#fae8d5",
  },
  nordic: {
    canvas: "#003459",
    surface: "#004369",
    brand: "#31e5ea",
    accent: "#ff979e",
    text: "#ddf2fe",
  },
  emerald: {
    canvas: "#00351f",
    surface: "#004326",
    brand: "#88e97e",
    accent: "#e2a7f6",
    text: "#ddf1e4",
  },
  crimson: {
    canvas: "#490715",
    surface: "#5c1019",
    brand: "#ff7e3d",
    accent: "#54e2e9",
    text: "#fee4e2",
  },
  highContrast: {
    canvas: "#040406",
    surface: "#0c0e13",
    brand: "#bafd75",
    accent: "#c2b0fb",
    text: "#eff2f6",
  },
  light: {
    canvas: "#e7eff7",
    surface: "#d7e4f0",
    brand: "#14720b",
    accent: "#604694",
    text: "#121b26",
  },
  warm: {
    canvas: "#eed9bd",
    surface: "#e7cba8",
    brand: "#006c27",
    accent: "#71377b",
    text: "#25170a",
  },
  sakura: {
    canvas: "#fcc6dc",
    surface: "#f5b5d2",
    brand: "#a2005b",
    accent: "#006c44",
    text: "#220e1a",
  },
  oceanic: {
    canvas: "#a6e1f1",
    surface: "#8ed5ec",
    brand: "#0051b0",
    accent: "#934404",
    text: "#031923",
  },
  solarized: {
    canvas: "#efdca1",
    surface: "#e9cc88",
    brand: "#00666d",
    accent: "#842d5c",
    text: "#201705",
  },
  lavender: {
    canvas: "#d6ccff",
    surface: "#c8befa",
    brand: "#552cba",
    accent: "#6f5904",
    text: "#151327",
  },
};

export const GIT_THEME_CONFIG_KEY = "gitscope.theme";

const STORAGE_KEY = "gitscope:theme";
const VALID_PREFS = new Set<string>(THEME_OPTIONS.map((t) => t.id));
const PREF_BY_LOWER = new Map<string, ThemePreference>(
  THEME_OPTIONS.map((t) => [t.id.toLowerCase(), t.id]),
);

/** Normalizes a raw theme string (e.g. from `git config gitscope.theme`) case-insensitively. */
export function normalizeThemePreference(
  raw?: string | null,
): ThemePreference | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  return PREF_BY_LOWER.get(trimmed) ?? null;
}

const LIGHT_THEMES = new Set<ResolvedTheme>([
  "light",
  "warm",
  "sakura",
  "oceanic",
  "solarized",
  "lavender",
]);

const META_THEME_COLOR: Record<ResolvedTheme, string> = {
  dark: "#101319",
  synthwave: "#291257",
  cyberAmber: "#431a02",
  nordic: "#003459",
  emerald: "#00351f",
  crimson: "#490715",
  highContrast: "#040406",
  light: "#e7eff7",
  warm: "#eed9bd",
  sakura: "#fcc6dc",
  oceanic: "#a6e1f1",
  solarized: "#efdca1",
  lavender: "#d6ccff",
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
  if (resolved === "highContrast") return "hc-black";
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

export function setThemePreference(
  pref: ThemePreference,
  options?: { persist?: boolean },
): void {
  if (!VALID_PREFS.has(pref)) return;
  currentPreference = pref;
  initialized = true;
  if (options?.persist !== false && typeof window !== "undefined") {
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

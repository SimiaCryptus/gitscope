import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import themeModule from "../src/theme.themecad.js";
import {
  THEME_OPTIONS,
  getMonacoTheme,
  resolveTheme,
  type ResolvedTheme,
} from "../src/theme";

const srcDir = resolve(import.meta.dirname, "../src");

const ALL_RESOLVED_THEMES: ResolvedTheme[] = [
  "dark",
  "synthwave",
  "cyberAmber",
  "nordic",
  "emerald",
  "crimson",
  "highContrast",
  "light",
  "warm",
  "sakura",
  "oceanic",
  "solarized",
  "lavender",
];

describe("ThemeCAD color themes", () => {
  it("exposes all 13 themes plus system and maps Monaco themes", () => {
    expect(THEME_OPTIONS.map((o) => o.id)).toEqual([
      ...ALL_RESOLVED_THEMES,
      "system",
    ]);

    for (const id of ALL_RESOLVED_THEMES) {
      expect(resolveTheme(id)).toBe(id);
    }

    expect(getMonacoTheme("dark")).toBe("vs-dark");
    expect(getMonacoTheme("synthwave")).toBe("vs-dark");
    expect(getMonacoTheme("cyberAmber")).toBe("vs-dark");
    expect(getMonacoTheme("nordic")).toBe("vs-dark");
    expect(getMonacoTheme("emerald")).toBe("vs-dark");
    expect(getMonacoTheme("crimson")).toBe("vs-dark");
    expect(getMonacoTheme("highContrast")).toBe("hc-black");
    expect(getMonacoTheme("light")).toBe("vs");
    expect(getMonacoTheme("warm")).toBe("vs");
    expect(getMonacoTheme("sakura")).toBe("vs");
    expect(getMonacoTheme("oceanic")).toBe("vs");
    expect(getMonacoTheme("solarized")).toBe("vs");
    expect(getMonacoTheme("lavender")).toBe("vs");
  });

  it("exports a valid theme.themecad.js module with all 13 themes", () => {
    expect(themeModule.project).toBe("GitScope");
    expect(themeModule.output.css).toBe("tokens.css");
    expect(themeModule.output.prefix).toBe("color-");
    expect(themeModule.output.format).toBe("oklch");
    expect(themeModule.pcad).toContain("space oklab");
    expect(themeModule.pcad).toContain("gamut srgb");
    for (const id of ALL_RESOLVED_THEMES) {
      expect(themeModule.pcad).toContain(`theme ${id} {`);
    }
    expect(themeModule.preview.css).toContain("--color-canvas");
    expect(themeModule.preview.html).toContain("GitScope");
    expect(themeModule.doc.summary).toContain("13");
  });

  it("contains ThemeCAD-solved tokens.css with OKLCH properties for every theme", () => {
    const css = readFileSync(resolve(srcDir, "tokens.css"), "utf-8");
    expect(css).toMatch(/^\/\* Point-CAD theme — 22 colours, themes:/);
    for (const id of ALL_RESOLVED_THEMES) {
      expect(css).toContain(`[data-theme="${id}"]`);
    }
    expect(css).toContain("@media (prefers-color-scheme: light)");
    for (const token of [
      "--color-canvas",
      "--color-brand",
      "--color-surface-0",
      "--color-surface-1",
      "--color-surface-2",
      "--color-surface-3",
      "--color-text",
      "--color-text-strong",
      "--color-text-muted",
      "--color-border",
      "--color-border-subtle",
      "--color-on-brand",
      "--color-accent",
      "--color-info",
      "--color-warning",
      "--color-danger",
      "--color-rose",
    ]) {
      expect(css).toContain(token);
    }
  });
});

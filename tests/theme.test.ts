import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
  "cyber-amber",
  "nordic",
  "emerald",
  "crimson",
  "high-contrast",
  "light",
  "warm",
  "sakura",
  "oceanic",
  "solarized",
  "lavender",
];

describe("Point-CAD color themes", () => {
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
    expect(getMonacoTheme("cyber-amber")).toBe("vs-dark");
    expect(getMonacoTheme("nordic")).toBe("vs-dark");
    expect(getMonacoTheme("emerald")).toBe("vs-dark");
    expect(getMonacoTheme("crimson")).toBe("vs-dark");
    expect(getMonacoTheme("high-contrast")).toBe("hc-black");
    expect(getMonacoTheme("light")).toBe("vs");
    expect(getMonacoTheme("warm")).toBe("vs");
    expect(getMonacoTheme("sakura")).toBe("vs");
    expect(getMonacoTheme("oceanic")).toBe("vs");
    expect(getMonacoTheme("solarized")).toBe("vs");
    expect(getMonacoTheme("lavender")).toBe("vs");
  });

  it("includes a complete Point-CAD sketch (theme.tcad) with all 13 themes", () => {
    const tcad = readFileSync(resolve(srcDir, "theme.tcad"), "utf-8");
    expect(tcad).toContain("space oklab");
    expect(tcad).toContain("gamut srgb");
    expect(tcad).toContain('template html "preview.html"');
    expect(tcad).toContain('template css "preview.css"');
    expect(tcad).toContain('output css "tokens.css"');
    for (const id of ALL_RESOLVED_THEMES) {
      expect(tcad).toContain(`theme ${id} {`);
    }
  });

  it("emits tokens.css with OKLCH custom properties for every theme", () => {
    const css = readFileSync(resolve(srcDir, "tokens.css"), "utf-8");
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

  it("embeds a valid JSON theme-doc harness in preview.html", () => {
    const html = readFileSync(resolve(srcDir, "preview.html"), "utf-8");
    const match = html.match(
      /<script type="application\/json" id="theme-doc">([\s\S]*?)<\/script>/,
    );
    expect(match).not.toBeNull();
    const doc = JSON.parse(match![1].replace(/<\\\//g, "</"));
    expect(doc.generator).toBe("analyze.op");
    expect(doc.doc.project).toBe("GitScope");
    expect(doc.pcad).toContain("theme synthwave {");
    expect(doc.pcad).toContain("theme sakura {");
    expect(doc.doc.preview.css).toContain("--color-canvas");
    expect(doc.doc.preview.html).toContain("GitScope");
  });
});

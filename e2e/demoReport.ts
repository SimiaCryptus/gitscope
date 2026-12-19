import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

export interface ReportEntry {
  kind: "note" | "screenshot";
  text: string;
  imageRelPath?: string;
  alt?: string;
}

export interface ReportSection {
  title: string;
  status: "passed" | "failed" | "running";
  durationMs?: number;
  entries: ReportEntry[];
}

export class DemoReport {
  readonly demoDir: string;
  readonly screenshotsDir: string;
  readonly reportPath: string;
  private sections: ReportSection[] = [];
  private activeSection: ReportSection | null = null;
  private screenshotIndex = 0;

  constructor(baseDir = path.resolve(process.cwd(), "demo")) {
    this.demoDir = baseDir;
    this.screenshotsDir = path.join(this.demoDir, "screenshots");
    this.reportPath = path.join(this.demoDir, "report.md");
  }

  init(): void {
    rmSync(this.screenshotsDir, { recursive: true, force: true });
    mkdirSync(this.screenshotsDir, { recursive: true });
  }

  startSection(title: string): ReportSection {
    const section: ReportSection = {
      title,
      status: "running",
      entries: [],
    };
    this.sections.push(section);
    this.activeSection = section;
    return section;
  }

  endSection(status: "passed" | "failed", durationMs?: number): void {
    if (!this.activeSection) return;
    this.activeSection.status = status;
    this.activeSection.durationMs = durationMs;
    this.activeSection = null;
  }

  log(text: string): void {
    if (!this.activeSection) {
      this.startSection("General");
    }
    this.activeSection!.entries.push({ kind: "note", text });
  }

  async capture(
    page: Page,
    slug: string,
    narrative: string,
    options?: { fullPage?: boolean },
  ): Promise<string> {
    if (!this.activeSection) {
      this.startSection("General");
    }
    this.screenshotIndex += 1;
    const prefix = String(this.screenshotIndex).padStart(2, "0");
    const safeSlug = slug.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "");
    const maxWidth = Number.parseInt(process.env.DEMO_SCREENSHOT_MAX_WIDTH ?? "1280", 10) || 1280;
    const quality = Number.parseInt(process.env.DEMO_SCREENSHOT_QUALITY ?? "82", 10) || 82;
    const filename = `${prefix}-${safeSlug}.webp`;
    const absPath = path.join(this.screenshotsDir, filename);
    const relPath = `screenshots/${filename}`;

    const pngBuffer = await page.screenshot({
      fullPage: options?.fullPage ?? true,
    });
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "-i",
        "pipe:0",
        "-vf",
        `scale='min(${maxWidth},iw)':-1:flags=lanczos`,
        "-c:v",
        "libwebp",
        "-quality",
        String(quality),
        "-frames:v",
        "1",
        absPath,
      ],
      { input: pngBuffer, stdio: ["pipe", "ignore", "pipe"] },
    );

    this.activeSection!.entries.push({
      kind: "screenshot",
      text: narrative,
      imageRelPath: relPath,
      alt: narrative,
    });

    return absPath;
  }

  write(): string {
    mkdirSync(this.demoDir, { recursive: true });
    const lines: string[] = [];
    const now = new Date().toISOString();
    const total = this.sections.length;
    const passed = this.sections.filter((s) => s.status === "passed").length;
    const failed = this.sections.filter((s) => s.status === "failed").length;

    lines.push("# GitScope Playwright E2E Report");
    lines.push("");
    lines.push(`- **Generated:** ${now}`);
    lines.push(`- **Tests:** ${passed}/${total} passed${failed > 0 ? `, ${failed} failed` : ""}`);
    lines.push(`- **Screenshots:** ${this.screenshotIndex}`);
    lines.push("");

    for (const [idx, section] of this.sections.entries()) {
      const badge =
        section.status === "passed"
          ? "PASS"
          : section.status === "failed"
            ? "FAIL"
            : "RUNNING";
      const duration =
        section.durationMs !== undefined
          ? ` (${(section.durationMs / 1000).toFixed(1)}s)`
          : "";
      lines.push(`## ${idx + 1}. ${section.title}`);
      lines.push("");
      lines.push(`**Status:** ${badge}${duration}`);
      lines.push("");

      for (const entry of section.entries) {
        if (entry.kind === "note") {
          lines.push(`- ${entry.text}`);
        } else if (entry.kind === "screenshot" && entry.imageRelPath) {
          lines.push("");
          lines.push(`### ${entry.text}`);
          lines.push("");
          lines.push(`![${entry.alt ?? entry.text}](${entry.imageRelPath})`);
          lines.push("");
        }
      }

      lines.push("");
    }

    const content = lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
    writeFileSync(this.reportPath, content, "utf8");
    return this.reportPath;
  }
}

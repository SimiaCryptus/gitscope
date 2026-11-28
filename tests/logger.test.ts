import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  buildDiagnosticsReport,
  clearLogHistory,
  createLogger,
  formatError,
  getLogHistory,
  setLogLevel,
  summarizeValue,
} from "../src/logger";

describe("logger", () => {
  beforeEach(() => {
    clearLogHistory();
    setLogLevel("debug");
  });

  it("records structured log entries and respects log levels", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const log = createLogger("test-scope");

    setLogLevel("info");
    log.debug("hidden debug");
    log.info("visible info", { count: 3 });

    expect(debugSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(
      "[GitScope:test-scope]",
      "visible info",
      { count: 3 },
    );

    // History still retains entries for diagnostics
    const entries = getLogHistory();
    expect(entries.length).toBe(2);
    expect(entries[1].scope).toBe("test-scope");
    expect(entries[1].message).toBe("visible info");

    infoSpy.mockRestore();
    debugSpy.mockRestore();
  });

  it("summarizes large strings and binary buffers safely", () => {
    const bigBytes = new Uint8Array(4096);
    expect(summarizeValue(bigBytes)).toBe("Uint8Array(4096 bytes)");

    const longText = "a".repeat(300);
    const summarized = summarizeValue(longText) as string;
    expect(summarized).toContain("300 chars");
    expect(summarized.length).toBeLessThan(200);
  });

  it("formats errors and builds JSON diagnostics reports", () => {
    const err = formatError(new TypeError("bad input"));
    expect(err.name).toBe("TypeError");
    expect(err.message).toBe("bad input");
    expect(err.stack).toBeTruthy();

    const log = createLogger("diag");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    log.warn("sample warning");
    warnSpy.mockRestore();

    const report = JSON.parse(buildDiagnosticsReport({ view: "History" }));
    expect(report.context).toEqual({ view: "History" });
    expect(report.recentLogs.length).toBe(1);
    expect(report.recentLogs[0].message).toBe("sample warning");
  });
});

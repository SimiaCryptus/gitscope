import { describe, it, expect } from "vitest";
import {
  parseUrlState,
  serializeUrlState,
  resolveCommitOid,
  urlStatesEqual,
  viewToSlug,
  slugToView,
} from "../src/urlState";

describe("urlState", () => {
  it("maps views and slugs round-trip", () => {
    expect(viewToSlug("History")).toBe("history");
    expect(viewToSlug("Working files")).toBe("files");
    expect(viewToSlug("Rewrite simulator")).toBe("simulator");
    expect(viewToSlug("Terminal")).toBe("terminal");

    expect(slugToView("files")).toBe("Working files");
    expect(slugToView("FILES")).toBe("Working files");
    expect(slugToView("simulator")).toBe("Rewrite simulator");
    expect(slugToView("terminal")).toBe("Terminal");
    expect(slugToView("merge")).toBeUndefined();
    expect(slugToView("timeline")).toBeUndefined();
    expect(slugToView("detective")).toBeUndefined();
    expect(slugToView("challenges")).toBeUndefined();
    expect(slugToView("unknown")).toBeUndefined();
  });

  it("parses and serializes URL state cleanly", () => {
    const parsed = parseUrlState(
      "?ws=abc-123&view=files&commit=deadbeef&file=src%2Fapp.ts&modal=about",
    );
    expect(parsed).toEqual({
      ws: "abc-123",
      view: "Working files",
      commit: "deadbeef",
      file: "src/app.ts",
      modal: "about",
    });

    const url = serializeUrlState(parsed, "/gitscope/", "");
    expect(url).toBe(
      "/gitscope/?ws=abc-123&view=files&commit=deadbeef&file=src%2Fapp.ts&modal=about",
    );
  });

  it("omits default History view slug and preserves debug/log query flags", () => {
    const url = serializeUrlState(
      { ws: "lab-1", view: "History", commit: "1234567", q: "fix" },
      "/",
      "?debug=1&log=debug",
    );
    expect(url).toBe("/?log=debug&debug=1&ws=lab-1&commit=1234567&q=fix");
  });

  it("ignores non-linkable modals when parsing", () => {
    const parsed = parseUrlState("?modal=workspace&view=terminal");
    expect(parsed).toEqual({ view: "Terminal" });
  });

  it("resolves exact and prefix commit OIDs", () => {
    const commits = [
      { oid: "abcdef1234567890abcdef1234567890abcdef12" },
      { oid: "1234567890abcdef1234567890abcdef12345678" },
    ];
    expect(resolveCommitOid(commits, commits[0].oid)).toBe(commits[0].oid);
    expect(resolveCommitOid(commits, "1234567")).toBe(commits[1].oid);
    expect(resolveCommitOid(commits, "abc")).toBeUndefined();
    expect(resolveCommitOid(commits, "ffffff")).toBeUndefined();
  });

  it("compares UrlState values accurately", () => {
    expect(
      urlStatesEqual({ ws: "a", view: "History" }, { ws: "a" }),
    ).toBe(true);
    expect(
      urlStatesEqual({ ws: "a", view: "History" }, { ws: "a", view: "Terminal" }),
    ).toBe(false);
  });
});

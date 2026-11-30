import { describe, expect, it } from "vitest";
import { buildCliPreview } from "../src/chatApi";
import { parseUrlState, serializeUrlState } from "../src/urlState";

describe("git-chat CLI preview builder & URL routing", () => {
  it("builds CLI previews for all git-chat modes", () => {
    expect(buildCliPreview({ mode: "general" })).toBe("git chat");

    expect(
      buildCliPreview({
        mode: "log",
        model: "anthropic::claude-sonnet-4-5",
        limit: 50,
        author: "alice",
        revRange: "main..HEAD",
        path: "src/",
      }),
    ).toBe(
      "git chat --model anthropic::claude-sonnet-4-5 log -n 50 --author=alice main..HEAD -- src/",
    );

    expect(
      buildCliPreview({
        mode: "diff",
        diffTarget: "staged",
        ignoreWhitespace: true,
        pathspecs: ["Cargo.toml"],
      }),
    ).toBe("git chat diff --cached -w -- Cargo.toml");

    expect(
      buildCliPreview({
        mode: "diff",
        diffTarget: "range",
        baseRef: "main",
        compareRef: "feature",
        mergeBase: true,
      }),
    ).toBe("git chat diff --merge-base main...feature");

    expect(
      buildCliPreview({
        mode: "mergetool",
        pathspecs: ["src/conflict.rs"],
      }),
    ).toBe("git chat mergetool -- src/conflict.rs");

    expect(
      buildCliPreview({
        mode: "commit",
        all: true,
        amend: true,
      }),
    ).toBe("git chat commit -a --amend");

    expect(
      buildCliPreview({
        mode: "command",
        gitCommand: "git stash list",
      }),
    ).toBe("git chat stash list");
  });

  it("round-trips the Chat view slug in URL state", () => {
    const url = serializeUrlState({ ws: "repo", view: "Chat" }, "/", "");
    expect(url).toBe("/?ws=repo&view=chat");
    const parsed = parseUrlState("?ws=repo&view=chat");
    expect(parsed.view).toBe("Chat");
    expect(parsed.ws).toBe("repo");
  });
});

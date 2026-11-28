import { describe, it, expect, beforeEach } from "vitest";
import { Writable } from "node:stream";
import {
  parseConfig,
  validateProxyRequest,
  buildUpstreamHeaders,
  fetchCatalog,
  resetCatalogCache,
  handleStreamingRequest,
} from "../terraform/lambda/git-proxy.mjs";

const baseConfig = parseConfig({
  ALLOWED_GITHUB_OWNERS: "SimiaCryptus",
  ALLOWED_ORIGINS: "https://gitscope.cognotik.com",
  ALLOW_GIT_PUSH: "false",
  ORIGIN_VERIFY_SECRET: "super-secret-verify",
});

function makeEvent(overrides: Record<string, any> = {}) {
  return {
    rawPath: "/git/github.com/SimiaCryptus/gitscope.git/info/refs",
    rawQueryString: "service=git-upload-pack",
    requestContext: { http: { method: "GET" } },
    headers: {
      origin: "https://gitscope.cognotik.com",
      "x-origin-verify": "super-secret-verify",
    },
    ...overrides,
  };
}

describe("SimiaCryptus Git Smart-HTTP proxy policy", () => {
  it("allows SimiaCryptus info/refs and git-upload-pack requests", () => {
    const refs = validateProxyRequest(makeEvent(), baseConfig);
    expect(refs).toMatchObject({
      ok: true,
      kind: "git",
      method: "GET",
      upstreamUrl:
        "https://github.com/SimiaCryptus/gitscope.git/info/refs?service=git-upload-pack",
    });

    const pack = validateProxyRequest(
      makeEvent({
        rawPath: "/git/github.com/SimiaCryptus/cognotik/git-upload-pack",
        rawQueryString: "",
        requestContext: { http: { method: "POST" } },
      }),
      baseConfig,
    );
    expect(pack).toMatchObject({
      ok: true,
      kind: "git",
      method: "POST",
      upstreamUrl: "https://github.com/SimiaCryptus/cognotik.git/git-upload-pack",
    });
  });

  it("rejects non-SimiaCryptus owners, open proxy attempts, and path traversal", () => {
    const otherOwner = validateProxyRequest(
      makeEvent({
        rawPath: "/git/github.com/torvalds/linux.git/info/refs",
      }),
      baseConfig,
    );
    expect(otherOwner.ok).toBe(false);
    expect(otherOwner.status).toBe(403);

    const openProxy = validateProxyRequest(
      makeEvent({
        rawPath: "/git/evil.example.com/SimiaCryptus/gitscope.git/info/refs",
      }),
      baseConfig,
    );
    expect(openProxy.ok).toBe(false);
    expect(openProxy.status).toBe(403);

    for (const badPath of [
      "/git/github.com/SimiaCryptus/../torvalds/info/refs",
      "/git/github.com/SimiaCryptus/%2e%2e/info/refs",
      "/git/github.com/SimiaCryptus/foo@evil/info/refs",
    ]) {
      const res = validateProxyRequest(makeEvent({ rawPath: badPath }), baseConfig);
      expect(res.ok).toBe(false);
      expect(res.status).toBe(400);
    }
  });

  it("enforces X-Origin-Verify and Origin allowlist", () => {
    const missingSecret = validateProxyRequest(
      makeEvent({ headers: { origin: "https://gitscope.cognotik.com" } }),
      baseConfig,
    );
    expect(missingSecret.ok).toBe(false);
    expect(missingSecret.status).toBe(403);

    const badOrigin = validateProxyRequest(
      makeEvent({
        headers: {
          origin: "https://attacker.example",
          "x-origin-verify": "super-secret-verify",
        },
      }),
      baseConfig,
    );
    expect(badOrigin.ok).toBe(false);
    expect(badOrigin.status).toBe(403);
  });

  it("blocks git-receive-pack when ALLOW_GIT_PUSH=false and requires auth when true", () => {
    const blockedRefs = validateProxyRequest(
      makeEvent({ rawQueryString: "service=git-receive-pack" }),
      baseConfig,
    );
    expect(blockedRefs.ok).toBe(false);
    expect(blockedRefs.status).toBe(403);

    const blockedPost = validateProxyRequest(
      makeEvent({
        rawPath: "/git/github.com/SimiaCryptus/gitscope.git/git-receive-pack",
        rawQueryString: "",
        requestContext: { http: { method: "POST" } },
      }),
      baseConfig,
    );
    expect(blockedPost.ok).toBe(false);
    expect(blockedPost.status).toBe(403);

    const pushConfig = parseConfig({
      ALLOWED_GITHUB_OWNERS: "SimiaCryptus",
      ALLOWED_ORIGINS: "https://gitscope.cognotik.com",
      ALLOW_GIT_PUSH: "true",
      ORIGIN_VERIFY_SECRET: "super-secret-verify",
    });

    const noAuth = validateProxyRequest(
      makeEvent({
        rawPath: "/git/github.com/SimiaCryptus/gitscope.git/git-receive-pack",
        rawQueryString: "",
        requestContext: { http: { method: "POST" } },
      }),
      pushConfig,
    );
    expect(noAuth.ok).toBe(false);
    expect(noAuth.status).toBe(401);

    const withAuth = validateProxyRequest(
      makeEvent({
        rawPath: "/git/github.com/SimiaCryptus/gitscope.git/git-receive-pack",
        rawQueryString: "",
        requestContext: { http: { method: "POST" } },
        headers: {
          origin: "https://gitscope.cognotik.com",
          "x-origin-verify": "super-secret-verify",
          authorization: "Basic dXNlcjpwYXQ=",
        },
      }),
      pushConfig,
    );
    expect(withAuth.ok).toBe(true);
    expect(withAuth.forwardAuth).toBe(true);
  });

  it("sanitizes forwarded upstream headers", () => {
    const out = buildUpstreamHeaders(
      {
        "Content-Type": "application/x-git-upload-pack-request",
        "Git-Protocol": "version=2",
        Cookie: "session=secret",
        "X-Origin-Verify": "super-secret-verify",
        Authorization: "Basic secret",
      },
      false,
    );
    expect(out["Content-Type"]).toBe("application/x-git-upload-pack-request");
    expect(out["Git-Protocol"]).toBe("version=2");
    expect(out["Cookie"]).toBeUndefined();
    expect(out["X-Origin-Verify"]).toBeUndefined();
    expect(out["Authorization"]).toBeUndefined();
  });
});

describe("SimiaCryptus catalog & streaming response", () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  it("fetches, filters private repos, and caches /git/catalog", async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls++;
      return new Response(
        JSON.stringify([
          {
            name: "gitscope",
            full_name: "SimiaCryptus/gitscope",
            owner: { login: "SimiaCryptus" },
            description: "Visual Git workspace",
            clone_url: "https://github.com/SimiaCryptus/gitscope.git",
            html_url: "https://github.com/SimiaCryptus/gitscope",
            default_branch: "main",
            pushed_at: "2026-11-28T00:00:00Z",
            stargazers_count: 5,
            language: "TypeScript",
            private: false,
          },
          {
            name: "secret-repo",
            full_name: "SimiaCryptus/secret-repo",
            private: true,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const first = await fetchCatalog(baseConfig, mockFetch as any);
    const second = await fetchCatalog(baseConfig, mockFetch as any);
    expect(calls).toBe(1);
    expect(first).toHaveLength(1);
    expect(first[0].name).toBe("gitscope");
    expect(second).toEqual(first);
  });

  it("streams upstream Git responses via awslambda.HttpResponseStream", async () => {
    process.env.ALLOWED_GITHUB_OWNERS = "SimiaCryptus";
    process.env.ALLOWED_ORIGINS = "https://gitscope.cognotik.com";
    process.env.ALLOW_GIT_PUSH = "false";
    process.env.ORIGIN_VERIFY_SECRET = "super-secret-verify";

    let capturedMeta: any = null;
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.from(chunk));
        cb();
      },
    });
    (globalThis as any).awslambda = {
      HttpResponseStream: {
        from(stream: Writable, meta: any) {
          capturedMeta = meta;
          return stream;
        },
      },
    };

    const mockFetch = async () =>
      new Response("001e# service=git-upload-pack\n0000", {
        status: 200,
        headers: {
          "content-type": "application/x-git-upload-pack-advertisement",
          "cache-control": "no-cache",
        },
      });

    await handleStreamingRequest(makeEvent(), sink, mockFetch as any);
    expect(capturedMeta.statusCode).toBe(200);
    expect(capturedMeta.headers["Content-Type"]).toBe(
      "application/x-git-upload-pack-advertisement",
    );
    expect(capturedMeta.headers["Access-Control-Allow-Origin"]).toBe(
      "https://gitscope.cognotik.com",
    );
    expect(Buffer.concat(chunks).toString("utf8")).toContain(
      "service=git-upload-pack",
    );
  });
});

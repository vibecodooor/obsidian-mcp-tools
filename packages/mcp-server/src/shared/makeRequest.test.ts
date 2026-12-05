import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { type } from "arktype";
import { logger } from "./logger";
import { isLoopbackHost, makeRequest } from "./makeRequest";

const originalFetch = globalThis.fetch;
const originalKey = process.env.OBSIDIAN_API_KEY;
const originalSentinel = process.env.OBSIDIAN_TEST_SECRET_SENTINEL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) {
    delete process.env.OBSIDIAN_API_KEY;
  } else {
    process.env.OBSIDIAN_API_KEY = originalKey;
  }
  if (originalSentinel === undefined) {
    delete process.env.OBSIDIAN_TEST_SECRET_SENTINEL;
  } else {
    process.env.OBSIDIAN_TEST_SECRET_SENTINEL = originalSentinel;
  }
});

describe("isLoopbackHost", () => {
  test("matches loopback addresses only", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("LOCALHOST")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("192.168.1.10")).toBe(false);
    expect(isLoopbackHost("example.com")).toBe(false);
    expect(isLoopbackHost("localhost.evil.test")).toBe(false);
  });
});

describe("makeRequest", () => {
  test("trusts loopback self-signed certificates without disabling process-wide TLS verification", async () => {
    process.env.OBSIDIAN_API_KEY = "synthetic-test-key";
    let called = false;

    globalThis.fetch = (async (url, init) => {
      called = true;
      expect(String(url)).toBe("https://127.0.0.1:27124/");
      expect((init as RequestInit & { tls?: { rejectUnauthorized: boolean } }).tls).toEqual({
        rejectUnauthorized: false,
      });
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        "Bearer synthetic-test-key",
      );
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const result = await makeRequest(type({ ok: "boolean" }), "/");
    expect(result).toEqual({ ok: true });
    expect(called).toBe(true);
    expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).not.toBe("0");
  });

  test("does not log process.env when OBSIDIAN_API_KEY is missing", async () => {
    delete process.env.OBSIDIAN_API_KEY;
    process.env.OBSIDIAN_TEST_SECRET_SENTINEL = "must-not-leak";
    const errorSpy = spyOn(logger, "error").mockImplementation(() => {});

    try {
      await expect(makeRequest(type({ ok: "boolean" }), "/")).rejects.toThrow(
        "OBSIDIAN_API_KEY environment variable is required",
      );
      expect(errorSpy).toHaveBeenCalledWith(
        "OBSIDIAN_API_KEY environment variable is required",
        { variable: "OBSIDIAN_API_KEY" },
      );
      const serialized = JSON.stringify(errorSpy.mock.calls);
      expect(serialized).not.toContain("must-not-leak");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

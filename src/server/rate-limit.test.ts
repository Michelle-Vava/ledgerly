import { describe, expect, it } from "vitest";
import { rateLimit, resetRateLimit } from "./rate-limit";

describe("rateLimit", () => {
  it("allows a few attempts, then blocks until the window passes", () => {
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(rateLimit("k1", 5, 60_000, t).allowed).toBe(true);
    expect(rateLimit("k1", 5, 60_000, t + 1)).toEqual({ allowed: false, retryAfter: 60 });
    expect(rateLimit("k1", 5, 60_000, t + 60_000).allowed).toBe(true);
  });

  it("keeps keys separate and can be reset", () => {
    for (let i = 0; i < 3; i++) rateLimit("k2", 3, 60_000, 0);
    expect(rateLimit("k2", 3, 60_000, 1).allowed).toBe(false);
    expect(rateLimit("k3", 3, 60_000, 1).allowed).toBe(true);
    resetRateLimit("k2");
    expect(rateLimit("k2", 3, 60_000, 2).allowed).toBe(true);
  });
});

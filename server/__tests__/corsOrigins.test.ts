import { describe, expect, it } from "bun:test";

import { getAllowedCorsOrigins, isSameOrigin } from "../corsOrigins";

describe("getAllowedCorsOrigins", () => {
  it("uses CORS_ORIGINS when provided", () => {
    const allowedOrigins = getAllowedCorsOrigins({
      CORS_ORIGINS: "http://devbox:5173, http://devbox:4173",
    });

    expect(Array.from(allowedOrigins)).toEqual(["http://devbox:5173", "http://devbox:4173"]);
  });

  it("falls back to CORS_ORIGIN and defaults when plural form is absent", () => {
    expect(
      Array.from(
        getAllowedCorsOrigins({
          CORS_ORIGIN: "http://devbox:5173",
        }),
      ),
    ).toEqual(["http://devbox:5173"]);

    expect(Array.from(getAllowedCorsOrigins({}))).toEqual([
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://localhost:4173",
      "http://127.0.0.1:4173",
    ]);
  });
});

describe("isSameOrigin", () => {
  it("accepts an origin that names the server that received the request", () => {
    expect(isSameOrigin("http://127.0.0.1:3001", "127.0.0.1:3001")).toBe(true);
    expect(isSameOrigin("http://192.168.1.20:3001", "192.168.1.20:3001")).toBe(true);
    expect(isSameOrigin("http://Devbox:3001", "devbox:3001")).toBe(true);
  });

  it("rejects other origins, a missing host, and malformed origins", () => {
    expect(isSameOrigin("http://evil.example:3001", "192.168.1.20:3001")).toBe(false);
    expect(isSameOrigin("http://192.168.1.20:5173", "192.168.1.20:3001")).toBe(false);
    expect(isSameOrigin("http://192.168.1.20:3001", undefined)).toBe(false);
    expect(isSameOrigin("null", "192.168.1.20:3001")).toBe(false);
  });
});

import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  NetboxClient,
  buildPowerDrawPatch,
  enumerateUsableHosts,
  inspectRequestBody,
  isApiPathAllowed,
  normalizeApiPath,
  parsePrefix,
  splitPowerDrawPatch,
} from "../src/client.js";

describe("API path guardrails", () => {
  it("normalizes relative and absolute NetBox API paths", () => {
    expect(normalizeApiPath("dcim/devices/42")).toBe("/api/dcim/devices/42/");
    expect(normalizeApiPath("/api/ipam/prefixes/?limit=10")).toBe("/api/ipam/prefixes/?limit=10");
    expect(normalizeApiPath("https://netbox.example/api/dcim/sites/1")).toBe("/api/dcim/sites/1/");
  });

  it("rejects non-API absolute paths", () => {
    expect(() => normalizeApiPath("https://netbox.example/admin/"))
      .toThrow("Only NetBox /api/ endpoints are allowed");
  });

  it("matches committed mutations only against normalized prefixes", () => {
    expect(isApiPathAllowed("dcim/devices/42", ["dcim/devices/"])).toBe(true);
    expect(isApiPathAllowed("dcim/sites/42", ["dcim/devices/"])).toBe(false);
    expect(isApiPathAllowed("dcim/devices-extra/42", ["dcim/devices/"])).toBe(false);
  });
});

describe("power draw helpers", () => {
  it("requires at least one non-negative integer field", () => {
    expect(buildPowerDrawPatch({ allocated_draw: 100 })).toEqual({ allocated_draw: 100 });
    expect(buildPowerDrawPatch({ maximum_draw: null })).toEqual({ maximum_draw: null });
    expect(() => buildPowerDrawPatch({})).toThrow("At least one");
    expect(() => buildPowerDrawPatch({ allocated_draw: 1.5 })).toThrow("non-negative integer");
  });

  it("splits totals without losing remainder watts", () => {
    expect([0, 1, 2].map((index) => splitPowerDrawPatch({ allocated_draw: 10 }, 3, index)))
      .toEqual([{ allocated_draw: 4 }, { allocated_draw: 3 }, { allocated_draw: 3 }]);
  });
});

describe("IPv4 prefix helpers", () => {
  it("canonicalizes the network address", () => {
    expect(parsePrefix("192.0.2.99/24")).toMatchObject({ networkIp: "192.0.2.0", mask: 24 });
  });

  it("handles /31 and /32 host semantics", () => {
    expect(enumerateUsableHosts("192.0.2.10/31", 10)).toEqual(["192.0.2.10", "192.0.2.11"]);
    expect(enumerateUsableHosts("192.0.2.10/32", 10)).toEqual(["192.0.2.10"]);
  });

  it("bounds enumeration for large networks", () => {
    expect(enumerateUsableHosts("10.0.0.0/8", 3)).toEqual(["10.0.0.1", "10.0.0.2", "10.0.0.3"]);
    expect(enumerateUsableHosts("10.0.0.0/8")).toHaveLength(4096);
  });
});

describe("OPTIONS request-body guardrails", () => {
  const schema = {
    name: { required: true, read_only: false },
    status: { required: false, read_only: false },
    id: { required: false, read_only: true },
  };

  it("blocks missing required fields and non-object write bodies", () => {
    expect(inspectRequestBody({ method: "POST", body: {}, actionSchema: schema }).allowed).toBe(false);
    expect(inspectRequestBody({ method: "PATCH", body: undefined, actionSchema: schema }).allowed).toBe(false);
  });

  it("blocks unknown and read-only fields", () => {
    expect(inspectRequestBody({ method: "POST", body: { name: "r1", extra: true }, actionSchema: schema }).allowed).toBe(false);
    expect(inspectRequestBody({ method: "POST", body: { name: "r1", id: 2 }, actionSchema: schema }).allowed).toBe(false);
  });

  it("allows valid objects and empty DELETE bodies", () => {
    expect(inspectRequestBody({ method: "POST", body: { name: "r1" }, actionSchema: schema }).allowed).toBe(true);
    expect(inspectRequestBody({ method: "DELETE", body: undefined, actionSchema: {} }).allowed).toBe(true);
  });
});

describe("NetboxClient transport", () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      if (request.headers.authorization !== "Token test-token") {
        response.writeHead(401, { "content-type": "application/json" });
        response.end(JSON.stringify({ detail: "unauthorized" }));
        return;
      }

      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      let body: unknown;
      if (url.pathname === "/api/ipam/prefixes/1/") {
        body = { id: 1, prefix: "192.0.2.0/24" };
      } else if (url.pathname === "/api/ipam/prefixes/1/available-ips/") {
        body = [];
      } else if (url.pathname === "/api/ipam/ip-addresses/") {
        const offset = Number(url.searchParams.get("offset") ?? "0");
        const count = offset === 0 ? 200 : offset === 200 ? 10 : 0;
        body = {
          count: 210,
          next: count === 200 ? "next" : null,
          previous: null,
          results: Array.from({ length: count }, (_, index) => ({
            address: `192.0.2.${offset + index + 1}/24`,
          })),
        };
      } else {
        body = { id: 42, name: "router-42", method: request.method };
      }

      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server did not bind a TCP port");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it("supports explicit HTTP NetBox endpoints", async () => {
    const client = new NetboxClient({ baseUrl, token: "test-token", verifyTls: true, defaultLimit: 20 });
    await expect(client.getDevice(42)).resolves.toMatchObject({ id: 42, name: "router-42", method: "GET" });
  });

  it("paginates used IPs before choosing a fallback address", async () => {
    const client = new NetboxClient({ baseUrl, token: "test-token", verifyTls: true, defaultLimit: 20 });
    const result = await client.getAvailableIpsForPrefix(1, 1) as { available_ips: Array<{ address: string }> };
    expect(result.available_ips).toEqual([{ address: "192.0.2.211/24" }]);
  });

  it("rejects credentials embedded in baseUrl", () => {
    expect(() => new NetboxClient({
      baseUrl: "https://user:pass@netbox.example",
      token: "test-token",
      verifyTls: true,
      defaultLimit: 20,
    })).toThrow("must not contain credentials");
  });
});

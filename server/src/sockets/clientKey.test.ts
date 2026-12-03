import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "../sessions/clock.ts";
import { SessionStore } from "../sessions/sessionStore.ts";
import { clientKey, parseIp, resolveTrustProxyHops } from "./clientKey.ts";
import type { ClientKeySocket } from "./clientKey.ts";
import { attachRealtime } from "./index.ts";
import type { RealtimeHandle } from "./index.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";
import type { Harness, TestSocket } from "./testHarness.ts";

function fakeSocket(xff: string | string[] | undefined, address = "10.0.0.1"): ClientKeySocket {
  return { id: "sock-1", handshake: { address, headers: xff === undefined ? {} : { "x-forwarded-for": xff } } };
}

describe("clientKey", () => {
  it("ignores a spoofed X-Forwarded-For when hops = 0", () => {
    expect(clientKey(fakeSocket("6.6.6.6"), { trustProxyHops: 0 })).toBe("10.0.0.1");
  });

  it("with hops = 1 ignores spoofed left entries and uses the proxy-appended rightmost one", () => {
    expect(clientKey(fakeSocket("6.6.6.6, 7.7.7.7, 203.0.113.9"), { trustProxyHops: 1 })).toBe("203.0.113.9");
  });

  it("with hops = 2 counts from the right", () => {
    expect(clientKey(fakeSocket("6.6.6.6, 198.51.100.4, 203.0.113.9"), { trustProxyHops: 2 })).toBe("198.51.100.4");
  });

  it("handles array header values and extra whitespace", () => {
    expect(clientKey(fakeSocket(["6.6.6.6", "  203.0.113.9  "]), { trustProxyHops: 1 })).toBe("203.0.113.9");
    expect(clientKey(fakeSocket("  6.6.6.6 ,\t 203.0.113.9 ,  "), { trustProxyHops: 1 })).toBe("203.0.113.9");
  });

  it("falls back to the socket address for garbage, missing or too-short headers", () => {
    for (const bad of ["not-an-ip", "999.1.1.1", "1.2.3", "", "6.6.6.6, <script>", "1.2.3.4/24"]) {
      expect(clientKey(fakeSocket(bad), { trustProxyHops: 1 })).toBe("10.0.0.1");
    }
    expect(clientKey(fakeSocket(undefined), { trustProxyHops: 1 })).toBe("10.0.0.1");
    expect(clientKey(fakeSocket("203.0.113.9"), { trustProxyHops: 2 })).toBe("10.0.0.1");
  });

  it("falls back to the socket id when there is no address", () => {
    expect(clientKey(fakeSocket(undefined, ""), { trustProxyHops: 1 })).toBe("sock-1");
  });

  it("accepts IPv6, strips brackets and ports, and normalizes case", () => {
    expect(clientKey(fakeSocket("2001:DB8::1"), { trustProxyHops: 1 })).toBe("2001:db8::1");
    expect(clientKey(fakeSocket("[2001:db8::1]:4711"), { trustProxyHops: 1 })).toBe("2001:db8::1");
    expect(clientKey(fakeSocket("[::1]"), { trustProxyHops: 1 })).toBe("::1");
    expect(clientKey(fakeSocket("203.0.113.9:5555"), { trustProxyHops: 1 })).toBe("203.0.113.9");
    expect(parseIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(parseIp("2001:db8::zz")).toBeNull();
  });

  it("gives distinct clients behind one proxy separate rate-limit buckets, and limits a single one", () => {
    const store = new SessionStore({ clock: new ManualClock(1_000_000), createRateMax: 2, maxSessions: 100 });
    const create = (xff: string) =>
      store.createSession({ experience: linearFixture, rateKey: clientKey(fakeSocket(xff, "10.9.9.9"), { trustProxyHops: 1 }) });
    // Same spoofed leftmost entry for every request; only the proxy-appended entry differs.
    expect(create("6.6.6.6, 1.1.1.1").ok).toBe(true);
    expect(create("6.6.6.6, 1.1.1.1").ok).toBe(true);
    const limited = create("5.5.5.5, 1.1.1.1");
    expect(!limited.ok && limited.error.code).toBe("rateLimited");
    expect(create("6.6.6.6, 2.2.2.2").ok).toBe(true);
  });
});

describe("resolveTrustProxyHops", () => {
  it("defaults to 1 on Render and 0 elsewhere", () => {
    expect(resolveTrustProxyHops(undefined, { RENDER: "true" })).toBe(1);
    expect(resolveTrustProxyHops(undefined, {})).toBe(0);
  });

  it("lets TRUST_PROXY_HOPS override, capped at 5, ignoring invalid values", () => {
    expect(resolveTrustProxyHops(undefined, { RENDER: "true", TRUST_PROXY_HOPS: "0" })).toBe(0);
    expect(resolveTrustProxyHops(undefined, { TRUST_PROXY_HOPS: " 2 " })).toBe(2);
    expect(resolveTrustProxyHops(undefined, { TRUST_PROXY_HOPS: "99" })).toBe(5);
    expect(resolveTrustProxyHops(undefined, { RENDER: "1", TRUST_PROXY_HOPS: "-1" })).toBe(1);
    expect(resolveTrustProxyHops(undefined, { TRUST_PROXY_HOPS: "abc" })).toBe(0);
  });

  it("lets the option override the env", () => {
    expect(resolveTrustProxyHops(0, { RENDER: "1", TRUST_PROXY_HOPS: "3" })).toBe(0);
    expect(resolveTrustProxyHops(2, {})).toBe(2);
  });
});

describe("per-socket create cap", () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.closeAll();
    h = undefined;
  });

  it("refuses the 4th successful create on one socket even with a fresh key each time", async () => {
    h = await startHarness({ trustProxyHops: 0 });
    const c = await h.connectClient();
    for (let i = 0; i < 3; i++) {
      expect((await emitWithAck(c, "session:create", { experience: linearFixture })).ok).toBe(true);
    }
    const fourth = await emitWithAck(c, "session:create", { experience: linearFixture });
    expect(fourth).toMatchObject({ ok: false, error: { code: "rateLimited" } });
    // A different socket is unaffected.
    const other = await h.connectClient();
    expect((await emitWithAck(other, "session:create", { experience: linearFixture })).ok).toBe(true);
  });

  it("honors maxCreatesPerSocket", async () => {
    h = await startHarness({ trustProxyHops: 0, maxCreatesPerSocket: 1 });
    const c = await h.connectClient();
    expect((await emitWithAck(c, "session:create", { experience: linearFixture })).ok).toBe(true);
    expect(await emitWithAck(c, "session:create", { experience: linearFixture })).toMatchObject({ ok: false, error: { code: "rateLimited" } });
  });
});

describe("real sockets with X-Forwarded-For", () => {
  const sockets: TestSocket[] = [];
  let realtime: RealtimeHandle | undefined;
  let http: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.close();
    await realtime?.close();
    http?.closeAllConnections();
    realtime = undefined;
    http = undefined;
  });

  const client = (url: string, xff: string): Promise<TestSocket> =>
    new Promise((resolve, reject) => {
      const s: TestSocket = connect(url, {
        transports: ["websocket"],
        reconnection: false,
        forceNew: true,
        extraHeaders: { "X-Forwarded-For": xff },
      });
      sockets.push(s);
      s.once("connect", () => resolve(s));
      s.once("connect_error", reject);
    });

  it("limits two clients with different forwarded addresses independently (hops = 1)", async () => {
    http = createServer();
    realtime = attachRealtime(http, { clock: new ManualClock(1_000_000), trustProxyHops: 1, createRateMax: 2, maxSessions: 100 });
    await new Promise<void>((resolve) => http!.listen(0, "127.0.0.1", () => resolve()));
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const create = (s: TestSocket) => emitWithAck(s, "session:create", { experience: linearFixture });

    // Both spoof the same leftmost entry; the proxy-appended rightmost entry differs.
    const a = await client(url, "6.6.6.6, 203.0.113.1");
    const b = await client(url, "6.6.6.6, 203.0.113.2");
    expect((await create(a)).ok).toBe(true);
    expect((await create(a)).ok).toBe(true);
    expect(await create(a)).toMatchObject({ ok: false, error: { code: "rateLimited" } });
    // B has its own bucket.
    expect((await create(b)).ok).toBe(true);
    expect((await create(b)).ok).toBe(true);
    expect(await create(b)).toMatchObject({ ok: false, error: { code: "rateLimited" } });
    // A new connection from A's address shares A's exhausted bucket.
    const a2 = await client(url, "1.2.3.4, 203.0.113.1");
    expect(await create(a2)).toMatchObject({ ok: false, error: { code: "rateLimited" } });
  });

  it("ignores X-Forwarded-For entirely when hops = 0", async () => {
    http = createServer();
    realtime = attachRealtime(http, { clock: new ManualClock(1_000_000), trustProxyHops: 0, createRateMax: 2, maxSessions: 100 });
    await new Promise<void>((resolve) => http!.listen(0, "127.0.0.1", () => resolve()));
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const a = await client(url, "203.0.113.1");
    const b = await client(url, "203.0.113.2");
    const create = (s: TestSocket) => emitWithAck(s, "session:create", { experience: linearFixture });
    expect((await create(a)).ok).toBe(true);
    expect((await create(b)).ok).toBe(true);
    // Same real address, so the third create overall is limited despite different headers.
    expect(await create(a)).toMatchObject({ ok: false, error: { code: "rateLimited" } });
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, type Env } from "../src/handler";
import worker from "../src/index";

function fakeKV(opts: { takenFirst?: number; failPut?: Error } = {}) {
  const m = new Map<string, { v: string; ttl?: number }>();
  let taken = opts.takenFirst ?? 0;
  const kv = {
    async get(k: string) {
      if (taken > 0) { taken--; return "taken"; }
      return m.get(k)?.v ?? null;
    },
    async put(k: string, v: string, o?: { expirationTtl?: number }) {
      if (opts.failPut) throw opts.failPut;
      m.set(k, { v, ttl: o?.expirationTtl });
    },
    async delete(k: string) { m.delete(k); },
  };
  return { env: { SHOUT: kv } as unknown as Env, m };
}

const post = (body: unknown, raw = false) =>
  new Request("https://s.test/", { method: "POST", headers: { "content-type": "application/json" }, body: raw ? (body as string) : JSON.stringify(body) });
const make = async (env: Env, body: object = { url: "https://example.com/a?b=1" }) => {
  const r = await handle(post(body), env);
  return { r, d: (await r.json()) as Record<string, any> };
};

test("create: word, link, ttl, delete token; stores a hash, not the token", async () => {
  const { env, m } = fakeKV();
  const { r, d } = await make(env);
  assert.equal(r.status, 200);
  assert.match(d.word, /^[a-z]+$/);
  assert.equal(d.link, `https://s.test/${d.word}`);
  assert.equal(d.ttl, 300);
  assert.match(d.delete_token, /^[0-9a-f]{32}$/);
  const stored = m.get(d.word)!;
  assert.equal(stored.ttl, 300);
  assert.ok(!stored.v.includes(d.delete_token));
  assert.equal(JSON.parse(stored.v).url, "https://example.com/a?b=1");
});

test("GET redirects (any case, HEAD too), unknown word is 404", async () => {
  const { env } = fakeKV();
  const { d } = await make(env);
  for (const [method, path] of [["GET", d.word], ["GET", d.word.toUpperCase()], ["HEAD", d.word]]) {
    const r = await handle(new Request(`https://s.test/${path}`, { method }), env);
    assert.equal(r.status, 302, `${method} ${path}`);
    assert.equal(r.headers.get("location"), "https://example.com/a?b=1");
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.equal((await handle(new Request("https://s.test/nothere"), env)).status, 404);
  assert.equal((await handle(new Request("https://s.test/a/b"), env)).status, 404);
});

test("validation", async () => {
  const { env, m } = fakeKV();
  const bad: [unknown, boolean?][] = [
    [{}], [{ url: 5 }], [{ url: "not a url" }], [{ url: "javascript:alert(1)" }], [{ url: "ftp://x.test/f" }],
    [{ url: "data:text/html,hi" }], [{ url: "https://x.test/" + "a".repeat(2100) }],
    [{ url: "https://x.test", ttl: 59 }], [{ url: "https://x.test", ttl: 86401 }], [{ url: "https://x.test", ttl: 1.5 }],
    [{ url: "https://x.test", ttl: "300" }], ["{nope", true],
  ];
  for (const [b, raw] of bad) assert.equal((await handle(post(b, raw), env)).status, 400, JSON.stringify(b).slice(0, 60));
  assert.equal(m.size, 0, "nothing stored for bad input");
  assert.equal((await make(env, { url: "http://x.test", ttl: 60 })).d.ttl, 60);
  assert.equal((await make(env, { url: "https://x.test", ttl: 86400 })).d.ttl, 86400);
});

test("bare domains get https://, other schemes are still refused", async () => {
  const { env } = fakeKV();
  for (const [typed, want] of [["a.com", "https://a.com/"], ["  example.com/x?y=1 ", "https://example.com/x?y=1"], ["HTTP://x.test", "http://x.test/"]]) {
    const { d } = await make(env, { url: typed });
    const r = await handle(new Request(`https://s.test/${d.word}`), env);
    assert.equal(r.headers.get("location"), want, typed);
  }
  for (const u of ["javascript:alert(1)", "ftp://x.test", "data:text/html,hi", "mailto:a@b.test"]) {
    assert.equal((await handle(post({ url: u }), env)).status, 400, u);
  }
});

test("favicon", async () => {
  const { env } = fakeKV();
  const r = await handle(new Request("https://s.test/favicon.ico"), env);
  assert.equal(r.headers.get("content-type"), "image/svg+xml");
  assert.ok((await r.text()).startsWith("<svg"));
  assert.ok((await (await handle(new Request("https://s.test/"), env)).text()).includes('rel="icon"'));
});

test("delete needs the right token", async () => {
  const { env } = fakeKV();
  const { d } = await make(env);
  const del = (token?: string) =>
    handle(new Request(`https://s.test/${d.word}`, { method: "DELETE", headers: token ? { authorization: `Bearer ${token}` } : {} }), env);
  assert.equal((await del()).status, 401);
  assert.equal((await del("0".repeat(32))).status, 403);
  assert.equal((await handle(new Request(`https://s.test/${d.word}`), env)).status, 302, "still there after failed deletes");
  assert.equal((await del(d.delete_token)).status, 200);
  assert.equal((await handle(new Request(`https://s.test/${d.word}`), env)).status, 404);
  assert.equal((await del(d.delete_token)).status, 404);
});

test("a taken word is skipped; no free word is a 503", async () => {
  const a = fakeKV({ takenFirst: 3 });
  assert.equal((await make(a.env)).r.status, 200);
  assert.equal(a.m.size, 1);
  const b = fakeKV({ takenFirst: 1000 });
  assert.equal((await make(b.env)).r.status, 503);
  assert.equal(b.m.size, 0);
});

test("methods and the landing page", async () => {
  const { env } = fakeKV();
  assert.equal((await handle(new Request("https://s.test/", { method: "PUT" }), env)).status, 405);
  assert.equal((await handle(new Request("https://s.test/abandon", { method: "POST" }), env)).status, 405);
  const r = await handle(new Request("https://s.test/"), env);
  const html = await r.text();
  assert.ok(html.includes('<form id="f"') && html.includes("https://s.test/"));
  assert.match(r.headers.get("content-security-policy")!, /script-src 'nonce-[^']+'.*connect-src 'self'/);
});

test("KV daily limit becomes a clear 503, other errors a 500", async () => {
  const lim = fakeKV({ failPut: new Error("KV put() limit exceeded for the day.") });
  const r = await worker.fetch(post({ url: "https://x.test" }), lim.env);
  assert.equal(r.status, 503);
  assert.match(((await r.json()) as { error: string }).error, /limit/);
  const boom = fakeKV({ failPut: new Error("kaboom") });
  assert.equal((await worker.fetch(post({ url: "https://x.test" }), boom.env)).status, 500);
});

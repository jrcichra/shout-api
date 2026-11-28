import { randomWord } from "./words";
import { page, ICON } from "./page";

export interface Env {
  SHOUT: KVNamespace;
}

export const MIN_TTL = 60; // KV's minimum expirationTtl
export const MAX_TTL = 60 * 60 * 24;
export const DEFAULT_TTL = 60 * 5;
const MAX_URL = 2048;
const TRIES = 10;

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

type Stored = { url: string; deleteHash: string };

async function create(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { url?: unknown; ttl?: unknown } | null;
  if (!body || typeof body.url !== "string") return json({ error: "JSON body with a url is required" }, 400);

  // "a.com/x" works without typing https://; anything that already has a scheme is checked as-is
  const typed = body.url.trim();
  let target: URL;
  try {
    target = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return json({ error: "Invalid URL" }, 400);
  }
  if (!/^https?:$/.test(target.protocol) || typed.length > MAX_URL) {
    return json({ error: `URL must be http(s) and at most ${MAX_URL} characters` }, 400);
  }

  const ttl = body.ttl ?? DEFAULT_TTL;
  if (typeof ttl !== "number" || !Number.isInteger(ttl) || ttl < MIN_TTL || ttl > MAX_TTL) {
    return json({ error: `ttl must be a whole number of seconds from ${MIN_TTL} to ${MAX_TTL}` }, 400);
  }

  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const value: Stored = { url: target.toString(), deleteHash: await sha256(token) };

  // ponytail: get-then-put has a tiny race (two posts picking the same free word at once); the loser's link is overwritten. Fine at this size.
  for (let i = 0; i < TRIES; i++) {
    const word = randomWord();
    if ((await env.SHOUT.get(word)) !== null) continue;
    await env.SHOUT.put(word, JSON.stringify(value), { expirationTtl: ttl });
    return json({ word, link: `${new URL(req.url).origin}/${word}`, ttl, delete_token: token });
  }
  return json({ error: "Couldn't find a free word, try again" }, 503);
}

async function remove(req: Request, env: Env, word: string): Promise<Response> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return json({ error: "Authorization: Bearer <delete_token> required" }, 401);
  const raw = await env.SHOUT.get(word);
  if (raw === null) return json({ error: "Not found" }, 404);
  const stored = JSON.parse(raw) as Stored;
  if (stored.deleteHash !== (await sha256(token))) return json({ error: "Wrong delete token" }, 403);
  await env.SHOUT.delete(word);
  return json({ deleted: word });
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);
  const word = /^\/([a-z]+)$/i.exec(pathname)?.[1]?.toLowerCase();

  if (pathname === "/") {
    if (req.method === "POST") return create(req, env);
    if (req.method === "GET" || req.method === "HEAD") return page(req);
    return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD, POST" });
  }
  if (pathname === "/favicon.ico") return new Response(ICON, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
  if (!word) return json({ error: "Not found" }, 404);

  if (req.method === "GET" || req.method === "HEAD") {
    const raw = await env.SHOUT.get(word);
    if (raw === null) return json({ error: `${word} not found (links expire)` }, 404);
    return new Response(null, { status: 302, headers: { location: (JSON.parse(raw) as Stored).url, "cache-control": "no-store" } });
  }
  if (req.method === "DELETE") return remove(req, env, word);
  return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD, DELETE" });
}

# shout

Short-lived links with one easy word, like [Yellkey](https://yellkey.com) but open source and serverless. Runs on Cloudflare Workers + KV. Live at https://shout.jrcichra.dev.

Paste a URL, get a link like `shout.jrcichra.dev/tag`. It works for 5 minutes, 1 hour or 1 day, then it's gone.

## API

| Request | Result |
|---|---|
| `POST /` with `{"url": "https://...", "ttl": 300}` | `{"word", "link", "ttl", "delete_token"}`. `ttl` is seconds, 60 to 86400, default 300 |
| `GET /<word>` | 302 to the URL |
| `DELETE /<word>` with `Authorization: Bearer <delete_token>` | Removes it early. Only the creator has the token (KV stores just its hash) |

```bash
curl -X POST https://shout.jrcichra.dev/ -H 'content-type: application/json' -d '{"url":"https://example.com"}'
```

Words come from the 2048-word [BIP39](https://github.com/bitcoin/bips/blob/master/bip-0039/english.txt) list: short, common, easy to say aloud. Only http(s) URLs are accepted. KV's free tier allows about 1,000 writes a day, so that's the most new links per day; after that creating one returns a 503 until 00:00 UTC.

## Development

```bash
npm install
npx wrangler dev   # local KV
npm test           # node:test via tsx, in-memory fake KV
```

## Deploy

```bash
npx wrangler kv namespace create SHOUT   # put the id in wrangler.jsonc
npx wrangler deploy
```

## Deploys

Pushes to `master` deploy automatically (Cloudflare Workers Builds). `npm test` runs in GitHub Actions on every push.

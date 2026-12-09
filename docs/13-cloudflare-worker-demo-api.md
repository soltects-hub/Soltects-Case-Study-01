# Cloudflare Worker demo API — why it exists, and what it does differently

The site has a public Cloudflare demo deployment at
`https://soltects-case-study-01.soltects.workers.dev`, separate from the Vercel deployment
documented in `docs/10-deployment.md`. Both serve the exact same static site
(`site/`) built from the same git history — the only difference is how each platform
runs the two demo form endpoints, `/api/quote` and `/api/contact`.

## The problem this fixes

`site/api/quote.js` and `site/api/contact.js` are written as **Vercel serverless functions**:
`module.exports = (req, res) => { ... }`, using Node's `req`/`res` objects. That shape does not
run on Cloudflare Workers, which expects a `fetch(request, env)` handler using the standard
`Request`/`Response` Web APIs. Cloudflare's own asset server has no file at the literal paths
`/api/quote` or `/api/contact` either (only `site/api/quote.js`, a different path), so on the
Cloudflare deployment both endpoints simply 404'd — confirmed by testing the live URL directly,
not assumed.

## The fix: a Cloudflare Worker with Static Assets

Three new files, all additive — nothing under `site/api/` or `site/vercel.json` was touched:

- **`site/worker/index.js`** — the Worker's `fetch` handler. For any request to `/api/quote` or
  `/api/contact`, it runs validation logic copied verbatim from the matching Vercel function (same
  required fields, same error strings, same honeypot behavior, same status codes: 405 for a
  non-POST method, 422 with an `errors` array for invalid input, 200 for success). Every other
  path falls through to `env.ASSETS.fetch(request)`, which serves the static site exactly as
  before — this file never touches page/asset serving.
- **`site/wrangler.toml`** — Worker config. `name = "soltects-case-study-01"` matches the existing
  live Worker, so deploying from this file updates the same Worker/URL rather than creating a new
  one. `[assets]` points at `site/` itself (the same directory Vercel serves as the project root).
- **`site/.assetsignore`** — excludes `wrangler.toml` and `worker/` from being served as public
  static files (the Cloudflare-side equivalent of `site/.vercelignore`).

## Deliberately different from the Vercel version: zero data retention

The Vercel functions log a small amount of non-PII metadata (ZIP code, selected service, whether
insurance-claim/phone fields were filled) to Vercel's own function runtime logs, as a way to
demonstrate the flow is genuinely wired up end-to-end — see the comments in `site/api/quote.js`
for the full rationale. The Cloudflare Worker does **not** do this: it does not log, store,
persist, or transmit any field from a submission anywhere, not even that metadata. A valid
submission is validated and then discarded the instant the function returns. This was an explicit
requirement for this specific deployment, and both endpoints' success response includes it as a
visible disclosure:

```json
{ "ok": true, "demo": true, "message": "Demo submission successful. No information was transmitted or stored." }
```

`site/js/main.js` and `site/js/estimate-form.js` were updated (one line each) to display that
`message` field when a backend supplies one, falling back to the original hardcoded success text
when it doesn't — so the Vercel deployment and local dev server (`site/api/server.js`, neither of
which returns a `message` field) show **exactly the same success text as before this change**,
unchanged. Confirmed by testing both: the Cloudflare Worker shows the new disclosure, the local
dev server still shows "Thanks — this is a demo submission for the Soltects case study..."
verbatim.

## Deploying this

From a machine with Cloudflare account access and the Wrangler CLI:

```bash
cd site
npx wrangler deploy
```

This requires `wrangler login` (or a `CLOUDFLARE_API_TOKEN` in the environment) to have already
been run with access to the account that owns the `soltects-case-study-01` Worker. No build step —
`wrangler deploy` reads `wrangler.toml`, uploads `worker/index.js` as the Worker script, and
uploads everything under `site/` (minus `.assetsignore`'s exclusions) as static assets.

## What was actually verified before this was committed

Everything below was run against the **real Cloudflare Workers runtime** (`wrangler dev`, which
uses Cloudflare's own Miniflare simulator — not a hand-rolled mock), not inferred from reading the
code:

- `GET /api/quote` → `405`, `Allow: POST` header present.
- `POST /api/quote` with an empty body → `422`, full list of 6 expected validation error messages.
- `POST /api/quote` with a fully valid payload → `200`, the exact disclosure message.
- `POST /api/quote` with the honeypot (`company`) field filled → `200`, same success response,
  without running real validation (matches the Vercel version's anti-bot behavior).
- `POST /api/contact` with an invalid payload → `422` with the correct 2 error messages; with a
  valid payload → `200` with the disclosure.
- All 13 pages still return `200` with zero browser console/page errors.
- The existing `/about.html` → `/about` clean-URL redirect behavior (Cloudflare's own default,
  unrelated to this change) is unaffected.
- `wrangler.toml` and `worker/index.js` are not reachable as public static files (`404`).
- All three real forms on the site — the homepage's 3-step estimate form, `contact.html`'s
  single-step form, and `quote.html`'s 4-step form — were driven through their actual UI
  (fill every field, click through every step, submit) with a real headless browser, and all three
  displayed the exact disclosure text in the page's own success state.
- The local dev server / Vercel-shaped response path (no `message` field) still shows the
  original, unchanged success text — confirming this change does not alter the Vercel deployment's
  behavior at all.

**What was not verified by this session directly**: the actual live redeploy of
`soltects-case-study-01.soltects.workers.dev`. This session has no Cloudflare account
credentials — the steps above were run entirely against a local `wrangler dev` instance using
this exact code and config. Pushing it live requires either someone with Cloudflare access running
`wrangler deploy` from this commit, or granting this session a Cloudflare API token to do it
directly.

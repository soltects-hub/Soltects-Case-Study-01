/**
 * Cloudflare Worker entry point for this project's Cloudflare deployment
 * (https://soltects-case-study-01.soltects.workers.dev).
 *
 * This is a Cloudflare-native counterpart to site/api/quote.js and
 * site/api/contact.js (Vercel serverless functions) — those files are
 * untouched and remain the Vercel deployment's implementation. Vercel's
 * `module.exports = (req, res) => {...}` handler shape does not run on
 * Cloudflare Workers, which is why /api/quote and /api/contact 404'd on
 * this deployment before this file existed. See
 * docs/13-cloudflare-worker-demo-api.md for the full rationale.
 *
 * DEMO ENDPOINT — NOT REAL LEAD CAPTURE, and deliberately stricter than
 * the Vercel version: this Worker does not log, store, persist, or send
 * anywhere ANY field from a submission — not even the non-PII metadata
 * the Vercel version logs to its own runtime logs (zip/service presence).
 * Every valid submission is discarded the instant this function returns
 * and always receives the same simulated-success response. Validation
 * rules are copied verbatim from the Vercel functions so client-side
 * behavior — required fields, error states, status codes — is identical
 * regardless of which backend a given deployment happens to hit.
 */

const DEMO_MESSAGE = "Demo submission successful. No information was transmitted or stored.";

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function isValidEmail(v) {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function validateQuote(data) {
  const errors = [];
  if (!isNonEmptyString(data.name)) errors.push("name is required");
  if (!isNonEmptyString(data.phone)) errors.push("phone is required");
  if (!isValidEmail(data.email)) errors.push("a valid email is required");
  if (!/^\d{5}$/.test(String(data.zip || ""))) errors.push("a 5-digit zip is required");
  if (!isNonEmptyString(data.service)) errors.push("service is required");
  if (data.consent !== "on" && data.consent !== true && data.consent !== "true") errors.push("consent is required");
  if (data.insurance_claim !== undefined && !["yes", "no", "not_sure"].includes(data.insurance_claim)) {
    errors.push("insurance_claim must be yes, no, or not_sure when provided");
  }
  return errors;
}

function validateContact(data) {
  const errors = [];
  if (!isNonEmptyString(data.name)) errors.push("name is required");
  if (!isValidEmail(data.email)) errors.push("a valid email is required");
  if (!isNonEmptyString(data.message) || data.message.trim().length < 10) errors.push("message must be at least 10 characters");
  return errors;
}

function jsonResponse(body, status, extraHeaders) {
  const headers = Object.assign({ "Content-Type": "application/json", "X-Fieldstone-Demo": "true" }, extraHeaders || {});
  return new Response(JSON.stringify(body), { status: status, headers: headers });
}

async function handleDemoForm(request, validate) {
  if (request.method !== "POST") {
    return jsonResponse(
      { ok: false, error: "Method not allowed. This is a demo endpoint; see /about.html#concept." },
      405,
      { Allow: "POST" }
    );
  }

  let data = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") data = parsed;
  } catch (e) {
    // Malformed/absent JSON body — treat as empty payload, same as the
    // Vercel version's `req.body && typeof req.body === "object" ? req.body : {}`.
  }

  // Honeypot: a real visitor never fills in this hidden field. Respond as
  // if successful so a simple bot learns nothing, but never validate or
  // look at the rest of the payload.
  if (isNonEmptyString(data.company)) {
    return jsonResponse({ ok: true, demo: true, message: DEMO_MESSAGE }, 200);
  }

  const errors = validate(data);
  if (errors.length) {
    return jsonResponse({ ok: false, errors: errors }, 422);
  }

  // `data` is discarded here — no logging, no storage, no outbound call
  // of any kind. This is the only place a real production backend would
  // add persistence/notification; this demo deliberately does not.
  return jsonResponse({ ok: true, demo: true, message: DEMO_MESSAGE }, 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/quote") return handleDemoForm(request, validateQuote);
    if (url.pathname === "/api/contact") return handleDemoForm(request, validateContact);

    return env.ASSETS.fetch(request);
  },
};

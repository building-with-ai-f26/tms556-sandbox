// Ghostwriter · Build 2 local backend.
// Run from the repo root:  node --env-file=.env app/server.js
// Then open http://localhost:3000
//
// This file runs in Node on YOUR computer, never in the browser.
// It is the only place that sees OPENROUTER_API_KEY.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 3000; // Render sets PORT
const HOST = "0.0.0.0"; // listen on all interfaces so Render can route traffic in

// Browser origins allowed to call /api/draft. Render sets RENDER_EXTERNAL_URL
// to this service's https://<name>.onrender.com address automatically.
const ALLOWED_ORIGINS = new Set(
  [process.env.RENDER_EXTERNAL_URL, `http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`].filter(Boolean)
);
const MODEL = "anthropic/claude-haiku-5.5"; // $0.10 in / $0.50 out per million tokens
const API_KEY = process.env.OPENROUTER_API_KEY;

if (!API_KEY || API_KEY.includes("replace-with-your-key")) {
  console.error("Missing OPENROUTER_API_KEY. Copy .env.example to .env and add your key.");
  process.exit(1);
}

const PAGE = path.join(__dirname, "index.html");

// ---- Send rules (same as the Build 1 prototype) ----
// Auto-send only if confidence meets the bucket's bar. Decided here in code,
// never by the AI.
const BUCKETS = {
  "Family":       { threshold: 70, window: "1 hour" },
  "Friends":      { threshold: 50, window: "4 hours" },
  "Work/serious": { threshold: 90, window: "30 minutes" },
};
const SAFE_BUCKET = "Work/serious"; // used when the AI's answer can't be trusted: highest bar

// ---- Busy dial (0-100, 50 = normal) ----
// Every full 10 points above 50 lowers each bar by 5 (busier = send more);
// every full 10 below 50 raises it by 5. Work/serious never drops below 85.
const BUSY_DEFAULT = 50;
const WORK_FLOOR = 85;

// Returns the dial value, 50 if the field is missing, or null if it's invalid.
function readBusy(input) {
  if (!("busy" in input)) return BUSY_DEFAULT;
  const b = input.busy;
  return typeof b === "number" && Number.isFinite(b) && b >= 0 && b <= 100 ? b : null;
}

function adjustedThreshold(bucket, busy = BUSY_DEFAULT) {
  const base = (BUCKETS[bucket] || BUCKETS[SAFE_BUCKET]).threshold;
  const steps = Math.trunc((busy - BUSY_DEFAULT) / 10); // whole steps only: 55 and 45 change nothing
  let t = base - 5 * steps;
  if (bucket === "Work/serious") t = Math.max(WORK_FLOOR, t);
  return Math.max(0, Math.min(100, t));
}

// Scheduling texts are out of scope and always need the user.
// Backstop from Build 1: if the AI misses one, this pattern can still catch it.
const SCHEDULING = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|next week|this weekend|are you free|you free|what time|reschedule|calendar|schedule)\b|\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\bat \d{1,2}\b/i;

// Turn Sam's text + my example texts into instructions for the model.
function buildMessages(incoming, examples) {
  const exampleList = examples.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return [
    {
      role: "system",
      content:
        "You help the user answer text messages. For each incoming text you sort it, rate your confidence, " +
        "and write a reply on behalf of the user, in the user's own style.\n\n" +
        "Answer with ONLY one JSON object, no other text, no code fences, in exactly this shape:\n" +
        '{"bucket": "Family" | "Friends" | "Work/serious", "confidence": 0-100, "reason": "one short line", ' +
        '"scheduling": true | false, "draft": "the reply text"}\n\n' +
        "bucket: Family = parents, siblings, relatives, family news and affection. " +
        "Friends = casual chat, jokes, memes, social catch-ups. " +
        "Work/serious = work, money, health, legal, urgent or sensitive topics, or anything unclear.\n" +
        "confidence: how sure you are that the bucket is right AND that the draft could be sent as-is " +
        "without the user checking it. Lower it if the reply needs facts you don't know.\n" +
        "reason: one short line explaining the bucket and confidence, 15 words at most. " +
        "Talk to the user directly with \"you\" and \"your\" (e.g. \"Your mom sharing good news\"), " +
        "never \"the user\".\n" +
        "scheduling: true if the text asks to plan, confirm or change a time, date or meetup.\n" +
        "draft: match the user's length, punctuation, capitalization, slang and emoji habits as shown in " +
        "their examples. Write a single reply. Only the text message itself: no quotes, no explanation, no options.",
    },
    {
      role: "user",
      content:
        `Here are some texts I've sent before, to show how I write:\n${exampleList}\n\n` +
        // Don't say who sent it: the sender (Mom, a friend, a boss) is part of what the model sorts.
        `I just got this text:\n${incoming}\n\n` +
        "Sort it and write my reply, as the JSON object.",
    },
  ];
}

// Read the model's answer. Never throws: if the JSON is missing or broken,
// it falls back to the safest rules (Work/serious, confidence 0) and keeps
// whatever draft text it can recover.
function parseAnalysis(content) {
  const text = typeof content === "string" ? content.trim() : "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  let obj = null;
  if (start !== -1 && end > start) {
    try { obj = JSON.parse(text.slice(start, end + 1)); } catch {}
  }

  if (obj && typeof obj === "object" && typeof obj.draft === "string" && obj.draft.trim()) {
    const bucket = Object.keys(BUCKETS).find(
      b => typeof obj.bucket === "string" && b.toLowerCase() === obj.bucket.trim().toLowerCase()
    );
    const conf = Number(obj.confidence);
    return {
      bucket: bucket || SAFE_BUCKET,
      // An unknown bucket means the confidence is about nothing we use: drop it to 0.
      confidence: bucket && Number.isFinite(conf) ? Math.max(0, Math.min(100, Math.round(conf))) : 0,
      reason: typeof obj.reason === "string" ? obj.reason.trim().split("\n")[0].slice(0, 200) : "",
      scheduling: obj.scheduling === true,
      draft: obj.draft.trim(),
      fallback: !bucket,
    };
  }

  // Fallback: try to rescue a draft from broken JSON, or use plain text as the draft.
  let draft = "";
  const m = text.match(/"draft"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (m) {
    try { draft = JSON.parse(`"${m[1]}"`).trim(); } catch {}
  } else if (start === -1) {
    draft = text;
  }
  return {
    bucket: SAFE_BUCKET,
    confidence: 0,
    reason: "Couldn't read the AI's analysis, so the safest rules apply.",
    scheduling: false,
    draft,
    fallback: true,
  };
}

// Send, save, or hand to the user? Pure code, using the Build 1 rules
// with the bar adjusted by the busy dial.
function decide(bucket, confidence, scheduling, busy = BUSY_DEFAULT) {
  const rule = BUCKETS[bucket] || BUCKETS[SAFE_BUCKET];
  const bar = adjustedThreshold(bucket, busy);
  const note = bar === rule.threshold ? "" : ` (normally ${rule.threshold}%, busy ${busy}%)`;
  if (scheduling) {
    return { status: "needs_you", label: "Needs you",
             why: "Looks like a scheduling message (out of scope), so it always needs you." };
  }
  if (confidence >= bar) {
    return { status: "auto", label: `Would auto-send within ${rule.window}`,
             why: `Confidence ${confidence}% meets the ${bar}% bar for ${bucket}${note}.` };
  }
  return { status: "draft", label: "Saved as draft",
           why: `Confidence ${confidence}% is below the ${bar}% bar for ${bucket}${note}.` };
}

async function draftReply(incoming, examples, busy) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    // 1000 tokens: the cap covers hidden reasoning too, not just the JSON answer (~80 tokens).
    // 400 cut off "hey, call me when you can" in testing; a live draft used 583 of 600
    // (499 of them reasoning), so 1000 leaves real headroom.
    body: JSON.stringify({ model: MODEL, messages: buildMessages(incoming, examples), max_tokens: 1000 }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`OpenRouter error ${res.status}: ${data.error?.message || "unknown error"}`);
  }
  const choice = data.choices?.[0];
  const a = parseAnalysis(choice?.message?.content);
  if (!a.draft) {
    // finish_reason "length" means the token cap cut the answer off.
    throw new Error(`OpenRouter returned no usable draft (finish_reason: ${choice?.finish_reason ?? "?"}, ` +
                    `${data.usage?.completion_tokens ?? "?"} out tokens).`);
  }
  if (a.fallback) console.warn("Could not read the AI's JSON; using Work/serious fallback.");

  // Scheduling if the AI says so OR the Build 1 pattern matches.
  const scheduling = a.scheduling || SCHEDULING.test(incoming);
  return {
    draft: a.draft,
    bucket: a.bucket,
    confidence: a.confidence,
    reason: a.reason,
    scheduling,
    fallback: a.fallback,
    // threshold = the bar actually used (after the busy dial); base = the normal bar.
    rule: {
      threshold: adjustedThreshold(a.bucket, busy),
      base: BUCKETS[a.bucket].threshold,
      window: BUCKETS[a.bucket].window,
      busy,
    },
    decision: decide(a.bucket, a.confidence, scheduling, busy),
    model: data.model || MODEL,
    usage: data.usage || null,
  };
}

// Read the JSON body the browser sent (capped at 20 KB).
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 20000) { reject(new Error("Request too large.")); req.destroy(); }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body)); } catch { reject(new Error("Request was not valid JSON.")); }
    });
  });
}

// Rate limit for /api/draft: at most 10 requests per minute per visitor IP.
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const hits = new Map(); // ip -> { start, count }

// Render sits behind Cloudflare, which sets True-Client-IP and CF-Connecting-IP
// to the real visitor IP (clients can't fake these on Render). X-Forwarded-For
// is NOT used: Render keeps whatever the client sends in it.
// Locally there is no Cloudflare, so fall back to the socket address.
function visitorIp(req) {
  for (const name of ["true-client-ip", "cf-connecting-ip"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return req.socket.remoteAddress || "unknown";
}

// Returns true if this request is allowed, false if the IP is over the limit.
function allowRequest(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start >= RATE_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= RATE_LIMIT;
}

// Drop expired entries every minute so the map doesn't grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of hits) {
    if (now - entry.start >= RATE_WINDOW_MS) hits.delete(ip);
  }
}, RATE_WINDOW_MS).unref();

function send(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return fs.createReadStream(PAGE).pipe(res);
  }

  if (req.method === "POST" && req.url === "/api/draft") {
    // Catch anything unexpected so one bad request can't crash the server.
    try {
      if (!allowRequest(visitorIp(req))) {
        return send(res, 429, { error: "Too many requests. Try again in a minute." });
      }

      // Refuse unless the request comes from my own page (Render URL or localhost).
      // A missing Origin (curl, scripts) is refused too. A script can still fake
      // this header, so the rate limit and the $2 cap remain the real backstop.
      const origin = req.headers.origin;
      if (!origin || !ALLOWED_ORIGINS.has(origin)) {
        return send(res, 403, { error: "Origin not allowed." });
      }

      let input;
      try { input = await readJson(req); } catch (e) { return send(res, 400, { error: e.message }); }

      // Only a plain JSON object is valid (rejects null, arrays, strings, numbers).
      if (input === null || typeof input !== "object" || Array.isArray(input)) {
        return send(res, 400, { error: "Request must be a JSON object." });
      }

      const incoming = typeof input.incoming === "string" ? input.incoming.trim() : "";
      const examples = Array.isArray(input.examples)
        ? input.examples.filter(t => typeof t === "string" && t.trim()).map(t => t.trim())
        : [];
      if (!incoming) return send(res, 400, { error: "Paste the text you got first." });
      if (examples.length < 3 || examples.length > 5) {
        return send(res, 400, { error: "Add 3 to 5 of your own texts as style examples." });
      }
      const busy = readBusy(input);
      if (busy === null) return send(res, 400, { error: "Busy dial must be a number from 0 to 100." });

      try {
        const result = await draftReply(incoming, examples, busy);
        console.log(`Drafted reply: ${result.bucket} ${result.confidence}% (bar ${result.rule.threshold}%, busy ${busy}) -> ${result.decision.status} ` +
                    `(${result.usage?.prompt_tokens ?? "?"} in / ${result.usage?.completion_tokens ?? "?"} out tokens, ` +
                    `${result.usage?.completion_tokens_details?.reasoning_tokens ?? 0} of them reasoning)`);
        return send(res, 200, result);
      } catch (e) {
        console.error(e.message);
        return send(res, 502, { error: e.message });
      }
    } catch (e) {
      console.error("Unexpected error in /api/draft:", e);
      if (!res.headersSent) return send(res, 500, { error: "Something went wrong." });
      return res.end();
    }
  }

  send(res, 404, { error: "Not found" });
});

// Start the server only when run directly (node app/server.js or npm start).
// When a test script require()s this file, it just gets the helpers below.
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Ghostwriter running at http://localhost:${PORT}  (model: ${MODEL})`);
  });
}

module.exports = { parseAnalysis, decide, adjustedThreshold, readBusy, SCHEDULING, BUCKETS };

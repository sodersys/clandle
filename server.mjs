// Clandle server: static site, clan data with live member counts, and daily base votes.
// No dependencies. State lives in DATA_DIR (mount a volume there).

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { todayKey, votePuzzle, playableBases } from "./public/shared.js";

const root = dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8030;
const DATA_DIR = process.env.DATA_DIR || join(root, "state");
const PUBLIC = join(root, "public");

// Changes whenever any file under public/ changes; used to version asset URLs.
const BUILD = (() => {
  const h = createHash("sha1");
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else h.update(f.name).update(readFileSync(p));
    }
  };
  walk(PUBLIC);
  return h.digest("hex").slice(0, 10);
})();
const REFRESH_MS = 6 * 3600 * 1000;
const ASSET_REFRESH_MS = 7 * 24 * 3600 * 1000;
const MAX_VOTES_PER_IP = 5;

mkdirSync(DATA_DIR, { recursive: true });
const countsPath = join(DATA_DIR, "counts.json");
const votesPath = join(DATA_DIR, "votes.json");
const saltPath = join(DATA_DIR, "salt");
const assetsPath = join(DATA_DIR, "assets.json");
const logosDir = join(DATA_DIR, "logos");
const thumbsDir = join(DATA_DIR, "thumbs");
mkdirSync(logosDir, { recursive: true });
mkdirSync(thumbsDir, { recursive: true });

const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback);
function writeJson(p, value) {
  writeFileSync(p + ".tmp", JSON.stringify(value));
  renameSync(p + ".tmp", p);
}

if (!existsSync(saltPath)) writeFileSync(saltPath, randomBytes(16).toString("hex"));
const salt = readFileSync(saltPath, "utf8");

// ---------- bases + clans ----------

function loadBases() {
  const bases = [];
  for (const raw of readFileSync(join(root, "data/bases.txt"), "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [cls, clan, base, ratio = "", type = "", place = ""] = line.split("|").map((s) => s.trim());
    if (clan && base) bases.push({ cls, clan, base, ratio, type, place });
  }
  return playableBases(bases).map(({ r, ...b }) => b);
}

const bases = loadBases();
const groupIds = JSON.parse(readFileSync(join(root, "data/groups.json"), "utf8"));
let counts = readJson(countsPath, { updated: 0, groups: {} });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status}`);
    await sleep(5000 * (i + 1));
  }
  throw new Error("rate limited");
}
const fetchGroup = (id) => getJson(`https://groups.roblox.com/v1/groups/${id}`);

// Saves after every group so a slow, rate-limited run still serves what it has.
async function refreshCounts() {
  const seen = {};
  for (const [clan, id] of Object.entries(groupIds)) {
    if (!id) continue;
    try {
      seen[id] ??= (await fetchGroup(id)).memberCount;
      counts.groups[clan] = { id, members: seen[id] };
      writeJson(countsPath, counts);
    } catch (e) {
      console.warn(`count refresh failed for ${clan}: ${e.message}`);
    }
    await sleep(1500);
  }
  counts.updated = Date.now();
  writeJson(countsPath, counts);
  console.log(`member counts refreshed (${Object.keys(counts.groups).length} clans)`);
}

// ---------- logos + base thumbnails ----------

let assets = readJson(assetsPath, { updated: 0, universes: {} });
const listIds = (dir) => new Set(readdirSync(dir).filter((f) => !f.endsWith(".tmp")).map((f) => f.split(".")[0]));
const haveLogo = listIds(logosDir);
const haveThumb = listIds(thumbsDir);

// A game used by several bases is a hub (e.g. a battle network), not the base itself.
const placeUses = {};
for (const b of bases) if (b.place) placeUses[b.place] = (placeUses[b.place] || 0) + 1;
const ownPlaces = Object.keys(placeUses).filter((p) => placeUses[p] === 1);

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  writeFileSync(file + ".tmp", Buffer.from(await res.arrayBuffer()));
  renameSync(file + ".tmp", file);
}

const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

const askedLogos = new Set(); // group IDs whose icon was requested since startup

async function refreshAssets() {
  const ids = [...new Set(Object.values(groupIds).filter(Boolean))];
  for (const id of ids) askedLogos.add(String(id));
  for (const chunk of chunks(ids, 50)) {
    const d = await getJson(
      `https://thumbnails.roblox.com/v1/groups/icons?groupIds=${chunk.join(",")}&size=150x150&format=Png&isCircular=false`
    ).catch(() => null);
    for (const t of d?.data || []) {
      if (t.state !== "Completed" || !t.imageUrl) continue;
      await download(t.imageUrl, join(logosDir, `${t.targetId}.png`)).then(
        () => haveLogo.add(String(t.targetId)),
        (e) => console.warn(`logo ${t.targetId}: ${e.message}`)
      );
    }
    await sleep(1000);
  }

  for (const pid of ownPlaces) {
    if (pid in assets.universes) continue;
    const u = await getJson(`https://apis.roblox.com/universes/v1/places/${pid}/universe`).catch(() => null);
    assets.universes[pid] = u?.universeId ?? null;
    writeJson(assetsPath, assets);
    await sleep(1000);
  }

  const byUniverse = {};
  for (const pid of ownPlaces) if (assets.universes[pid]) byUniverse[assets.universes[pid]] = pid;
  for (const chunk of chunks(Object.keys(byUniverse), 25)) {
    const d = await getJson(
      `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${chunk.join(",")}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`
    ).catch(() => null);
    for (const item of d?.data || []) {
      const t = item.thumbnails?.[0];
      const pid = byUniverse[item.universeId];
      if (!pid || t?.state !== "Completed" || !t.imageUrl) continue;
      await download(t.imageUrl, join(thumbsDir, `${pid}.webp`)).then(
        () => haveThumb.add(pid),
        (e) => console.warn(`thumb ${pid}: ${e.message}`)
      );
    }
    await sleep(1000);
  }

  assets.updated = Date.now();
  writeJson(assetsPath, assets);
  console.log(`assets refreshed (${haveLogo.size} logos, ${haveThumb.size} thumbnails)`);
}

// A group ID edited in groups.json shouldn't wait for the next scheduled refresh.
const idsChanged = () => Object.entries(groupIds).some(([clan, id]) => id && counts.groups[clan]?.id !== id);
const logosMissing = () => Object.values(groupIds).some((id) => id && !haveLogo.has(String(id)) && !askedLogos.has(String(id)));

async function refreshLoop() {
  while (true) {
    if (Date.now() - counts.updated > REFRESH_MS || idsChanged()) {
      await refreshCounts().catch((e) => console.error("refresh failed", e));
    }
    if (Date.now() - assets.updated > ASSET_REFRESH_MS || logosMissing()) {
      await refreshAssets().catch((e) => console.error("asset refresh failed", e));
    }
    await sleep(15 * 60 * 1000);
  }
}

function publicBases() {
  return bases.map(({ place, ...b }) => ({
    ...b,
    place: place || null,
    thumb: placeUses[place] === 1 && haveThumb.has(place),
  }));
}

function logoMap() {
  const out = {};
  for (const [clan, id] of Object.entries(groupIds)) if (id && haveLogo.has(String(id))) out[clan] = id;
  return out;
}

function clanData() {
  return Object.entries(counts.groups)
    .filter(([clan, g]) => groupIds[clan] === g.id && g.members > 0)
    .map(([name, g]) => ({ name, id: g.id, members: g.members }));
}

// ---------- votes ----------

let votes = readJson(votesPath, {});
let votesDirty = false;
setInterval(() => {
  if (!votesDirty) return;
  votesDirty = false;
  const keep = Object.keys(votes).sort().slice(-30);
  votes = Object.fromEntries(keep.map((k) => [k, votes[k]]));
  writeJson(votesPath, votes);
}, 5000);

function dayVotes(key) {
  return (votes[key] ??= { voters: {}, ips: {} });
}

const voteRounds = (key) => votePuzzle(bases, key).map((pair) => pair.map((b) => b.base));

// Per round: how many picked each base.
function tally(key) {
  const out = voteRounds(key).map((pair) => ({ total: 0, counts: Object.fromEntries(pair.map((n) => [n, 0])) }));
  for (const v of Object.values(votes[key]?.voters || {})) {
    (v.picks || []).forEach((p, i) => {
      if (p && out[i] && p in out[i].counts) {
        out[i].counts[p]++;
        out[i].total++;
      }
    });
  }
  return out;
}

function voteState(key, voter) {
  return {
    day: key,
    rounds: voteRounds(key),
    results: tally(key),
    mine: votes[key]?.voters[voter]?.picks || [null, null, null],
  };
}

// ---------- daily stats ----------

const pctOf = (r, name) => (r.total ? (100 * (r.counts[name] || 0)) / r.total : 0);
const totalScore = (m, b, v) => Math.round(((100 * m) / 3 + (100 * b) / 3 + v) / 3);

// Everyone who finished today. Vote points are worked out from the live tally,
// the same way the client does, so they move as more people vote.
function dayStats(key, me) {
  const results = tally(key);
  const players = [];
  let mine = null;
  for (const [id, rec] of Object.entries(votes[key]?.voters || {})) {
    if (!rec.score || !rec.picks?.every(Boolean)) continue;
    const vote = Math.round(rec.picks.reduce((a, p, i) => a + pctOf(results[i], p), 0) / 3);
    const p = { members: rec.score.members, bases: rec.score.bases, vote };
    p.total = totalScore(p.members, p.bases, p.vote);
    players.push(p);
    if (id === me) mine = p;
  }
  const n = players.length;
  const avg = (k) => (n ? Math.round((10 * players.reduce((a, p) => a + p[k], 0)) / n) / 10 : 0);
  const spread = (k, size) => {
    const out = Array(size).fill(0);
    for (const p of players) out[Math.min(size - 1, k === "total" || k === "vote" ? Math.floor(p[k] / 10) : p[k])]++;
    return out;
  };
  return {
    players: n,
    avg: { members: avg("members"), bases: avg("bases"), vote: avg("vote"), total: avg("total") },
    spread: { members: spread("members", 4), bases: spread("bases", 4), vote: spread("vote", 10), total: spread("total", 10) },
    mine,
    // Share of other players you scored above; a tie counts as half (you're in the pool, so drop one tie).
    beat:
      mine && n > 1
        ? Math.round(
            (100 *
              (players.filter((p) => p.total < mine.total).length +
                (players.filter((p) => p.total === mine.total).length - 1) / 2)) /
              (n - 1)
          )
        : null,
  };
}

// ---------- http ----------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

// Sent on every response. Inline style attributes are used (blur, thumbnails),
// so style-src allows them; scripts must come from our own files.
const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
    "object-src 'none'; base-uri 'self'; frame-src 'none'; frame-ancestors 'none'; form-action 'self'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

// Cloudflare reports the visitor's scheme in cf-visitor; the tunnel itself is plain HTTP.
function isPlainHttp(req) {
  try {
    return JSON.parse(req.headers["cf-visitor"] || "{}").scheme === "http";
  } catch {
    return false;
  }
}

function send(res, status, body, type = "application/json") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": type === "application/json" ? "no-store" : "public, max-age=300",
  });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 1024) reject(new Error("too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

const clientIp = (req) =>
  req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "unknown";
const hashed = (s) => createHash("sha256").update(salt + s).digest("hex").slice(0, 16);

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const path = url.pathname;

  if (path === "/healthz") return send(res, 200, { ok: true });

  if (path === "/api/data" && req.method === "GET") {
    return send(res, 200, { bases: publicBases(), clans: clanData(), logos: logoMap() });
  }

  const asset = /^\/(logos|thumbs)\/(\d+)\.(png|webp)$/.exec(path);
  if (asset) {
    const [, kind, id, ext] = asset;
    if ((kind === "logos") !== (ext === "png")) return send(res, 404, "Not found.", "text/plain");
    try {
      const body = await readFile(join(kind === "logos" ? logosDir : thumbsDir, `${id}.${ext}`));
      res.writeHead(200, { "Content-Type": MIME[`.${ext}`], "Cache-Control": "public, max-age=86400" });
      return res.end(body);
    } catch {
      return send(res, 404, "Not found.", "text/plain");
    }
  }

  if (path === "/api/vote") {
    const key = todayKey();
    const voter = String(url.searchParams.get("voter") || "").slice(0, 64);
    if (!voter) return send(res, 400, { error: "No voter." });

    if (req.method === "GET") return send(res, 200, voteState(key, hashed(voter)));

    if (req.method === "POST") {
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return send(res, 400, { error: "Bad request." });
      }
      const { round, pick } = body || {};
      const pair = Number.isInteger(round) ? voteRounds(key)[round] : null;
      if (!pair || !pair.includes(pick)) return send(res, 400, { error: "Bad vote." });
      const day = dayVotes(key);
      const v = hashed(voter);
      let rec = day.voters[v];
      if (!rec?.picks) {
        const ip = hashed(clientIp(req));
        if ((day.ips[ip] || 0) >= MAX_VOTES_PER_IP) return send(res, 429, { error: "Too many votes." });
        day.ips[ip] = (day.ips[ip] || 0) + 1;
        rec = day.voters[v] = { picks: [null, null, null] };
      }
      if (rec.picks[round]) return send(res, 409, { error: "Already voted." });
      rec.picks[round] = pick;
      votesDirty = true;
      return send(res, 200, voteState(key, v));
    }
  }

  if (path === "/api/stats") {
    const key = todayKey();
    const voter = String(url.searchParams.get("voter") || "").slice(0, 64);
    if (!voter) return send(res, 400, { error: "No voter." });
    const v = hashed(voter);

    if (req.method === "GET") return send(res, 200, dayStats(key, v));

    if (req.method === "POST") {
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return send(res, 400, { error: "Bad request." });
      }
      const ok = (x) => Number.isInteger(x) && x >= 0 && x <= 3;
      if (!ok(body?.members) || !ok(body?.bases)) return send(res, 400, { error: "Bad score." });
      // Only players who finished the vote count; that also applies the per-IP cap.
      const rec = votes[key]?.voters[v];
      if (!rec?.picks?.every(Boolean)) return send(res, 409, { error: "Vote first." });
      rec.score ??= { members: body.members, bases: body.bases }; // first report sticks
      votesDirty = true;
      return send(res, 200, dayStats(key, v));
    }
  }

  if (path.startsWith("/api/")) return send(res, 404, { error: "Not found." });

  const file = normalize(join(PUBLIC, path === "/" ? "index.html" : path));
  if (!file.startsWith(PUBLIC)) return send(res, 404, "Not found.", "text/plain");
  try {
    let data = await readFile(file);
    const ext = extname(file);
    const type = MIME[ext] || "application/octet-stream";
    // Cloudflare holds JS/CSS for hours, so every local .js/.css reference gets
    // ?v=<build> and versioned files are cached forever. HTML is never cached.
    if (ext === ".html" || ext === ".js") {
      data = data.toString("utf8").replace(/(["'])(\.?\/[\w./-]+?\.(?:js|css))\1/g, `$1$2?v=${BUILD}$1`);
    }
    const versioned = url.searchParams.get("v") === BUILD || ext === ".woff2";
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": ext === ".html" ? "no-cache" : versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
    });
    res.end(data);
  } catch {
    send(res, 404, "Not found.", "text/plain");
  }
}

createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (isPlainHttp(req) && req.headers.host) {
    res.writeHead(301, { Location: `https://${req.headers.host}${req.url}` });
    return res.end();
  }
  return handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: "Something went wrong." });
  });
}).listen(PORT, () => console.log(`clandle on :${PORT}`));

refreshLoop();

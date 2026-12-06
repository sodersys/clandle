import {
  todayKey, dayNumber, TYPES, RATIOS, ratioBucket, membersPuzzle, basesPuzzle, rng, shuffle,
} from "./shared.js";
import { confetti, confettiFrom, decode, countUp, fillRing, spotlight, sleep } from "./fx.js";

const SITE = "clandle.men";
const MAX_GUESSES = 5;
const GAMES = ["members", "bases", "vote"];
const MODES = [...GAMES, "results"];
const MODE_NAMES = { members: "Members", bases: "Bases", vote: "Vote", results: "Results" };
const MODE_ICONS = { members: "👥", bases: "🏰", vote: "🗳️" };
const TYPE_ICONS = { Fairzone: "⚖️", Base: "🏰", Swords: "⚔️" };
const key = todayKey();
const num = dayNumber(key);
const view = document.getElementById("view");
const nav = document.querySelector("nav");
document.getElementById("day").innerHTML = `Daily clan puzzle · <b>#${num}</b>`;
spotlight(view);

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => n.toLocaleString("en-US");
const $ = (sel) => view.querySelector(sel);
const $$ = (sel) => view.querySelectorAll(sel);

function load(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem(`clandle:${name}:${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (name, state) => localStorage.setItem(`clandle:${name}:${key}`, JSON.stringify(state));

function voterId() {
  let id = localStorage.getItem("clandle:voter");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("clandle:voter", id);
  }
  return id;
}

function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2000);
}

async function share(text) {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast("Copied!");
    }
  } catch {
    /* cancelled */
  }
}

// ---------- rendering ----------

let tick;
function render(html, animate, dir = 0) {
  clearInterval(tick);
  view.style.setProperty("--dir", dir);
  view.dataset.mode = mode;
  view.innerHTML = html;
  view.classList.remove("enter");
  if (animate) {
    void view.offsetWidth;
    view.classList.add("enter");
  }
  updateNav();
  if (animate) $$("[data-decode]").forEach((el) => decode(el));
}

async function leave(dir) {
  view.style.setProperty("--dir", dir);
  view.classList.add("leaving");
  await sleep(190);
  view.classList.remove("leaving");
}

function steps(results, current) {
  return `<div class="steps">${[0, 1, 2]
    .map((i) => {
      const r = results[i];
      const cls = r === true ? "win" : r === false ? "lose" : i === current ? "now" : "";
      return `<div class="step ${cls}"></div>`;
    })
    .join("")}</div>`;
}

function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const s = Math.max(0, Math.floor((next - now) / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

let data;
let mode = MODES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "members";
const renderers = { members: renderMembers, bases: renderBases, vote: renderVote, results: renderResults };

// The day is played in order: Members, Bases, Vote, then Results.
const currentStage = () => GAMES.find((m) => !summaries[m]().done) ?? "results";
const canOpen = (m) => m === currentStage() || (GAMES.includes(m) && summaries[m]().done);

let switching = false;
async function setMode(m, first = false) {
  if (switching || !canOpen(m)) return;
  const dir = first ? 0 : Math.sign(MODES.indexOf(m) - MODES.indexOf(mode));
  mode = m;
  history.replaceState(null, "", `#${m}`);
  updateNav();
  if (!first) {
    switching = true;
    await leave(dir);
    switching = false;
  }
  renderers[m](true, dir);
}

function updateNav() {
  nav.style.setProperty("--i", MODES.indexOf(mode));
  nav.querySelectorAll("button").forEach((b, n) => {
    const m = b.dataset.mode;
    const done = data && GAMES.includes(m) && summaries[m]().done;
    const open = data && canOpen(m);
    b.classList.toggle("active", m === mode);
    b.classList.toggle("locked", !open);
    b.classList.toggle("done", !!done);
    b.disabled = !open;
    b.innerHTML = `<span class="num">${done ? "✓" : m === "results" ? "★" : open ? n + 1 : "🔒"}</span>${MODE_NAMES[m]}`;
  });
}
nav.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => b.dataset.mode !== mode && setMode(b.dataset.mode)));
addEventListener("hashchange", () => {
  const m = location.hash.slice(1);
  if (data && MODES.includes(m) && m !== mode && canOpen(m)) setMode(m);
});

// ---------- result screen ----------

function emojiGrid(lines) {
  let n = 0;
  return lines
    .map(({ emoji, tail = "" }) => {
      const cells = [...emoji].map((e) => `<span class="e" style="--n:${n++}">${e}</span>`).join("");
      return `<span class="ln">${cells}${tail ? `<span class="t">${esc(tail)}</span>` : ""}</span>`;
    })
    .join("");
}

function continueLabel() {
  const next = currentStage();
  return next === "results" ? "See final results" : `Continue: ${MODE_NAMES[next]}`;
}

// Recap of a finished game, opened again from the progress bar.
function resultCard({ label, score, max, unit, verdict, lines, recap = [], extra = "" }) {
  const pct = max ? (100 * score) / max : score;
  return `<div class="result glass">
    <div class="k">${esc(label)} · Day #${num}</div>
    <div class="ring" data-pct="${pct}">
      <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52" pathLength="100"/>
        <circle class="fill" cx="60" cy="60" r="52" pathLength="100"/></svg>
      <div class="val"><b data-count="${score}">0</b><small>${max ? `of ${max}` : unit}</small></div>
    </div>
    <div class="verdict">${esc(verdict)}</div>
    ${lines?.length ? `<div class="emojis">${emojiGrid(lines)}</div>` : ""}
    ${recap.length ? `<div class="recap">${recap.map((r, n) => `<div style="--n:${n}">${r}</div>`).join("")}</div>` : ""}
    ${extra}
    <div class="actions"><button class="btn primary wide" data-go="${currentStage()}">${continueLabel()} →</button></div>
  </div>`;
}

function bindResult({ celebrate = false, animate = true } = {}) {
  const ring = $(".ring");
  const val = $(".ring [data-count]");
  if (animate) {
    fillRing(ring, +ring.dataset.pct);
    setTimeout(() => countUp(val, +val.dataset.count, 1200, String), 300);
    if (celebrate) setTimeout(() => confettiFrom(ring, 120, 1.2), 900);
  } else {
    val.textContent = val.dataset.count;
    ring.querySelector(".fill").style.transition = "none";
    fillRing(ring, +ring.dataset.pct);
  }
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.go)));
}

const VERDICTS = ["Ouch.", "Rough day.", "Solid.", "Flawless!"];

// Clan logo <img>, or "" when the clan has none. Broken images remove themselves.
function logo(clan, cls = "") {
  const id = data.logos?.[clan];
  return id ? `<img class="clogo ${cls}" src="/logos/${id}.png" alt="" loading="lazy">` : "";
}

// Broken logos and thumbnails remove themselves. Error events don't bubble, so
// listen in the capture phase; inline onerror would be blocked by the CSP.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.matches(".clogo, .thumb")) return;
  if (img.matches(".thumb")) img.closest(".target")?.classList.remove("has-thumb");
  img.remove();
}, true);

// ---------- Members ----------

const initials = (name) => {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !/^(the|of)$/i.test(w));
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
};

function membersState() {
  const rounds = membersPuzzle(data.clans, key);
  const state = load("members", { picks: [] });
  const results = state.picks.map((p, i) => !!rounds[i] && rounds[i][p].members > rounds[i][1 - p].members);
  return { rounds, state, results };
}

function membersSummary() {
  const { state, results } = membersState();
  const score = results.filter(Boolean).length;
  return { done: !!state.finished, score, emoji: results.map((r) => (r ? "🟩" : "🟥")).join("") };
}

function renderMembers(animate, dir = 0, justPicked = false) {
  const { rounds, state, results } = membersState();
  if (rounds.length < 3) return render(`<div class="loading">Not enough clan data yet</div>`, animate);
  if (state.finished) return renderMembersEnd(rounds, results, animate, dir);

  const showing = Math.min(state.showing ?? 0, 2);
  const picked = state.picks[showing];
  const answered = picked !== undefined;
  const pair = rounds[showing];

  const card = (c, idx) => {
    const winner = c.members > pair[1 - idx].members;
    let cls = idx ? "r" : "l";
    if (answered) cls += winner ? " right" : idx === picked ? " wrong" : " lost";
    if (justPicked && idx === picked) cls += " picked";
    const badge = answered && idx === picked ? `<div class="badge ${winner ? "ok" : "no"}">${winner ? "✓" : "✕"}</div>` : "";
    return `<button class="clan-card glass spot ${cls}" data-i="${idx}" ${answered ? "disabled" : ""}>
      ${badge}
      ${data.logos?.[c.name] ? `<div class="emblem pic">${logo(c.name)}</div>` : `<div class="emblem">${esc(initials(c.name))}</div>`}
      <div class="name">${esc(c.name)}</div>
      ${answered ? `<div class="count" data-to="${c.members}">${justPicked ? "0" : fmt(c.members)}</div><div class="label">members</div>` : ""}
    </button>`;
  };

  render(
    `<h2>Who has more members?</h2>
    <p class="sub">Round ${showing + 1} / 3</p>
    ${steps(results, showing)}
    <div class="pair">${card(pair[0], 0)}${card(pair[1], 1)}<div class="vs">VS</div></div>
    <div class="after">${
      answered ? `<button class="btn primary" id="next">${showing < 2 ? "Next round" : "Continue: Bases"} →</button>` : ""
    }</div>`,
    animate,
    dir
  );

  if (justPicked) {
    $$(".count").forEach((el) => countUp(el, +el.dataset.to));
    const pickedCard = $(`.clan-card[data-i="${picked}"]`);
    if (pickedCard.classList.contains("right")) setTimeout(() => confettiFrom(pickedCard, 60, 0.9), 250);
  }

  $$("button.clan-card").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.picks[showing] = +btn.dataset.i;
      state.showing = showing;
      save("members", state);
      renderMembers(false, 0, true);
    })
  );
  $("#next")?.addEventListener("click", async () => {
    if (showing === 2) {
      state.finished = true;
      save("members", state);
      return setMode(currentStage());
    }
    state.showing = showing + 1;
    save("members", state);
    await leave(1);
    renderMembers(true, 1);
  });
}

function renderMembersEnd(rounds, results, animate, dir) {
  const score = results.filter(Boolean).length;
  const recap = rounds.map(([a, b], i) => {
    const [w, l] = a.members > b.members ? [a, b] : [b, a];
    return `<span>${results[i] ? "✅" : "❌"} ${logo(w.name, "xs")}<b>${esc(w.name)}</b> <span class="muted">beat</span> ${esc(l.name)}</span>
      <span class="muted">${fmt(w.members)}</span>`;
  });
  const emoji = results.map((r) => (r ? "🟩" : "🟥")).join("");
  render(resultCard({ label: "Members", score, max: 3, verdict: VERDICTS[score], lines: [{ emoji }], recap }), animate, dir);
  bindResult({ animate });
}

// ---------- Bases ----------

function clanIndex() {
  const map = {};
  for (const b of data.bases) (map[b.clan] ??= new Set()).add(b.cls);
  return map;
}

function check(target, g, classes) {
  const t = ratioBucket(target.ratio);
  const r = RATIOS.find((x) => x.label === g.ratio);
  return {
    clan: g.clan === target.clan ? "g" : classes[g.clan]?.has(target.cls) ? "y" : "r",
    type: g.type === target.type ? "g" : "r",
    ratio: r.label === t.label ? "g" : "r",
    arrow: r.label === t.label ? "" : t.value > r.value ? "up" : "down",
  };
}
const solved = (c) => c.clan === "g" && c.type === "g" && c.ratio === "g";

function basesState() {
  const rounds = basesPuzzle(data.bases, key);
  const classes = clanIndex();
  const state = load("bases", { guesses: [[], [], []], showing: 0 });
  state.guesses = state.guesses.map((gs) => gs.filter((g) => RATIOS.some((r) => r.label === g.ratio)));
  const won = (i) => state.guesses[i].some((g) => solved(check(rounds[i], g, classes)));
  const done = (i) => won(i) || state.guesses[i].length >= MAX_GUESSES;
  const results = [0, 1, 2].map((i) => (done(i) ? won(i) : undefined));
  return { rounds, classes, state, won, done, results };
}

function basesLines({ rounds, classes, state, results }) {
  return rounds.map((t, i) => {
    const gs = state.guesses[i].map((g) => check(t, g, classes));
    const emoji = gs.map((c) => (solved(c) ? "🟩" : [c.clan, c.type, c.ratio].includes("g") ? "🟨" : "⬛")).join("");
    return { emoji, tail: `${results[i] ? gs.length : "X"}/${MAX_GUESSES}` };
  });
}

function basesSummary() {
  const st = basesState();
  return {
    done: st.state.showing === 3,
    score: st.results.filter(Boolean).length,
    emoji: st.results.map((r) => (r ? "🟩" : "🟥")).join(""),
    lines: basesLines(st),
  };
}

// Two letters from the clan's name, never its first letter, same for everyone today.
function containsLetters(clan, seed) {
  const name = clan.replace(/^the\s+/i, "").toUpperCase();
  const letters = [...new Set(name.replace(/[^A-Z0-9]/g, ""))].filter((c) => c !== name[0]);
  const picked = shuffle(letters, rng(seed)).slice(0, 2);
  return (picked.length ? picked : [name[0]]).join("  ·  ");
}

let draft = { clan: null, type: null, ratio: null };
let draftRound = -1;

const pickedHtml = (c) =>
  c ? `${logo(c, "md")}<span>${esc(c)}</span>` : `<span class="muted">Pick a clan from the list →</span>`;
let prevBlur = null; // blur shown before this render, so the picture can sharpen smoothly

function renderBases(animate, dir = 0, fresh = false) {
  const { rounds, classes, state, won, done, results } = basesState();
  if (state.showing === 3) return renderBasesEnd(rounds, classes, state, results, animate, dir);

  const i = state.showing;
  const target = rounds[i];
  const guesses = state.guesses[i];
  const checks = guesses.map((g) => check(target, g, classes));
  const finished = done(i);

  // Carry over what's known to be right; rule out what's known to be wrong.
  if (draftRound !== i) {
    draft = { clan: null, type: null, ratio: null };
    draftRound = i;
    prevBlur = null;
  }
  const ruledTypes = new Set();
  let lo = -Infinity;
  let hi = Infinity;
  guesses.forEach((g, n) => {
    const c = checks[n];
    if (c.type === "g") draft.type = g.type;
    else ruledTypes.add(g.type);
    const v = RATIOS.find((r) => r.label === g.ratio).value;
    if (c.ratio === "g") draft.ratio = g.ratio;
    else if (c.arrow === "up") lo = Math.max(lo, v);
    else hi = Math.min(hi, v);
  });
  const ratioRuled = (r) => r.value <= lo || r.value >= hi;
  const usedClans = new Set(guesses.map((g) => g.clan));

  const rows = guesses
    .map((g, n) => {
      const c = checks[n];
      const last = fresh && n === guesses.length - 1;
      const cls = last ? (solved(c) ? "fresh solved" : "fresh miss") : "";
      return `<div class="row ${cls}">
        <div class="tile ${c.clan}">${logo(g.clan, "xs")}<span>${esc(g.clan)}</span></div>
        <div class="tile ${c.type}">${TYPE_ICONS[g.type]} ${esc(g.type)}</div>
        <div class="tile ${c.ratio}">${esc(g.ratio)}${c.arrow ? `<span class="arrow ${c.arrow}">${c.arrow === "up" ? "↑" : "↓"}</span>` : ""}</div>
      </div>`;
    })
    .join("");
  const empties = finished
    ? ""
    : Array.from({ length: MAX_GUESSES - guesses.length }, (_, n) =>
        `<div class="row empty ${n === 0 ? "next" : ""}"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>`
      ).join("");

  const t = target;
  const blur = finished ? 0 : [26, 18, 12, 7, 3][guesses.length] ?? 0;
  const hint = (unlock, label, value) =>
    finished || guesses.length >= unlock
      ? `<div class="hint open"><span>${label}</span><b>${value}</b></div>`
      : `<div class="hint"><span>${label}</span><b>🔒 ${unlock - guesses.length} more</b></div>`;
  const hints = [
    hint(3, "Clan name contains", esc(containsLetters(t.clan, `${key}:${i}`))),
  ].join("");
  const clans = Object.keys(classes).sort((a, b) => a.localeCompare(b));
  const reveal = `<div class="reveal glass ${won(i) ? "win" : "lose"}">
        <div class="kicker">${won(i) ? `Solved in ${guesses.length}` : "Out of guesses"}</div>
        <div class="big">${logo(t.clan, "md")}${esc(t.clan)}</div>
        <div class="muted">${TYPE_ICONS[t.type]} ${esc(t.type)} · ${esc(ratioBucket(t.ratio).label)} <span>(${esc(t.ratio)})</span></div>
        ${t.place ? `<a class="play" href="https://www.roblox.com/games/${encodeURIComponent(t.place)}" target="_blank" rel="noopener">▶ Play on Roblox</a>` : ""}
      </div>
      <button class="btn primary wide" id="next">${i < 2 ? "Next base" : "Continue: Vote"} →</button>`;
  const form = `<div class="field clan-field"><div class="k">Clan</div>
        <div class="combo"><input id="clan" placeholder="Search clans…" autocomplete="off" spellcheck="false"></div>
        <div class="clan-pick" id="picked">${pickedHtml(draft.clan)}</div></div>
      <div class="field"><div class="k">Type</div><div class="chips c${TYPES.length}">${TYPES.map(
        (ty) => `<button class="chip ${draft.type === ty ? "sel" : ""} ${ruledTypes.has(ty) ? "ruled" : ""}" data-type="${ty}">
          <span class="ic">${TYPE_ICONS[ty]}</span>${ty}</button>`
      ).join("")}</div></div>
      <div class="field"><div class="k">Ratio <em>attackers : defenders</em></div><div class="chips c4">${RATIOS.map(
        (r) => `<button class="chip ${draft.ratio === r.label ? "sel" : ""} ${ratioRuled(r) ? "ruled" : ""}" data-ratio="${r.label}">${r.label}</button>`
      ).join("")}</div></div>
      <button class="btn primary wide" id="guess" disabled>Lock guess ${guesses.length + 1}/${MAX_GUESSES}</button>`;

  const side = `<aside class="clan-side glass">
      <div class="side-head"><span>Clans</span><em>${clans.length}</em></div>
      <input id="side-q" class="side-q" placeholder="Filter clans…" autocomplete="off" spellcheck="false">
      <ul class="side-list">${clans
        .map(
          (n) => `<li data-clan="${esc(n)}" class="${usedClans.has(n) ? "used" : ""} ${draft.clan === n ? "sel" : ""}">
            ${logo(n, "xs")}<span class="nm">${esc(n)}</span><span class="cls">${[...classes[n]].join("/")}</span></li>`
        )
        .join("")}</ul>
    </aside>`;

  render(
    `<div class="bases-grid ${finished ? "finished" : ""}">
    <section class="b-left">
    <h2>Who owns this base?</h2>
    <p class="sub">Base ${i + 1} / 3</p>
    ${steps(results, i)}
    <div class="target glass hud ${t.thumb ? "has-thumb" : ""}">
      <div class="scan">${
        t.thumb
          ? `<img class="thumb" src="/thumbs/${t.place}.webp" alt="" style="--blur:${prevBlur ?? blur}px">`
          : ""
      }</div>
      <div class="tx"><div class="k">Target</div><div class="v" data-decode="${esc(t.base)}">${esc(t.base)}</div></div>
    </div>
    <div class="hints">${hints}</div>
    ${finished ? reveal : ""}
    </section>
    <section class="b-mid">
    ${finished ? "" : form}
    <div class="board">
      <div class="head"><span>Clan</span><span>Type</span><span>Ratio</span></div>
      ${rows}${empties}
    </div>
    <div class="legend"><span><i style="background:var(--green)"></i>Right</span>
      <span><i style="background:var(--amber)"></i>Same class</span>
      <span>↑ ↓ More / fewer defenders</span></div>
    </section>
    ${finished ? "" : side}
    </div>`,
    animate,
    dir
  );

  if (fresh && finished && won(i)) setTimeout(() => confettiFrom($(".target"), 90, 1.1), 1000);
  const img = $(".thumb");
  if (img && prevBlur !== null && prevBlur !== blur) requestAnimationFrame(() => requestAnimationFrame(() => img.style.setProperty("--blur", `${blur}px`)));
  prevBlur = finished ? null : blur;

  if (finished) {
    $("#next").addEventListener("click", async () => {
      state.showing = i + 1;
      save("bases", state);
      if (i === 2) return setMode(currentStage());
      await leave(1);
      renderBases(true, 1);
    });
    return;
  }

  const guessBtn = $("#guess");
  const sync = () => (guessBtn.disabled = !(draft.clan && draft.type && draft.ratio));
  // The combo (phones) and the side list (desktop) share one selection.
  const setClan = (c, fromCombo = false) => {
    draft.clan = c;
    $("#picked").innerHTML = pickedHtml(c);
    $$(".side-list li").forEach((li) => li.classList.toggle("sel", li.dataset.clan === c));
    if (!fromCombo) {
      $("#clan").value = c || "";
      $("#clan").classList.toggle("ok", !!c);
    }
    sync();
  };
  mountCombo($(".combo"), clans, classes, usedClans, (c) => setClan(c, true));
  $$(".side-list li").forEach((li) => li.addEventListener("click", () => setClan(li.dataset.clan)));
  $("#side-q").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$(".side-list li").forEach((li) => (li.hidden = !li.dataset.clan.toLowerCase().includes(q)));
  });
  $("#side-q").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const first = [...$$(".side-list li")].find((li) => !li.hidden);
    if (first) setClan(first.dataset.clan);
  });
  $$("[data-type]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.type = b.dataset.type;
      $$("[data-type]").forEach((x) => x.classList.toggle("sel", x === b));
      sync();
    })
  );
  $$("[data-ratio]").forEach((b) =>
    b.addEventListener("click", () => {
      draft.ratio = b.dataset.ratio;
      $$("[data-ratio]").forEach((x) => x.classList.toggle("sel", x === b));
      sync();
    })
  );
  guessBtn.addEventListener("click", () => {
    state.guesses[i].push({ clan: draft.clan, type: draft.type, ratio: draft.ratio });
    save("bases", state);
    draft = { clan: null, type: null, ratio: null };
    renderBases(false, 0, true);
  });
  sync();
}

function mountCombo(root, items, classes, used, onPick) {
  const input = root.querySelector("input");
  let list = null;
  let active = 0;
  let matches = [];

  const close = () => {
    list?.remove();
    list = null;
  };
  const choose = (name) => {
    input.value = name;
    input.classList.add("ok");
    onPick(name);
    close();
  };
  const highlight = (name, q) => {
    const at = name.toLowerCase().indexOf(q);
    if (!q || at < 0) return esc(name);
    return esc(name.slice(0, at)) + `<mark>${esc(name.slice(at, at + q.length))}</mark>` + esc(name.slice(at + q.length));
  };
  const open = () => {
    const q = input.value.trim().toLowerCase();
    matches = items
      .filter((n) => n.toLowerCase().includes(q))
      .sort((a, b) => b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q));
    if (!matches.length) return close();
    active = Math.min(active, matches.length - 1);
    if (!list) {
      list = document.createElement("ul");
      list.addEventListener("mousedown", (e) => e.preventDefault());
      root.appendChild(list);
    }
    list.innerHTML = matches
      .map(
        (n, k) => `<li class="${k === active ? "active" : ""} ${used.has(n) ? "used" : ""}" data-k="${k}">
          <span class="nm">${logo(n, "xs")}<span>${highlight(n, q)}</span></span><span class="cls">${[...classes[n]].join("/")}</span></li>`
      )
      .join("");
    list.querySelectorAll("li").forEach((li) => {
      li.addEventListener("click", () => choose(matches[+li.dataset.k]));
      li.addEventListener("mousemove", () => {
        if (active === +li.dataset.k) return;
        list.querySelector(".active")?.classList.remove("active");
        li.classList.add("active");
        active = +li.dataset.k;
      });
    });
    list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("focus", open);
  input.addEventListener("blur", () => setTimeout(close, 100));
  input.addEventListener("input", () => {
    active = 0;
    const exact = items.find((n) => n.toLowerCase() === input.value.trim().toLowerCase());
    input.classList.toggle("ok", !!exact);
    onPick(exact || null);
    open();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!list) return open();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      open();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (list && matches[active]) choose(matches[active]);
      else $("#guess")?.click();
    } else if (e.key === "Escape") close();
  });
}

function renderBasesEnd(rounds, classes, state, results, animate, dir) {
  const score = results.filter(Boolean).length;
  const lines = basesLines({ rounds, classes, state, results });
  const recap = rounds.map(
    (t, i) => `<span>${results[i] ? "✅" : "❌"} <b>${esc(t.base)}</b> <span class="muted">·</span> ${logo(t.clan, "xs")}${esc(t.clan)}</span>
      <span class="muted">${TYPE_ICONS[t.type]} ${esc(ratioBucket(t.ratio).label)}</span>`
  );
  render(resultCard({ label: "Bases", score, max: 3, verdict: VERDICTS[score], lines, recap }), animate, dir);
  bindResult({ animate });
}

// ---------- Vote ----------
// 3 rounds of base vs base. Points = share of voters who picked the same base.

let voteCache;
const voteUrl = () => `/api/vote?voter=${encodeURIComponent(voterId())}`;
const roundPct = (r, name) => (r.total ? Math.round((100 * (r.counts[name] || 0)) / r.total) : 0);
const withCrowd = (r, name) => (r.counts[name] || 0) * 2 >= r.total;

function votePoints({ results, mine }) {
  const scored = mine.map((p, i) => (p ? roundPct(results[i], p) : null)).filter((x) => x !== null);
  return scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : 0;
}

const voteEmoji = ({ results, mine }) => mine.map((p, i) => (!p ? "" : withCrowd(results[i], p) ? "🟩" : "🟥")).join("");

// Points move as more people vote, so keep the latest seen.
function rememberVote(v) {
  if (!v?.mine) return;
  const saved = load("vote", {});
  Object.assign(saved, { pts: votePoints(v), emoji: voteEmoji(v) });
  save("vote", saved);
}

function voteSummary() {
  const saved = load("vote", {});
  return { done: !!saved.finished, pts: saved.pts ?? 0, emoji: saved.emoji ?? "" };
}

async function loadVotes() {
  voteCache = await (await fetch(voteUrl())).json();
  rememberVote(voteCache);
}

async function renderVote(animate, dir = 0, justPicked = false) {
  if (!voteCache) {
    render(`<div class="loading"><i></i>Loading</div>`, false);
    try {
      await loadVotes();
    } catch {
      return render(`<div class="loading">Couldn't load votes</div>`, false);
    }
    animate = true;
  }
  if (mode !== "vote") return;

  const { rounds, results, mine } = voteCache;
  if (rounds.length < 3) return render(`<div class="loading">Not enough bases yet</div>`, animate);
  const byName = Object.fromEntries(data.bases.map((b) => [b.base, b]));
  const base = (name) => byName[name] || { base: name, clan: "?", type: "", ratio: "" };
  const saved = load("vote", {});
  const crowd = mine.map((p, i) => (p ? withCrowd(results[i], p) : undefined));
  if (saved.finished) return renderVoteEnd(rounds, results, mine, crowd, saved, animate, dir);

  const showing = Math.min(saved.showing ?? 0, 2);
  const pair = rounds[showing];
  const r = results[showing];
  const picked = mine[showing];

  const card = (name, idx) => {
    const b = base(name);
    const pct = roundPct(r, name);
    const top = picked && pct >= 100 - pct;
    let cls = idx ? "r" : "l";
    if (picked) cls += `${name === picked ? " mine" : " other"}${top ? " top" : ""}`;
    if (justPicked && name === picked) cls += " picked";
    return `<button class="duel-card glass spot ${cls}" data-name="${esc(name)}" ${picked ? "disabled" : ""}>
      <div class="shot ${b.thumb ? "pic" : ""}" ${b.thumb ? `style="background-image:url('/thumbs/${b.place}.webp')"` : ""}>
        ${b.thumb ? "" : `<span>${TYPE_ICONS[b.type] || "🏰"}</span>`}
        ${picked && name === picked ? `<span class="stamp best">YOUR PICK</span>` : ""}
      </div>
      <div class="body">
        <div class="name">${esc(b.base)}</div>
        <div class="meta">${logo(b.clan, "xs")}<span>${esc(b.clan)}</span></div>
        <div class="meta dim">${TYPE_ICONS[b.type] || ""} ${esc(b.type)} · ${esc(ratioBucket(b.ratio)?.label ?? "")}</div>
        ${
          picked
            ? `<div class="pct"><b data-to="${pct}">${justPicked ? 0 : pct}</b>%</div>
               <div class="bar"><div data-w="${pct}" style="width:${justPicked ? 0 : pct}%"></div></div>`
            : ""
        }
      </div>
    </button>`;
  };

  render(
    `<h2>Which base is better?</h2>
    <p class="sub">Round ${showing + 1} / 3 · side with the crowd</p>
    ${steps(crowd, showing)}
    <div class="duel">${card(pair[0], 0)}${card(pair[1], 1)}<div class="vs">VS</div></div>
    <div class="after">${
      picked
        ? `<span class="muted votes">${r.total} vote${r.total === 1 ? "" : "s"}</span>
           <button class="btn primary" id="next">${showing < 2 ? "Next round" : "See results"} →</button>`
        : ""
    }</div>`,
    animate,
    dir
  );

  if (justPicked) {
    $$(".pct b").forEach((el) => countUp(el, +el.dataset.to, 900, String));
    setTimeout(() => $$(".bar > div").forEach((d) => (d.style.width = `${d.dataset.w}%`)), 60);
    const mineCard = $(".duel-card.mine");
    if (crowd[showing]) setTimeout(() => confettiFrom(mineCard, 60, 0.9), 400);
  }

  $$("button.duel-card").forEach((btn) =>
    btn.addEventListener("click", async () => {
      $$("button.duel-card").forEach((b) => (b.disabled = true));
      const res = await fetch(voteUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ round: showing, pick: btn.dataset.name }),
      }).catch(() => null);
      const body = await res?.json().catch(() => ({}));
      if (res?.ok) {
        voteCache = body;
        rememberVote(body);
        return renderVote(false, 0, true);
      }
      toast(body?.error || "Something went wrong.");
      if (res?.status === 409) await loadVotes().catch(() => {});
      renderVote(false);
    })
  );
  $("#next")?.addEventListener("click", async () => {
    const s = load("vote", {});
    if (showing === 2) {
      s.finished = true;
      save("vote", s);
      return setMode(currentStage());
    }
    s.showing = showing + 1;
    save("vote", s);
    await leave(1);
    renderVote(true, 1);
  });
}

function renderVoteEnd(rounds, results, mine, crowd, saved, animate, dir) {
  const recap = rounds.map((pair, i) => {
    const p = mine[i] || pair[0];
    const other = pair.find((n) => n !== p);
    return `<span>${crowd[i] ? "✅" : "❌"} <b>${esc(p)}</b> <span class="muted">over</span> ${esc(other)}</span>
      <span class="muted">${roundPct(results[i], p)}%</span>`;
  });
  const pts = saved.pts ?? 0;
  const verdict = pts >= 70 ? "In sync with the crowd." : pts >= 40 ? "Split opinions." : "Hot take.";
  render(
    resultCard({
      label: "Vote",
      score: pts,
      unit: "points",
      verdict,
      lines: [{ emoji: saved.emoji ?? "" }],
      recap,
      extra: `<button class="btn" id="refresh">↻ Refresh</button>`,
    }),
    animate,
    dir
  );
  bindResult({ animate });
  $("#refresh").addEventListener("click", async () => {
    await loadVotes().catch(() => {});
    renderVote(false);
  });
}

// ---------- Results ----------

// Reports today's Members/Bases scores (first report sticks) and gets everyone's stats back.
async function loadStats(members, bases) {
  try {
    const res = await fetch(`/api/stats?voter=${encodeURIComponent(voterId())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ members, bases }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Bar chart of how many players landed in each bucket; yours is lit.
function spark(counts, mine, labels = []) {
  const max = Math.max(1, ...counts);
  return `<div class="spark" style="--cols:${counts.length}">${counts
    .map(
      (c, i) => `<div class="col ${i === mine ? "me" : ""}" title="${c} player${c === 1 ? "" : "s"}">
        <i style="--h:${Math.max(c ? 6 : 2, (100 * c) / max)}%;--n:${i}"></i>${labels[i] !== undefined ? `<span>${labels[i]}</span>` : ""}</div>`
    )
    .join("")}</div>`;
}

function statsPanel(stats, me) {
  if (!stats?.players) return "";
  const bucket = (x) => Math.min(9, Math.floor(x / 10));
  const beat =
    stats.players < 2 ? `<b>First</b><span>to finish today</span>` : `<b>${stats.beat ?? 0}%</b><span>of players beaten</span>`;
  const row = (g, mine, avg, unit, counts, idx, labels) => `<div class="st-row">
      <span class="ic">${MODE_ICONS[g]}</span>
      <div class="st-main"><div class="st-top"><span class="nm">${MODE_NAMES[g]}</span>
        <span class="vs-avg"><b>${mine}${unit}</b> · avg ${avg}${unit}</span></div>
        ${spark(counts, idx, labels)}</div>
    </div>`;
  return `<aside class="stats glass">
    <div class="k">Today · ${stats.players} player${stats.players === 1 ? "" : "s"}</div>
    <div class="beat">${beat}</div>
    <div class="st-hist">
      <div class="st-top"><span class="nm">Total</span><span class="vs-avg"><b>${me.total}</b> · avg ${Math.round(stats.avg.total)}</span></div>
      ${spark(stats.spread.total, bucket(me.total), ["0", "", "", "", "", "50", "", "", "", "100"])}
    </div>
    ${row("members", me.members, stats.avg.members, "/3", stats.spread.members, me.members, ["0", "1", "2", "3"])}
    ${row("bases", me.bases, stats.avg.bases, "/3", stats.spread.bases, me.bases, ["0", "1", "2", "3"])}
    ${row("vote", me.vote, Math.round(stats.avg.vote), "", stats.spread.vote, bucket(me.vote))}
  </aside>`;
}

async function renderResults(animate, dir = 0) {
  if (!voteCache) render(`<div class="loading"><i></i>Tallying</div>`, false);
  try {
    await loadVotes();
  } catch {
    /* keep the last saved points */
  }
  if (mode !== "results") return;

  const m = membersSummary();
  const b = basesSummary();
  const stats = await loadStats(m.score, b.score);
  if (mode !== "results") return;
  const v = voteSummary();
  const total = Math.round(((100 * m.score) / 3 + (100 * b.score) / 3 + v.pts) / 3);
  const verdict =
    total >= 85 ? "Pedophile." : total >= 60 ? "Dumb Pedophile." : total >= 35 ? "Nigger." : "Retard.";
  let n = 0;
  const spans = (emoji) => [...emoji].map((e) => `<span class="e" style="--n:${n++}">${e}</span>`).join("");
  const rows = [
    ["members", `${m.score}/3`, m.emoji],
    ["bases", `${b.score}/3`, b.emoji],
    ["vote", `${v.pts} pts`, v.emoji],
  ]
    .map(
      ([g, score, emoji], k) => `<button class="stage-row" data-go="${g}" style="--n:${k}">
        <span class="ic">${MODE_ICONS[g]}</span><span class="nm">${MODE_NAMES[g]}</span>
        <span class="em">${spans(emoji)}</span><b>${score}</b></button>`
    )
    .join("");
  const text = [
    `Clandle #${num} · ${total}/100`,
    `${MODE_ICONS.members} Members ${m.score}/3 ${m.emoji}`,
    `${MODE_ICONS.bases} Bases ${b.score}/3`,
    ...b.lines.map((l) => `${l.emoji} ${l.tail}`),
    `${MODE_ICONS.vote} Vote ${v.pts} pts ${v.emoji}`,
    SITE,
  ].join("\n");

  render(
    `<div class="final-wrap"><div class="result final glass">
      <div class="k">Day #${num} complete</div>
      <div class="ring" data-pct="${total}">
        <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52" pathLength="100"/>
          <circle class="fill" cx="60" cy="60" r="52" pathLength="100"/></svg>
        <div class="val"><b data-count="${total}">0</b><small>of 100</small></div>
      </div>
      <div class="verdict">${verdict}</div>
      <div class="stages">${rows}</div>
      <div class="actions"><button class="btn primary wide" id="share">Share result</button></div>
      <div class="next">Next puzzle in<b id="countdown">${untilReset()}</b></div>
    </div>${statsPanel(stats, { members: m.score, bases: b.score, vote: v.pts, total })}</div>`,
    animate,
    dir
  );
  bindResult({ celebrate: total >= 60, animate });
  requestAnimationFrame(() => requestAnimationFrame(() => $$(".spark i").forEach((el) => el.classList.add("grow"))));
  $("#share").addEventListener("click", () => share(text));
  tick = setInterval(() => {
    const el = document.getElementById("countdown");
    if (el) el.textContent = untilReset();
  }, 1000);
}

const summaries = { members: membersSummary, bases: basesSummary, vote: voteSummary };

// ---------- boot ----------

render(`<div class="loading"><i></i>Loading</div>`, false);
try {
  data = await (await fetch("/api/data")).json();
  await sleep(350);
  if (!canOpen(mode)) mode = currentStage();
  setMode(mode, true);
} catch {
  render(`<div class="loading">Couldn't load. Refresh to retry.</div>`, false);
}

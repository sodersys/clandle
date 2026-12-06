import {
  todayKey, dayNumber, TYPES, RATIOS, ratioBucket, membersPuzzle, basesPuzzle,
} from "./shared.js";

const SITE = "clandle.men";
const MAX_GUESSES = 5;
const MODES = ["members", "bases", "vote"];
const TYPE_ICONS = { Fairzone: "⚖️", Base: "🏰", Swords: "⚔️" };
const key = todayKey();
const num = dayNumber(key);
const view = document.getElementById("view");
const nav = document.querySelector("nav");
document.getElementById("day").textContent = `Day #${num}`;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => n.toLocaleString("en-US");
const $ = (sel) => view.querySelector(sel);
const $$ = (sel) => view.querySelectorAll(sel);

function load(mode, fallback) {
  try {
    return JSON.parse(localStorage.getItem(`clandle:${mode}:${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (mode, state) => localStorage.setItem(`clandle:${mode}:${key}`, JSON.stringify(state));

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
  setTimeout(() => el.remove(), 1800);
}

async function share(text) {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast("Copied.");
    }
  } catch {
    /* cancelled */
  }
}

let tick;
function render(html, animate) {
  clearInterval(tick);
  view.innerHTML = html;
  view.classList.remove("enter");
  if (animate) {
    void view.offsetWidth;
    view.classList.add("enter");
  }
  updateNav();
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

function countUp(el, to, ms = 900) {
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / ms);
    el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const s = Math.max(0, Math.floor((next - now) / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

let data;
let mode = MODES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "members";
const renderers = { members: renderMembers, bases: renderBases, vote: renderVote };

function setMode(m) {
  mode = m;
  history.replaceState(null, "", `#${m}`);
  renderers[m](true);
}

function updateNav() {
  nav.style.setProperty("--i", MODES.indexOf(mode));
  nav.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
    const done = summaries[b.dataset.mode]()?.done;
    b.innerHTML = `${b.dataset.mode[0].toUpperCase()}${b.dataset.mode.slice(1)}${done ? '<span class="dot"></span>' : ""}`;
  });
}
nav.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => b.dataset.mode !== mode && setMode(b.dataset.mode)));
addEventListener("hashchange", () => {
  const m = location.hash.slice(1);
  if (data && MODES.includes(m) && m !== mode) setMode(m);
});

// ---------- result screen ----------

const MODE_NAMES = { members: "Members", bases: "Bases", vote: "Vote" };

function resultCard({ label, score, max, verdict, grid, recap, extra = "" }) {
  const others = MODES.filter((m) => m !== mode)
    .map((m) => `<button class="btn" data-go="${m}">${summaries[m]()?.done ? "✓ " : ""}${MODE_NAMES[m]}</button>`)
    .join("");
  const allDone = MODES.every((m) => summaries[m]()?.done);
  return `<div class="result">
    <div class="k">${esc(label)} · Day #${num}</div>
    <div class="score">${score}${max ? `<small>/${max}</small>` : ""}</div>
    <div class="verdict">${esc(verdict)}</div>
    ${grid ? `<div class="grid">${grid}</div>` : ""}
    ${recap ? `<div class="recap">${recap}</div>` : ""}
    ${extra}
    <div class="actions">
      <button class="btn primary wide" id="share">Share result</button>
      ${allDone ? `<button class="btn wide" id="share-all">Share all 3</button>` : ""}
    </div>
    <div class="more">${others}</div>
    <div class="next">Next puzzle in <b id="countdown">${untilReset()}</b></div>
  </div>`;
}

function bindResult(text) {
  $("#share")?.addEventListener("click", () => share(text));
  $("#share-all")?.addEventListener("click", () =>
    share(`Clandle #${num}\n${MODES.map((m) => summaries[m]().line).join("\n")}\n${SITE}`)
  );
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.go)));
  tick = setInterval(() => {
    const el = document.getElementById("countdown");
    if (el) el.textContent = untilReset();
  }, 1000);
}

// ---------- Members ----------

const initials = (name) => {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !/^(the|of)$/i.test(w));
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
};

function membersState() {
  const rounds = membersPuzzle(data.clans, key);
  const state = load("members", { picks: [] });
  const results = state.picks.map((p, i) => rounds[i][p].members > rounds[i][1 - p].members);
  return { rounds, state, results };
}

function membersSummary() {
  if (!data) return null;
  const { state, results } = membersState();
  const score = results.filter(Boolean).length;
  return { done: !!state.finished, line: `Members ${score}/3 ${results.map((r) => (r ? "🟩" : "🟥")).join("")}` };
}

let justPicked = false;

function renderMembers(animate) {
  const { rounds, state, results } = membersState();
  if (rounds.length < 3) return render(`<p class="sub">Not enough clan data yet.</p>`, animate);
  if (state.finished) return renderMembersEnd(rounds, results, animate);

  const showing = Math.min(state.showing ?? 0, 2);
  const picked = state.picks[showing];
  const answered = picked !== undefined;
  const pair = rounds[showing];

  const card = (c, idx) => {
    let cls = "";
    if (answered) cls = c.members > pair[1 - idx].members ? "right" : idx === picked ? "wrong" : "";
    if (answered && idx === picked && justPicked) cls += " picked";
    return `<button class="clan-card ${cls}" data-i="${idx}" ${answered ? "disabled" : ""}>
      <div class="initials">${esc(initials(c.name))}</div>
      <div class="name">${esc(c.name)}</div>
      ${answered ? `<div class="count" data-to="${c.members}">${justPicked ? "0" : fmt(c.members)}</div><div class="label">members</div>` : ""}
    </button>`;
  };

  render(
    `<h2>Which clan has more members?</h2>
    <p class="sub">Round ${showing + 1} of 3</p>
    ${steps(results, showing)}
    <div class="pair">${card(pair[0], 0)}<div class="vs">VS</div>${card(pair[1], 1)}</div>
    <div class="center" style="margin-top:18px;min-height:52px">${
      answered ? `<button class="btn primary" id="next">${showing < 2 ? "Next round →" : "See results →"}</button>` : ""
    }</div>`,
    animate
  );

  if (justPicked) $$(".count").forEach((el) => countUp(el, +el.dataset.to));
  justPicked = false;

  $$("button.clan-card").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.picks[showing] = +btn.dataset.i;
      save("members", state);
      justPicked = true;
      renderMembers(false);
    })
  );
  $("#next")?.addEventListener("click", () => {
    if (showing === 2) state.finished = true;
    else state.showing = showing + 1;
    save("members", state);
    renderMembers(true);
  });
}

function renderMembersEnd(rounds, results, animate) {
  const score = results.filter(Boolean).length;
  const verdict = ["Ouch.", "Rough.", "Solid.", "Perfect."][score];
  const recap = rounds
    .map(([a, b], i) => {
      const [w, l] = a.members > b.members ? [a, b] : [b, a];
      return `<div><span>${results[i] ? "✅" : "❌"} ${esc(w.name)} <span class="muted">over</span> ${esc(l.name)}</span>
        <span class="muted">${fmt(w.members)}</span></div>`;
    })
    .join("");
  const grid = results.map((r) => (r ? "🟩" : "🟥")).join("");
  render(resultCard({ label: "Members", score, max: 3, verdict, grid, recap }), animate);
  bindResult(`Clandle #${num} · Members ${score}/3\n${grid}\n${SITE}`);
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
    arrow: r.label === t.label ? "" : t.value > r.value ? "↑" : "↓",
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

function basesLines(rounds, classes, state, results) {
  return rounds.map((t, i) => {
    const gs = state.guesses[i].map((g) => check(t, g, classes));
    const emo = gs.map((c) => (solved(c) ? "🟩" : [c.clan, c.type, c.ratio].includes("g") ? "🟨" : "⬛")).join("");
    return `${emo} ${results[i] ? gs.length : "X"}/${MAX_GUESSES}`;
  });
}

function basesSummary() {
  if (!data) return null;
  const { state, results } = basesState();
  return { done: state.showing === 3, line: `Bases ${results.filter(Boolean).length}/3` };
}

let draft = null;
let draftRound = -1;
let freshRow = false;

function renderBases(animate) {
  const { rounds, classes, state, won, done, results } = basesState();
  if (state.showing === 3) return renderBasesEnd(rounds, classes, state, results, animate);

  const i = state.showing;
  const target = rounds[i];
  const guesses = state.guesses[i];
  const checks = guesses.map((g) => check(target, g, classes));
  const finished = done(i);

  // Carry over what's known to be right; rule out what's known to be wrong.
  if (draftRound !== i) {
    draft = { clan: null, type: null, ratio: null };
    draftRound = i;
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
    else if (c.arrow === "↑") lo = Math.max(lo, v);
    else hi = Math.min(hi, v);
  });
  const ratioRuled = (r) => r.value <= lo || r.value >= hi;
  const usedClans = new Set(guesses.map((g) => g.clan));

  const rows = guesses
    .map((g, n) => {
      const c = checks[n];
      const fresh = freshRow && n === guesses.length - 1 ? "fresh" : "";
      return `<div class="row ${fresh}">
        <div class="tile ${c.clan}">${esc(g.clan)}</div>
        <div class="tile ${c.type}">${esc(g.type)}</div>
        <div class="tile ${c.ratio}">${esc(g.ratio)}${c.arrow ? `<span class="arrow">${c.arrow}</span>` : ""}</div>
      </div>`;
    })
    .join("");
  const empties = finished
    ? ""
    : Array.from({ length: MAX_GUESSES - guesses.length }, () =>
        `<div class="row empty"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>`
      ).join("");
  freshRow = false;

  const t = target;
  const form = finished
    ? `<div class="reveal ${won(i) ? "win" : "lose"}">
        <div class="muted">${won(i) ? `Got it in ${guesses.length}.` : "Out of guesses."}</div>
        <div class="big">${esc(t.clan)}</div>
        <div class="muted">${esc(t.type)} · ${esc(ratioBucket(t.ratio).label)} <span>(${esc(t.ratio)})</span></div>
      </div>
      <button class="btn primary wide" id="next">${i < 2 ? "Next base →" : "See results →"}</button>`
    : `<div class="field"><div class="k">Clan</div>
        <div class="combo"><input id="clan" placeholder="Search clans" autocomplete="off" spellcheck="false"></div></div>
      <div class="field"><div class="k">Type</div><div class="chips c3">${TYPES.map(
        (ty) => `<button class="chip ${draft.type === ty ? "sel" : ""} ${ruledTypes.has(ty) ? "ruled" : ""}" data-type="${ty}">
          <span class="ic">${TYPE_ICONS[ty]}</span>${ty}</button>`
      ).join("")}</div></div>
      <div class="field"><div class="k">Ratio <span class="muted">(atk:def)</span></div><div class="chips c4">${RATIOS.map(
        (r) => `<button class="chip ${draft.ratio === r.label ? "sel" : ""} ${ratioRuled(r) ? "ruled" : ""}" data-ratio="${r.label}">${r.label}</button>`
      ).join("")}</div></div>
      <button class="btn primary wide" id="guess" disabled>Guess ${guesses.length + 1}/${MAX_GUESSES}</button>`;

  render(
    `<h2>Who owns this base?</h2>
    <p class="sub">Base ${i + 1} of 3</p>
    ${steps(results, i)}
    <div class="target"><div class="k">Base</div><div class="v">${esc(t.base)}</div></div>
    <div>${form}</div>
    <div class="board">
      <div class="head"><span>Clan</span><span>Type</span><span>Ratio</span></div>
      ${rows}${empties}
    </div>
    <div class="legend"><span><i style="background:var(--green-d)"></i>Right</span>
      <span><i style="background:var(--yellow-d)"></i>Same class</span>
      <span>↑↓ Real ratio has more / fewer defenders</span></div>`,
    animate
  );

  if (finished) {
    $("#next").addEventListener("click", () => {
      state.showing = i + 1;
      save("bases", state);
      renderBases(true);
    });
    return;
  }

  const clans = Object.keys(classes).sort((a, b) => a.localeCompare(b));
  const guessBtn = $("#guess");
  const sync = () => (guessBtn.disabled = !(draft.clan && draft.type && draft.ratio));
  mountCombo($(".combo"), clans, classes, usedClans, (c) => {
    draft.clan = c;
    sync();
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
    freshRow = true;
    renderBases(false);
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
          <span>${highlight(n, q)}</span><span class="cls">Class ${[...classes[n]].join("/")}</span></li>`
      )
      .join("");
    list.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => choose(matches[+li.dataset.k])));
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

function renderBasesEnd(rounds, classes, state, results, animate) {
  const score = results.filter(Boolean).length;
  const lines = basesLines(rounds, classes, state, results);
  const verdict = ["Ouch.", "Rough.", "Solid.", "Perfect."][score];
  const recap = rounds
    .map(
      (t, i) => `<div><span>${results[i] ? "✅" : "❌"} <b>${esc(t.base)}</b> <span class="muted">·</span> ${esc(t.clan)}</span>
      <span class="muted">${esc(ratioBucket(t.ratio).label)}</span></div>`
    )
    .join("");
  render(resultCard({ label: "Bases", score, max: 3, verdict, grid: lines.join("\n"), recap }), animate);
  bindResult(`Clandle #${num} · Bases ${score}/3\n${lines.join("\n")}\n${SITE}`);
}

// ---------- Vote ----------

let voteCache;

function votePoints(v) {
  const { results, mine } = v;
  if (!mine || !results.total) return 0;
  const pct = (n) => (100 * (n || 0)) / results.total;
  return Math.round((pct(results.best[mine.best]) + pct(results.worst[mine.worst])) / 2);
}

function voteSummary() {
  const saved = load("vote", {});
  return { done: !!saved.voted, line: `Vote ${saved.pts ?? 0} pts` };
}

async function renderVote(animate) {
  if (!voteCache) {
    render(`<p class="sub" style="margin-top:40px">Loading…</p>`, false);
    try {
      voteCache = await (await fetch(`/api/vote?voter=${encodeURIComponent(voterId())}`)).json();
    } catch {
      return render(`<p class="sub" style="margin-top:40px">Couldn't load votes.</p>`, false);
    }
    animate = true;
  }
  if (mode !== "vote") return;

  const { options, results, mine } = voteCache;
  const byName = Object.fromEntries(data.bases.map((b) => [b.base, b]));
  const saved = load("vote", {});
  if (mine) {
    saved.voted = true;
    saved.pts = votePoints(voteCache);
    save("vote", saved);
  }
  const pick = mine || saved;
  const step = mine ? "done" : !pick.best ? "best" : !pick.worst ? "worst" : "confirm";
  const pct = (n) => (results.total ? Math.round((100 * (n || 0)) / results.total) : 0);

  const cards = options
    .map((name, k) => {
      const b = byName[name] || { base: name, clan: "?", type: "?", ratio: "" };
      const role = pick.best === name ? "best" : pick.worst === name ? "worst" : "";
      const icon = role === "best" ? "👑" : role === "worst" ? "💀" : "ABC"[k];
      const disabled = step === "done" || step === "confirm" || (step === "worst" && role === "best");
      const bars =
        step === "done"
          ? `<div class="bars">
              <div class="bar"><div class="b" data-w="${pct(results.best[name])}"></div><span>👑 ${pct(results.best[name])}%</span></div>
              <div class="bar"><div class="w" data-w="${pct(results.worst[name])}"></div><span>💀 ${pct(results.worst[name])}%</span></div>
            </div>`
          : "";
      return `<button class="vote-card ${role}" data-name="${esc(name)}" ${disabled ? "disabled" : ""}>
        <div class="rank">${icon}</div>
        <div class="body">
          <div class="name">${esc(b.base)}</div>
          <div class="meta">${esc(b.clan)} · ${TYPE_ICONS[b.type] || ""} ${esc(b.type)} · ${esc(ratioBucket(b.ratio)?.label ?? "")}</div>
          ${bars}
        </div>
      </button>`;
    })
    .join("");

  const heads = {
    best: ["Which base is best?", "Tap one. Score by matching the crowd."],
    worst: ["Which base is worst?", "Tap one."],
    confirm: ["Lock it in?", "Votes can't be changed."],
  };

  if (step === "done") {
    const pts = saved.pts;
    const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0]?.[0];
    const crowdBest = top(results.best);
    const crowdWorst = top(results.worst);
    const verdict = pts >= 70 ? "In sync with the crowd." : pts >= 40 ? "Mixed opinions." : "Hot take.";
    const grid = `👑${mine.best === crowdBest ? "🟩" : "🟥"} 💀${mine.worst === crowdWorst ? "🟩" : "🟥"}`;
    render(
      `<h2>Today's vote</h2>
      <p class="sub">${results.total} vote${results.total === 1 ? "" : "s"} so far · points = % who agree</p>
      <div class="vote-list done">${cards}</div>
      ${resultCard({
        label: "Vote",
        score: pts,
        max: 0,
        verdict,
        grid,
        extra: `<button class="btn" id="refresh" style="margin-bottom:8px">↻ Refresh results</button>`,
      })}`,
      animate
    );
    requestAnimationFrame(() =>
      requestAnimationFrame(() => $$(".bar > div").forEach((d) => (d.style.width = `${d.dataset.w}%`)))
    );
    bindResult(`Clandle #${num} · Vote ${pts} pts\n${grid}\n${SITE}`);
    $("#refresh").addEventListener("click", () => {
      voteCache = null;
      renderVote(false);
    });
    return;
  }

  render(
    `<h2>${heads[step][0]}</h2>
    <p class="sub">${heads[step][1]}</p>
    ${steps([pick.best ? true : undefined, pick.worst ? true : undefined, undefined], step === "best" ? 0 : step === "worst" ? 1 : 2)}
    <div class="vote-list">${cards}</div>
    ${
      step === "confirm"
        ? `<div style="display:grid;gap:8px;margin-top:16px">
            <button class="btn primary wide" id="submit">Lock in vote</button>
            <button class="btn wide" id="redo">Start over</button></div>`
        : ""
    }`,
    animate
  );

  $$(".vote-card:not(:disabled)").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (step === "best") saved.best = btn.dataset.name;
      else saved.worst = btn.dataset.name;
      save("vote", saved);
      renderVote(true);
    })
  );
  $("#redo")?.addEventListener("click", () => {
    save("vote", {});
    renderVote(true);
  });
  $("#submit")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    const res = await fetch(`/api/vote?voter=${encodeURIComponent(voterId())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ best: saved.best, worst: saved.worst }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      e.target.disabled = false;
      return toast(body.error || "Something went wrong.");
    }
    voteCache = body;
    renderVote(true);
  });
}

const summaries = { members: membersSummary, bases: basesSummary, vote: voteSummary };

// ---------- boot ----------

try {
  data = await (await fetch("/api/data")).json();
  setMode(mode);
} catch {
  render(`<p class="sub" style="margin-top:40px">Couldn't load. Refresh to retry.</p>`, false);
}

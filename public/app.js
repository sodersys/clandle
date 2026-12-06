import {
  todayKey, dayNumber, parseRatio, TYPES,
  membersPuzzle, basesPuzzle,
} from "./shared.js";

const SITE = "clandle.men";
const MAX_GUESSES = 5;
const key = todayKey();
const num = dayNumber(key);
const view = document.getElementById("view");
document.getElementById("day").textContent = `#${num}`;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => n.toLocaleString("en-US");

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
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1600);
}

async function share(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied.");
  } catch {
    prompt("Copy:", text);
  }
}

let data;
let mode = location.hash.slice(1) || "members";

const renderers = { members: renderMembers, bases: renderBases, vote: renderVote };

function setMode(m) {
  if (!renderers[m]) m = "members";
  mode = m;
  history.replaceState(null, "", `#${m}`);
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
  renderers[m]();
}

document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

function pips(results, current) {
  return `<div class="pips">${[0, 1, 2]
    .map((i) => {
      const r = results[i];
      const cls = r === true ? "win" : r === false ? "lose" : i === current ? "now" : "";
      return `<div class="pip ${cls}"></div>`;
    })
    .join("")}</div>`;
}

// ---------- Members ----------

function renderMembers() {
  const rounds = membersPuzzle(data.clans, key);
  if (rounds.length < 3) {
    view.innerHTML = `<p class="center muted">Not enough clan data yet.</p>`;
    return;
  }
  const state = load("members", { picks: [] });
  const results = state.picks.map((p, i) => rounds[i][p].members > rounds[i][1 - p].members);
  const done = state.picks.length >= 3;
  const showing = state.showing ?? Math.min(state.picks.length, 2);

  if (done && state.showing === undefined) return renderMembersEnd(rounds, results);

  const [a, b] = rounds[showing];
  const picked = state.picks[showing];
  const answered = picked !== undefined;
  const card = (c, i) => {
    let cls = "";
    if (answered) cls = c.members > rounds[showing][1 - i].members ? "right" : i === picked ? "wrong" : "";
    return `<button class="card ${cls}" data-i="${i}" ${answered ? "disabled" : ""}>
      <div class="name">${esc(c.name)}</div>
      ${answered ? `<div class="count">${fmt(c.members)}</div><div class="sub">members</div>` : ""}
    </button>`;
  };

  view.innerHTML = `
    <h2>Which clan has more members?</h2>
    ${pips(results, showing)}
    <div class="pair">${card(a, 0)}<div class="vs">VS</div>${card(b, 1)}</div>
    <div class="actions">${answered ? `<button class="primary" id="next">${showing < 2 ? "Next" : "Results"}</button>` : ""}</div>`;

  view.querySelectorAll("button.card").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.picks[showing] = +btn.dataset.i;
      state.showing = showing;
      save("members", state);
      renderMembers();
    })
  );
  view.querySelector("#next")?.addEventListener("click", () => {
    state.showing = showing < 2 ? showing + 1 : undefined;
    save("members", state);
    renderMembers();
  });
}

function renderMembersEnd(rounds, results) {
  const score = results.filter(Boolean).length;
  const grid = results.map((r) => (r ? "🟩" : "🟥")).join("");
  view.innerHTML = `
    <h2>Members</h2>
    ${pips(results, -1)}
    <div class="score">${score}/3</div>
    ${rounds
      .map(
        ([a, b], i) => `<div class="answer">${esc(a.name)} <b>${fmt(a.members)}</b>
          <span class="muted">vs</span> ${esc(b.name)} <b>${fmt(b.members)}</b> ${results[i] ? "✅" : "❌"}</div>`
      )
      .join("")}
    <div class="actions"><button class="primary" id="share">Share</button></div>`;
  view.querySelector("#share").addEventListener("click", () =>
    share(`Clandle #${num} Members ${score}/3\n${grid}\n${SITE}`)
  );
}

// ---------- Bases ----------

function clanClasses() {
  const map = {};
  for (const b of data.bases) (map[b.clan] ??= new Set()).add(b.cls);
  return map;
}

function checkGuess(target, g, classes) {
  const tr = parseRatio(target.ratio);
  const gr = parseRatio(g.ratio);
  return {
    clan: g.clan === target.clan ? "g" : classes[g.clan]?.has(target.cls) ? "y" : "r",
    type: g.type === target.type ? "g" : "r",
    ratio: gr.label === tr.label ? "g" : "r",
    arrow: gr.label === tr.label ? "" : tr.value > gr.value ? "↑" : "↓",
  };
}
const solved = (c) => c.clan === "g" && c.type === "g" && c.ratio === "g";

function renderBases() {
  const rounds = basesPuzzle(data.bases, key);
  const classes = clanClasses();
  const state = load("bases", { guesses: [[], [], []], showing: 0 });
  const roundDone = (i) => {
    const gs = state.guesses[i];
    return gs.length >= MAX_GUESSES || gs.some((g) => solved(checkGuess(rounds[i], g, classes)));
  };
  const roundWon = (i) => state.guesses[i].some((g) => solved(checkGuess(rounds[i], g, classes)));
  const results = [0, 1, 2].map((i) => (roundDone(i) ? roundWon(i) : undefined));

  if (state.showing === 3) return renderBasesEnd(rounds, classes, state, results);

  const i = state.showing;
  const target = rounds[i];
  const guesses = state.guesses[i];
  const done = roundDone(i);
  const clans = [...new Set(data.bases.map((b) => b.clan))].sort((a, b) => a.localeCompare(b));
  const ratios = [...new Map(data.bases.map((b) => parseRatio(b.ratio)).map((r) => [r.label, r])).values()].sort(
    (a, b) => a.value - b.value
  );
  const last = guesses.at(-1);

  const rows = guesses
    .map((g) => {
      const c = checkGuess(target, g, classes);
      return `<tr><td class="${c.clan}">${esc(g.clan)}</td><td class="${c.type}">${esc(g.type)}</td>
        <td class="${c.ratio}">${esc(parseRatio(g.ratio).label)} ${c.arrow}</td></tr>`;
    })
    .join("");

  view.innerHTML = `
    <h2>Who owns this base?</h2>
    ${pips(results, i)}
    <div class="target">${esc(target.base)}</div>
    <p class="center muted">${done ? "" : `Guess ${guesses.length + 1}/${MAX_GUESSES}`}</p>
    ${
      done
        ? `<div class="answer">${esc(target.clan)} · ${esc(target.type)} · ${esc(parseRatio(target.ratio).label)}
           <div class="muted">${esc(target.ratio)}</div></div>
           <div class="actions"><button class="primary" id="next">${i < 2 ? "Next" : "Results"}</button></div>`
        : `<form class="guess">
            <input id="clan" list="clans" placeholder="Clan" autocomplete="off" value="${esc(last?.clan ?? "")}">
            <datalist id="clans">${clans.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
            <div class="row">
              <select id="type">${TYPES.map((t) => `<option ${last?.type === t ? "selected" : ""}>${t}</option>`).join("")}</select>
              <select id="ratio">${ratios
                .map((r) => `<option ${last && parseRatio(last.ratio).label === r.label ? "selected" : ""}>${r.label}</option>`)
                .join("")}</select>
            </div>
            <button class="primary">Guess</button>
          </form>`
    }
    ${
      guesses.length
        ? `<table class="guesses"><tr><th>Clan</th><th>Type</th><th>Ratio (atk:def)</th></tr>${rows}</table>`
        : `<p class="center muted">Yellow clan = same class. Arrows point to the real ratio.</p>`
    }`;

  view.querySelector("form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const clan = clans.find((c) => c.toLowerCase() === view.querySelector("#clan").value.trim().toLowerCase());
    if (!clan) return toast("Unknown clan.");
    state.guesses[i].push({ clan, type: view.querySelector("#type").value, ratio: view.querySelector("#ratio").value });
    save("bases", state);
    renderBases();
  });
  view.querySelector("#next")?.addEventListener("click", () => {
    state.showing = i + 1;
    save("bases", state);
    renderBases();
  });
}

function renderBasesEnd(rounds, classes, state, results) {
  const score = results.filter(Boolean).length;
  const lines = rounds.map((t, i) => {
    const gs = state.guesses[i].map((g) => checkGuess(t, g, classes));
    const emo = gs.map((c) => (solved(c) ? "🟩" : [c.clan, c.type, c.ratio].includes("g") ? "🟨" : "⬛")).join("");
    return `${emo} ${results[i] ? gs.length : "X"}/${MAX_GUESSES}`;
  });
  view.innerHTML = `
    <h2>Bases</h2>
    ${pips(results, -1)}
    <div class="score">${score}/3</div>
    ${rounds
      .map(
        (t, i) => `<div class="answer"><b>${esc(t.base)}</b> · ${esc(t.clan)} · ${esc(t.type)} ·
          ${esc(parseRatio(t.ratio).label)} <div class="muted">${lines[i]}</div></div>`
      )
      .join("")}
    <div class="actions"><button class="primary" id="share">Share</button></div>`;
  view.querySelector("#share").addEventListener("click", () =>
    share(`Clandle #${num} Bases ${score}/3\n${lines.join("\n")}\n${SITE}`)
  );
}

// ---------- Vote ----------

let voteCache;

async function renderVote() {
  if (!voteCache) {
    view.innerHTML = `<p class="center muted">Loading…</p>`;
    try {
      const res = await fetch(`/api/vote?voter=${encodeURIComponent(voterId())}`);
      voteCache = await res.json();
    } catch {
      view.innerHTML = `<p class="center muted">Couldn't load votes.</p>`;
      return;
    }
  }
  if (mode !== "vote") return;
  const { options, results, mine } = voteCache;
  const byName = Object.fromEntries(data.bases.map((b) => [b.base, b]));
  const draft = load("vote", {});

  const pct = (n) => (results.total ? Math.round((100 * n) / results.total) : 0);
  const cards = options
    .map((name) => {
      const b = byName[name] || { base: name, clan: "?", type: "?", ratio: "" };
      const r = parseRatio(b.ratio);
      const best = (mine || draft).best === name;
      const worst = (mine || draft).worst === name;
      return `<div class="vote-card">
        <div class="top">
          <div><div class="name"><b>${esc(b.base)}</b></div>
          <div class="muted">${esc(b.clan)} · ${esc(b.type)} · ${r ? r.label : ""}</div></div>
          <div class="picks">
            <button data-pick="best" data-name="${esc(name)}" class="${best ? "best" : ""}" ${mine ? "disabled" : ""}>Best</button>
            <button data-pick="worst" data-name="${esc(name)}" class="${worst ? "worst" : ""}" ${mine ? "disabled" : ""}>Worst</button>
          </div>
        </div>
        ${
          mine
            ? `<div class="bar-label"><span>Best ${pct(results.best[name] || 0)}%</span><span>Worst ${pct(results.worst[name] || 0)}%</span></div>
               <div class="bar"><div class="b" style="width:${pct(results.best[name] || 0)}%"></div></div>
               <div class="bar"><div class="w" style="width:${pct(results.worst[name] || 0)}%"></div></div>`
            : ""
        }
      </div>`;
    })
    .join("");

  let footer;
  if (mine) {
    const agree = Math.round((pct(results.best[mine.best] || 0) + pct(results.worst[mine.worst] || 0)) / 2);
    footer = `<div class="score">${agree} pts</div>
      <p class="center muted">${results.total} vote${results.total === 1 ? "" : "s"}. Points = % who agree with you.</p>
      <div class="actions"><button id="refresh">Refresh</button><button class="primary" id="share">Share</button></div>`;
  } else {
    footer = `<div class="actions"><button class="primary" id="submit" ${
      draft.best && draft.worst ? "" : "disabled"
    }>Vote</button></div>`;
  }

  view.innerHTML = `<h2>Pick the best and worst base</h2>
    <p class="center muted">Score by matching the crowd.</p>${cards}${footer}`;

  view.querySelectorAll("[data-pick]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const pick = btn.dataset.pick;
      const other = pick === "best" ? "worst" : "best";
      draft[pick] = btn.dataset.name;
      if (draft[other] === draft[pick]) delete draft[other];
      save("vote", draft);
      renderVote();
    })
  );
  view.querySelector("#submit")?.addEventListener("click", async () => {
    const res = await fetch(`/api/vote?voter=${encodeURIComponent(voterId())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    const body = await res.json();
    if (!res.ok) return toast(body.error || "Something went wrong.");
    voteCache = body;
    renderVote();
  });
  view.querySelector("#refresh")?.addEventListener("click", () => {
    voteCache = null;
    renderVote();
  });
  view.querySelector("#share")?.addEventListener("click", () => {
    const agree = view.querySelector(".score").textContent;
    share(`Clandle #${num} Vote: ${agree}\n${SITE}`);
  });
}

// ---------- boot ----------

try {
  const res = await fetch("/api/data");
  data = await res.json();
  setMode(mode);
} catch {
  view.innerHTML = `<p class="center muted">Couldn't load. Refresh to retry.</p>`;
}

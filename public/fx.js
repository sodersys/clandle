// Visual effects: confetti, text decode, count-up, score ring, cursor spotlight.

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const sleep = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));

// ---------- confetti ----------

const COLORS = ["#8b5cf6", "#a78bfa", "#22d3ee", "#22c55e", "#f59e0b", "#f43f5e", "#ffffff"];
let canvas;
let ctx;
let parts = [];
let raf = 0;

function resize() {
  const d = devicePixelRatio || 1;
  canvas.width = innerWidth * d;
  canvas.height = innerHeight * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}

function frame() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life < p.max && p.y < innerHeight + 40);
  for (const p of parts) {
    p.vx *= 0.985;
    p.vy = p.vy * 0.985 + p.g;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    p.life++;
    ctx.save();
    ctx.globalAlpha = Math.min(1, 2 - (2 * p.life) / p.max);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, Math.cos(p.life * p.flip));
    ctx.fillStyle = p.c;
    if (p.round) {
      ctx.beginPath();
      ctx.arc(0, 0, p.s / 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    ctx.restore();
  }
  raf = parts.length ? requestAnimationFrame(frame) : 0;
}

export function confetti(x, y, n = 70, power = 1) {
  if (reduced) return;
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "confetti";
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    resize();
    addEventListener("resize", resize);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (4 + Math.random() * 9) * power;
    parts.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 6 * power,
      g: 0.28,
      s: 6 + Math.random() * 6,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.4,
      flip: 0.05 + Math.random() * 0.15,
      c: COLORS[(Math.random() * COLORS.length) | 0],
      round: Math.random() < 0.3,
      life: 0,
      max: 90 + Math.random() * 60,
    });
  }
  if (!raf) raf = requestAnimationFrame(frame);
}

export function confettiFrom(el, n, power) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top + r.height / 2, n, power);
}

// ---------- text ----------

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&@$";

export function decode(el, ms = 750) {
  const text = el.dataset.decode;
  if (reduced || !text) return;
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / ms);
    const done = Math.floor(p * text.length);
    let s = text.slice(0, done);
    for (let i = done; i < text.length; i++) s += text[i] === " " ? " " : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    el.textContent = s;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function countUp(el, to, ms = 1000, fmt = (n) => n.toLocaleString("en-US")) {
  if (reduced) {
    el.textContent = fmt(to);
    return;
  }
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / ms);
    el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 4))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Score ring: <svg class="ring"> with a .fill circle using pathLength=100.
export function fillRing(el, pct) {
  const fill = el?.querySelector(".fill");
  if (!fill) return;
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.strokeDashoffset = 100 - pct)));
}

// ---------- spotlight ----------

export function spotlight(root) {
  root.addEventListener("pointermove", (e) => {
    const c = e.target.closest?.(".spot");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", `${e.clientX - r.left}px`);
    c.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}

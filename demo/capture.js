// Record live-site footage for the demo with a scripted, visible cursor.
//   node demo/capture.js hero      # Act 3: q0272, the first uncached run on the live site
//   node demo/capture.js dates     # Act 6: as_of / known_at and the timeline
// Frames come from Chrome's screencast at 2x (3840x2160), so the edit can zoom in without blur.
// Writes demo/out/take-<name>.mp4 plus demo/out/take-<name>.json, the time (s) of each beat.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const SITE = process.env.CLEW_SITE || "https://clew-intel.vercel.app";
const API = process.env.CLEW_API || "https://clew-api-15ic.onrender.com";
const OUT = path.join(__dirname, "out");
// The hero take clicks the suggested q0272 question. REHEARSE=1 runs the same moves on an
// already-cached question instead, so the one uncached run of q0272 isn't spent on a dry run.
const PICK = process.env.REHEARSE ? "Silicon Valley prodigy" : "FC Cincinnati's achievement";

// A visible cursor: headless Chromium draws none.
const CURSOR = `
(() => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M3 2 L3 20 L8 15.5 L11.5 23 L14.5 21.7 L11 14.3 L17.5 14.3 Z" fill="#1c1d1f" stroke="#fbf9f4" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: 'fixed', left: '0px', top: '0px', zIndex: 2147483647, pointerEvents: 'none', transform: 'translate(-3px,-2px)' });
    document.documentElement.appendChild(c);
    const ring = document.createElement('div');
    ring.id = '__ring';
    Object.assign(ring.style, { position: 'fixed', width: '36px', height: '36px', marginLeft: '-18px', marginTop: '-18px', borderRadius: '50%', border: '2px solid #8c6a1f', zIndex: 2147483646, pointerEvents: 'none', opacity: '0', transition: 'opacity .5s, transform .5s', transform: 'scale(.4)' });
    document.documentElement.appendChild(ring);
    const pos = JSON.parse(sessionStorage.getItem('__cur') || '[960,540]');
    c.style.left = pos[0] + 'px'; c.style.top = pos[1] + 'px';
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; sessionStorage.setItem('__cur', JSON.stringify([e.clientX, e.clientY])); }, true);
    addEventListener('mousedown', (e) => {
      ring.style.transition = 'none'; ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px'; ring.style.opacity = '1'; ring.style.transform = 'scale(.4)';
      requestAnimationFrame(() => { ring.style.transition = 'opacity .5s, transform .5s'; ring.style.opacity = '0'; ring.style.transform = 'scale(1.3)'; });
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();`;

class Take {
  constructor(name) {
    this.name = name;
    this.dir = path.join(OUT, `frames-${name}`);
    this.frames = [];
    this.beats = {};
    this.mouse = [960, 540];
  }
  async start(page) {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.page = page;
    this.cdp = await page.context().newCDPSession(page);
    this.cdp.on("Page.screencastFrame", async (f) => {
      const file = path.join(this.dir, `${String(this.frames.length).padStart(6, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(f.data, "base64"));
      this.frames.push({ file, ts: f.metadata.timestamp });
      if (this.t0 === undefined) this.t0 = f.metadata.timestamp;
      await this.cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 3840, maxHeight: 2160 });
    this.wall0 = Date.now() / 1000;
  }
  now() { return Date.now() / 1000 - this.wall0; }
  // Beats are stored as epoch seconds, the same clock as the screencast's frame timestamps.
  beat(name) { this.beats[name] = Date.now() / 1000; console.log(`  ${this.now().toFixed(2)}s  ${name}`); }
  async hold(ms) { await this.page.waitForTimeout(ms); }
  // Eased cursor move.
  async moveTo(x, y, ms = 900) {
    const [x0, y0] = this.mouse;
    const n = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      const p = i / n, e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      await this.page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      await this.page.waitForTimeout(16);
    }
    this.mouse = [x, y];
  }
  async moveToEl(loc, ms, dx = 0.5, dy = 0.5) {
    const b = await loc.boundingBox();
    await this.moveTo(b.x + b.width * dx, b.y + b.height * dy, ms);
  }
  async click(loc, ms = 900) {
    await this.moveToEl(loc, ms);
    await this.hold(180);
    await this.page.mouse.down();
    await this.hold(90);
    await this.page.mouse.up();
  }
  async stop() {
    await this.hold(400);
    await this.cdp.send("Page.stopScreencast");
    // Chrome sends no frames while the page is still, so the last frame lasts until stop().
    const end = Date.now() / 1000;
    // Variable-rate screencast frames -> constant 30 fps, timed by their real timestamps.
    const list = this.frames.map((f, i) => `file '${f.file}'\nduration ${((this.frames[i + 1]?.ts ?? end) - f.ts).toFixed(4)}`).join("\n");
    const listFile = path.join(this.dir, "list.txt");
    fs.writeFileSync(listFile, list + `\nfile '${this.frames[this.frames.length - 1].file}'\n`);
    const mp4 = path.join(OUT, `take-${this.name}.mp4`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-vf", "scale=3840:2160:flags=lanczos,fps=30",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", mp4]);
    const beats = Object.fromEntries(Object.entries(this.beats).map(([k, v]) => [k, +(v - this.t0).toFixed(2)]));
    fs.writeFileSync(path.join(OUT, `take-${this.name}.json`), JSON.stringify({ beats, frames: this.frames.length, ...this.meta }, null, 1));
    fs.rmSync(this.dir, { recursive: true, force: true });
    console.log(`take-${this.name}.mp4: ${this.frames.length} frames`);
  }
}

async function newPage(browser, ws = "multihoprag") {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(CURSOR);
  await ctx.addInitScript((w) => localStorage.setItem("clew.ws", w), ws);
  return ctx.newPage();
}

const TAKES = {
  // Act 3. The first run of q0272 on the live site, so the wait and the receipt are real.
  async hero(browser) {
    const health = await (await fetch(`${API}/health`)).json();
    if (!health.ok) throw new Error("API not healthy");
    const page = await newPage(browser);
    await page.goto(`${SITE}/ask`, { waitUntil: "networkidle" });
    await page.getByText(PICK).first().waitFor();
    await page.waitForTimeout(800);
    const take = new Take(process.env.REHEARSE ? "rehearsal" : "hero");
    let answered = null;
    page.on("response", async (r) => { if (new URL(r.url()).pathname === "/ask" && r.request().method() === "POST") answered = await r.json().catch(() => null); });
    await take.start(page);
    await take.hold(1200);
    take.beat("idle");
    await take.click(page.getByText(PICK).first(), 1300);
    take.beat("asked");
    await page.waitForSelector('[aria-label="Answer, claim by claim, with citations"]', { timeout: 180000 });
    take.beat("answered");
    take.meta = { receipt: answered && { status: answered.status, short_answer: answered.short_answer, latency_ms: answered.latency_ms, cost_usd: answered.cost_usd, steps: (answered.planner_steps || []).map((s) => s.label), path: (answered.path || []).length } };
    console.log("  answer:", JSON.stringify(take.meta.receipt));
    await take.moveTo(1000, 700, 1200);
    await take.hold(2500);
    // The planner route, in the right-hand column.
    const planner = page.getByText("Planner", { exact: true });
    await take.moveToEl(planner, 1200, 0.2, 0.5);
    take.beat("planner");
    const steps = page.locator('aside[aria-label="Receipt"] ol li');
    const n = await steps.count();
    for (let i = 0; i < n; i++) { await take.moveToEl(steps.nth(i), 500, 0.06, 0.5); await take.hold(450); }
    take.beat("planner_end");
    await take.hold(800);
    // A claim marker opens its passage.
    const marker = page.locator('[aria-label="Answer, claim by claim, with citations"] button').first();
    await take.click(marker, 1400);
    take.beat("panel");
    await take.hold(3200);
    // Read in context: the original article, scrolled to the cited sentence.
    const ctxLink = page.getByText("Read in context", { exact: false }).first();
    await take.click(ctxLink, 1200);
    take.beat("context_click");
    await page.waitForURL(/\/sources\//);
    await take.hold(4500);
    take.beat("context_held");
    await take.stop();
    await page.context().close();
  },

  // Act 6. No model calls: the date controls and the timeline, on the fictional sample workspace
  // (the MultiHop-RAG timeline has thousands of entities and reads as a grey mass on camera).
  async dates(browser) {
    const page = await newPage(browser, "default");
    await page.goto(`${SITE}/timeline`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    const take = new Take("dates");
    await take.start(page);
    await take.hold(1000);
    take.beat("timeline");
    const known = page.getByRole("radio", { name: "known_at" }).first();
    await take.click(known, 1200);
    take.beat("known_at");
    await take.hold(1500);
    const asof = page.getByRole("radio", { name: "as_of" }).first();
    await take.click(asof, 900);
    take.beat("as_of");
    await take.hold(1200);
    const prev = page.getByRole("button", { name: /Previous/ }).first();
    for (let i = 0; i < 3; i++) { await take.click(prev, i ? 500 : 1100); await take.hold(1300); }
    take.beat("scrubbed");
    await take.hold(1000);
    await take.stop();
    await page.context().close();
  },
};

(async () => {
  const name = process.argv[2];
  if (!TAKES[name]) throw new Error(`unknown take; one of: ${Object.keys(TAKES).join(", ")}`);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try { await TAKES[name](browser); } finally { await browser.close(); }
})();

// Render the demo's motion-graphic scenes to MP4, frame by frame, so every frame is reproducible.
//   node demo/render.js                 # every scene
//   node demo/render.js cold title      # some scenes
//   node demo/render.js --still cold 8  # one PNG at t = 8 s, to check a frame
// Output: demo/out/<scene>.mp4 (1920x1080, 30 fps, H.264). Needs Playwright's Chromium and ffmpeg.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const FPS = 30;
const OUT = path.join(__dirname, "out");
const PAGE = "file://" + path.join(__dirname, "graphics", "scenes.html");
const DURATION = { cold: 20, title: 5, refuse: 15, acc: 6, types: 10, cost: 6, term: 3, end: 5 };

async function open(browser, scene, extra = "") {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(`${PAGE}?scene=${scene}${extra}`);
  await page.evaluate(() => window.ready);
  return page;
}

async function renderScene(browser, scene) {
  const dir = path.join(OUT, "frames", scene);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const page = await open(browser, scene);
  const n = Math.round(DURATION[scene] * FPS);
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(dir, `${String(i).padStart(5, "0")}.png`) });
  }
  await page.close();
  const mp4 = path.join(OUT, `${scene}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "%05d.png"),
    "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", mp4]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${scene}: ${n} frames -> ${path.relative(process.cwd(), mp4)}`);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const browser = await chromium.launch();
  if (args[0] === "--still") {
    const [scene, t] = [args[1], Number(args[2] || 0)];
    const page = await open(browser, scene);
    await page.evaluate((x) => window.render(x), t);
    const file = path.join(OUT, `still-${scene}-${t}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  } else {
    for (const s of args.length ? args : Object.keys(DURATION)) await renderScene(browser, s);
  }
  await browser.close();
})();

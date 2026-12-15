// Assemble the 2:00 main cut from the rendered scenes (render.js) and the live takes (capture.js).
//   node demo/edit.js
// Output: demo/out/clew-demo-2min.mp4 (narration burned in as captions, for review and muted viewing),
//         demo/out/clew-demo-2min-clean.mp4 (no narration captions, for laying your voice-over on),
//         demo/out/clew-demo-2min.srt.
// Crop boxes are in 1920x1080 page coordinates; the takes are 2x, so they're doubled here.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "out");
const SEG = path.join(OUT, "segments");
const CAPS = path.join(OUT, "captions");
const PAGE = "file://" + path.join(__dirname, "graphics", "scenes.html");
const hero = JSON.parse(fs.readFileSync(path.join(OUT, "take-hero.json"))).beats;
const dates = JSON.parse(fs.readFileSync(path.join(OUT, "take-dates.json"))).beats;

// Each segment: source, in/out (s), optional crop (page coords; x/y may be [from, to] to pan),
// speed, freeze (s of held last frame), corner caption (top right), narration lines [start, end, text]
// relative to the segment's own clock.
const WAIT = hero.answered - hero.asked; // the real wait in the hero take
const SEGMENTS = [
  { src: "cold.mp4", vo: [[5.0, 9.6, "A real question from a public benchmark. Vector search fetched twenty passages."], [9.6, 13.2, "All twenty came from the same article."],
    [13.4, 19.2, "So it gave up. The other article was there all along, in a round-up headlined about Chelsea."]] },
  { src: "title.mp4", vo: [[0.8, 4.9, "A clew is a ball of thread. It's how you get out of a labyrinth."]] },
  { src: "take-hero.mp4", in: hero.idle - 1.0, out: hero.asked + 0.25, corner: "live site · <b>no cache</b>", vo: [[0.3, 3.4, "Same question. Same text, same model."]] },
  { src: "take-hero.mp4", in: hero.asked + 0.25, out: hero.answered - 0.1, speed: WAIT / 4.0, corner: `real wait <b>${WAIT.toFixed(1)} s</b> · shown faster`,
    vo: [[0.1, 4.0, "Every article was already in a graph: publisher, date, entities, facts."]] },
  { src: "take-hero.mp4", in: hero.answered - 0.1, out: hero.answered + 5.9,
    vo: [[0.2, 6.0, "Sporting News on 7 October. The Roar on 12 November. So: yes."]] },
  { src: "take-hero.mp4", in: hero.answered + 5.9, out: hero.planner_end + 0.3, crop: { x: 1170, y: [150, 640], w: 740, h: 416 },
    vo: [[0.3, 4.2, "It didn't look for text like the question."], [4.2, 8.6, "It asked for Sporting News on Cincinnati, then The Roar on Villa, bounded by date."], [8.6, 12.0, "Vector search can only ask: what looks similar?"]] },
  { src: "take-hero.mp4", in: hero.planner_end + 0.3, out: hero.context_click, crop: { x: 700, y: 40, w: 1220, h: 686 },
    vo: [[0.6, 7.5, "Every claim opens the passage it rests on…"]] },
  { src: "take-hero.mp4", in: hero.context_click, out: hero.context_held + 0.2, freeze: 1.0, crop: { x: 40, y: 240, w: 1200, h: 675 },
    vo: [[0.4, 5.8, "…and every passage opens the original article, at that exact sentence."]] },
  { src: "refuse.mp4", cut: 13.6, vo: [[0.4, 6.0, "With no answer to find, Clew says so 99% of the time, like RAG."], [6.0, 9.5, "When there is an answer, it gives up half as often."],
    [9.5, 14.8, "It still refuses too much: half its refusals had an answer."]] },
  { src: "acc.mp4", vo: [[0.3, 5.9, "Same text, same model: 75.4% against 68.2%."]] },
  { src: "types.mp4", vo: [[0.3, 4.8, "Simple lookups: a tie. No-answer questions: a tie."], [4.8, 9.9, "The gain is in comparisons and timelines, which is what news questions are."]] },
  { src: "cost.mp4", vo: [[0.2, 5.9, "Four times the cost, six times slower: under half a cent and ten seconds, and you can check it."]] },
  { src: "term.mp4", vo: [[0.2, 2.9, "Every number reruns with one command."]] },
  { src: "take-dates.mp4", in: dates.timeline - 0.5, out: dates.timeline + 9.0, corner: "<b>fictional sample data</b>",
    vo: [[0.2, 4.6, "Clew is for teams paid to be right about who did what, and when."], [4.6, 9.5, "Priced per seat plus ingestion, starting with adverse-media screening for KYC and sanctions…"]] },
  { src: "end.mp4", cut: 3.6, vo: [[0.0, 3.0, "…where a missed link is a fine."]] },
];

// Narration from demo/voice.py, if it has been generated. The picture is fitted to the voice: lines
// keep their natural pace, a segment holds its last frame (or, for the sped-up wait, runs a little
// slower) when its lines need more room, and captions follow the spoken timing.
const VOICE_JSON = path.join(OUT, "voice", "lines.json");
const VOICE = fs.existsSync(VOICE_JSON) ? JSON.parse(fs.readFileSync(VOICE_JSON)).lines : null;
const GAP = 0.15, TAIL = 0.35;
function layout(s) {
  const natural = s.in !== undefined ? (s.out - s.in) / (s.speed || 1) + (s.freeze || 0) : (s.cut ?? dur(path.join(OUT, s.src)));
  if (!VOICE) { s.timed = s.vo.map(([a, b, text]) => [a, b, text, null]); return; }
  let prev = -Infinity;
  s.timed = s.vo.map(([a, , text]) => {
    const v = VOICE[text];
    if (!v) throw new Error(`no voice for: ${text} (rerun demo/voice.py)`);
    const st = Math.max(a, prev + GAP);
    prev = st + v.dur;
    return [st, prev, text, v.file];
  });
  const need = prev + TAIL;
  if (need > natural) {
    if (s.speed) s.speed = (s.out - s.in) / (need - (s.freeze || 0));
    else s.freeze = (s.freeze || 0) + (need - natural);
  }
}

function ff(args) { execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]); }
function dur(file) { return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString()); }

async function renderCaptions() {
  fs.rmSync(CAPS, { recursive: true, force: true });
  fs.mkdirSync(CAPS, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const shot = async (scene, text, file) => {
    await page.goto(`${PAGE}?scene=${scene}&text=${encodeURIComponent(text)}`);
    await page.evaluate(() => window.ready);
    await page.screenshot({ path: file, omitBackground: true });
  };
  let n = 0;
  for (const s of SEGMENTS) {
    s.capFiles = [];
    if (s.corner) await shot("cap", s.corner, (s.cornerFile = path.join(CAPS, `c${n++}.png`)));
    for (const [, , text] of s.vo) { const f = path.join(CAPS, `v${n++}.png`); await shot("lower", text, f); s.capFiles.push(f); }
  }
  await browser.close();
}

function buildSegment(s, i, withVo) {
  const out = path.join(SEG, `${withVo ? "vo" : "clean"}-${String(i).padStart(2, "0")}.mp4`);
  const take = s.src.startsWith("take-");
  const inputs = [];
  if (s.in !== undefined) inputs.push("-ss", s.in.toFixed(3), "-to", s.out.toFixed(3));
  else if (s.cut) inputs.push("-t", String(s.cut)); // a rendered scene, ended early
  inputs.push("-i", path.join(OUT, s.src));
  const chain = [];
  if (s.crop) {
    const k = 2, { w, h } = s.crop;
    const len = (s.out - s.in).toFixed(3);
    const ax = (v) => (Array.isArray(v) ? `${v[0] * k}+(${(v[1] - v[0]) * k})*(1-cos(PI*min(1\\,t/${len})))/2` : `${v * k}`);
    chain.push(`crop=${w * k}:${h * k}:'${ax(s.crop.x)}':'${ax(s.crop.y)}'`);
  }
  if (take || s.crop) chain.push("scale=1920:1080:flags=lanczos");
  if (s.speed) chain.push(`setpts=PTS/${s.speed}`);
  chain.push("fps=30");
  if (s.freeze) chain.push(`tpad=stop_mode=clone:stop_duration=${s.freeze}`);
  let graph = `[0:v]${chain.join(",")}[b0]`;
  let last = "b0", idx = 1;
  const overlays = [];
  if (s.cornerFile) overlays.push([s.cornerFile, 0, 999]);
  if (withVo) s.timed.forEach(([a, b], j) => overlays.push([s.capFiles[j], a, b]));
  for (const [file, a, b] of overlays) {
    inputs.push("-i", file);
    graph += `;[${last}][${idx}:v]overlay=0:0:enable='between(t,${a},${(b - 0.034).toFixed(3)})'[b${idx}]`; // end a frame early: no overlap at handovers
    last = `b${idx}`; idx++;
  }
  ff([...inputs, "-filter_complex", graph, "-map", `[${last}]`, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", "30", out]);
  return out;
}

function srtTime(t) {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}

(async () => {
  // `node demo/edit.js --lines` lists the narration lines for demo/voice.py.
  if (process.argv[2] === "--lines") {
    fs.writeFileSync(path.join(OUT, "lines.json"), JSON.stringify(SEGMENTS.flatMap((s) => s.vo.map((v) => v[2])), null, 1));
    return console.log("->", path.join(OUT, "lines.json"));
  }
  SEGMENTS.forEach(layout);
  await renderCaptions();
  fs.rmSync(SEG, { recursive: true, force: true });
  fs.mkdirSync(SEG, { recursive: true });
  for (const withVo of [true, false]) {
    const files = SEGMENTS.map((s, i) => buildSegment(s, i, withVo));
    const list = path.join(SEG, `${withVo ? "vo" : "clean"}.txt`);
    fs.writeFileSync(list, files.map((f) => `file '${f}'`).join("\n"));
    const out = path.join(OUT, withVo ? "clew-demo-2min.mp4" : "clew-demo-2min-clean.mp4");
    ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", out]);
    if (VOICE) {
      // Place each line at its global time and lay the track under the picture.
      let t = 0;
      const clips = [];
      files.forEach((f, i) => { for (const [a, , , file] of SEGMENTS[i].timed) clips.push([file, t + a]); t += dur(f); });
      const wav = path.join(OUT, "voice.wav");
      const args = [];
      clips.forEach(([file]) => args.push("-i", file));
      const fc = clips.map(([, at], j) => `[${j}:a]adelay=${Math.round(at * 1000)}:all=1[a${j}]`).join(";") +
        `;${clips.map((_, j) => `[a${j}]`).join("")}amix=inputs=${clips.length}:normalize=0,apad=whole_dur=${t.toFixed(3)},atrim=0:${t.toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
      ff([...args, "-filter_complex", fc, "-map", "[out]", "-ar", "48000", wav]);
      const tmp = out.replace(/\.mp4$/, ".tmp.mp4");
      ff(["-i", out, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", tmp]);
      fs.renameSync(tmp, out);
    }
    if (withVo) {
      // Subtitles and a timing sheet from the real segment lengths.
      let t = 0, k = 1;
      const srt = [], sheet = [];
      files.forEach((f, i) => {
        const d = dur(f);
        sheet.push(`${srtTime(t).slice(3, 8)}  ${SEGMENTS[i].src}${SEGMENTS[i].in !== undefined ? ` ${SEGMENTS[i].in.toFixed(1)}–${SEGMENTS[i].out.toFixed(1)} s` : ""}`);
        for (const [a, b, text] of SEGMENTS[i].timed) srt.push(`${k++}\n${srtTime(t + a)} --> ${srtTime(t + Math.min(b, d))}\n${text}\n`);
        t += d;
      });
      fs.writeFileSync(path.join(OUT, "clew-demo-2min.srt"), srt.join("\n"));
      console.log(sheet.join("\n"));
      console.log(`total ${t.toFixed(1)} s`);
    }
    console.log("->", path.relative(process.cwd(), out), dur(out).toFixed(1), "s");
  }
})();

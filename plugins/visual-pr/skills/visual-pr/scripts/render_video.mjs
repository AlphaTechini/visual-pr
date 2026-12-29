#!/usr/bin/env node
// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Render a smooth animated MP4 walkthrough video directly from a built
 * `index.html?video=1` + `audio/manifest.json` site directory using headless
 * Chromium/Chrome/Edge and ffmpeg.
 *
 * Usage:
 *   node skills/repo-walkthrough/scripts/render_video.mjs --dir <site-dir> [--out <out.mp4>] [--fps 12] [--speed 1.0]
 *
 * Unlike static slide concatenation, this renders every frame in full-width video mode (`?video=1`):
 *   - Hides the right-hand code inspector sidebar so the layered graph fills 1440x900
 *   - Shows the full layered overview with all left section headers on Step 1
 *   - Smooth cubic ease-in-out camera pan & zoom transitions on Steps 2..N
 *   - Continuously moving bottom timeline status bar from Step 1 -> Step N
 *   - Single light-blue (#8AB4F8) node spotlighting (`cues`) synced to spoken narration
 *   - Flowing dashed SVG arrow connectors
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";

import { alignStepCues, safeExecOptions } from "./generate_live_audio.mjs";

const require = createRequire(import.meta.url);

const USAGE_TEXT = `Usage:
  node skills/repo-walkthrough/scripts/render_video.mjs --dir <site-dir> [options]

Options:
  --dir <dir>              Built website directory containing index.html and data.js
  --out <file.mp4>         Output MP4 file path (defaults to <site-dir>/walkthrough.mp4)
  --manifest <file.json>   Provider-independent audio & timing manifest JSON (defaults to <site-dir>/audio/manifest.json)
  --silent                 Render an explicitly requested silent MP4 walkthrough (no TTS audio required)
  --step-duration <sec>    Default per-step duration in seconds when --silent is used (default: estimated or 5.0)
  --fps <number>           Frames per second between 1 and 60 (default: 12, or VIDEO_FPS)
  --speed <number>         Playback speed multiplier between 0.5 and 2.0 (default: 1.0, or VIDEO_SPEED)
  -h, --help               Show this help message and exit
`;

function isPluginOrRepoRoot(dir) {
  return (
    fs.existsSync(path.join(dir, "plugin.json")) ||
    fs.existsSync(path.join(dir, "web", "index.html")) ||
    fs.existsSync(path.join(dir, "web", "index.tmpl")) ||
    fs.existsSync(path.join(dir, "web", "data-adk.js"))
  );
}

function resolveRepoRoot(scriptDir = import.meta.dirname) {
  const pluginCandidate = path.resolve(scriptDir, "../../..");
  const directCandidate = path.resolve(scriptDir, "..");
  if (isPluginOrRepoRoot(pluginCandidate)) {
    return pluginCandidate;
  }
  if (isPluginOrRepoRoot(directCandidate)) {
    return directCandidate;
  }
  return directCandidate;
}

function requirePathValue(argv, index, flag) {
  const val = argv[index + 1];
  if (val === undefined || val === "" || val.startsWith("-")) {
    throw new Error(`Option ${flag} requires a value. Pass --help for usage.`);
  }
  return val;
}

function requireNumericValue(argv, index, flag) {
  const val = argv[index + 1];
  if (val === undefined || val === "") {
    throw new Error(`Option ${flag} requires a numeric value. Pass --help for usage.`);
  }
  return Number(val);
}

function parseArgs(argv) {
  const opts = {
    dir: null,
    out: null,
    manifest: null,
    silent: false,
    stepDuration: null,
    fps: Number(process.env.VIDEO_FPS || 12),
    speed: Number(process.env.VIDEO_SPEED || 1.0),
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "--dir") {
      opts.dir = path.resolve(requirePathValue(argv, i++, "--dir"));
    } else if (a === "--out") {
      opts.out = path.resolve(requirePathValue(argv, i++, "--out"));
    } else if (a === "--manifest") {
      opts.manifest = path.resolve(requirePathValue(argv, i++, "--manifest"));
    } else if (a === "--silent") {
      opts.silent = true;
    } else if (a === "--step-duration") {
      opts.stepDuration = requireNumericValue(argv, i++, "--step-duration");
    } else if (a === "--fps") {
      opts.fps = requireNumericValue(argv, i++, "--fps");
    } else if (a === "--speed") {
      opts.speed = requireNumericValue(argv, i++, "--speed");
    } else {
      throw new Error(`Unknown option: ${a}. Pass --help for usage.`);
    }
  }
  if (opts.help) {
    return opts;
  }
  if (!Number.isFinite(opts.fps) || opts.fps < 1 || opts.fps > 60) {
    throw new Error("--fps must be between 1 and 60");
  }
  if (!Number.isFinite(opts.speed) || !(opts.speed >= 0.5 && opts.speed <= 2.0)) {
    throw new Error("--speed must be between 0.5 and 2.0");
  }
  if (opts.stepDuration !== null && (!Number.isFinite(opts.stepDuration) || opts.stepDuration < 0.5 || opts.stepDuration > 120)) {
    throw new Error("--step-duration must be between 0.5 and 120 seconds");
  }
  return opts;
}

function checkFfmpeg(runner = execFileSync, platform = process.platform) {
  try {
    runner("ffmpeg", ["-version"], safeExecOptions({ stdio: "ignore" }, platform));
  } catch {
    throw new Error(
      "ffmpeg is required for video rendering but was not found on PATH. Install it via 'brew install ffmpeg' (macOS), 'apt install ffmpeg' (Linux), or 'winget install Gyan.FFmpeg' (Windows)."
    );
  }
}

function getPlaywrightSearchRoots({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const joinPath = platform === "win32" ? path.win32.join : path.join;
  const npmCmd = platform === "win32" ? "npm.cmd" : "npm";
  const npxBases = [joinPath(homedir, ".npm", "_npx")];
  if (env.LOCALAPPDATA) {
    npxBases.push(joinPath(env.LOCALAPPDATA, "npm-cache", "_npx"));
  }
  if (env.APPDATA) {
    npxBases.push(joinPath(env.APPDATA, "npm-cache", "_npx"));
  }
  return { npmCmd, npxBases };
}

function queryGlobalNpmRoot(platform = process.platform, npmCmd = "npm", runner = execFileSync) {
  const opts = safeExecOptions({ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }, platform);
  try {
    if (platform === "win32") {
      return String(runner("cmd.exe", ["/d", "/s", "/c", `${npmCmd} root -g`], opts)).trim();
    }
    return String(runner(npmCmd, ["root", "-g"], opts)).trim();
  } catch {
    return "";
  }
}

function loadPlaywright({ runner = execFileSync, requireFn = require } = {}) {
  // Never resolve from process.cwd(): the cwd may be an untrusted clone with committed
  // node_modules. Bare names resolve relative to this script (plugin or skill install) only.
  const candidates = [];
  if (process.env.PLAYWRIGHT_MODULE_PATH && process.env.PLAYWRIGHT_MODULE_PATH.trim()) {
    candidates.push(path.resolve(process.env.PLAYWRIGHT_MODULE_PATH.trim()));
  }
  candidates.push("playwright-core", "playwright");
  const tryLoad = (list) => {
    for (const c of list) {
      try {
        return requireFn(c);
      } catch {}
    }
    return null;
  };
  const direct = tryLoad(candidates);
  if (direct) return direct;

  // Only spawn npm once the module candidates above have failed
  const { npmCmd, npxBases } = getPlaywrightSearchRoots();
  candidates.length = 0;
  const globalRoot = queryGlobalNpmRoot(process.platform, npmCmd, runner);
  if (globalRoot) {
    candidates.push(
      path.join(globalRoot, "playwright-core"),
      path.join(globalRoot, "playwright")
    );
  }

  for (const npxBase of npxBases) {
    if (fs.existsSync(npxBase)) {
      for (const entry of fs.readdirSync(npxBase)) {
        const pCore = path.join(npxBase, entry, "node_modules", "playwright-core");
        const pFull = path.join(npxBase, entry, "node_modules", "playwright");
        if (fs.existsSync(pCore)) candidates.push(pCore);
        if (fs.existsSync(pFull)) candidates.push(pFull);
      }
    }
  }

  const fallback = tryLoad(candidates);
  if (fallback) return fallback;
  throw new Error(
    "Could not load 'playwright-core' or 'playwright'. Install it with 'npm install -g playwright-core' or 'npx playwright-core --version'."
  );
}

function formatFfmpegConcatEntry(filePath) {
  const normalized = String(filePath).replace(/\\/g, "/").replace(/'/g, "'\\''");
  return `file '${normalized}'`;
}

async function launchChromium(chromium, platform = process.platform) {
  const attempts = [{ headless: true, channel: "chrome" }, { headless: true }];
  if (platform === "win32") {
    attempts.push({ headless: true, channel: "msedge" });
  }
  let lastErr = null;
  for (const launchOpts of attempts) {
    try {
      return await chromium.launch(launchOpts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Could not launch Chromium, Chrome, or Edge");
}

function resolveContainedAudioPath(webDir, relFile) {
  const cleanRel = String(relFile || "").trim();
  if (!cleanRel) {
    throw new Error("Audio manifest entry is missing 'file'.");
  }
  const resolvedWeb = path.resolve(webDir);
  const resolvedWav = path.resolve(resolvedWeb, cleanRel);
  const relFromWeb = path.relative(resolvedWeb, resolvedWav);
  if (relFromWeb.startsWith("..") || path.isAbsolute(relFromWeb)) {
    throw new Error(`Audio manifest entry '${cleanRel}' resolves outside site directory.`);
  }
  return resolvedWav;
}

function loadWalkthroughDataFromDir(webDir) {
  const dataPath = path.join(webDir, "data.js");
  if (!fs.existsSync(dataPath)) return null;
  const windowObj = Object.create(null);
  const sandbox = Object.assign(Object.create(null), { window: windowObj });
  vm.runInNewContext(fs.readFileSync(dataPath, "utf8"), sandbox, { timeout: 2000 });
  return windowObj.WALKTHROUGH_DATA || windowObj.ADK_DATA || null;
}

function estimateStepDurationSec(narration = "", defaultSec = 5.0) {
  const words = String(narration || "").trim().split(/\s+/).filter(Boolean).length;
  if (!words) return defaultSec;
  // ~135 wpm deliberate conversational delivery, clamped to 3.5..18s for silent stepping
  return Number(Math.max(3.5, Math.min(18, words / 2.25)).toFixed(2));
}

function normalizeAudioManifest(rawManifest) {
  const isObj = rawManifest && typeof rawManifest === "object" && !Array.isArray(rawManifest);
  const steps = Array.isArray(rawManifest)
    ? rawManifest
    : isObj && Array.isArray(rawManifest.steps)
      ? rawManifest.steps
      : null;
  if (!steps || steps.length === 0) {
    throw new Error("Audio manifest is empty or missing a 'steps' array.");
  }
  const silent = Boolean(isObj && rawManifest.silent);
  const provider = isObj && rawManifest.provider ? String(rawManifest.provider) : "external";
  const normalizedSteps = steps.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Audio manifest step at index ${idx} must be an object.`);
    }
    const stepNum = item.step ?? idx + 1;
    if (!Number.isInteger(stepNum) || stepNum < 1) {
      throw new Error(`Invalid manifest step number '${stepNum}': expected integer >= 1.`);
    }
    const rawSegments = Array.isArray(item.segments)
      ? item.segments
      : Array.isArray(item.wordTimestamps)
        ? item.wordTimestamps.map((w, wIdx) => ({
            seg: wIdx,
            startSec: Number(w.startSec ?? w.start ?? 0),
            endSec: Number(w.endSec ?? w.end ?? w.startSec ?? w.start ?? 0),
            text: String(w.word ?? w.text ?? ""),
          }))
        : null;
    return {
      step: stepNum,
      title: String(item.title || `Step ${stepNum}`),
      file: item.file ? String(item.file) : null,
      durationSec: item.durationSec !== undefined && item.durationSec !== null ? Number(item.durationSec) : null,
      alignedCues: Array.isArray(item.alignedCues)
        ? item.alignedCues
        : Array.isArray(item.cues)
          ? item.cues
          : null,
      segments: rawSegments,
      narration: item.narration ? String(item.narration) : "",
    };
  });
  return { silent, provider, steps: normalizedSteps };
}

function buildSilentManifest(data, stepDurationOverride = null) {
  if (!data || !Array.isArray(data.walkthrough) || data.walkthrough.length === 0) {
    throw new Error("Cannot build silent video manifest: walkthrough steps missing in data.js.");
  }
  return {
    schemaVersion: "visual-pr.audio-manifest.v1",
    provider: "silent",
    silent: true,
    steps: data.walkthrough.map((st, idx) => ({
      step: st.step ?? idx + 1,
      title: String(st.title || `Step ${idx + 1}`),
      file: null,
      durationSec: stepDurationOverride ?? estimateStepDurationSec(st.narration || st.summary),
      alignedCues: null,
      segments: null,
      narration: String(st.narration || ""),
    })),
  };
}

function alignManifestStepsWithData(manifestSteps, walkthroughSteps = []) {
  return manifestSteps.map((item, idx) => {
    const wt = walkthroughSteps[idx];
    if (Array.isArray(item.alignedCues)) return item;
    if (Array.isArray(item.segments) && item.segments.length && wt && Array.isArray(wt.cues) && item.durationSec > 0) {
      return {
        ...item,
        alignedCues: alignStepCues(wt.cues, item.segments, item.durationSec),
      };
    }
    return item;
  });
}

function probeAudioDurationSec(audioPath, runner = execFileSync, platform = process.platform) {
  try {
    const out = String(
      runner(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath],
        safeExecOptions({ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }, platform)
      )
    ).trim();
    const val = Number(out);
    if (Number.isFinite(val) && val > 0) return Number(val.toFixed(2));
  } catch {}
  return null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE_TEXT);
    return;
  }

  const FPS = opts.fps;
  const SPEED = opts.speed;
  const TRANSITION_SEC = 0.75 / SPEED;
  const GAP_SEC = 0.45;

  const repoRoot = resolveRepoRoot(import.meta.dirname);
  const webDir = path.resolve(opts.dir || path.join(repoRoot, "web"));
  const htmlPath = path.join(webDir, "index.html");
  if (!fs.existsSync(htmlPath)) {
    throw new Error(
      `Missing built website ${htmlPath}. Build the end-product website first with 'node skills/repo-walkthrough/scripts/build_walkthrough.mjs --data <path/to/data.js> --out-dir <dir>' (never open raw .tmpl files directly).`
    );
  }

  const walkthroughData = loadWalkthroughDataFromDir(webDir);
  let normalized = null;
  if (opts.silent) {
    normalized = buildSilentManifest(walkthroughData, opts.stepDuration);
  } else {
    const manifestPath = opts.manifest || path.join(webDir, "audio", "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      throw new Error(
        `Missing audio timing manifest ${manifestPath}. Supply an external provider-independent manifest via '--manifest <file.json>', pass '--silent' for a silent walkthrough video, or generate step audio with your chosen TTS provider first.`
      );
    }
    normalized = normalizeAudioManifest(JSON.parse(fs.readFileSync(manifestPath, "utf8")));
  }

  checkFfmpeg();

  const isSilent = normalized.silent || normalized.steps.every((s) => !s.file);
  const manifest = alignManifestStepsWithData(
    normalized.steps,
    walkthroughData?.walkthrough || []
  );
  const totalSteps = manifest.length;
  const outMp4 = opts.out || path.join(webDir, "walkthrough.mp4");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repo-walkthrough-video-"));
  let browser = null;
  let ff = null;

  try {
    const stepTimings = [];
    let cursorSec = 0;
    let fullAudioWav = null;

    if (!isSilent) {
      // 1. Normalize any external audio format (.wav/.mp3/.m4a/.ogg/.flac) to 24kHz mono PCM WAV and concatenate with gaps
      fullAudioWav = path.join(tmpDir, "full-audio.wav");
      const silenceWav = path.join(tmpDir, "silence.wav");
      const concatListTxt = path.join(tmpDir, "audio-concat.txt");

      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "anullsrc=r=24000:cl=mono",
          "-t",
          String(GAP_SEC),
          "-c:a",
          "pcm_s16le",
          silenceWav,
        ],
        safeExecOptions({ stdio: "ignore" })
      );

      const concatLines = [];
      for (let i = 0; i < totalSteps; i++) {
        const item = manifest[i];
        const rawAudioPath = resolveContainedAudioPath(webDir, item.file);
        if (!fs.existsSync(rawAudioPath)) {
          throw new Error(`Missing step audio file: ${rawAudioPath}`);
        }
        const normWavPath = path.join(tmpDir, `norm-step-${i}.wav`);
        execFileSync(
          "ffmpeg",
          ["-y", "-i", rawAudioPath, "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", normWavPath],
          safeExecOptions({ stdio: "ignore" })
        );
        const rawDur =
          Number.isFinite(item.durationSec) && item.durationSec > 0
            ? item.durationSec
            : probeAudioDurationSec(normWavPath) || 5.0;
        item.durationSec = rawDur;
        const dur = rawDur / SPEED;
        const segDur = dur + (i < totalSteps - 1 ? GAP_SEC / SPEED : 0.25 / SPEED);

        stepTimings.push({
          stepIndex: i,
          prevStepIndex: Math.max(0, i - 1),
          startSec: cursorSec,
          audioDurSec: dur,
          endSec: cursorSec + segDur,
        });
        cursorSec += segDur;

        concatLines.push(formatFfmpegConcatEntry(normWavPath));
        if (i < totalSteps - 1) {
          concatLines.push(formatFfmpegConcatEntry(silenceWav));
        }
      }

      fs.writeFileSync(concatListTxt, concatLines.join("\n") + "\n");
      const concatFfmpegArgs = ["-y", "-f", "concat", "-safe", "0", "-i", concatListTxt];
      if (SPEED !== 1) {
        concatFfmpegArgs.push("-filter:a", `atempo=${SPEED}`);
      }
      concatFfmpegArgs.push("-c:a", "pcm_s16le", fullAudioWav);
      execFileSync("ffmpeg", concatFfmpegArgs, safeExecOptions({ stdio: "ignore" }));
    } else {
      for (let i = 0; i < totalSteps; i++) {
        const item = manifest[i];
        const rawDur =
          Number.isFinite(item.durationSec) && item.durationSec > 0
            ? item.durationSec
            : opts.stepDuration || 5.0;
        const dur = rawDur / SPEED;
        const segDur = dur + (i < totalSteps - 1 ? GAP_SEC / SPEED : 0.25 / SPEED);
        stepTimings.push({
          stepIndex: i,
          prevStepIndex: Math.max(0, i - 1),
          startSec: cursorSec,
          audioDurSec: dur,
          endSec: cursorSec + segDur,
        });
        cursorSec += segDur;
      }
    }

    const totalDurationSec = cursorSec;
    const totalFrames = Math.ceil(totalDurationSec * FPS);

    console.log(
      `🎬 Rendering ${totalFrames} animated frames (${totalDurationSec.toFixed(1)}s @ ${FPS}fps, speed ${SPEED}x${isSilent ? ", silent" : ""}) -> ${outMp4}...`
    );

    // 2. Launch headless Chrome (or Edge on Windows) and open built index.html?video=1
    const { chromium } = loadPlaywright();
    browser = await launchChromium(chromium);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const pageUrl = `${pathToFileURL(htmlPath).href}?video=1`;
    await page.goto(pageUrl, {
      waitUntil: "networkidle",
    });
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    });

    // Apply provider-independent aligned cue timestamps from manifest if available
    await page.evaluate((manifestItems) => {
      const d = window.WALKTHROUGH_DATA || window.ADK_DATA;
      if (!d || !Array.isArray(d.walkthrough)) return;
      for (let i = 0; i < manifestItems.length; i++) {
        if (Array.isArray(manifestItems[i]?.alignedCues) && d.walkthrough[i]) {
          d.walkthrough[i].cues = manifestItems[i].alignedCues;
        }
      }
    }, manifest);

    // Disable CSS transitions during deterministic frame stepping so every frame is exact
    await page.addStyleTag({
      content: `
        .node-group, .node-rect, .edge-group, .edge-path, .tl-mark {
          transition: none !important;
        }
      `,
    });

    const cdp = await context.newCDPSession(page);

    // 3. Spawn ffmpeg reading JPEG frames from stdin (muxing with fullAudioWav unless silent)
    fs.mkdirSync(path.dirname(outMp4), { recursive: true });
    const ffArgs = [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-vcodec",
      "mjpeg",
      "-framerate",
      String(FPS),
      "-i",
      "-",
    ];
    if (fullAudioWav) {
      ffArgs.push("-i", fullAudioWav);
    }
    ffArgs.push(
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "fast",
      "-crf",
      "20",
      "-r",
      "30"
    );
    if (fullAudioWav) {
      ffArgs.push("-c:a", "aac", "-b:a", "192k", "-shortest");
    }
    ffArgs.push("-movflags", "+faststart", outMp4);

    ff = spawn("ffmpeg", ffArgs, safeExecOptions({ stdio: ["pipe", "ignore", "inherit"] }));
    // Watch ffmpeg from the moment it spawns so a mid-stream exit can never strand the frame loop
    let ffExitInfo = null;
    const ffExited = new Promise((resolve) => {
      ff.once("error", (err) => {
        ffExitInfo ??= { error: err };
        resolve(ffExitInfo);
      });
      ff.once("close", (code, signal) => {
        ffExitInfo ??= { code, signal };
        resolve(ffExitInfo);
      });
    });
    const ffFailure = () => {
      const info = ffExitInfo || {};
      if (info.error) return new Error(`Failed to start ffmpeg: ${info.error.message}`);
      return new Error(`ffmpeg exited with ${info.signal ? `signal ${info.signal}` : `code ${info.code}`}`);
    };
    ff.stdin.on("error", (err) => {
      if (err.code !== "EPIPE") {
        console.error("ffmpeg stdin error:", err);
      }
    });

    for (let frame = 0; frame < totalFrames; frame++) {
      if (ffExitInfo) {
        throw ffFailure();
      }
      const t = frame / FPS;
      let activeSeg = stepTimings[stepTimings.length - 1];
      for (const seg of stepTimings) {
        if (t >= seg.startSec && t < seg.endSec) {
          activeSeg = seg;
          break;
        }
      }

      const localT = Math.max(0, t - activeSeg.startSec);
      const camTransition =
        activeSeg.stepIndex === 0 ? 1 : Math.min(1, localT / TRANSITION_SEC);
      const stepProgress = Math.min(1, localT / Math.max(0.1, activeSeg.audioDurSec));

      const startAnchor =
        totalSteps > 1 ? (100 * activeSeg.stepIndex) / (totalSteps - 1) : 0;
      const endAnchor =
        activeSeg.stepIndex < totalSteps - 1
          ? (100 * (activeSeg.stepIndex + 1)) / (totalSteps - 1)
          : 100;
      const segProgress = Math.min(
        1,
        localT / Math.max(0.1, activeSeg.endSec - activeSeg.startSec)
      );
      const timelinePct = startAnchor + (endAnchor - startAnchor) * segProgress;
      const dashOffset = -((t * 22) % 12).toFixed(2);

      await page.evaluate(
        (state) => {
          window.renderWalkthroughFrame(state);
        },
        {
          stepIndex: activeSeg.stepIndex,
          prevStepIndex: activeSeg.prevStepIndex,
          camTransition,
          stepProgress,
          timelinePct,
          dashOffset,
        }
      );

      const { data } = await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 90,
      });
      const buf = Buffer.from(data, "base64");
      const canWrite = ff.stdin.write(buf);
      if (!canWrite) {
        let onDrain = null;
        const drained = new Promise((resolve) => {
          onDrain = resolve;
          ff.stdin.once("drain", onDrain);
        });
        await Promise.race([drained, ffExited]);
        ff.stdin.off("drain", onDrain);
        if (ffExitInfo) {
          throw ffFailure();
        }
      }

      if (frame % (FPS * 10) === 0 || frame === totalFrames - 1) {
        process.stdout.write(
          `  • Frame ${frame + 1}/${totalFrames} (${((100 * (frame + 1)) / totalFrames).toFixed(0)}%)\n`
        );
      }
    }

    ff.stdin.end();
    const exitInfo = await ffExited;
    if (exitInfo.error || exitInfo.code !== 0) {
      throw ffFailure();
    }

    console.log(`✅ Rendered smooth animated walkthrough video to: ${outMp4}`);
  } finally {
    if (ff && ff.exitCode === null && ff.signalCode === null) {
      ff.stdin.destroy();
      ff.kill();
    }
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export {
  alignManifestStepsWithData,
  buildSilentManifest,
  checkFfmpeg,
  estimateStepDurationSec,
  formatFfmpegConcatEntry,
  getPlaywrightSearchRoots,
  launchChromium,
  loadPlaywright,
  normalizeAudioManifest,
  parseArgs,
  probeAudioDurationSec,
  queryGlobalNpmRoot,
  resolveContainedAudioPath,
  resolveRepoRoot,
};

function isExecutedDirectly(argv1 = process.argv[1], metaFilename = import.meta.filename) {
  if (!argv1) return false;
  try {
    return fs.realpathSync(argv1) === fs.realpathSync(metaFilename);
  } catch {
    return path.resolve(argv1) === path.resolve(metaFilename);
  }
}

if (isExecutedDirectly()) {
  main().catch((err) => {
    console.error("❌ Video render failed:", err.message || err);
    process.exit(1);
  });
}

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
 * Validate a `data.js` walkthrough file and build either:
 *   1. Website only (`--mode website`)
 *   2. Website + full-width animated MP4 video (`--mode video`)
 *
 * Usage:
 *   node skills/repo-walkthrough/scripts/build_walkthrough.mjs --check-prereqs
 *   node skills/repo-walkthrough/scripts/build_walkthrough.mjs --data <path/to/data.js> [--out-dir <dir>] [--mode website|video] [--no-tts] [--open]
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { resolveGeminiApiKey, safeExecOptions } from "./generate_live_audio.mjs";
import { checkFfmpeg, launchChromium, loadPlaywright } from "./render_video.mjs";

const USAGE_TEXT = `Usage:
  node skills/repo-walkthrough/scripts/build_walkthrough.mjs --check-prereqs
  node skills/repo-walkthrough/scripts/build_walkthrough.mjs --discover-media
  node skills/repo-walkthrough/scripts/build_walkthrough.mjs --data <path/to/data.js> [options]

Options:
  --data <file>               Path to data.js containing window.WALKTHROUGH_DATA
  --analysis <file.json>      Optional fetch_repo.py analysis JSON to attach full diffs, coverage, and validate edges
  --prune-unsupported-edges   With --analysis, remove edges lacking repository evidence
  --large-diff-bytes <bytes>  Externalize per-file full diffs above this byte size into diffs/*.json (default: 120000)
  --scope-request <file.json> Build a scoped walkthrough strictly matching a visual-pr.media-request.v1 JSON
  --out-dir <dir>             Target website output directory (defaults to dirname of --data)
  --out-video <file>          Output MP4 file path when --mode video is used
  --mode <mode>               Output mode: 'website' (default, zero keys required) or 'video'
  --website                   Shorthand for --mode website
  --video                     Shorthand for --mode video
  --audio-manifest <file>     Provider-independent audio & timing manifest JSON for website/video playback
  --silent                    Explicitly render silent MP4 video in --mode video without TTS audio
  --tts-provider <name>       Optional TTS adapter: 'none' (default), 'external', or 'gemini' (explicit opt-in)
  --speed <number>            Video playback speed between 0.5 and 2.0 (default: 1.0)
  --no-tts                    Skip TTS synthesis (default behavior in V1 website mode)
  --open                      Open the built index.html (and MP4 in video mode) in the default viewer
  --check-prereqs             Check Python 3, Node.js >= 20.11, Git, gh, FFmpeg, Playwright, and local media tools
  --discover-media            Print machine-readable JSON of local media/TTS tools (never reads or displays secrets)
  -h, --help                  Show this help message and exit
`;

function isPluginOrRepoRoot(dir) {
  return (
    fs.existsSync(path.join(dir, "plugin.json")) ||
    fs.existsSync(path.join(dir, ".claude-plugin", "plugin.json")) ||
    fs.existsSync(path.join(dir, ".codex-plugin", "plugin.json")) ||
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

function resolveTemplatePath(repoRoot, scriptDir = import.meta.dirname) {
  const candidates = [
    path.join(repoRoot, "skills", "visual-pr", "assets", "index.tmpl"),
    path.join(repoRoot, "skills", "repo-walkthrough", "assets", "index.tmpl"),
    path.join(repoRoot, "assets", "index.tmpl"),
    path.join(repoRoot, "web", "index.html"),
    path.join(repoRoot, "web", "index.tmpl"),
    path.join(path.resolve(scriptDir, ".."), "assets", "index.tmpl"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function resolveDataFile(opts, _repoRoot, _cwd = process.cwd()) {
  if (opts.dataFile) return opts.dataFile;
  if (opts.outDir) {
    const outDataCandidate = path.join(opts.outDir, "data.js");
    if (fs.existsSync(outDataCandidate)) {
      return outDataCandidate;
    }
  }
  return null;
}

function resolveSiblingScript(repoRoot, scriptName, scriptDir = import.meta.dirname) {
  const localCandidate = path.join(scriptDir, scriptName);
  if (fs.existsSync(localCandidate)) return localCandidate;
  const visualPrCandidate = path.join(repoRoot, "skills", "visual-pr", "scripts", scriptName);
  if (fs.existsSync(visualPrCandidate)) return visualPrCandidate;
  const skillCandidate = path.join(
    repoRoot,
    "skills",
    "repo-walkthrough",
    "scripts",
    scriptName
  );
  if (fs.existsSync(skillCandidate)) return skillCandidate;
  return path.join(repoRoot, "scripts", scriptName);
}

function requireOptionValue(argv, index, flag, allowLeadingDash = false) {
  const val = argv[index + 1];
  if (val === undefined || val === "" || (!allowLeadingDash && val.startsWith("-"))) {
    throw new Error(`Option ${flag} requires a value. Pass --help for usage.`);
  }
  return val;
}

function parseArgs(argv) {
  const opts = {
    dataFile: null,
    analysisFile: null,
    pruneUnsupportedEdges: false,
    largeDiffBytes: 120000,
    scopeRequestFile: null,
    outDir: null,
    outVideo: null,
    mode: "website",
    audioManifest: null,
    silent: false,
    ttsProvider: "none",
    speed: null,
    noTts: false,
    open: false,
    checkPrereqs: false,
    discoverMedia: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "--data") {
      opts.dataFile = path.resolve(requireOptionValue(argv, i++, "--data"));
    } else if (a === "--analysis") {
      opts.analysisFile = path.resolve(requireOptionValue(argv, i++, "--analysis"));
    } else if (a === "--prune-unsupported-edges") {
      opts.pruneUnsupportedEdges = true;
    } else if (a === "--large-diff-bytes") {
      const n = Number(requireOptionValue(argv, i++, "--large-diff-bytes"));
      if (!Number.isFinite(n) || n < 1024) {
        throw new Error("--large-diff-bytes must be a number >= 1024");
      }
      opts.largeDiffBytes = n;
    } else if (a === "--scope-request") {
      opts.scopeRequestFile = path.resolve(requireOptionValue(argv, i++, "--scope-request"));
    } else if (a === "--out-dir") {
      opts.outDir = path.resolve(requireOptionValue(argv, i++, "--out-dir"));
    } else if (a === "--out-video") {
      opts.outVideo = path.resolve(requireOptionValue(argv, i++, "--out-video"));
    } else if (a === "--mode") {
      opts.mode = requireOptionValue(argv, i++, "--mode").toLowerCase();
    } else if (a === "--audio-manifest") {
      opts.audioManifest = path.resolve(requireOptionValue(argv, i++, "--audio-manifest"));
    } else if (a === "--silent") {
      opts.silent = true;
    } else if (a === "--tts-provider") {
      opts.ttsProvider = requireOptionValue(argv, i++, "--tts-provider").toLowerCase();
    } else if (a === "--speed") {
      opts.speed = requireOptionValue(argv, i++, "--speed", true);
    } else if (a === "--video") {
      opts.mode = "video";
    } else if (a === "--website") {
      opts.mode = "website";
    } else if (a === "--no-tts") {
      opts.noTts = true;
    } else if (a === "--open") {
      opts.open = true;
    } else if (a === "--check-prereqs") {
      opts.checkPrereqs = true;
    } else if (a === "--discover-media") {
      opts.discoverMedia = true;
    } else {
      throw new Error(`Unknown option: ${a}. Pass --help for usage.`);
    }
  }
  if (opts.help) {
    return opts;
  }
  if (opts.mode !== "website" && opts.mode !== "video") {
    throw new Error(`Invalid --mode '${opts.mode}'. Expected 'website' or 'video'.`);
  }
  if (!["none", "external", "gemini"].includes(opts.ttsProvider)) {
    throw new Error(`Invalid --tts-provider '${opts.ttsProvider}'. Expected 'none', 'external', or 'gemini'.`);
  }
  if (opts.speed !== null) {
    const s = Number(opts.speed);
    if (!Number.isFinite(s) || !(s >= 0.5 && s <= 2.0)) {
      throw new Error("--speed must be between 0.5 and 2.0");
    }
  }
  return opts;
}

function hasCmd(cmd, args = ["--version"], { runner = execFileSync, platform = process.platform } = {}) {
  try {
    runner(cmd, args, safeExecOptions({ stdio: "ignore" }, platform));
    return true;
  } catch {
    return false;
  }
}

const PY3_CHECK_CODE = "import sys; raise SystemExit(0 if sys.version_info[0] >= 3 else 1)";

function detectPythonCmd(platform = process.platform, probe = hasCmd) {
  if (probe("python3", ["-c", PY3_CHECK_CODE])) {
    return { cmd: "python3", args: [] };
  }
  if (platform === "win32" && probe("py", ["-3", "-c", PY3_CHECK_CODE])) {
    return { cmd: "py", args: ["-3"] };
  }
  if (probe("python", ["-c", PY3_CHECK_CODE])) {
    return { cmd: "python", args: [] };
  }
  if (platform !== "win32" && probe("py", ["-3", "-c", PY3_CHECK_CODE])) {
    return { cmd: "py", args: ["-3"] };
  }
  return null;
}

function hasSupportedNodeVersion(versionStr = process.versions.node) {
  const [major, minor] = String(versionStr || "0.0.0")
    .split(".")
    .map((x) => parseInt(x, 10) || 0);
  return major > 20 || (major === 20 && minor >= 11);
}

function hasGeminiKey(repoRoot = resolveRepoRoot(import.meta.dirname), options = {}) {
  try {
    return Boolean(resolveGeminiApiKey(repoRoot, options));
  } catch {
    return false;
  }
}

function hasPlaywrightInstalled() {
  try {
    loadPlaywright();
    return true;
  } catch {
    return false;
  }
}

async function verifyVideoPrerequisites() {
  checkFfmpeg();
  const { chromium } = loadPlaywright();
  const browser = await launchChromium(chromium);
  await browser.close();
}

function openTarget(targetPath, platform = process.platform, runner = execFileSync) {
  if (!targetPath || String(targetPath).toLowerCase().endsWith(".tmpl")) {
    return false;
  }
  try {
    if (platform === "darwin") {
      runner("open", [targetPath], safeExecOptions({ stdio: "ignore" }, platform));
    } else if (platform === "win32") {
      runner(
        "rundll32.exe",
        ["url.dll,FileProtocolHandler", targetPath],
        safeExecOptions({ stdio: "ignore" }, platform)
      );
    } else {
      runner("xdg-open", [targetPath], safeExecOptions({ stdio: "ignore" }, platform));
    }
    return true;
  } catch {
    console.log(`ℹ️  Could not auto-open in this environment. Open manually: ${targetPath}`);
    return false;
  }
}

const VALID_INTENT_PROVENANCE = new Set(["author-stated", "supported-inference", "unknown"]);
const VALID_INTENT_ALIGNMENT = new Set(["aligned", "diverges", "needs-verification", "unknown"]);

function discoverMediaTools({
  probe = hasCmd,
  env = process.env,
  platform = process.platform,
  playwrightProbe = hasPlaywrightInstalled,
} = {}) {
  const localTts = [];
  if (probe("piper", ["--help"])) localTts.push({ name: "piper", cost: "free-local" });
  if (probe("espeak-ng", ["--version"])) localTts.push({ name: "espeak-ng", cost: "free-local" });
  if (probe("espeak", ["--version"])) localTts.push({ name: "espeak", cost: "free-local" });
  if (platform === "darwin" && probe("say", ["-v", "?"])) localTts.push({ name: "macos-say", cost: "free-local" });
  if (probe("edge-tts", ["--version"])) localTts.push({ name: "edge-tts", cost: "free-network" });

  const localVideo = [];
  const ffmpeg = probe("ffmpeg", ["-version"]);
  const ffprobe = probe("ffprobe", ["-version"]);
  const playwright = playwrightProbe();
  if (ffmpeg) localVideo.push({ name: "ffmpeg", available: true });
  if (ffprobe) localVideo.push({ name: "ffprobe", available: true });
  if (playwright) localVideo.push({ name: "playwright", available: true });
  if (probe("remotion", ["--version"])) localVideo.push({ name: "remotion", available: true });

  // Report boolean env-var presence ONLY; never read or expose secret values
  const configuredEnvVars = {};
  for (const keyName of [
    "CARTESIA_API_KEY",
    "ELEVENLABS_API_KEY",
    "FISH_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
  ]) {
    configuredEnvVars[keyName] = Boolean(env[keyName] && String(env[keyName]).trim().length > 0);
  }

  return {
    schemaVersion: "visual-pr.media-discovery.v1",
    websiteRequiresApiKey: false,
    localTtsTools: localTts,
    browserSpeechFallback: true,
    localVideoTools: localVideo,
    canRenderBrowserFfmpegVideo: ffmpeg && playwright,
    configuredProviderEnvPresent: configuredEnvVars,
    voiceProfileDefault: {
      tone: "calm, clear, deliberate slower conversational delivery",
      pitch: "comfortable medium-to-low",
      articulation: "strong technical pronunciation, consistent volume; avoid shrill/high-pitched voices",
    },
  };
}

function checkPrereqsReport() {
  const pyInfo = detectPythonCmd();
  const nodeOk = hasSupportedNodeVersion();
  const gitOk = hasCmd("git", ["--version"]);
  const gh = hasCmd("gh", ["auth", "status"]);
  const media = discoverMediaTools();
  const ffmpeg = media.localVideoTools.some((t) => t.name === "ffmpeg");
  const pw = media.localVideoTools.some((t) => t.name === "playwright");
  const pyLabel = pyInfo ? [pyInfo.cmd, ...pyInfo.args].join(" ") : "";
  const localTtsNames = media.localTtsTools.map((t) => t.name).join(", ");

  console.log("=== Visual PR / repo-walkthrough Prerequisites ===");
  console.log(
    `  • Python 3 (repo/diff analyzer):     ${pyInfo ? `✅ installed (${pyLabel})` : "❌ missing"}`
  );
  console.log(
    `  • Node.js >= 20.11 (builder):        ${nodeOk ? `✅ installed (${process.version})` : `❌ unsupported (${process.version}, need >= 20.11)`}`
  );
  console.log(
    `  • Git (local diff / PR analysis):    ${gitOk ? "✅ installed" : "❌ missing (required for --diff)"}`
  );
  console.log(
    `  • GitHub CLI 'gh' (private repos):   ${gh ? "✅ authenticated" : "⚪ optional (not needed for local or public GitHub repos)"}`
  );
  console.log(
    `  • Website API Keys:                  ✅ none required (model- & provider-agnostic; offline viewer)`
  );
  console.log(
    `  • Local TTS tools (optional):        ${localTtsNames ? `✅ ${localTtsNames}` : "⚪ none detected (browser Web Speech or user-approved TTS provider available)"}`
  );
  console.log(
    `  • FFmpeg (optional MP4 muxing):      ${ffmpeg ? "✅ installed" : "⚪ not installed (needed only for '--mode video')"}`
  );
  console.log(
    `  • Playwright (optional MP4 frames):  ${pw ? "✅ installed" : "⚪ not installed (needed only for '--mode video')"}`
  );
}

function spokenWeight(text = "") {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] || "";
    if ((ch === "." || ch === "!" || ch === "?" || ch === ";" || ch === ":") && /\s/.test(next)) {
      w += 12;
    } else if ((ch === "," || ch === "-") && /\s/.test(next)) {
      w += 6;
    } else if (/\s/.test(ch)) {
      w += 0.3;
    } else {
      w += 1.0;
    }
  }
  return w;
}

function computeSpokenOffset(narration = "", phrase = "", fromIdx = 0) {
  if (!narration || !phrase) return 0;
  const idx = narration.toLowerCase().indexOf(phrase.toLowerCase(), fromIdx);
  if (idx < 0) return -1;
  if (idx === 0) return 0;
  const total = Math.max(1, spokenWeight(narration));
  const prefix = spokenWeight(narration.slice(0, idx));
  return Number((prefix / total).toFixed(2));
}

function isSafeRelativeJsonArtifact(rel = "") {
  const s = String(rel || "").trim();
  if (!s || s.startsWith("/") || s.startsWith("\\") || s.includes("..") || s.includes("://")) {
    return false;
  }
  return /^[A-Za-z0-9._/-]+\.json$/i.test(s);
}

function validateV1ReviewFields(data, errors, warnings) {
  const validateIntentObj = (intent, label) => {
    if (!intent || typeof intent !== "object") return;
    if (intent.provenance !== undefined && !VALID_INTENT_PROVENANCE.has(String(intent.provenance))) {
      errors.push(
        `${label}.intent.provenance='${intent.provenance}' is invalid; expected 'author-stated', 'supported-inference', or 'unknown'.`
      );
    }
    if (intent.alignment !== undefined && !VALID_INTENT_ALIGNMENT.has(String(intent.alignment))) {
      errors.push(
        `${label}.intent.alignment='${intent.alignment}' is invalid; expected 'aligned', 'diverges', 'needs-verification', or 'unknown'.`
      );
    }
  };

  for (const n of data.nodes || []) {
    if (n.intent !== undefined) validateIntentObj(n.intent, `Node '${n.id}'`);
    if (n.diff?.artifact !== undefined && !isSafeRelativeJsonArtifact(n.diff.artifact)) {
      errors.push(
        `Node '${n.id}' has unsafe diff.artifact '${n.diff.artifact}' (must be a contained relative .json path).`
      );
    }
  }

  if (data.reviewMeta && typeof data.reviewMeta === "object") {
    const rm = data.reviewMeta;
    if (rm.intent !== undefined) validateIntentObj(rm.intent, "reviewMeta");
    if (rm.coverage && typeof rm.coverage === "object") {
      const cov = rm.coverage;
      if (
        typeof cov.totalChanged === "number" &&
        typeof cov.visualized === "number" &&
        cov.totalChanged > 0 &&
        cov.visualized > cov.totalChanged
      ) {
        errors.push(
          `reviewMeta.coverage.visualized (${cov.visualized}) cannot exceed totalChanged (${cov.totalChanged}).`
        );
      }
      if (
        cov.fullyReviewed === true &&
        ((cov.skipped || 0) > 0 ||
          (cov.unsupported || 0) > 0 ||
          (typeof cov.examined === "number" &&
            typeof cov.totalChanged === "number" &&
            cov.examined < cov.totalChanged))
      ) {
        errors.push(
          "reviewMeta.coverage cannot claim fullyReviewed=true when skipped, unsupported, or unexamined files exist."
        );
      }
    }
    if (Array.isArray(rm.findings)) {
      rm.findings.forEach((f, idx) => {
        if (f && typeof f === "object" && typeof f.verified !== "boolean") {
          warnings.push(
            `reviewMeta.findings[${idx}] is missing boolean 'verified'; mark unverified findings explicitly with verified: false.`
          );
        }
      });
    }
  }
}

function validateWalkthroughData(data, fileLabel) {
  const errors = [];
  const warnings = [];

  if (!data || typeof data !== "object") {
    throw new Error(`${fileLabel}: window.WALKTHROUGH_DATA (or window.ADK_DATA) is missing.`);
  }
  if (!Array.isArray(data.layers) || data.layers.length === 0) {
    errors.push("Missing 'layers' array.");
  }
  if (!Array.isArray(data.nodes) || data.nodes.length === 0) {
    errors.push("Missing 'nodes' array.");
  }
  if (!Array.isArray(data.edges)) {
    errors.push("Missing 'edges' array.");
  }
  if (!Array.isArray(data.walkthrough) || data.walkthrough.length === 0) {
    errors.push("Missing 'walkthrough' steps array.");
  }
  if (errors.length) {
    throw new Error(`${fileLabel} validation failed:\n  - ${errors.join("\n  - ")}`);
  }

  const layerIds = new Set(data.layers.map((l) => l.id));
  const nodeById = new Map();

  for (const n of data.nodes) {
    if (!n.id || !n.label || !n.path) {
      errors.push(`Node ${JSON.stringify(n.id || n.label)} is missing 'id', 'label', or 'path'.`);
    }
    if (!layerIds.has(n.layer)) {
      errors.push(`Node '${n.id}' references unknown layer '${n.layer}'.`);
    }
    if (
      typeof n.x !== "number" ||
      typeof n.y !== "number" ||
      typeof n.w !== "number" ||
      typeof n.h !== "number"
    ) {
      errors.push(`Node '${n.id}' is missing numeric x, y, w, h coordinates.`);
    } else if (n.x < 195) {
      warnings.push(
        `Node '${n.id}' has x=${n.x} (< 200), which may overlap left layer headers (x: 14..190).`
      );
    }
    nodeById.set(n.id, n);
  }

  // Check bounding-box overlap between nodes
  const nodes = data.nodes;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
      const overlapY = a.y < b.y + b.h && a.y + a.h > b.y;
      if (overlapX && overlapY) {
        errors.push(`Nodes '${a.id}' and '${b.id}' overlap on the SVG canvas.`);
      }
    }
  }

  const edgeIds = new Set();
  for (const e of data.edges) {
    if (!nodeById.has(e.from)) errors.push(`Edge '${e.id}' has unknown 'from' node '${e.from}'.`);
    if (!nodeById.has(e.to)) errors.push(`Edge '${e.id}' has unknown 'to' node '${e.to}'.`);
    edgeIds.add(e.id);
  }

  for (const st of data.walkthrough) {
    if (!Number.isInteger(st.step) || st.step < 1) {
      errors.push(`Step '${st.step}' must be an integer >= 1.`);
    }
    if (!nodeById.has(st.focusNode)) {
      errors.push(`Step ${st.step} has unknown focusNode '${st.focusNode}'.`);
    }
    for (const nid of st.activeNodes || []) {
      if (!nodeById.has(nid)) {
        errors.push(`Step ${st.step} activeNodes references unknown node '${nid}'.`);
      }
    }
    for (const eid of st.activeEdges || []) {
      if (!edgeIds.has(eid)) {
        errors.push(`Step ${st.step} activeEdges references unknown edge '${eid}'.`);
      }
    }
    let prevAt = -1;
    let phraseCursor = 0;
    for (const c of st.cues || []) {
      for (const cn of c.nodes || []) {
        if (!nodeById.has(cn)) {
          errors.push(`Step ${st.step} references unknown cue node '${cn}'.`);
        }
      }
      if (c.focus && !nodeById.has(c.focus)) {
        errors.push(`Step ${st.step} references unknown cue focus node '${c.focus}'.`);
      }
      if (c.phrase && st.narration) {
        // Search from a moving cursor so a repeated phrase maps to its next occurrence
        const lowerNarration = st.narration.toLowerCase();
        const lowerPhrase = c.phrase.toLowerCase();
        const charIdx = lowerNarration.indexOf(lowerPhrase, phraseCursor);
        if (charIdx < 0) {
          errors.push(
            lowerNarration.includes(lowerPhrase)
              ? `Step ${st.step} cue phrase "${c.phrase}" appears earlier in narration than the previous cue.`
              : `Step ${st.step} cue phrase "${c.phrase}" was not found in step narration.`
          );
        } else {
          phraseCursor = charIdx + lowerPhrase.length;
          const expectedAt = computeSpokenOffset(st.narration, c.phrase, charIdx);
          if (typeof c.at !== "number") {
            c.at = expectedAt;
          } else if (Math.abs(c.at - expectedAt) > 0.08) {
            errors.push(
              `Step ${st.step} cue phrase "${c.phrase}" has at=${c.at}, which drifts from spoken offset ${expectedAt} by >0.08.`
            );
          }
        }
      }
      if (typeof c.at === "number") {
        if (c.at < 0 || c.at >= 1) {
          errors.push(`Step ${st.step} cue has out-of-range at=${c.at} (expected 0.0 <= at < 1.0).`);
        } else if (c.at < prevAt) {
          errors.push(`Step ${st.step} cues are not in chronological order (${c.at} < ${prevAt}).`);
        }
        prevAt = c.at;
      }
    }
    if (!st.summary || !st.narration) {
      errors.push(`Step ${st.step} is missing 'summary' or 'narration'.`);
    }
  }

  validateV1ReviewFields(data, errors, warnings);

  if (warnings.length) {
    for (const w of warnings) console.warn(`⚠️  ${w}`);
  }
  if (errors.length) {
    throw new Error(`${fileLabel} validation failed:\n  - ${errors.join("\n  - ")}`);
  }
  console.log(
    `✅ Validated ${fileLabel}: ${data.layers.length} layers, ${data.nodes.length} nodes, ${data.edges.length} edges, ${data.walkthrough.length} walkthrough steps (zero overlaps).`
  );
}

function _extractEvidenceHaystack(pathStr, analysis) {
  const parts = [];
  const fileDiff = analysis?.fileDiffs?.[pathStr];
  if (fileDiff?.fullPatch) parts.push(fileDiff.fullPatch);
  if (fileDiff?.patchPreview) parts.push(fileDiff.patchPreview);
  const cand = (analysis?.candidates || []).find((c) => c.path === pathStr);
  if (cand?.snippetPreview) parts.push(cand.snippetPreview);
  if (cand?.doc) parts.push(cand.doc);
  for (const sym of cand?.symbols || []) {
    if (sym?.name) parts.push(sym.name);
    if (sym?.desc) parts.push(sym.desc);
  }
  return parts.join("\n");
}

function _extractReferenceTokens(node, analysis) {
  const tokens = new Set();
  const base = path.posix.basename(String(node.path || node.label || ""));
  const stem = base.replace(/\.[^.]+$/, "");
  if (base.length >= 3) tokens.add(base.toLowerCase());
  if (stem.length >= 3 && stem !== "index" && stem !== "__init__") tokens.add(stem.toLowerCase());
  const cand = (analysis?.candidates || []).find((c) => c.path === node.path);
  for (const sym of cand?.symbols || []) {
    const clean = String(sym.name || "").replace(/\(\)$/, "");
    if (clean.length >= 3) tokens.add(clean.toLowerCase());
  }
  return Array.from(tokens);
}

function validateRelationshipsAgainstAnalysis(data, analysis) {
  const nodeById = new Map((data.nodes || []).map((n) => [n.id, n]));
  const verifiedEdges = [];
  const unsupportedEdges = [];

  for (const e of data.edges || []) {
    const src = nodeById.get(e.from);
    const dst = nodeById.get(e.to);
    if (!src || !dst) {
      unsupportedEdges.push({ edge: e, reason: "Missing endpoint node." });
      continue;
    }
    const srcHay = _extractEvidenceHaystack(src.path, analysis);
    const dstHay = _extractEvidenceHaystack(dst.path, analysis);
    const combinedHay = `${srcHay}\n${dstHay}`;
    const lowerCombined = combinedHay.toLowerCase();

    // 1. If edge supplies an explicit evidence.quote, verify it appears in the collected repository evidence
    if (e.evidence && typeof e.evidence.quote === "string" && e.evidence.quote.trim()) {
      const targetHay = e.evidence.sourceFile
        ? _extractEvidenceHaystack(e.evidence.sourceFile, analysis) || combinedHay
        : combinedHay;
      if (targetHay.includes(e.evidence.quote.trim())) {
        verifiedEdges.push({ edge: e, reason: "Explicit evidence quote verified in repository evidence." });
      } else {
        unsupportedEdges.push({
          edge: e,
          reason: `Evidence quote "${e.evidence.quote.trim().slice(0, 60)}" not found in collected source/diff.`,
        });
      }
      continue;
    }

    // 2. If explicitly marked uncertain, do not treat as verified
    if (e.uncertain === true || e.verified === false) {
      verifiedEdges.push({ edge: e, reason: "Explicitly marked uncertain." });
      continue;
    }

    // 3. Otherwise check lexical evidence between the two nodes' paths/stems/symbols
    const dstTokens = _extractReferenceTokens(dst, analysis);
    const srcTokens = _extractReferenceTokens(src, analysis);
    const srcMentionsDst = dstTokens.some((tok) => srcHay.toLowerCase().includes(tok));
    const dstMentionsSrc = srcTokens.some((tok) => dstHay.toLowerCase().includes(tok));
    if (srcMentionsDst || dstMentionsSrc || !combinedHay.trim()) {
      verifiedEdges.push({ edge: e, reason: "Supported by collected diff/symbol evidence." });
    } else {
      unsupportedEdges.push({
        edge: e,
        reason: `No import, call, path, or symbol reference found between '${src.path}' and '${dst.path}' in collected evidence.`,
      });
    }
  }
  return { verifiedEdges, unsupportedEdges };
}

function safeArtifactNameForPath(relPath) {
  const slug = String(relPath || "file").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "") || "file";
  const digest = crypto.createHash("sha256").update(String(relPath || "")).digest("hex").slice(0, 10);
  return `${slug.slice(0, 60)}-${digest}.json`;
}

function enrichDataFromAnalysis(
  data,
  analysis,
  { outDir = null, largeDiffBytes = 120000, pruneUnsupportedEdges = false } = {}
) {
  const cloned = JSON.parse(JSON.stringify(data));
  const fileDiffs = analysis?.fileDiffs || {};
  const visualizedPaths = new Set((cloned.nodes || []).map((n) => n.path));

  // Attach full diffs (inline below threshold, externalized data-only JSON artifact above threshold)
  const diffsDir = outDir ? path.join(outDir, "diffs") : null;
  for (const n of cloned.nodes || []) {
    const fd = fileDiffs[n.path];
    if (!fd) continue;
    n.diff = {
      ...(n.diff || {}),
      status: fd.status || n.diff?.status || "modified",
      previousPath: fd.previousPath || n.diff?.previousPath || null,
      added: typeof fd.added === "number" ? fd.added : (n.diff?.added ?? 0),
      deleted: typeof fd.deleted === "number" ? fd.deleted : (n.diff?.deleted ?? 0),
      hunkCount: fd.hunkCount ?? n.diff?.hunkCount ?? 0,
      fullPatchLines: fd.fullPatchLines ?? n.diff?.fullPatchLines ?? 0,
      impactSignals: fd.impactSignals || n.diff?.impactSignals || [],
    };
    const fullPatch = typeof fd.fullPatch === "string" ? fd.fullPatch : "";
    if (fullPatch) {
      const byteLen = Buffer.byteLength(fullPatch, "utf8");
      if (diffsDir && byteLen > largeDiffBytes) {
        fs.mkdirSync(diffsDir, { recursive: true });
        const artifactFile = safeArtifactNameForPath(n.path);
        fs.writeFileSync(
          path.join(diffsDir, artifactFile),
          JSON.stringify(
            {
              schemaVersion: "visual-pr.diff-artifact.v1",
              path: n.path,
              previousPath: n.diff.previousPath,
              status: n.diff.status,
              added: n.diff.added,
              deleted: n.diff.deleted,
              baseSha: analysis?.provenance?.baseSha || null,
              headSha: analysis?.provenance?.headSha || null,
              hunkCount: n.diff.hunkCount,
              fullPatchLines: n.diff.fullPatchLines,
              patch: fullPatch,
            },
            null,
            2
          ),
          "utf8"
        );
        n.diff.artifact = `diffs/${artifactFile}`;
      } else {
        n.diff.fullPatch = fullPatch;
      }
    }
  }

  // Merge exact provenance and coverage inventory
  cloned.reviewMeta = { ...(cloned.reviewMeta || {}) };
  if (analysis?.provenance && !cloned.reviewMeta.provenance) {
    cloned.reviewMeta.provenance = analysis.provenance;
  }
  if (analysis?.coverage) {
    const inv = (analysis.inventory || []).map((item) => {
      const fd = fileDiffs[item.path];
      const outItem = {
        ...item,
        visualized: visualizedPaths.has(item.path),
      };
      if (!outItem.visualized && fd && typeof fd.fullPatch === "string" && Buffer.byteLength(fd.fullPatch, "utf8") <= largeDiffBytes) {
        outItem.fullPatch = fd.fullPatch;
      } else if (!outItem.visualized && fd?.patchPreview) {
        outItem.patchPreview = fd.patchPreview;
      }
      return outItem;
    });
    const uniqueVisualizedCount = inv.length
      ? inv.filter((i) => i.visualized).length
      : new Set((cloned.nodes || []).filter((n) => !n.generated && n.path).map((n) => n.path)).size;
    cloned.reviewMeta.coverage = {
      ...analysis.coverage,
      visualized: uniqueVisualizedCount,
      inventory: inv,
    };
  }

  // Validate relationships against repository evidence
  const relValidation = validateRelationshipsAgainstAnalysis(cloned, analysis);
  if (relValidation.unsupportedEdges.length > 0) {
    const unsupportedIds = new Set(relValidation.unsupportedEdges.map((u) => u.edge.id));
    if (pruneUnsupportedEdges) {
      cloned.edges = cloned.edges.filter((e) => !unsupportedIds.has(e.id));
      for (const st of cloned.walkthrough || []) {
        if (Array.isArray(st.activeEdges)) {
          st.activeEdges = st.activeEdges.filter((eid) => !unsupportedIds.has(eid));
        }
      }
    } else {
      for (const u of relValidation.unsupportedEdges) {
        console.warn(`⚠️  Relationship '${u.edge.id}' lacks verified evidence: ${u.reason}`);
      }
    }
  }

  return { data: cloned, relationshipValidation: relValidation };
}

function filterDataByScopeRequest(data, scopeRequest) {
  const reqIds = scopeRequest?.scope?.nodeIds;
  if (!Array.isArray(reqIds) || reqIds.length === 0) {
    throw new Error("Scoped request JSON is missing a non-empty 'scope.nodeIds' array.");
  }
  const allowedNodes = new Set(reqIds.map(String));
  const filteredNodes = (data.nodes || []).filter((n) => allowedNodes.has(n.id));
  if (filteredNodes.length === 0) {
    throw new Error("None of the requested scope nodeIds exist in data.js.");
  }
  const presentNodeIds = new Set(filteredNodes.map((n) => n.id));
  const usedLayers = new Set(filteredNodes.map((n) => n.layer));
  const filteredLayers = (data.layers || []).filter((l) => usedLayers.has(l.id));
  const filteredEdges = (data.edges || []).filter(
    (e) => presentNodeIds.has(e.from) && presentNodeIds.has(e.to)
  );
  const presentEdgeIds = new Set(filteredEdges.map((e) => e.id));

  // Filter walkthrough steps to those overlapping the selected scope (or synthesize one focused step)
  const scopedSteps = [];
  for (const st of data.walkthrough || []) {
    const keptNodes = (st.activeNodes || []).filter((id) => presentNodeIds.has(id));
    const keptFocus = presentNodeIds.has(st.focusNode) ? st.focusNode : keptNodes[0];
    if (!keptFocus) continue;
    const keptEdges = (st.activeEdges || []).filter((eid) => presentEdgeIds.has(eid));
    const keptCues = (st.cues || [])
      .map((c) => {
        const cn = (c.nodes || []).filter((id) => presentNodeIds.has(id));
        const cf = c.focus && presentNodeIds.has(c.focus) ? c.focus : cn[0];
        if (!cf) return null;
        return { ...c, nodes: cn.length ? cn : [cf], focus: cf };
      })
      .filter(Boolean);
    scopedSteps.push({
      ...st,
      step: scopedSteps.length + 1,
      focusNode: keptFocus,
      activeNodes: keptNodes.length ? keptNodes : [keptFocus],
      activeEdges: keptEdges,
      cues: keptCues.length ? keptCues : [{ at: 0, nodes: [keptFocus], focus: keptFocus }],
    });
  }
  if (scopedSteps.length === 0) {
    const first = filteredNodes[0];
    const fileList = filteredNodes.map((n) => n.label).join(", ");
    scopedSteps.push({
      step: 1,
      title: `Scoped Review (${filteredNodes.length} files): \`${first.label}\``,
      focusNode: first.id,
      activeNodes: filteredNodes.map((n) => n.id),
      activeEdges: filteredEdges.map((e) => e.id),
      cues: [{ at: 0, nodes: [first.id], focus: first.id }],
      summary: `Scoped review covering ${filteredNodes.length} selected files: ${fileList}.`,
      narration: `Scoped review covering ${filteredNodes.length} selected files starting with ${first.label.replace(/_/g, " ")}.`,
    });
  }

  return {
    ...data,
    title: `${data.title || data.repo || "Visual PR"} (Scoped: ${filteredNodes.length} files)`,
    layers: filteredLayers,
    nodes: filteredNodes,
    edges: filteredEdges,
    walkthrough: scopedSteps,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE_TEXT);
    return;
  }
  if (opts.checkPrereqs) {
    checkPrereqsReport();
    return;
  }
  if (opts.discoverMedia) {
    process.stdout.write(JSON.stringify(discoverMediaTools(), null, 2) + "\n");
    return;
  }

  const repoRoot = resolveRepoRoot(import.meta.dirname);
  const templateHtml = resolveTemplatePath(repoRoot, import.meta.dirname);
  if (!fs.existsSync(templateHtml)) {
    throw new Error(`Viewer template not found: ${templateHtml}`);
  }
  const dataFile = resolveDataFile(opts, repoRoot);

  if (!dataFile) {
    throw new Error(
      "Missing --data <path/to/data.js>. Pass --data <path/to/data.js> (or --help for usage)."
    );
  }
  if (!fs.existsSync(dataFile)) {
    throw new Error(`Data file not found: ${dataFile}`);
  }

  const windowObj = Object.create(null);
  const sandbox = Object.assign(Object.create(null), { window: windowObj });
  vm.runInNewContext(fs.readFileSync(dataFile, "utf8"), sandbox, { timeout: 2000 });
  let data = windowObj.WALKTHROUGH_DATA || windowObj.ADK_DATA;
  let mutatedData = false;

  const outDir = opts.outDir || path.dirname(dataFile);
  fs.mkdirSync(outDir, { recursive: true });

  if (opts.analysisFile) {
    if (!fs.existsSync(opts.analysisFile)) {
      throw new Error(`Analysis JSON file not found: ${opts.analysisFile}`);
    }
    const analysis = JSON.parse(fs.readFileSync(opts.analysisFile, "utf8"));
    const enriched = enrichDataFromAnalysis(data, analysis, {
      outDir,
      largeDiffBytes: opts.largeDiffBytes,
      pruneUnsupportedEdges: opts.pruneUnsupportedEdges,
    });
    data = enriched.data;
    mutatedData = true;
  }

  if (opts.scopeRequestFile) {
    if (!fs.existsSync(opts.scopeRequestFile)) {
      throw new Error(`Scope request JSON file not found: ${opts.scopeRequestFile}`);
    }
    const scopeReq = JSON.parse(fs.readFileSync(opts.scopeRequestFile, "utf8"));
    data = filterDataByScopeRequest(data, scopeReq);
    mutatedData = true;
  }

  validateWalkthroughData(data, path.basename(dataFile));

  // Fail fast on ffmpeg + Playwright/browser BEFORE any audio/video work in video mode
  if (opts.mode === "video") {
    await verifyVideoPrerequisites();
  }

  const targetHtml = path.join(outDir, "index.html");
  if (path.resolve(templateHtml) !== path.resolve(targetHtml)) {
    const htmlText = fs
      .readFileSync(templateHtml, "utf8")
      .replace(/<script src="data-adk\.js"><\/script>\r?\n?/, "");
    fs.writeFileSync(targetHtml, htmlText, "utf8");
  }
  const targetDataJs = path.join(outDir, "data.js");
  if (mutatedData) {
    fs.writeFileSync(
      targetDataJs,
      `window.WALKTHROUGH_DATA = ${JSON.stringify(data, null, 2)};\n`,
      "utf8"
    );
  } else if (path.resolve(dataFile) !== path.resolve(targetDataJs)) {
    fs.copyFileSync(dataFile, targetDataJs);
  }

  console.log(`🌐 Website ready at: ${targetHtml}`);

  // Provider-agnostic audio handling: NEVER auto-call paid Gemini unless explicitly opted in via --tts-provider gemini
  const defaultManifestPath = path.join(outDir, "audio", "manifest.json");
  let resolvedManifestPath = opts.audioManifest || (fs.existsSync(defaultManifestPath) ? defaultManifestPath : null);

  if (!opts.noTts && !opts.silent && opts.ttsProvider === "gemini") {
    execFileSync(
      process.execPath,
      [
        resolveSiblingScript(repoRoot, "generate_live_audio.mjs", import.meta.dirname),
        "--data",
        targetDataJs,
        "--out-dir",
        path.join(outDir, "audio"),
      ],
      { stdio: "inherit" }
    );
    resolvedManifestPath = defaultManifestPath;
  } else if (resolvedManifestPath) {
    console.log(`🎵 Using external provider-independent audio manifest: ${resolvedManifestPath}`);
  } else if (opts.mode === "website") {
    console.log(
      "ℹ️  Website built with zero external API calls or keys (browser SpeechSynthesis fallback or optional external audio available)."
    );
  }

  if (opts.mode === "video") {
    if (!opts.silent && !resolvedManifestPath) {
      throw new Error(
        "Video mode requires either an external audio timing manifest (--audio-manifest <file.json> or <out-dir>/audio/manifest.json), --silent for an explicitly silent video, or an opted-in TTS provider (e.g. --tts-provider gemini)."
      );
    }
    const rawSlug = data.subpath
      ? data.title || data.subpath
      : data.repo || data.title || "repo";
    const slug = rawSlug.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-|-$/g, "");
    const outMp4 = opts.outVideo || path.join(outDir, `${slug}-walkthrough.mp4`);
    const renderArgs = [
      resolveSiblingScript(repoRoot, "render_video.mjs", import.meta.dirname),
      "--dir",
      outDir,
      "--out",
      outMp4,
    ];
    if (opts.silent) {
      renderArgs.push("--silent");
    } else if (resolvedManifestPath) {
      renderArgs.push("--manifest", resolvedManifestPath);
    }
    if (opts.speed) {
      renderArgs.push("--speed", String(opts.speed));
    }
    execFileSync(process.execPath, renderArgs, { stdio: "inherit" });
    if (opts.open) {
      openTarget(outMp4);
    }
  }

  if (opts.open) {
    openTarget(targetHtml);
  }
}

export {
  computeSpokenOffset,
  detectPythonCmd,
  discoverMediaTools,
  enrichDataFromAnalysis,
  filterDataByScopeRequest,
  hasCmd,
  hasGeminiKey,
  hasSupportedNodeVersion,
  openTarget,
  parseArgs,
  resolveDataFile,
  resolveRepoRoot,
  resolveTemplatePath,
  spokenWeight,
  validateRelationshipsAgainstAnalysis,
  validateWalkthroughData,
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
    console.error("❌ Build failed:", err.message);
    process.exit(1);
  });
}

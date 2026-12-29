# Visual PR (`repo-walkthrough` V1)

**Working code does not necessarily represent the correct implementation.**

Visual PR extends Google's `repo-walkthrough` (forked from
`GoogleCloudPlatform/devrel-demos` at commit
`aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7`, Apache 2.0) into an
**intent-first, model- and provider-agnostic code review visualizer** plus
optional scoped audio/video walkthrough pipeline.

Packaged as a portable [Agent Skill (`SKILL.md`)](./skills/repo-walkthrough/SKILL.md)
with explicit **OpenCode** support alongside **Antigravity**, **Claude Code**,
**Cursor**, **Codex**, and other [Agent Skills](https://agentskills.io)-compatible
hosts.

![Interactive codebase walkthrough viewer][preview-image]

![Animated walkthrough video preview][video-preview-gif]

## Why Visual PR Exists

An implementation can pass tests while still conflicting with the engineer's
architectural vision, preferred methods, trade-offs, or intended design. Visual
PR makes five review questions easy to evaluate before reading every changed
line while preserving deterministic access to complete diffs:

1. **What was changed** (full inventory including tests, migrations, manifests, lockfiles, renames, deletions, binaries, `.svelte`, `.sol`, `.proto`).
2. **Why it was changed** (intended engineering outcome).
3. **Why this implementation method was selected** (design choice over alternatives).
4. **What trade-offs and implications were introduced** (risks, coupling, maintenance cost).
5. **Whether the implementation aligns with the original engineering intent** (`aligned`, `diverges`, `needs-verification`, or `unknown`), with explicit provenance (`author-stated`, `supported-inference`, or `unknown`).

## Shipped V1 Capabilities

- **Website-First, Zero-Key Build**: Build interactive offline HTML reviews
  with **no Gemini key, no paid API, and no external provider**. Your host
  coding agent performs semantic analysis using its own model.
- **Comprehensive Evidence vs. Concise Presentation**: `fetch_repo.py --diff`
  inventories **every** changed path before ranking, resolves three-dot
  merge-base comparisons, reads committed revisions from **Git objects** (never
  contaminated by an unrelated dirty working tree), distinguishes deliberate
  `--working-tree` diffs, preserves rename provenance, and ranks by likely
  engineering impact (auth/security, migrations, public APIs/contracts,
  state/concurrency, manifests, tests) rather than line count alone.
- **Honest Coverage Accounting**: The viewer's **Coverage** panel explicitly
  tracks `totalChanged`, `collected`, `examined`, `visualized`, `skipped`, and
  `unsupported` files so a curated subset is never misrepresented as a full
  review.
- **Deterministic Full-Diff Expansion**: Compact diff previews browse fast;
  clicking **Expand Full Diff** reveals every hunk and line deterministically
  without invoking an AI model again (with pagination for long diffs and
  data-only `diffs/*.json` artifacts for very large diffs).
- **Evidence-Validated Relationships**: `build_walkthrough.mjs --analysis`
  checks claimed graph edges against collected source/diff evidence, marks
  uncertain links explicitly, and can prune unsupported edges via
  `--prune-unsupported-edges`.
- **Progressive Graph Exploration & Scoped Media Handoff**: Start from the
  layered overview, progressively expand/collapse immediate outgoing or
  incoming neighbors (cycle-safe, shared-descendant-safe), select a single
  node, branch, manual group, or entire walkthrough, preview exact included and
  excluded files, and prepare a copyable/downloadable
  `visual-pr.media-request.v1` host-agent handoff (manual handoff by default;
  no fake browser-side paid API calls).
- **Provider-Agnostic Optional Media**: `--discover-media` reports available
  local TTS/video tools without reading or printing secret values.
  `render_video.mjs` accepts externally generated audio in any FFmpeg-supported
  format (`.wav`, `.mp3`, `.m4a`, `.ogg`, `.flac`) with a provider-independent
  timing manifest (`--audio-manifest`), or renders an explicit silent MP4
  (`--silent`). The existing `generate_live_audio.mjs` Gemini TTS script
  remains available solely as an explicit opt-in adapter (`--tts-provider gemini`).

## Prerequisites

From `agents/repo-walkthrough`, inspect your environment and local media tools:

```bash
node skills/repo-walkthrough/scripts/build_walkthrough.mjs --check-prereqs
node skills/repo-walkthrough/scripts/build_walkthrough.mjs --discover-media
```

| Requirement | Website (`--mode website`) | Optional Video (`--mode video`) | Notes |
| :--- | :--- | :--- | :--- |
| **Python 3** | Required | Required | Runs `fetch_repo.py` for Git diff and repo analysis. |
| **Node.js 20.11+** | Required | Required | Runs validator, analysis bundler, scope filter, and builder. |
| **Git** | Required for `--diff` | Required for `--diff` | Resolves merge-base, Git objects, renames, and full diffs. |
| **`gh` CLI** | Optional (private repos) | Optional (private repos) | Authenticated GitHub API access (`--mode gh`). |
| **API Keys / Paid TTS** | **Not required** | **Not required** | Website needs zero keys; video accepts external audio or `--silent`. |
| **`ffmpeg` + Playwright (Chrome/Edge)** | Not required | Required for local MP4 rendering | Used by `render_video.mjs` (or use Remotion if installed). |

## Quick Start

To check out only `agents/repo-walkthrough`:

```bash
git clone --filter=blob:none --sparse https://github.com/AlphaTechini/visual-pr.git
cd visual-pr && git sparse-checkout set agents/repo-walkthrough
cd agents/repo-walkthrough
```

Run the Visual PR V1 pipeline from `agents/repo-walkthrough`:

```bash
# 1. Collect comprehensive revision-accurate diff evidence (merge-base + Git objects)
python3 skills/repo-walkthrough/scripts/fetch_repo.py \
  <local-repo-path> \
  --diff <base-ref>...<head-ref> \
  --json /tmp/pr-analysis.json

# 2. Author intent-first data.js (via your host coding agent using SKILL.md), then build offline site
node skills/repo-walkthrough/scripts/build_walkthrough.mjs \
  --data /tmp/pr-site/data.js \
  --analysis /tmp/pr-analysis.json \
  --prune-unsupported-edges \
  --out-dir /tmp/pr-site \
  --mode website \
  --open

# 3a. Optional: build a scoped subset from a viewer-exported visual-pr.media-request.v1 JSON
node skills/repo-walkthrough/scripts/build_walkthrough.mjs \
  --data /tmp/pr-site/data.js \
  --scope-request /tmp/visual-pr-audio-overview-request.json \
  --out-dir /tmp/pr-scoped \
  --mode website

# 3b. Optional: render MP4 video with external audio manifest or explicit --silent mode
node skills/repo-walkthrough/scripts/build_walkthrough.mjs \
  --data /tmp/pr-scoped/data.js \
  --out-dir /tmp/pr-scoped \
  --audio-manifest /tmp/pr-scoped/audio/manifest.json \
  --mode video
```

### Local Serving Note for Very Large Diffs

Diffs up to `--large-diff-bytes` (default `120000` bytes) are embedded inside
`data.js` so full-diff expansion works directly over `file://` with zero
server. Very large diffs exceeding that threshold are written as validated
data-only JSON under `<out-dir>/diffs/*.json`. Because browsers restrict
`fetch()` from `file://`, serve `<out-dir>` locally when expanding externalized
large diffs:

```bash
python3 -m http.server 8765 --directory <out-dir>
```

## Installing the Skill & Plugins (`npx skills`, Claude Code, Codex, Antigravity, OpenCode)

### Universal One-Line Skill Install (`npx skills add`)

Install `visual-pr` across **Claude Code**, **OpenAI Codex**, **Antigravity**,
**OpenCode**, **Cursor**, and other [Agent Skills](https://agentskills.io)-compatible hosts:

```bash
npx skills add AlphaTechini/visual-pr
```

### Multi-Host Plugin Installs (`plugins/visual-pr/`)

- **Claude Code Plugin**:
  ```bash
  claude plugin marketplace add AlphaTechini/visual-pr --sparse .claude-plugin plugins/visual-pr
  claude plugin install visual-pr@visual-pr-marketplace
  ```
- **OpenAI Codex Plugin**:
  ```bash
  codex plugin marketplace add AlphaTechini/visual-pr --sparse .agents/plugins --sparse plugins/visual-pr
  ```
- **OpenCode V2 Server Plugin** (or HTTP skill catalog via `https://raw.githubusercontent.com/AlphaTechini/visual-pr/main/skills/`):
  ```bash
  opencode plugin add 'github:AlphaTechini/visual-pr#main::path:plugins/visual-pr'
  ```
- **Antigravity Plugin**: Install `plugins/visual-pr` (or `agents/repo-walkthrough`) into `~/.gemini/config/plugins/` or `.agents/plugins/`, or run `agy plugin install .` inside `plugins/visual-pr`.

### Manual Folder Copy (Zero CLI Required)

The directory `skills/repo-walkthrough/` (and root `skills/visual-pr/`) is
completely self-contained (it bundles `SKILL.md`, `assets/index.tmpl`,
`references/data-schema.md`, and all `scripts/`). Copy or symlink it into your
host's skill directory without needing any parent directories:

- **OpenCode (project / global)**:
  `.opencode/skills/visual-pr`, `~/.config/opencode/skills/visual-pr`, or
  compatible `.agents/skills/visual-pr` / `.claude/skills/visual-pr` (ensure
  `visual-pr` is permitted if your `opencode.json` restricts skill permissions).
- **Antigravity**: `~/.gemini/config/skills/repo-walkthrough` (or `visual-pr`)
  or `.agents/skills/visual-pr`.
- **Claude Code**: `~/.claude/skills/visual-pr` or `.claude/skills/visual-pr`.
- **Cursor, Codex, and other Agent Skills hosts**:
  `.agents/skills/visual-pr` or `.cursor/skills/visual-pr`.

*Host verification honesty*: Packaged sync, manifest schemas, isolated standalone
execution from `.opencode/skills/` and `.agents/skills/`, and OpenCode plugin
registration helpers are verified by automated tests in `tests/test_pipeline.mjs`
and `tests/test_packaging.mjs`. Live interactive installation inside third-party
host binaries (Claude Code, Codex, OpenCode, Cursor) was not executed in this
sandbox; manifests and paths follow each host's published documentation.

## Data Privacy, Secrets & Provider Choice

- **Offline Static Viewer**: Generated HTML pages contain no telemetry, no
  backend, and no embedded API keys. They cannot invoke your host agent or
  secret-bearing APIs directly.
- **No Silent Paid Calls or Uploads**: Website builds never send repository
  code to third-party services. Optional cloud TTS requires explicit user
  approval after discovering free/local alternatives first.
- **Runtime-Only Credentials**: When a user approves a TTS provider API,
  credentials are loaded via runtime process environment or an explicit user-supplied
  `.env` path—never printed, logged, read into model context, or written into
  generated walkthrough artifacts.
- **Default Voice Profile**: Calm, clear, comfortable medium-to-low pitch with
  deliberate slower conversational delivery and crisp technical pronunciation
  (selecting a naturally suitable voice ID rather than forcing shrill voices or
  artificial pitch distortion).

## Project Structure

```text
repo-walkthrough/
├── plugin.json                         # Antigravity plugin manifest
├── README.md
├── TESTING.md                          # Automated test guide
├── assets/
│   └── logo.svg                        # Plugin icon & inline favicon
├── skills/
│   └── repo-walkthrough/
│       ├── SKILL.md                    # Visual PR V1 Agent Skill definition
│       ├── assets/
│       │   └── index.tmpl              # Single-source interactive viewer template
│       ├── references/
│       │   └── data-schema.md          # V1 walkthrough, diff, media-request & audio-manifest schemas
│       └── scripts/
│           ├── fetch_repo.py           # Revision-accurate Git diff/PR & repo analyzer
│           ├── build_walkthrough.mjs   # Validator, analysis bundler, scope filter & builder
│           ├── render_video.mjs        # Provider-agnostic MP4 renderer (external audio or --silent)
│           ├── render_video.sh         # Shell wrapper for render_video.mjs
│           └── generate_live_audio.mjs # Optional opt-in Gemini TTS adapter (not required)
├── web/
│   └── data-adk.js                     # Sample google/adk-python walkthrough data
├── examples/
│   ├── visual-pr-demo/                 # Real PR intent-first Visual PR V1 walkthrough example
│   ├── self-walkthrough/               # Walkthrough of repo-walkthrough itself
│   ├── cymbal-autos-multimodal/        # Monorepo subdirectory walkthrough example
│   └── diff-5984e02-to-head/           # Upstream git diff walkthrough example
└── tests/
    ├── test_fetch_repo.py              # Evidence collection, impact ranking & reliability tests
    ├── test_pipeline.mjs               # Schema, enrichment, scope, media & OpenCode packaging tests
    ├── test_v1_browser_e2e.py          # Real Chrome V1 interactive viewer + legacy compatibility E2E
    └── test_ui_e2e.mjs                 # Node Playwright UI, mobile/desktop geometry & MP4 video E2E
```

## Known Limitations & Explicitly Postponed (V2+)

- **Manual Host Handoff**: Static offline HTML prepares copyable/downloadable
  scoped media requests rather than invoking external agents directly unless an
  authorized host bridge (`window.VISUAL_PR_HOST_BRIDGE`) is provided.
- **Heuristic Relationship Checking**: `--analysis` edge verification checks
  lexical/symbol/quote evidence in collected files rather than running a
  dedicated multi-language compiler/call-graph engine.
- **Explicitly Postponed to V2+**: Dedicated deterministic static call-graph
  engine, full before/after architecture diff comparison, automated
  blast-radius engine, security/regression overlays, test-coverage
  visualization, severity/confidence dashboards, GitHub review comment posting
  and thread ingestion, persistent multi-user backend, comprehensive voice UI,
  and language/runtime rewrites.

## Attribution & License

Derived from `GoogleCloudPlatform/devrel-demos` (`agents/repo-walkthrough`,
reference commit `aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7`), licensed under the
Apache License 2.0. Upstream copyright notices are preserved.

[preview-image]: https://raw.githubusercontent.com/GoogleCloudPlatform/devrel-demos/main/agents/repo-walkthrough/docs/preview.png
[video-preview-gif]: https://raw.githubusercontent.com/GoogleCloudPlatform/devrel-demos/main/agents/repo-walkthrough/docs/video-preview.gif

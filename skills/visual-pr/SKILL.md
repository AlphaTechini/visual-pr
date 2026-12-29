---
name: visual-pr
description: >-
  Generate an intent-first Visual PR code review and interactive architecture
  walkthrough website (plus optional scoped audio or MP4 video) for any Git
  diff, pull request, local directory, or GitHub repository. Explains what
  changed, why it changed, why the chosen implementation method was used,
  trade-offs, and alignment with engineering intent without requiring Gemini
  or paid API keys.
compatibility: >-
  Website mode requires only Python 3, Node.js 20.11+, Git (for diff analysis),
  and a browser, with zero API keys or external providers required. Optional
  MP4 video mode uses local video tools such as Remotion or Playwright plus
  ffmpeg, paired with any approved external TTS audio manifest or --silent.
license: Apache-2.0
metadata:
  author: AlphaTechini
  version: "1.1.0"
  upstream: "GoogleCloudPlatform/devrel-demos@aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7"
---

# Visual PR / Repo Walkthrough Skill (V1)

Turn any pull request, Git revision range, working-tree diff, or repository
into an interactive, offline-capable **Visual PR** review website and optional
scoped audio or video walkthrough.

In all commands below, `<skill-dir>` refers to the directory containing this
`SKILL.md` file, such as:

- **OpenCode**: `.opencode/skills/visual-pr` (project) or
  `~/.config/opencode/skills/visual-pr` (global)
- **Antigravity**: `<plugin-root>/skills/visual-pr`,
  `~/.gemini/config/skills/visual-pr`, or
  `.agents/skills/visual-pr`
- **Claude Code**: `.claude/skills/visual-pr` or
  `~/.claude/skills/visual-pr`
- **Cursor, Codex, and Agent Skills hosts**: `.agents/skills/visual-pr`
  or `.cursor/skills/visual-pr`

## Core Product Principle (Non-Negotiable)

**Working code does not necessarily represent the correct implementation.**

Every Visual PR review, written explanation, graph relationship, and optional
narration MUST help the reviewer evaluate five questions without reading every
changed line first while retaining exact diff access on expansion:

1. **What was changed** (exact files, statuses, renames, deletions, and diff anchors).
2. **Why it was changed** (intended engineering outcome).
3. **Why this particular implementation method was selected** (design choice over alternatives).
4. **What trade-offs and implications were introduced** (coupling, edge cases, risk, maintenance cost).
5. **Whether the implementation aligns with the original engineering intent** (`aligned`, `diverges`, `needs-verification`, or `unknown`).

### Intent Provenance Rules

- Prefer running this skill with the agent that authored the changes so you can
  draw on user-visible task context, plans, decisions, commits, and diffs.
- **Never** ask for private chain-of-thought, **never** fabricate rationale,
  and **never** present inferred intent as author fact.
- Always label intent provenance explicitly as `author-stated`,
  `supported-inference`, or `unknown`.
- If original authoring context is unavailable, ground intent in the PR
  description, issue text, commit messages, and code evidence, and ask the user
  only if essential.

## Output Options (Website First, Provider-Agnostic)

1. **Interactive Website (`--mode website`, default)**
   - Works 100% offline after build with **zero Gemini key, zero paid APIs,
     and zero external providers**.
   - Supports Quick vs Detailed presentation modes, comprehensive changed-file
     coverage inventory, deterministic full-diff expansion (zero repeat AI
     calls), progressive cycle-safe graph expansion and collapse, and
     branch/group scope selection with manual host handoff.
2. **Scoped Audio Overview or Website + MP4 Video (optional)**
   - Users can select a single node, an outgoing/incoming branch, a manual group
     of files, or the entire walkthrough and hand the resulting scoped request
     JSON/instruction to the host agent.
   - Generate media **strictly for the requested scope**, excluding unrelated
     files.

## Prerequisites & Media Discovery

Check core tools and local media availability (never prints secret values):

```bash
node <skill-dir>/scripts/build_walkthrough.mjs --check-prereqs
node <skill-dir>/scripts/build_walkthrough.mjs --discover-media
```

| Dependency | Website Mode (`--mode website`) | Optional Video Mode (`--mode video`) | Purpose |
| :--- | :--- | :--- | :--- |
| **Python 3** | Required | Required | Runs `fetch_repo.py` for Git diff and repo analysis. |
| **Node.js 20.11+** | Required | Required | Runs validation, enrichment, scope filtering, and build scripts. |
| **Git** | Required for `--diff` | Required for `--diff` | Resolves merge-base, Git objects, renames, and full diffs. |
| **`gh` CLI** | Optional (private GitHub repos) | Optional (private GitHub repos) | Fetches private GitHub repositories via `--mode gh`. |
| **API Keys / Paid TTS** | **Not required** | **Not required** (`--silent` or free/local TTS supported) | Only used when explicitly approved by the user. |
| **Playwright + `ffmpeg`** (or Remotion) | Not required | Required for local MP4 rendering | Renders walkthrough frames and encodes MP4 with external audio or `--silent`. |

## Step-by-Step Workflow

### Step 1: Collect Comprehensive Evidence (Separate Collection From Display)

Run [fetch_repo.py](./scripts/fetch_repo.py) on a Git diff range, working tree,
local path, or GitHub target. On Windows PowerShell, use `py -3` if `python3`
is unavailable and write outputs to `$env:TEMP` instead of `/tmp/`.

```bash
# PR or branch comparison (three-dot resolves merge-base and reads exact Git objects)
python3 <skill-dir>/scripts/fetch_repo.py \
  <local-repo-path> \
  --diff <base-ref>...<head-ref> \
  --json /tmp/pr-analysis.json

# Deliberate working-tree diff (explicitly marked includesWorkingTree=true)
python3 <skill-dir>/scripts/fetch_repo.py \
  <local-repo-path> \
  --working-tree \
  --json /tmp/wt-analysis.json

# Full repository or monorepo subdirectory
python3 <skill-dir>/scripts/fetch_repo.py \
  <owner/repo-or-local-path> \
  --json /tmp/repo-analysis.json
```

Inspect `/tmp/pr-analysis.json` (or `$env:TEMP\pr-analysis.json` on Windows):

- Review `provenance` (exact `baseSha`, `headSha`, `mergeBaseSha`, and whether
  working-tree edits were deliberately included).
- Review the full `inventory` and `coverage` counts (`totalChanged`,
  `collected`, `examined`, `skipped`, `unsupported`). Every changed file,
  including tests, migrations, lockfiles, manifests, configs, generated files,
  binaries, `.svelte`, `.sol`, and `.proto`, is inventoried without silent
  omission.
- Use impact-based ranking rather than line count alone: a 2-line auth,
  contract, migration, state, or concurrency fix must outrank a 400-line
  formatting or lockfile diff.

### Step 2: Author Intent-First `data.js` and Validate Relationships

Follow [data-schema.md](./references/data-schema.md):

1. **Curate High-Signal Files Across 3-6 Horizontal Layers (5 Default)**:
   - Keep `x: 14..190` clear for left layer labels and place nodes at `x >= 200`
     with zero bounding-box overlap.
   - Include `reviewMeta` (`intent`, `tradeoffs`, `findings` with explicit
     boolean `verified`, and `coverage` — never claim `fullyReviewed: true` if
     any changed files were skipped or unsupported).
   - Include per-node `impact` and `intent` (`outcome`, `chosenMethod`,
     `tradeoffs`, `alignment`, `alignmentNote`, `provenance`, `evidence`).
   - Provide concise `summary` (Quick View) and optional richer
     `detailedSummary` + `intent` (Detailed View) on each walkthrough step.
2. **Validate Every Graph Relationship Against Real Source Evidence**:
   - Check every edge against actual imports, calls, configs, or diff hunks in
     the collected evidence.
   - Include `directionLabel`, `whatFlows`, `whyItMatters`, and `evidence`
     (`sourceFile`, `line`, `quote`).
   - Remove unsupported edges or explicitly mark them `uncertain: true` and
     `verified: false`. Never fabricate architecture links.
3. **Explain Intent, Method, and Flow in Narration**:
   - Summarize objective, chosen implementation method, trade-offs, and key
     filenames instead of reciting code line by line.
   - Show exact filenames (`__init__.py`, `guard_a.py`) in UI fields and use
     natural spoken filenames (`init.py`, `guard a.py`) in `narration`.
   - Anchor `cues[].phrase` chronologically to exact substrings in `narration`.

### Step 3: Deterministically Attach Full Diffs, Verify Edges, and Build Website

Pass `--analysis /tmp/pr-analysis.json` to
[build_walkthrough.mjs](./scripts/build_walkthrough.mjs) so it deterministically
attaches every changed file's complete unified diff (`fullPatch` or external
data-only `diffs/*.json` artifacts for very large diffs), merges exact
provenance and coverage accounting, and verifies edges against collected
evidence:

```bash
# Build offline interactive Visual PR website (zero API keys required)
node <skill-dir>/scripts/build_walkthrough.mjs \
  --data <out-dir>/data.js \
  --analysis /tmp/pr-analysis.json \
  --prune-unsupported-edges \
  --out-dir <out-dir> \
  --mode website \
  --open
```

Note on large externalized diffs: diffs under `--large-diff-bytes` (default
120 KiB) are embedded for instant `file://` offline expansion. Larger diffs are
stored as validated data-only JSON under `<out-dir>/diffs/*.json`, which can be
loaded on demand when served over local HTTP (for example
`python3 -m http.server` inside `<out-dir>`).

### Step 4: Handle Scoped Audio or Video Handoff Requests (Optional)

When the user hands you a `visual-pr.media-request.v1` JSON or copied host
instruction from the viewer's **Scope** panel:

1. **Respect the Scope Strictly**:
   - Cover ONLY the selected `scope.nodeIds` / `scope.files`. Exclude all
     unrelated files.
   - You can filter an existing site deterministically with
     `--scope-request <scoped-request.json>`.
2. **Discover Approved Tools Safely (No Secret Exposure)**:
   - Run `node <skill-dir>/scripts/build_walkthrough.mjs --discover-media` and
     inspect tools already available in the user's host environment.
   - **Never** read API key values into model context, print them in logs, pass
     them on shell history, upload `.env` files, scan arbitrary private
     directories, or execute untrusted repository scripts to discover tools.
   - When the user approves a provider API with a specified `.env` path or
     environment variable, load credentials inside runtime code only.
3. **Offer Free Options First and Ask Before Paid or Third-Party Calls**:
   - Check local/free options first (browser Web Speech, `piper`, `espeak-ng`,
     macOS `say`, or silent video with `--silent`).
   - If the user wants higher-quality cloud TTS, verify current access and
     pricing before recommending paid providers ranked on intelligibility,
     technical pronunciation, naturalness, stability, and cost, and obtain
     explicit user approval before any paid or third-party API call.
   - Send curated narration text rather than raw repository contents to
     external TTS services.
4. **Apply the Default Voice Profile**:
   - Choose a voice ID that naturally provides a **calm, clear, comfortable
     medium-to-low pitch**, deliberate slower conversational delivery, strong
     technical articulation, and consistent volume. Avoid shrill or
     high-pitched voices rather than forcing distorted pitch/rate shifts.
5. **Render Scoped Video Using Approved Local Renderer**:
   - Prefer faithful diagram/source rendering over generative animation.
   - Use Remotion if installed and approved, or reuse
     [render_video.mjs](./scripts/render_video.mjs) with a provider-independent
     audio timing manifest (`--audio-manifest <file.json>`) or explicit silent
     output (`--silent`):

```bash
# Scoped MP4 video using any external TTS audio + timing manifest
node <skill-dir>/scripts/build_walkthrough.mjs \
  --data <out-dir>/data.js \
  --scope-request <scoped-request.json> \
  --audio-manifest <scoped-out>/audio/manifest.json \
  --out-dir <scoped-out> \
  --mode video

# Scoped silent MP4 video (zero TTS provider or API key required)
node <skill-dir>/scripts/build_walkthrough.mjs \
  --data <out-dir>/data.js \
  --scope-request <scoped-request.json> \
  --out-dir <scoped-out> \
  --mode video \
  --silent
```

If local video prerequisites (`ffmpeg`, Playwright, or Remotion) are absent,
keep the interactive website fully usable and provide clear instructions for
installing the missing local prerequisite.

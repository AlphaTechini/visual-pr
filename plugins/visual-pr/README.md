# Visual PR Plugin (`visual-pr`)

**Working code does not necessarily represent the correct implementation.**

Visual PR turns any Git diff, pull request, or repository into an offline,
intent-first interactive review website (plus optional scoped audio/video
walkthrough handoff) with zero mandatory Gemini or paid API keys.

## What Is Included

- **Skill**: `skills/visual-pr/SKILL.md` (self-contained with `scripts/`, `references/data-schema.md`, `assets/index.tmpl`, and `assets/logo.svg`)
- **Multi-host plugin manifests**:
  - `plugin.json` — Portable Agent Plugins & Antigravity native plugin manifest
  - `.claude-plugin/plugin.json` — Claude Code plugin manifest
  - `.codex-plugin/plugin.json` — OpenAI Codex compatibility overlay
  - `package.json` + `index.mjs` + `lib.mjs` — OpenCode V2 server plugin (registers `visual-pr` skill and `/visual-pr` command)

## Install

### Universal (`npx skills add`)
```bash
npx skills add AlphaTechini/visual-pr
```

### Claude Code Plugin
```bash
claude plugin marketplace add AlphaTechini/visual-pr --sparse .claude-plugin plugins/visual-pr
claude plugin install visual-pr@visual-pr-marketplace
```

### OpenAI Codex Plugin
```bash
codex plugin marketplace add AlphaTechini/visual-pr --sparse .agents/plugins --sparse plugins/visual-pr
```
Then enable `visual-pr@visual-pr-marketplace` in the Codex / ChatGPT Plugins Directory or in `.codex/config.toml`:
```toml
[plugins."visual-pr@visual-pr-marketplace"]
enabled = true
```

### Antigravity Plugin
```bash
git clone --filter=blob:none --sparse https://github.com/AlphaTechini/visual-pr.git /tmp/visual-pr-src
cd /tmp/visual-pr-src && git sparse-checkout set plugins/visual-pr
cp -R plugins/visual-pr ~/.gemini/config/plugins/visual-pr
```
Or install as a skill via `npx skills add AlphaTechini/visual-pr` into `.agents/skills/visual-pr`.

### OpenCode Plugin & Skill
- **OpenCode V2 Server Plugin**:
  ```bash
  opencode plugin add 'github:AlphaTechini/visual-pr#main::path:plugins/visual-pr'
  ```
- **OpenCode Skill (`npx skills add`)**:
  ```bash
  npx skills add AlphaTechini/visual-pr
  ```
- **OpenCode HTTP Skill Catalog (`opencode.json`)**:
  ```json
  {
    "skills": [
      "https://raw.githubusercontent.com/AlphaTechini/visual-pr/main/skills/"
    ]
  }
  ```

## Prerequisites

- **Website mode**: Python 3, Node.js 20.11+, Git (for `--diff`), and a browser — **zero API keys required**.
- **Optional local MP4 video**: `ffmpeg` + Playwright (Chrome/Edge) or Remotion, paired with any approved external audio manifest or `--silent`.

## License & Attribution

Apache 2.0. Derived from Google LLC's `GoogleCloudPlatform/devrel-demos` (`agents/repo-walkthrough`, commit `aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7`). See `LICENSE` and `NOTICE`.

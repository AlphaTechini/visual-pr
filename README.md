# Visual PR

**Working code does not necessarily represent the correct implementation.**

Visual PR is an intent-first, model- and provider-agnostic code review visualizer
and optional scoped audio/video walkthrough pipeline, extending Google's
`repo-walkthrough` (forked from `GoogleCloudPlatform/devrel-demos` at commit
`aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7`, Apache 2.0).

It helps engineers evaluate five review questions before reading every line while
keeping exact full-diff access on demand:

1. **What was changed** (complete changed-path inventory, renames, deletions, tests, migrations, manifests, lockfiles, binaries, `.svelte`/`.sol`/`.proto`)
2. **Why it was changed** (intended engineering outcome)
3. **Why this implementation method was selected**
4. **What trade-offs and implications were introduced**
5. **Whether the implementation aligns with engineering intent** (`aligned`, `diverges`, `needs-verification`, `unknown` + explicit `author-stated` / `supported-inference` / `unknown` provenance)

Website mode runs **100% offline with zero Gemini or paid API keys**.

---

## Install Visual PR

### 1. Universal Agent Skill (`npx skills add`)

Works across **Claude Code**, **OpenAI Codex**, **Antigravity**, **OpenCode**, **Cursor**, and any [Agent Skills](https://agentskills.io)-compatible host:

```bash
npx skills add AlphaTechini/visual-pr
```

*(Discovers [`skills/visual-pr/SKILL.md`](./skills/visual-pr/SKILL.md) automatically and ignores unrelated upstream demo folders.)*

### 2. Claude Code Plugin

Register this repo's plugin marketplace (using `--sparse` to fetch only the ~450 KB plugin bundle) and install `visual-pr`:

```bash
claude plugin marketplace add AlphaTechini/visual-pr --sparse .claude-plugin plugins/visual-pr
claude plugin install visual-pr@visual-pr-marketplace
```

Invoke in Claude Code via `/visual-pr:visual-pr` or naturally ask Claude to create a Visual PR walkthrough.

### 3. OpenAI Codex Plugin

Add the repo marketplace (sparse checkout of `.agents/plugins` and `plugins/visual-pr`):

```bash
codex plugin marketplace add AlphaTechini/visual-pr --sparse .agents/plugins --sparse plugins/visual-pr
```

Then enable `visual-pr@visual-pr-marketplace` in the Codex / ChatGPT Plugins Directory or in `.codex/config.toml`:

```toml
[plugins."visual-pr@visual-pr-marketplace"]
enabled = true
```

### 4. Antigravity Plugin or Skill

- **As a skill (fastest)**: `npx skills add AlphaTechini/visual-pr` (installs into `.agents/skills/visual-pr`)
- **As a native plugin (`plugins/visual-pr/plugin.json`)**:
  ```bash
  git clone --filter=blob:none --sparse https://github.com/AlphaTechini/visual-pr.git /tmp/visual-pr-src
  cd /tmp/visual-pr-src && git sparse-checkout set plugins/visual-pr
  cp -R plugins/visual-pr ~/.gemini/config/plugins/visual-pr
  ```

### 5. OpenCode Plugin or Skill

- **OpenCode V2 Server Plugin** (registers `@visual-pr` skill and `/visual-pr` command):
  ```bash
  opencode plugin add 'github:AlphaTechini/visual-pr#main::path:plugins/visual-pr'
  ```
- **OpenCode Skill via `npx skills add`**:
  ```bash
  npx skills add AlphaTechini/visual-pr
  ```
- **OpenCode HTTP Skill Catalog** (`opencode.json` / `opencode.jsonc`, zero local copy):
  ```json
  {
    "skills": [
      "https://raw.githubusercontent.com/AlphaTechini/visual-pr/main/skills/"
    ]
  }
  ```

---

## Documentation, Demo & Source

- **Full Visual PR Documentation & CLI Usage**: [`agents/repo-walkthrough/README.md`](./agents/repo-walkthrough/README.md)
- **V1 Specification & Plan**: [`docs/code-review-visualizer-v1-spec.md`](./docs/code-review-visualizer-v1-spec.md) · [`docs/code-review-visualizer-v1-plan.md`](./docs/code-review-visualizer-v1-plan.md)
- **Real PR Demo Walkthrough**: [`agents/repo-walkthrough/examples/visual-pr-demo/`](./agents/repo-walkthrough/examples/visual-pr-demo/)
- **Published Skill Directory**: [`skills/visual-pr/`](./skills/visual-pr/) + [`skills/index.json`](./skills/index.json)
- **Multi-Host Plugin Bundle**: [`plugins/visual-pr/`](./plugins/visual-pr/) (kept in sync via `node agents/repo-walkthrough/scripts/sync_packages.mjs`)
- **Testing Guide**: [`agents/repo-walkthrough/TESTING.md`](./agents/repo-walkthrough/TESTING.md)

## Upstream Fork Notice

This repository is a fork of [GoogleCloudPlatform/devrel-demos](https://github.com/GoogleCloudPlatform/devrel-demos) (commit `aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7`). Unrelated upstream Google Cloud demo directories (`ai-ml/`, `app-dev/`, `codelabs/`, `containers/`, `data-analytics/`, `devops/`, `frameworks/`, `infrastructure/`, `languages/`, `other/`, `security/`) are preserved intact outside Visual PR's scope.

## License

All code in this repository is licensed under the Apache 2.0 License. See [LICENSE](./LICENSE) and [`plugins/visual-pr/NOTICE`](./plugins/visual-pr/NOTICE).

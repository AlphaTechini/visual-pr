#!/usr/bin/env node
/**
 * Copyright 2026 Google LLC
 * Modifications Copyright 2026 AlphaTechini (Visual PR V1 packaging)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Synchronizes the canonical Visual PR skill source
 * (`agents/repo-walkthrough/skills/repo-walkthrough/`) into the publishable
 * multi-host distribution targets at the repository root:
 *   - `skills/visual-pr/` (universal `npx skills add` + OpenCode HTTP catalog)
 *   - `skills/index.json` (OpenCode HTTP skill catalog manifest)
 *   - `plugins/visual-pr/skills/visual-pr/` (Claude Code, Codex, Antigravity, OpenCode plugin bundle)
 *   - `plugins/visual-pr/assets/logo.svg` & `plugins/visual-pr/LICENSE`
 *
 * Usage:
 *   node agents/repo-walkthrough/scripts/sync_packages.mjs
 *   node agents/repo-walkthrough/scripts/sync_packages.mjs --check
 */

import fs from "node:fs";
import path from "node:path";

const SCRIPT_DIR = import.meta.dirname;
const RW_ROOT = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(RW_ROOT, "../..");
const SRC_SKILL_DIR = path.join(RW_ROOT, "skills", "repo-walkthrough");
const SRC_LOGO = path.join(RW_ROOT, "assets", "logo.svg");
const SRC_LICENSE = path.join(REPO_ROOT, "LICENSE");

const SKILL_VERSION = "1.1.0";
const UPSTREAM_REF = "GoogleCloudPlatform/devrel-demos@aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7";

const SKILL_FILES = [
  "assets/index.tmpl",
  "references/data-schema.md",
  "scripts/build_walkthrough.mjs",
  "scripts/fetch_repo.py",
  "scripts/generate_live_audio.mjs",
  "scripts/render_video.mjs",
  "scripts/render_video.sh",
];

function transformSkillMd(raw) {
  let out = raw;
  out = out.replace(/^name:\s*repo-walkthrough$/m, "name: visual-pr");
  out = out.replace(
    /^metadata:\r?\n  author:\s*Google\r?\n  version:\s*"([^"]+)"$/m,
    [
      "license: Apache-2.0",
      "metadata:",
      "  author: AlphaTechini",
      `  version: "${SKILL_VERSION}"`,
      `  upstream: "${UPSTREAM_REF}"`,
    ].join("\n")
  );
  // Update skill-directory examples from repo-walkthrough -> visual-pr
  out = out.replaceAll("/skills/repo-walkthrough", "/skills/visual-pr");
  out = out.replaceAll("skills/repo-walkthrough", "skills/visual-pr");
  return out;
}

function buildExpectedFiles() {
  const expected = new Map();
  const srcSkillMd = fs.readFileSync(path.join(SRC_SKILL_DIR, "SKILL.md"), "utf8");
  const visualPrSkillMd = Buffer.from(transformSkillMd(srcSkillMd), "utf8");
  const logoBuf = fs.readFileSync(SRC_LOGO);
  const licenseBuf = fs.readFileSync(SRC_LICENSE);

  const skillTargets = [
    path.join(REPO_ROOT, "skills", "visual-pr"),
    path.join(REPO_ROOT, "plugins", "visual-pr", "skills", "visual-pr"),
  ];

  for (const targetRoot of skillTargets) {
    expected.set(path.join(targetRoot, "SKILL.md"), { content: visualPrSkillMd, mode: 0o644 });
    expected.set(path.join(targetRoot, "assets", "logo.svg"), { content: logoBuf, mode: 0o644 });
    for (const rel of SKILL_FILES) {
      const srcPath = path.join(SRC_SKILL_DIR, rel);
      const st = fs.statSync(srcPath);
      expected.set(path.join(targetRoot, rel), {
        content: fs.readFileSync(srcPath),
        mode: st.mode & 0o777,
      });
    }
  }

  // OpenCode HTTP Skill Catalog index (`skills/index.json`)
  const catalogFiles = [
    "SKILL.md",
    "assets/logo.svg",
    ...SKILL_FILES,
  ].sort();
  const catalogJson = JSON.stringify(
    {
      skills: [
        {
          name: "visual-pr",
          version: SKILL_VERSION,
          files: catalogFiles,
        },
      ],
    },
    null,
    2
  ) + "\n";
  expected.set(path.join(REPO_ROOT, "skills", "index.json"), {
    content: Buffer.from(catalogJson, "utf8"),
    mode: 0o644,
  });

  // Plugin root shared assets & Apache 2.0 license
  expected.set(path.join(REPO_ROOT, "plugins", "visual-pr", "assets", "logo.svg"), {
    content: logoBuf,
    mode: 0o644,
  });
  expected.set(path.join(REPO_ROOT, "plugins", "visual-pr", "LICENSE"), {
    content: licenseBuf,
    mode: 0o644,
  });

  return expected;
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const expected = buildExpectedFiles();
  const drifted = [];

  for (const [absPath, { content, mode }] of expected.entries()) {
    const rel = path.relative(REPO_ROOT, absPath);
    if (checkOnly) {
      if (!fs.existsSync(absPath)) {
        drifted.push(`missing: ${rel}`);
      } else {
        const actual = fs.readFileSync(absPath);
        if (!actual.equals(content)) {
          drifted.push(`out-of-sync: ${rel}`);
        }
      }
    } else {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content);
      try {
        fs.chmodSync(absPath, mode);
      } catch {
        // Ignore chmod errors on platforms/filesystems without POSIX modes
      }
    }
  }

  if (checkOnly) {
    if (drifted.length) {
      console.error("❌ Packaged Visual PR skill files are out of sync:\n  - " + drifted.join("\n  - "));
      console.error("Run: node agents/repo-walkthrough/scripts/sync_packages.mjs");
      process.exit(1);
    }
    console.log(`✅ All ${expected.size} packaged Visual PR files are in sync.`);
    return;
  }

  console.log(`✅ Synced ${expected.size} files into skills/visual-pr/ and plugins/visual-pr/.`);
}

main();

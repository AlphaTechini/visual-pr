#!/usr/bin/env node
/**
 * Copyright 2026 AlphaTechini
 * Derived from GoogleCloudPlatform/devrel-demos (agents/repo-walkthrough, Apache 2.0)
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
 * Regression & schema validation tests for Visual PR multi-host packaging:
 *   1. `skills/visual-pr/` (`npx skills add` + OpenCode HTTP catalog `skills/index.json`)
 *   2. Claude Code plugin & marketplace (`.claude-plugin/marketplace.json`, `plugins/visual-pr/.claude-plugin/plugin.json`)
 *   3. OpenAI Codex plugin & marketplace (`.agents/plugins/marketplace.json`, `plugins/visual-pr/.codex-plugin/plugin.json`, portable `plugins/visual-pr/plugin.json`)
 *   4. Antigravity plugin (`plugins/visual-pr/plugin.json`)
 *   5. OpenCode server plugin (`plugins/visual-pr/package.json`, `index.mjs`, `lib.mjs`)
 *   6. Isolated standalone execution of `skills/visual-pr/` and `plugins/visual-pr/`
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const RW_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(RW_ROOT, "../..");
const PLUGIN_DIR = path.join(REPO_ROOT, "plugins", "visual-pr");
const SKILL_DIR = path.join(REPO_ROOT, "skills", "visual-pr");

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function walkDir(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      acc.push({ full, isSymlink: true, size: 0 });
    } else if (entry.isDirectory()) {
      walkDir(full, acc);
    } else {
      acc.push({ full, isSymlink: false, size: fs.statSync(full).size });
    }
  }
  return acc;
}

test("sync_packages.mjs --check passes with zero drift across skills/visual-pr and plugins/visual-pr", () => {
  const res = spawnSync(
    process.execPath,
    [path.join(RW_ROOT, "scripts", "sync_packages.mjs"), "--check"],
    { cwd: REPO_ROOT, encoding: "utf8" }
  );
  assert.equal(res.status, 0, `sync_packages --check failed:\n${res.stdout}\n${res.stderr}`);
});

test("skills/visual-pr/SKILL.md and OpenCode HTTP catalog skills/index.json satisfy Agent Skills & OpenCode rules", () => {
  const skillMdPath = path.join(SKILL_DIR, "SKILL.md");
  const skillMd = fs.readFileSync(skillMdPath, "utf8");
  assert.match(skillMd, /^---\r?\nname:\s*visual-pr\r?\n/, "Frontmatter name must be visual-pr");
  assert.match(skillMd, /^license:\s*Apache-2\.0$/m, "Frontmatter must declare Apache-2.0 license");
  assert.match(skillMd, /author:\s*AlphaTechini/, "Metadata author must be AlphaTechini");
  assert.ok(!skillMd.includes(";"), "Published SKILL.md must preserve zero-semicolon command hygiene");

  const catalog = readJson(path.join(REPO_ROOT, "skills", "index.json"));
  assert.ok(Array.isArray(catalog.skills) && catalog.skills.length === 1);
  const entry = catalog.skills[0];
  assert.equal(entry.name, "visual-pr");
  assert.ok(typeof entry.version === "string" && entry.version.length > 0);
  assert.ok(entry.files.includes("SKILL.md"));
  for (const rel of entry.files) {
    assert.ok(!rel.startsWith("/") && !rel.includes(".."), `Unsafe relative catalog path: ${rel}`);
    assert.ok(fs.existsSync(path.join(SKILL_DIR, rel)), `Catalog lists missing file: ${rel}`);
  }
});

test("Claude Code marketplace.json and plugin.json follow official CC validation rules (zero warnings, safe size, zero symlinks)", () => {
  const marketplace = readJson(path.join(REPO_ROOT, ".claude-plugin", "marketplace.json"));
  const ccPlugin = readJson(path.join(PLUGIN_DIR, ".claude-plugin", "plugin.json"));

  assert.match(marketplace.name, /^[a-z0-9][a-z0-9._-]*$/);
  assert.ok(marketplace.owner?.name, "marketplace owner.name required");
  assert.ok(marketplace.description, "marketplace description avoids CC validation warning");
  assert.equal(marketplace.plugins.length, 1);

  const entry = marketplace.plugins[0];
  assert.equal(entry.name, ccPlugin.name, "marketplace entry name must match plugin.json name");
  assert.equal(entry.source, "./plugins/visual-pr");
  assert.ok(entry.source.startsWith("./") && !entry.source.includes(".."));
  assert.equal(entry.version, undefined, "Omit version in marketplace entry when plugin.json declares version to avoid CC override warning");

  assert.equal(ccPlugin.name, "visual-pr");
  assert.equal(ccPlugin.license, "Apache-2.0");
  assert.equal(ccPlugin.skills, undefined, "Default skills/ directory is auto-scanned by Claude Code");
  assert.ok(ccPlugin.icon.startsWith("./") && fs.existsSync(path.join(PLUGIN_DIR, ccPlugin.icon)));
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, "skills", "visual-pr", "SKILL.md")));

  // Ensure self-contained plugin bundle has zero symlinks and stays tiny (<< 256 MiB CC cap)
  const files = walkDir(PLUGIN_DIR);
  const symlinks = files.filter((f) => f.isSymlink);
  assert.equal(symlinks.length, 0, `Plugin bundle must not contain symlinks: ${symlinks.map((s) => s.full)}`);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  assert.ok(totalBytes < 5 * 1024 * 1024, `Plugin bundle unexpectedly large: ${totalBytes} bytes`);
});

test("OpenAI Codex marketplace, compatibility overlay, and portable Antigravity/Agent Plugins manifest are valid", () => {
  const codexMarket = readJson(path.join(REPO_ROOT, ".agents", "plugins", "marketplace.json"));
  const portable = readJson(path.join(PLUGIN_DIR, "plugin.json"));
  const codexOverlay = readJson(path.join(PLUGIN_DIR, ".codex-plugin", "plugin.json"));

  assert.equal(codexMarket.name, "visual-pr-marketplace");
  assert.equal(codexMarket.plugins.length, 1);
  const mEntry = codexMarket.plugins[0];
  assert.equal(mEntry.name, "visual-pr");
  assert.equal(mEntry.source?.source, "local");
  assert.equal(mEntry.source?.path, "./plugins/visual-pr");
  assert.ok(fs.existsSync(path.resolve(REPO_ROOT, mEntry.source.path)));
  assert.equal(mEntry.policy?.installation, "AVAILABLE");
  assert.equal(mEntry.policy?.authentication, "ON_INSTALL");

  assert.equal(portable.name, "visual-pr");
  assert.equal(portable.license, "Apache-2.0");
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, portable.logo)));
  assert.ok(Array.isArray(portable.suggestedPrompts) && portable.suggestedPrompts.length >= 2);

  assert.equal(codexOverlay.name, "visual-pr");
  assert.equal(codexOverlay.skills, "./skills/");
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, codexOverlay.skills)));
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, codexOverlay.interface.logo)));
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, "LICENSE")));
  assert.ok(fs.existsSync(path.join(PLUGIN_DIR, "NOTICE")));
});

test("OpenCode server plugin package.json, syntax, and skill/command registration work against mock SDK", async () => {
  const pkg = readJson(path.join(PLUGIN_DIR, "package.json"));
  assert.equal(pkg.type, "module");
  assert.equal(pkg.exports["."], "./index.mjs");
  assert.equal(pkg.exports["./server"], "./index.mjs");
  assert.ok(pkg.peerDependencies?.["@opencode/plugin"]);
  for (const f of pkg.files) {
    assert.ok(fs.existsSync(path.join(PLUGIN_DIR, f)), `package.json files entry missing: ${f}`);
  }

  // Syntax check index.mjs without requiring @opencode/plugin to be installed in this VM
  const syntaxRes = spawnSync(process.execPath, ["--check", path.join(PLUGIN_DIR, "index.mjs")], {
    encoding: "utf8",
  });
  assert.equal(syntaxRes.status, 0, `index.mjs syntax check failed:\n${syntaxRes.stderr}`);

  const { createVisualPrPlugin, loadBundledVisualPrSkill } = await import(
    path.join(PLUGIN_DIR, "lib.mjs")
  );
  const bundled = loadBundledVisualPrSkill();
  assert.equal(bundled.id, "visual-pr");
  assert.match(bundled.description, /Visual PR/i);
  assert.ok(!bundled.content.startsWith("---"), "Frontmatter must be stripped from skill body");
  assert.ok(fs.existsSync(bundled.path));

  const mockSdk = {
    Plugin: { define: (def) => def },
    Skill: {
      ID: { make: (v) => `id:${v}` },
      Name: { make: (v) => `name:${v}` },
      Info: { fields: { path: { make: (v) => `path:${v}` } } },
    },
  };
  const pluginDef = createVisualPrPlugin(mockSdk);
  assert.equal(pluginDef.id, "visual-pr");

  const addedSkills = [];
  const addedCommands = [];
  const promptsSent = [];
  const mockCtx = {
    skill: {
      transform: async (cb) =>
        cb({
          get: () => undefined,
          add: (entry) => addedSkills.push(entry),
          update: () => {},
        }),
    },
    command: {
      transform: async (cb) => cb({ add: (cmd) => addedCommands.push(cmd) }),
    },
    session: {
      prompt: async (payload) => promptsSent.push(payload),
    },
  };

  await pluginDef.setup(mockCtx);
  assert.equal(addedSkills.length, 1);
  assert.equal(addedSkills[0].id, "id:visual-pr");
  assert.equal(addedSkills[0].path, `path:${bundled.path}`);
  assert.equal(addedCommands.length, 1);
  assert.equal(addedCommands[0].name, "visual-pr");

  await addedCommands[0].execute({
    sessionID: "sess-1",
    prompt: { text: "main...HEAD" },
    delivery: "steer",
  });
  assert.equal(promptsSent.length, 1);
  assert.match(promptsSent[0].text, /@visual-pr/);
  assert.match(promptsSent[0].text, /main\.\.\.HEAD/);
});

test("Isolated copies of skills/visual-pr and plugins/visual-pr build an offline Visual PR site with zero keys", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "visual-pr-pkg-e2e-"));
  try {
    const isolatedSkill = path.join(tmpRoot, "standalone-skill");
    const isolatedPlugin = path.join(tmpRoot, "standalone-plugin");
    fs.cpSync(SKILL_DIR, isolatedSkill, { recursive: true });
    fs.cpSync(PLUGIN_DIR, isolatedPlugin, { recursive: true });

    const sampleData = path.join(RW_ROOT, "examples", "visual-pr-demo", "data.js");

    for (const [label, scriptPath] of [
      ["skills/visual-pr", path.join(isolatedSkill, "scripts", "build_walkthrough.mjs")],
      [
        "plugins/visual-pr",
        path.join(isolatedPlugin, "skills", "visual-pr", "scripts", "build_walkthrough.mjs"),
      ],
    ]) {
      const outDir = path.join(tmpRoot, `out-${label.replace(/\W+/g, "-")}`);
      const res = spawnSync(
        process.execPath,
        [scriptPath, "--data", sampleData, "--out-dir", outDir, "--mode", "website"],
        {
          cwd: tmpRoot,
          env: { PATH: process.env.PATH, HOME: tmpRoot },
          encoding: "utf8",
        }
      );
      assert.equal(res.status, 0, `${label} isolated build failed:\n${res.stdout}\n${res.stderr}`);
      const builtHtml = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
      assert.ok(builtHtml.includes("window.__VISUAL_PR_API__"), `${label} missing V1 viewer runtime`);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

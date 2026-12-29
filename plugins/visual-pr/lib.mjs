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
 * Zero-dependency helpers for the Visual PR OpenCode server plugin.
 */

import fs from "node:fs";
import path from "node:path";

const PLUGIN_ROOT = import.meta.dirname;
export const DEFAULT_SKILL_MD_PATH = path.join(PLUGIN_ROOT, "skills", "visual-pr", "SKILL.md");

export function parseSkillMarkdown(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return {
      description:
        "Generate an intent-first Visual PR code review and interactive architecture walkthrough website.",
      body: raw.trim(),
    };
  }
  const frontmatter = match[1];
  const body = match[2].trim();
  const descMatch = frontmatter.match(/^description:\s*(?:>-?\s*\r?\n((?:  .*\r?\n?)+)|(.+))$/m);
  let description =
    "Generate an intent-first Visual PR code review and interactive architecture walkthrough website.";
  if (descMatch) {
    description = (descMatch[1] || descMatch[2] || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(" ");
  }
  return { description, body };
}

export function loadBundledVisualPrSkill(skillMdPath = DEFAULT_SKILL_MD_PATH) {
  const raw = fs.readFileSync(skillMdPath, "utf8");
  const { description, body } = parseSkillMarkdown(raw);
  return {
    id: "visual-pr",
    name: "Visual PR",
    description,
    path: skillMdPath,
    content: body,
  };
}

export function createVisualPrPlugin(sdk, skillMdPath = DEFAULT_SKILL_MD_PATH) {
  const skillData = loadBundledVisualPrSkill(skillMdPath);
  const SkillApi = sdk.Skill;

  return sdk.Plugin.define({
    id: "visual-pr",
    async setup(ctx) {
      await ctx.skill.transform((editor) => {
        const entry = {
          id: SkillApi?.ID?.make ? SkillApi.ID.make(skillData.id) : skillData.id,
          name: SkillApi?.Name?.make ? SkillApi.Name.make(skillData.name) : skillData.name,
          description: skillData.description,
          path: SkillApi?.Info?.fields?.path?.make
            ? SkillApi.Info.fields.path.make(skillData.path)
            : skillData.path,
          content: skillData.content,
        };
        if (editor.get && editor.get(skillData.id)) {
          editor.update(skillData.id, (existing) => {
            existing.name = entry.name;
            existing.description = entry.description;
            existing.path = entry.path;
            existing.content = entry.content;
          });
        } else {
          editor.add(entry);
        }
      });

      await ctx.command.transform((editor) => {
        editor.add({
          name: "visual-pr",
          description:
            "Generate an intent-first Visual PR code review and architecture walkthrough for a diff, PR, or repo.",
          execute: async ({ sessionID, prompt, delivery }) => {
            const extra = (prompt?.text || "").trim();
            const instruction = extra
              ? `Use the @visual-pr skill to create an intent-first Visual PR walkthrough for: ${extra}`
              : "Use the @visual-pr skill to create an intent-first Visual PR walkthrough for the current Git diff or repository.";
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              text: instruction,
              delivery,
            });
          },
        });
      });
    },
  });
}

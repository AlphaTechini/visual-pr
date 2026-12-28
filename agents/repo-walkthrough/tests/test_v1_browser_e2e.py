#!/usr/bin/env python3
# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Headless Chrome E2E tests for Visual PR V1 interactive viewer features.

Uses Python Playwright + installed Google Chrome/Chromium to verify:
  1. Large diff expansion (inline >300-line paginated diff AND externalized diffs/*.json artifact)
  2. Progressive graph expansion & collapse with cycles, shared descendants, and unrelated nodes
  3. Branch & manual group scope selection, exact file counts, unrelated-node exclusion, and scoped media handoff
  4. Intent-first explanations, provenance/alignment badges, Quick/Detailed toggle, prepared relationships, and Coverage inventory
  5. XSS escaping across all V1 review fields
  6. Desktop (1440x900), Mobile (390x844, 360x640), existing keyboard/step controls, and ?video=1 layout guarantees
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
SKILL_SCRIPTS_DIR = REPO_ROOT / "skills" / "repo-walkthrough" / "scripts"


def _find_chrome_executable() -> str | None:
  for candidate in (
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      shutil.which("google-chrome"),
      shutil.which("chromium"),
  ):
    if candidate and os.path.exists(candidate):
      return candidate
  return None


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
  def log_message(self, format: str, *args: object) -> None:
    del format, args


def _start_server(root: pathlib.Path):
  handler = functools.partial(_QuietHandler, directory=str(root))
  server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
  port = server.server_address[1]
  thread = threading.Thread(target=server.serve_forever, daemon=True)
  thread.start()
  return server, f"http://127.0.0.1:{port}"


def _build_v1_fixture_site(out_dir: pathlib.Path) -> pathlib.Path:
  """Builds a rich V1 fixture site with cycles, shared descendants, unrelated node, long diff, external diff artifact, coverage, and XSS payloads."""
  long_lines = ["@@ -1,3 +1,320 @@"] + [
      f"+const item_{i} = 'line_{i}_payload';" for i in range(320)
  ]
  long_patch = "\n".join(long_lines)

  ext_patch = "@@ -1,2 +1,4 @@\n-old_ext_line()\n+new_ext_line()\n+external_artifact_sentinel_999()\n"
  diffs_dir = out_dir / "diffs"
  diffs_dir.mkdir(parents=True, exist_ok=True)
  (diffs_dir / "node_b.json").write_text(
      json.dumps(
          {
              "schemaVersion": "visual-pr.diff-artifact.v1",
              "path": "src/service_b.py",
              "status": "modified",
              "added": 2,
              "deleted": 1,
              "hunkCount": 1,
              "fullPatchLines": 4,
              "patch": ext_patch,
          },
          indent=2,
      ),
      encoding="utf-8",
  )

  # Graph topology:
  #   A -> B, A -> C
  #   B -> D, C -> D   (shared diamond descendant D)
  #   D -> A           (cycle back to A)
  #   U                (completely unrelated node)
  data = {
      "repo": "example/visual-pr-fixture",
      "branch": "feat/auth-v1",
      "diffRange": "main...feat/auth-v1",
      "title": "PR #42 · Auth Guard & Session Store",
      "subtitle": "Intent-first Visual PR V1 browser E2E fixture",
      "reviewMeta": {
          "mode": "pr-review",
          "provenance": {
              "requestedRange": "main...feat/auth-v1",
              "comparisonMode": "three-dot",
              "baseRef": "main",
              "headRef": "feat/auth-v1",
              "baseSha": "1" * 40,
              "headSha": "2" * 40,
              "mergeBaseSha": "1" * 40,
              "includesWorkingTree": False,
              "dirtyWorkingTree": True,
          },
          "intent": {
              "objective": "Require verified tokens on admin routes without breaking existing session cookies.",
              "summary": "Enforces token verification in `guard_a.py`, but uses inline check rather than shared middleware.",
              "provenance": "author-stated",
              "alignment": "diverges",
              "alignmentNote": "Author plan specified shared middleware; implementation used route-level check.",
          },
          "tradeoffs": [
              "Inline check is low-risk for this endpoint but risks drift across future admin routes."
          ],
          "findings": [
              {
                  "title": "Unverified token bypass closed",
                  "severity": "high",
                  "verified": True,
                  "evidence": "src/guard_a.py:12",
                  "detail": "Added `verify_token()` before `is_admin` check.",
              },
              {
                  "title": "Potential cache stampede",
                  "severity": "low",
                  "verified": False,
                  "detail": "Needs load test verification.",
              },
          ],
          "coverage": {
              "totalChanged": 8,
              "collected": 8,
              "examined": 6,
              "visualized": 5,
              "skipped": 1,
              "unsupported": 2,
              "fullyReviewed": False,
              "inventory": [
                  {"path": "src/guard_a.py", "status": "modified", "category": "source", "disposition": "examined", "visualized": True, "added": 320, "deleted": 1},
                  {"path": "src/service_b.py", "status": "renamed", "previousPath": "src/old_b.py", "category": "source", "disposition": "examined", "visualized": True, "added": 2, "deleted": 1},
                  {"path": "src/service_c.py", "status": "modified", "category": "source", "disposition": "examined", "visualized": True, "added": 4, "deleted": 2},
                  {"path": "src/store_d.py", "status": "modified", "category": "source", "disposition": "examined", "visualized": True, "added": 6, "deleted": 0},
                  {"path": "src/unrelated_u.py", "status": "modified", "category": "source", "disposition": "examined", "visualized": True, "added": 1, "deleted": 1},
                  {"path": "migrations/004_roles.sql", "status": "added", "category": "migration", "disposition": "skipped", "visualized": False, "added": 10, "deleted": 0, "fullPatch": "@@ -0,0 +1,2 @@\n+ALTER TABLE users ADD COLUMN role TEXT;\n"},
                  {"path": "package-lock.json", "status": "modified", "category": "lockfile", "disposition": "unsupported", "visualized": False, "reason": "Deferred lockfile"},
                  {"path": "assets/icon.png", "status": "added", "category": "binary", "isBinary": True, "disposition": "unsupported", "visualized": False, "reason": "Binary file"},
              ],
          },
      },
      "layers": [
          {"id": "entry", "name": "Auth Entry", "color": "#4285F4", "accent": "#8AB4F8", "bg": "rgba(66, 133, 244, 0.08)"},
          {"id": "engine", "name": "Services", "color": "#FBBC04", "accent": "#FDD663", "bg": "rgba(251, 188, 4, 0.08)"},
          {"id": "capabilities", "name": "State & Other", "color": "#34A853", "accent": "#81C995", "bg": "rgba(52, 168, 83, 0.08)"},
      ],
      "nodes": [
          {
              "id": "A",
              "label": "guard_a.py",
              "sub": "Auth Guard Entry",
              "path": "src/guard_a.py",
              "layer": "entry",
              "lines": 340,
              "x": 260, "y": 26, "w": 240, "h": 58,
              "diff": {
                  "status": "modified",
                  "added": 320,
                  "deleted": 1,
                  "hunkCount": 1,
                  "fullPatchLines": 321,
                  "fullPatch": long_patch,
                  "impactSignals": ["auth/authorization/security path", "low-volume high-impact change"],
              },
              "impact": {"level": "high", "signals": ["auth/security", "public API"]},
              "intent": {
                  "outcome": "Block unverified admin requests <img src=x onerror='window.__vprXss=1'>",
                  "chosenMethod": "Inline guard check before dispatching to services",
                  "tradeoffs": "Fast local fix, duplicates guard check if more routes are added",
                  "alignment": "diverges",
                  "alignmentNote": "Differs from middleware plan",
                  "provenance": "author-stated",
                  "evidence": ["src/guard_a.py:12"],
              },
              "role": "Validates bearer tokens and dispatches to `service_b.py` and `service_c.py`.",
              "snippet": "@@ -1,3 +1,5 @@\n+const item_0 = 'line_0_payload';\n+const item_1 = 'line_1_payload';",
          },
          {
              "id": "B",
              "label": "service_b.py",
              "sub": "Billing Service B",
              "path": "src/service_b.py",
              "layer": "engine",
              "lines": 80,
              "x": 205, "y": 150, "w": 215, "h": 58,
              "diff": {
                  "status": "renamed",
                  "previousPath": "src/old_b.py",
                  "added": 2,
                  "deleted": 1,
                  "hunkCount": 1,
                  "fullPatchLines": 4,
                  "artifact": "diffs/node_b.json",
              },
              "intent": {
                  "outcome": "Forward verified claims to store",
                  "chosenMethod": "Pass claim struct directly",
                  "provenance": "supported-inference",
                  "alignment": "aligned",
              },
              "role": "Processes billing actions and writes to `store_d.py`.",
              "snippet": "@@ -1,2 +1,3 @@\n-old_ext_line()\n+new_ext_line()",
          },
          {
              "id": "C",
              "label": "service_c.py",
              "sub": "Audit Service C",
              "path": "src/service_c.py",
              "layer": "engine",
              "lines": 65,
              "x": 495, "y": 150, "w": 215, "h": 58,
              "diff": {"status": "modified", "added": 4, "deleted": 2},
              "intent": {"outcome": "Log audit events", "chosenMethod": "Sync write", "provenance": "unknown"},
              "role": "Records audit events in `store_d.py`.",
              "snippet": "def audit(): pass",
          },
          {
              "id": "D",
              "label": "store_d.py",
              "sub": "Shared Session Store",
              "path": "src/store_d.py",
              "layer": "capabilities",
              "lines": 110,
              "x": 260, "y": 274, "w": 240, "h": 58,
              "diff": {"status": "modified", "added": 6, "deleted": 0},
              "role": "Shared persistence layer referenced by both B and C, with callback cycle back to A.",
              "snippet": "class SessionStore: pass",
          },
          {
              "id": "U",
              "label": "unrelated_u.py",
              "sub": "Unrelated Utility",
              "path": "src/unrelated_u.py",
              "layer": "capabilities",
              "lines": 30,
              "x": 640, "y": 274, "w": 240, "h": 58,
              "diff": {"status": "modified", "added": 1, "deleted": 1},
              "role": "Completely unrelated helper file outside the auth branch.",
              "snippet": "def noop(): return None",
          },
      ],
      "edges": [
          {
              "id": "A>B", "from": "A", "to": "B",
              "label": "dispatches billing",
              "directionLabel": "calls verify_and_bill()",
              "detail": "`guard_a.py` invokes `service_b.py` after token validation.",
              "whatFlows": "Verified user claims object",
              "whyItMatters": "Guarantees unauthenticated requests never hit billing.",
              "evidence": {"sourceFile": "src/guard_a.py", "line": 14, "quote": "service_b.handle(claims)", "verified": True},
          },
          {
              "id": "A>C", "from": "A", "to": "C",
              "label": "logs access",
              "detail": "`guard_a.py` notifies `service_c.py`.",
              "uncertain": True,
              "verified": False,
          },
          {"id": "B>D", "from": "B", "to": "D", "label": "persists billing", "detail": "`service_b.py` writes records to `store_d.py`."},
          {"id": "C>D", "from": "C", "to": "D", "label": "persists audit", "detail": "`service_c.py` writes audit logs to `store_d.py`."},
          {"id": "D>A", "from": "D", "to": "A", "label": "revocation callback", "detail": "Cycle edge: `store_d.py` signals token revocation back to `guard_a.py`."},
      ],
      "walkthrough": [
          {
              "step": 1,
              "title": "Auth Guard Entry: `guard_a.py`",
              "focusNode": "A",
              "activeNodes": ["A", "B", "C", "D"],
              "activeEdges": ["A>B", "A>C", "B>D", "C>D"],
              "cues": [
                  {"at": 0.0, "phrase": "guard a.py validates tokens", "nodes": ["A"], "focus": "A"},
                  {"at": 0.39, "phrase": "before service b.py runs", "nodes": ["B"], "focus": "B"},
              ],
              "summary": "Quick summary for `guard_a.py` protecting downstream services.",
              "detailedSummary": "Detailed summary explaining why inline validation was chosen in `guard_a.py` and how it diverges from middleware.",
              "intent": "Block unverified tokens at the entry guard.",
              "narration": "guard a.py validates tokens before service b.py runs and persists state.",
          },
          {
              "step": 2,
              "title": "Shared Store: `store_d.py`",
              "focusNode": "D",
              "activeNodes": ["B", "C", "D"],
              "activeEdges": ["B>D", "C>D"],
              "cues": [{"at": 0.0, "nodes": ["D"], "focus": "D"}],
              "summary": "Both services converge on `store_d.py`.",
              "narration": "Both services write to store d.py.",
          },
      ],
  }

  data_js = out_dir / "data.js"
  data_js.write_text(f"window.WALKTHROUGH_DATA = {json.dumps(data, indent=2)};\n", encoding="utf-8")
  subprocess.run(
      [
          "node",
          str(SKILL_SCRIPTS_DIR / "build_walkthrough.mjs"),
          "--data",
          str(data_js),
          "--out-dir",
          str(out_dir),
          "--mode",
          "website",
      ],
      check=True,
      capture_output=True,
      text=True,
  )
  return out_dir


class TestV1BrowserE2E(unittest.TestCase):
  def test_v1_interactive_viewer_desktop_mobile_and_video_mode(self) -> None:
    chrome = _find_chrome_executable()
    if not chrome:
      self.skipTest("Chrome/Chromium executable not found")

    with tempfile.TemporaryDirectory(prefix="vpr-e2e-") as tmp:
      site_dir = _build_v1_fixture_site(pathlib.Path(tmp))
      server, base_url = _start_server(site_dir)
      try:
        with sync_playwright() as p:
          browser = p.chromium.launch(executable_path=chrome, headless=True)
          try:
            # --- 1. Desktop (1440x900) full interactive V1 workflow ---
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page_errors: list[str] = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(f"{base_url}/index.html", wait_until="networkidle")
            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")

            # XSS check on intent.outcome
            self.assertEqual(page.evaluate("Boolean(window.__vprXss)"), False)
            insp_html = page.inner_html("#inspector")
            self.assertIn("&lt;img", insp_html)
            self.assertIn("Author-stated", insp_html)
            self.assertIn("Diverges", insp_html)

            # Quick -> Detailed presentation toggle
            self.assertIn("Quick summary", page.text_content("#stepDesc") or "")
            page.click("#viewModeBtn")
            self.assertIn("Detailed summary", page.text_content("#stepDesc") or "")
            self.assertIn("Trade-offs", page.text_content("#inspector") or "")

            # Deterministic full-diff expansion & pagination on Node A (321 lines, zero AI call)
            page.click("#vprToggleFullDiffBtn")
            box_paginated = page.text_content("#inspector pre.code-box") or ""
            self.assertIn("line_0_payload", box_paginated)
            self.assertIn("line_248_payload", box_paginated)
            self.assertNotIn("line_319_payload", box_paginated)
            page.click("#vprAllDiffBtn")
            box_all = page.text_content("#inspector pre.code-box") or ""
            self.assertIn("line_319_payload", box_all)
            page.click("#vprToggleFullDiffBtn")
            self.assertNotIn("line_319_payload", page.text_content("#inspector pre.code-box") or "")

            # Prepared relationship details & Uncertain badge visible without AI call
            rel_text = page.text_content('[data-vpr-relationships="1"]') or ""
            self.assertIn("Uncertain", rel_text)
            self.assertIn("Verified user claims object", rel_text)

            # On-demand externalized JSON diff artifact expansion on Node B (plus rename provenance)
            page.locator(".node-group").nth(1).click()
            self.assertIn("src/old_b.py", page.text_content("#inspector") or "")
            page.click("#vprToggleFullDiffBtn")
            page.wait_for_function(
                "() => (document.querySelector('#inspector pre.code-box')?.textContent || '').includes('external_artifact_sentinel_999')"
            )

            # Progressive graph expansion & collapse with cycle (D -> A) and shared diamond descendant (B->D, C->D)
            page.locator(".node-group").nth(0).click()  # select A
            page.click("#vprExpandOutBtn")  # expand A -> reveals B, C
            st1 = page.evaluate("window.__VISUAL_PR_API__.getState().explore")
            self.assertTrue(st1["active"])
            self.assertEqual(set(st1["revealedNodes"]), {"A", "B", "C"})
            self.assertNotIn("U", st1["revealedNodes"])

            # Expand B -> reveals D; expand C -> also reaches shared D
            page.evaluate("window.__VISUAL_PR_API__.expandNodeInExplore('B', 'outgoing')")
            page.evaluate("window.__VISUAL_PR_API__.expandNodeInExplore('C', 'outgoing')")
            st2 = page.evaluate("window.__VISUAL_PR_API__.getState().explore")
            self.assertEqual(set(st2["revealedNodes"]), {"A", "B", "C", "D"})

            # Expand D (cycle edge D -> A) -> must terminate without error or duplicate
            page.evaluate("window.__VISUAL_PR_API__.expandNodeInExplore('D', 'outgoing')")
            st_cyc = page.evaluate("window.__VISUAL_PR_API__.getState().explore")
            self.assertEqual(set(st_cyc["revealedNodes"]), {"A", "B", "C", "D"})

            # Collapse B -> shared descendant D MUST stay visible via C!
            page.evaluate("window.__VISUAL_PR_API__.collapseNodeInExplore('B', 'outgoing')")
            st3 = page.evaluate("window.__VISUAL_PR_API__.getState().explore")
            self.assertIn("D", st3["revealedNodes"])

            # Collapse C -> now D is no longer reachable from remaining active expansions, collapses cleanly while A, B, C stay!
            page.evaluate("window.__VISUAL_PR_API__.collapseNodeInExplore('C', 'outgoing')")
            st4 = page.evaluate("window.__VISUAL_PR_API__.getState().explore")
            self.assertNotIn("D", st4["revealedNodes"])
            self.assertEqual(set(st4["revealedNodes"]), {"A", "B", "C"})

            # Reset explore returns to full overview cleanly
            page.evaluate("window.__VISUAL_PR_API__.resetExplore()")
            self.assertFalse(page.evaluate("window.__VISUAL_PR_API__.getState().explore.active"))

            # Branch selection from A: cycle-safe, deduplicates shared D, excludes unrelated U
            page.locator(".node-group").nth(0).click()
            page.click("#vprSelectBranchBtn")
            scope_state = page.evaluate("window.__VISUAL_PR_API__.getState().scope")
            self.assertEqual(scope_state["mode"], "branch")
            self.assertEqual(scope_state["nodeIds"], ["A", "B", "C", "D"])
            self.assertNotIn("U", scope_state["nodeIds"])
            self.assertTrue(len(scope_state["cycleEdges"]) >= 1)

            # Scope preview & manual host handoff request (strictly excludes unrelated_u.py)
            preview_text = page.text_content('[data-vpr-scope-preview="1"]') or ""
            self.assertIn("4 of 5 files", preview_text)
            self.assertIn("Excluded unrelated files: 1", preview_text)
            page.click("#vprPrepAudioBtn")
            prompt_text = page.text_content("#vprHandoffPrompt") or ""
            json_text = page.text_content("#vprHandoffJson") or ""
            self.assertIn("src/guard_a.py", prompt_text)
            self.assertIn("src/store_d.py", prompt_text)
            self.assertNotIn("src/unrelated_u.py", prompt_text)
            self.assertIn("comfortable medium-to-low", prompt_text)
            req_payload = json.loads(json_text)
            self.assertEqual(req_payload["schemaVersion"], "visual-pr.media-request.v1")
            self.assertEqual(req_payload["scope"]["nodeIds"], ["A", "B", "C", "D"])
            self.assertEqual(req_payload["scope"]["excludedNodeCount"], 1)

            # Manual group editing: remove C from scope
            page.locator('.vpr-scope-rm[data-node-id="C"]').click()
            self.assertEqual(
                page.evaluate("window.__VISUAL_PR_API__.getState().scope.nodeIds"),
                ["A", "B", "D"],
            )

            # Overview & Coverage panel distinguishes visualized, skipped, unsupported and previews skipped migration diff
            page.click("#coverageBtn")
            cov_text = page.text_content('[data-vpr-coverage="1"]') or ""
            self.assertIn("Changed: 8", cov_text)
            self.assertIn("Visualized: 5", cov_text)
            self.assertIn("Skipped: 1", cov_text)
            self.assertIn("Unsupported: 2", cov_text)
            self.assertIn("migrations/004_roles.sql", cov_text)
            self.assertIn("assets/icon.png", cov_text)
            page.locator('.vpr-inv-diff[data-inv-path="migrations/004_roles.sql"]').click()
            self.assertIn("ALTER TABLE users ADD COLUMN role TEXT", page.text_content("#inspector") or "")

            # Existing navigation & keyboard controls still work cleanly
            page.keyboard.press("ArrowRight")
            self.assertEqual(page.text_content("#stepNum"), "STEP 2 / 2")
            page.keyboard.press("ArrowLeft")
            self.assertEqual(page.text_content("#stepNum"), "STEP 1 / 2")

            # Desktop layout: zero viewport overflow & zero dock overlap
            desktop_geom = page.evaluate("""() => {
              const infoR = document.querySelector('.walk-info').getBoundingClientRect();
              const ctrlR = document.querySelector('.walk-controls').getBoundingClientRect();
              return {
                overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                dockOverlap: infoR.right > ctrlR.left + 2 && infoR.bottom > ctrlR.top + 2 && ctrlR.bottom > infoR.top + 2,
              };
            }""")
            self.assertFalse(desktop_geom["overflow"])
            self.assertFalse(desktop_geom["dockOverlap"])
            ctx.close()

            # --- 2. Mobile viewports (390x844 and 360x640) ---
            for vp in ({"width": 390, "height": 844}, {"width": 360, "height": 640}):
              mctx = browser.new_context(viewport=vp)
              mpage = mctx.new_page()
              mpage.goto(f"{base_url}/index.html", wait_until="networkidle")
              mreport = mpage.evaluate("""() => {
                const gr = document.querySelector('#graph-wrap').getBoundingClientRect();
                const sr = document.querySelector('#graph-svg').getBoundingClientRect();
                const asideHidden = getComputedStyle(document.querySelector('aside')).display === 'none';
                document.querySelector('.node-group').dispatchEvent(new MouseEvent('click', { bubbles: true }));
                const asideOpen = getComputedStyle(document.querySelector('aside')).display !== 'none';
                return {
                  scrollWidth: document.documentElement.scrollWidth,
                  clientWidth: document.documentElement.clientWidth,
                  graphH: gr.height,
                  svgH: sr.height,
                  asideHidden,
                  asideOpen,
                };
              }""")
              self.assertLessEqual(mreport["scrollWidth"], mreport["clientWidth"], f"Overflow at {vp}")
              self.assertGreaterEqual(mreport["graphH"], 220)
              self.assertGreaterEqual(mreport["svgH"], 220)
              self.assertTrue(mreport["asideHidden"])
              self.assertTrue(mreport["asideOpen"])
              mctx.close()

            # --- 3. Video mode (?video=1) hides new header review controls cleanly ---
            vctx = browser.new_context(viewport={"width": 1440, "height": 900})
            vpage = vctx.new_page()
            vpage.goto(f"{base_url}/index.html?video=1", wait_until="networkidle")
            vreport = vpage.evaluate("""() => ({
              reviewBtnsHidden: getComputedStyle(document.querySelector('.header-review-controls')).display === 'none',
              asideHidden: getComputedStyle(document.querySelector('aside')).display === 'none',
            })""")
            self.assertTrue(vreport["reviewBtnsHidden"])
            self.assertTrue(vreport["asideHidden"])
            vctx.close()
          finally:
            browser.close()
      finally:
        server.shutdown()
        server.server_close()

  def test_legacy_datasets_with_updated_template_preserve_geometry_and_xss_safety(self) -> None:
    chrome = _find_chrome_executable()
    if not chrome:
      self.skipTest("Chrome/Chromium executable not found")

    datasets = [
        ("adk", REPO_ROOT / "web" / "data-adk.js"),
        ("self-walkthrough", REPO_ROOT / "examples" / "self-walkthrough" / "data.js"),
        ("cymbal", REPO_ROOT / "examples" / "cymbal-autos-multimodal" / "data.js"),
        ("diff-5984e02", REPO_ROOT / "examples" / "diff-5984e02-to-head" / "data.js"),
        ("visual-pr-demo", REPO_ROOT / "examples" / "visual-pr-demo" / "data.js"),
    ]
    with tempfile.TemporaryDirectory(prefix="vpr-legacy-e2e-") as tmp:
      root = pathlib.Path(tmp)
      for name, data_path in datasets:
        out_dir = root / name
        subprocess.run(
            [
                "node",
                str(SKILL_SCRIPTS_DIR / "build_walkthrough.mjs"),
                "--data",
                str(data_path),
                "--out-dir",
                str(out_dir),
                "--mode",
                "website",
            ],
            check=True,
            capture_output=True,
            text=True,
        )
      server, base_url = _start_server(root)
      try:
        with sync_playwright() as p:
          browser = p.chromium.launch(executable_path=chrome, headless=True)
          try:
            for name, _ in datasets:
              ctx = browser.new_context(viewport={"width": 1440, "height": 900})
              page = ctx.new_page()
              errors: list[str] = []
              page.on("pageerror", lambda err: errors.append(str(err)))
              page.goto(f"{base_url}/{name}/index.html", wait_until="networkidle")
              self.assertEqual(errors, [], f"Page errors on {name}: {errors}")

              report = page.evaluate("""async () => {
                if (document.fonts && document.fonts.ready) await document.fonts.ready;
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                const overflows = [];
                for (const g of document.querySelectorAll('.node-group')) {
                  const rBox = g.querySelector('.node-rect').getBBox();
                  const tBox = g.querySelector('.node-title').getBBox();
                  const sBox = g.querySelector('.node-sub').getBBox();
                  if (tBox.x + tBox.width > rBox.x + rBox.width - 4) overflows.push('title:' + g.querySelector('.node-title').textContent);
                  if (sBox.x + sBox.width > rBox.x + rBox.width - 4) overflows.push('sub:' + g.querySelector('.node-sub').textContent);
                }
                const infoR = document.querySelector('.walk-info').getBoundingClientRect();
                const ctrlR = document.querySelector('.walk-controls').getBoundingClientRect();
                return {
                  nodes: document.querySelectorAll('.node-group').length,
                  overflows,
                  vpOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                  dockOverlap: infoR.right > ctrlR.left + 2 && infoR.bottom > ctrlR.top + 2 && ctrlR.bottom > infoR.top + 2,
                };
              }""")
              min_nodes = 5 if name == "visual-pr-demo" else 12
              self.assertGreaterEqual(report["nodes"], min_nodes, f"{name} node count")
              self.assertEqual(report["overflows"], [], f"{name} SVG text overflows: {report['overflows']}")
              self.assertFalse(report["vpOverflow"], f"{name} horizontal viewport overflow")
              self.assertFalse(report["dockOverlap"], f"{name} dock overlap")
              ctx.close()

              mctx = browser.new_context(viewport={"width": 360, "height": 640})
              mpage = mctx.new_page()
              mpage.goto(f"{base_url}/{name}/index.html", wait_until="networkidle")
              mob = mpage.evaluate("""() => ({
                scrollWidth: document.documentElement.scrollWidth,
                clientWidth: document.documentElement.clientWidth,
                svgH: document.querySelector('#graph-svg').getBoundingClientRect().height,
              })""")
              self.assertLessEqual(mob["scrollWidth"], mob["clientWidth"], f"{name} mobile overflow")
              self.assertGreaterEqual(mob["svgH"], 220, f"{name} mobile svg collapsed")
              mctx.close()
          finally:
            browser.close()
      finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
  unittest.main()

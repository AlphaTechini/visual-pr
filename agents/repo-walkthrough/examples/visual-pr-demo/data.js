window.WALKTHROUGH_DATA = {
  "repo": "AlphaTechini/visual-pr",
  "subpath": "codelabs/agent-substrate-upgrade-recovery-gke",
  "diffRange": "ff53039^..ff53039",
  "branch": "main",
  "title": "Visual PR · Probe Allowlist & Hardening (ff53039)",
  "subtitle": "PR #1628 follow-up · 4 changed · 4 examined · 4 visualized",
  "reviewMeta": {
    "mode": "pr-review",
    "provenance": {
      "requestedRange": "ff53039^..ff53039",
      "comparisonMode": "two-dot",
      "baseRef": "ff53039^",
      "headRef": "ff53039",
      "baseSha": "efd61fdfda68383617533b83efb9d1a886e92ab7",
      "headSha": "ff53039aa254a86ed57a67bef4070095d58deb57",
      "mergeBaseSha": null,
      "effectiveRange": "efd61fdfda68383617533b83efb9d1a886e92ab7..ff53039aa254a86ed57a67bef4070095d58deb57",
      "includesWorkingTree": false,
      "dirtyWorkingTree": false,
      "sourceMode": "git-objects"
    },
    "intent": {
      "objective": "Block arbitrary outbound SSRF probing on `/probe` via an HTTPS allowlist, harden error handling in workspace checks, and prevent stale `/tmp/substrate` clones during fallback CLI builds.",
      "summary": "The allowlist and HTTP 400 mapping achieve the security goal cleanly, while two review-feedback fixes (`except Exception` in `run_repo_check` and hardcoded `/tmp/substrate` cleanup in `bootstrap.sh`) introduce engineering trade-offs worth verifying.",
      "provenance": "author-stated",
      "alignment": "needs-verification",
      "alignmentNote": "Commit message states 'enforce probe URL allowlist and handle review feedback'. Allowlist enforcement is well aligned; broad exception swallowing and fixed `/tmp/substrate` reuse warrant architectural verification."
    },
    "tradeoffs": [
      "Exact-match tuple `ALLOWED_PROBE_URLS` prevents URL-parser bypasses with zero dependencies, but requires a code edit and redeploy to add new probe targets and relies on `urllib.request.urlopen` default 3xx redirect behavior.",
      "Broad `except Exception` in `run_repo_check()` stops broken user code from crashing the tool, but masks unexpected import or environment errors identically to ordinary billing check failures.",
      "Replacing `if [[ ! -d /tmp/substrate ]]` with `rm -rf /tmp/substrate` fixes stale version tags, yet keeps a shared hardcoded temp path instead of `mktemp -d` used two lines earlier in the same function.",
      "`AgentSafetyTests` isolates `agent.py` via `sys.modules` stubs for fast zero-dependency offline tests, leaving `app.py`'s FastAPI `400` vs `502` HTTP status mapping untested."
    ],
    "findings": [
      {
        "title": "Fixed `/tmp/substrate` path risks concurrent-run collisions",
        "severity": "medium",
        "verified": true,
        "evidence": "codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh:88-92",
        "detail": "Working code eliminates stale checkout reuse via `rm -rf /tmp/substrate`, but `install_kubectl_ate()` already uses a unique `$tmp_dir` (`mktemp -d`) right above line 85; reusing a fixed global path conflicts if two bootstrap runs execute concurrently."
      },
      {
        "title": "Broad `except Exception` in `run_repo_check()` conflates user syntax bugs with runtime faults",
        "severity": "low",
        "verified": true,
        "evidence": "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py:61-68",
        "detail": "Catching all `Exception` subclasses gracefully handles `SyntaxError` in edited `billing.py`, but also turns unexpected `OSError`/`ImportError` environment failures into normal `{passed: False}` check results."
      },
      {
        "title": "HTTP `400` vs `502` status mapping in `app.py` is not exercised by new offline tests",
        "severity": "low",
        "verified": true,
        "evidence": "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py:137-139",
        "detail": "`AgentSafetyTests` tests `agent.check_external_url()` directly via `sys.modules` stubs rather than calling `app.probe_egress()`, so the new `status_code = 400 if result.get('status') == 400 else 502` branch has no direct regression test."
      }
    ],
    "coverage": {
      "totalChanged": 4,
      "collected": 4,
      "examined": 4,
      "skipped": 0,
      "unsupported": 0,
      "byCategory": {
        "source": 3,
        "test": 1
      },
      "examinedPaths": [
        "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py",
        "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py",
        "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py",
        "codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh"
      ],
      "skippedPaths": [],
      "unsupportedPaths": [],
      "visualized": 4,
      "inventory": [
        {
          "path": "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py",
          "previousPath": null,
          "status": "modified",
          "category": "source",
          "supported": true,
          "isBinary": false,
          "added": 46,
          "deleted": 5,
          "hunkCount": 4,
          "fullPatchLines": 86,
          "impactScore": 79,
          "impactSignals": [
            "auth/permission/security logic changed"
          ],
          "disposition": "examined",
          "visualized": true
        },
        {
          "path": "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py",
          "previousPath": null,
          "status": "modified",
          "category": "test",
          "supported": true,
          "isBinary": false,
          "added": 90,
          "deleted": 0,
          "hunkCount": 2,
          "fullPatchLines": 109,
          "impactScore": 74.12,
          "impactSignals": [
            "test coverage/regression"
          ],
          "disposition": "examined",
          "visualized": true
        },
        {
          "path": "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py",
          "previousPath": null,
          "status": "modified",
          "category": "source",
          "supported": true,
          "isBinary": false,
          "added": 3,
          "deleted": 2,
          "hunkCount": 1,
          "fullPatchLines": 16,
          "impactScore": 56.18,
          "impactSignals": [],
          "disposition": "examined",
          "visualized": true
        },
        {
          "path": "codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh",
          "previousPath": null,
          "status": "modified",
          "category": "source",
          "supported": true,
          "isBinary": false,
          "added": 4,
          "deleted": 4,
          "hunkCount": 1,
          "fullPatchLines": 20,
          "impactScore": 49.49,
          "impactSignals": [],
          "disposition": "examined",
          "visualized": true
        }
      ]
    }
  },
  "layers": [
    {
      "id": "entry",
      "name": "HTTP & Verification",
      "color": "#4285F4",
      "accent": "#8AB4F8",
      "bg": "rgba(66, 133, 244, 0.08)"
    },
    {
      "id": "agents",
      "name": "Agent Safety Guards",
      "color": "#FBBC04",
      "accent": "#FDD663",
      "bg": "rgba(251, 188, 4, 0.08)"
    },
    {
      "id": "capabilities",
      "name": "Cluster Bootstrap",
      "color": "#34A853",
      "accent": "#81C995",
      "bg": "rgba(52, 168, 83, 0.08)"
    }
  ],
  "nodes": [
    {
      "id": "probe-endpoint",
      "label": "app.py · /probe",
      "sub": "HTTP 400/502 Contract",
      "path": "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py",
      "layer": "entry",
      "lines": 174,
      "diff": {
        "status": "modified",
        "added": 3,
        "deleted": 2,
        "hunkCount": 1,
        "fullPatchLines": 16,
        "previousPath": null,
        "impactSignals": [],
        "fullPatch": "diff --git a/codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py b/codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py\nindex eb004f0..715f263 100644\n--- a/codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py\n+++ b/codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py\n@@ -134,8 +134,9 @@ async def probe_egress(\n   \"\"\"Deterministic outbound HTTPS probe to verify live EgressPolicy updates.\"\"\"\n   result = check_external_url(url)\n   if not result[\"ok\"]:\n-    raise HTTPException(status_code=502, detail=result)\n-  return {\"app_version\": APP_VERSION, \"url\": url, **result}\n+    status_code = 400 if result.get(\"status\") == 400 else 502\n+    raise HTTPException(status_code=status_code, detail=result)\n+  return {\"app_version\": APP_VERSION, **result}\n \n \n @app.post(\"/chat\")\n"
      },
      "impact": {
        "level": "high",
        "signals": [
          "public API contract",
          "low-volume high-impact change"
        ],
        "rationale": "Five-line change alters HTTP error semantics on `/probe` (400 client rejection vs 502 upstream failure) and removes a duplicate `url` field that could shadow canonicalized output."
      },
      "intent": {
        "outcome": "Return HTTP 400 when a caller supplies a disallowed probe URL and preserve canonical URL reporting.",
        "chosenMethod": "Inspect `result.get('status') == 400` in `probe_egress()` and unpack `**result` without overriding `url`.",
        "tradeoffs": "Minimal diff with clear REST semantics, but couples FastAPI status translation to `agent.py`'s internal `status` dict key and lacks a direct FastAPI route test.",
        "alignment": "aligned",
        "alignmentNote": "Directly supports the allowlist contract with minimal blast radius; route-level test coverage remains a gap.",
        "provenance": "supported-inference",
        "evidence": [
          "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py:134-140"
        ]
      },
      "x": 260,
      "y": 26,
      "w": 240,
      "h": 58,
      "role": "FastAPI `/probe` entrypoint delegating outbound URL checks to `check_external_url()` and mapping validation failures to HTTP 400.",
      "snippet": "@@ -134,8 +134,9 @@ async def probe_egress(\n   result = check_external_url(url)\n   if not result[\"ok\"]:\n-    raise HTTPException(status_code=502, detail=result)\n-  return {\"app_version\": APP_VERSION, \"url\": url, **result}\n+    status_code = 400 if result.get(\"status\") == 400 else 502\n+    raise HTTPException(status_code=status_code, detail=result)\n+  return {\"app_version\": APP_VERSION, **result}"
    },
    {
      "id": "safety-tests",
      "label": "test_offline.py",
      "sub": "AgentSafetyTests (+90)",
      "path": "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py",
      "layer": "entry",
      "lines": 317,
      "diff": {
        "status": "modified",
        "added": 90,
        "deleted": 0,
        "hunkCount": 2,
        "fullPatchLines": 109,
        "previousPath": null,
        "impactSignals": [
          "test coverage/regression"
        ],
        "fullPatch": "diff --git a/codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py b/codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py\nindex 196f176..92f4f66 100644\n--- a/codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py\n+++ b/codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py\n@@ -27,7 +27,9 @@ import sys\n import tempfile\n import threading\n import time\n+import types\n import unittest\n+from unittest import mock\n import urllib.request\n \n sys.dont_write_bytecode = True\n@@ -52,6 +54,94 @@ class SeedRepoTests(unittest.TestCase):\n     self.assertEqual(result[\"failures\"][0][\"case\"], \"pro_boundary_100\")\n \n \n+class AgentSafetyTests(unittest.TestCase):\n+  def _load_agent_module(self, workspace_dir: Path):\n+    fake_google = types.ModuleType(\"google\")\n+    fake_adk = types.ModuleType(\"google.adk\")\n+    fake_adk_models = types.ModuleType(\"google.adk.models\")\n+    fake_oauth2 = types.ModuleType(\"google.oauth2\")\n+    fake_creds = types.ModuleType(\"google.oauth2.credentials\")\n+\n+    class _Dummy:\n+      def __init__(self, *args, **kwargs):\n+        self.args = args\n+        self.kwargs = kwargs\n+\n+    fake_adk.Agent = _Dummy\n+    fake_adk_models.Gemini = _Dummy\n+    fake_creds.Credentials = _Dummy\n+    fake_stubs = {\n+        \"google\": fake_google,\n+        \"google.adk\": fake_adk,\n+        \"google.adk.models\": fake_adk_models,\n+        \"google.oauth2\": fake_oauth2,\n+        \"google.oauth2.credentials\": fake_creds,\n+    }\n+    with mock.patch.dict(sys.modules, fake_stubs), mock.patch.dict(\n+        os.environ, {\"WORKSPACE_DIR\": str(workspace_dir)}\n+    ):\n+      spec = importlib.util.spec_from_file_location(\n+          \"triage_agent_under_test\", ROOT / \"agent\" / \"agent.py\"\n+      )\n+      mod = importlib.util.module_from_spec(spec)\n+      spec.loader.exec_module(mod)\n+      return mod\n+\n+  def test_check_external_url_blocks_non_https_and_unlisted_urls(self):\n+    with tempfile.TemporaryDirectory() as tmp:\n+      mod = self._load_agent_module(Path(tmp))\n+      with mock.patch.object(\n+          mod.urllib.request, \"urlopen\", side_effect=AssertionError(\"must not call urlopen\")\n+      ):\n+        for bad in (\n+            \"file:///etc/passwd\",\n+            \"http://api.github.com/zen\",\n+            \"https://169.254.169.254/latest/meta-data/\",\n+            \"https://example.com/probe\",\n+        ):\n+          res = mod.check_external_url(bad)\n+          self.assertFalse(res[\"ok\"], msg=f\"expected rejection for {bad}\")\n+          self.assertEqual(res[\"status\"], 400)\n+\n+  def test_check_external_url_allows_canonical_github_zen(self):\n+    with tempfile.TemporaryDirectory() as tmp:\n+      mod = self._load_agent_module(Path(tmp))\n+\n+      class _FakeResp:\n+        status = 200\n+\n+        def read(self, n=-1):\n+          del n\n+          return b\"Mind your words, they are important.\"\n+\n+        def __enter__(self):\n+          return self\n+\n+        def __exit__(self, *args):\n+          return False\n+\n+      with mock.patch.object(\n+          mod.urllib.request, \"urlopen\", return_value=_FakeResp()\n+      ) as mocked_open:\n+        res = mod.check_external_url(\" https://api.github.com/zen \")\n+        self.assertTrue(res[\"ok\"])\n+        self.assertEqual(res[\"status\"], 200)\n+        self.assertEqual(res[\"url\"], \"https://api.github.com/zen\")\n+        req = mocked_open.call_args[0][0]\n+        self.assertEqual(req.full_url, \"https://api.github.com/zen\")\n+\n+  def test_run_repo_check_handles_syntax_error_gracefully(self):\n+    with tempfile.TemporaryDirectory() as tmp:\n+      ws = Path(tmp)\n+      repo = ws / \"repo\"\n+      repo.mkdir(parents=True)\n+      (repo / \"billing.py\").write_text(\"def broken(:\\n\", encoding=\"utf-8\")\n+      mod = self._load_agent_module(ws)\n+      res = mod.run_repo_check()\n+      self.assertFalse(res[\"passed\"])\n+      self.assertIn(\"SyntaxError\", res[\"error\"])\n+\n+\n class IdleGatewayTests(unittest.TestCase):\n   def setUp(self):\n     self.tmpdir = tempfile.TemporaryDirectory()\n"
      },
      "impact": {
        "level": "medium",
        "signals": [
          "test coverage/regression"
        ],
        "rationale": "Largest diff in the PR (+90 lines), ranked below `agent.py`'s security guard; locks in SSRF rejection (`file://`, `http://`, GCP metadata IP), canonical URL trimming, and syntax-error resilience."
      },
      "intent": {
        "outcome": "Verify URL allowlist enforcement and `run_repo_check()` syntax-error handling without network access or ADK installation.",
        "chosenMethod": "Load `agent.py` dynamically via `importlib` while injecting dummy `google.adk` and `google.oauth2` modules into `sys.modules` and asserting `urlopen` is never invoked on blocked URLs.",
        "tradeoffs": "Hermetic, fast CI execution without external SDKs; trade-off is that stubbing isolates `agent.py` alone and does not test FastAPI `/probe` HTTP responses in `app.py`.",
        "alignment": "aligned",
        "alignmentNote": "Strong regression coverage for `agent.py` safety paths; reviewer should confirm whether `app.py` 400/502 mapping also needs a route test.",
        "provenance": "supported-inference",
        "evidence": [
          "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py:57-143"
        ]
      },
      "x": 640,
      "y": 26,
      "w": 240,
      "h": 58,
      "role": "Offline unit test suite adding `AgentSafetyTests` to verify SSRF blocking, canonical allowlisted requests, and broken-syntax resilience.",
      "snippet": "+  def test_check_external_url_blocks_non_https_and_unlisted_urls(self):\n+    with mock.patch.object(mod.urllib.request, \"urlopen\", side_effect=AssertionError(\"must not call urlopen\")):\n+      for bad in (\"file:///etc/passwd\", \"http://api.github.com/zen\", \"https://169.254.169.254/latest/meta-data/\", \"https://example.com/probe\"):\n+        res = mod.check_external_url(bad)\n+        self.assertEqual(res[\"status\"], 400)"
    },
    {
      "id": "probe-allowlist",
      "label": "agent.py · Allowlist",
      "sub": "check_external_url()",
      "path": "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py",
      "layer": "agents",
      "lines": 166,
      "diff": {
        "status": "modified",
        "added": 46,
        "deleted": 5,
        "hunkCount": 4,
        "fullPatchLines": 86,
        "previousPath": null,
        "impactSignals": [
          "auth/permission/security logic changed"
        ],
        "fullPatch": "diff --git a/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py b/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\nindex 11362a6..981bedf 100644\n--- a/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\n+++ b/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\n@@ -17,6 +17,7 @@ import os\n from pathlib import Path\n import shutil\n import urllib.error\n+import urllib.parse\n import urllib.request\n \n from google.adk import Agent\n@@ -32,6 +33,10 @@ PATCH_FILE = REPO_DIR / \"fix.patch\"\n PLACEHOLDER_CREDENTIALS = Credentials(\n     token=\"placeholder-injected-by-atenet-egress\"\n )\n+ALLOWED_PROBE_URLS = (\n+    \"https://api.github.com/zen\",\n+    \"https://api.github.com/octocat\",\n+)\n \n \n def ensure_repo_seeded() -> Path:\n@@ -53,8 +58,14 @@ def run_repo_check() -> dict:\n   if spec is None or spec.loader is None:\n     return {\"passed\": False, \"error\": f\"Unable to load {target}\"}\n   mod = importlib.util.module_from_spec(spec)\n-  spec.loader.exec_module(mod)\n-  return mod.run_self_check()\n+  try:\n+    spec.loader.exec_module(mod)\n+    return mod.run_self_check()\n+  except Exception as exc:\n+    return {\n+        \"passed\": False,\n+        \"error\": f\"Error executing {target.name}: {type(exc).__name__}: {exc}\",\n+    }\n \n \n def save_triage_artifact(filename: str, content: str) -> dict:\n@@ -80,12 +91,42 @@ def read_workspace_files() -> dict:\n \n \n def check_external_url(url: str) -> dict:\n-  \"\"\"Fetch an HTTPS URL through atenet-egress to verify live EgressPolicy rules.\"\"\"\n-  req = urllib.request.Request(url, headers={\"User-Agent\": \"triage-bot/v2\"})\n+  \"\"\"Fetch an allowlisted HTTPS URL through atenet-egress to verify live EgressPolicy rules.\"\"\"\n+  normalized = url.strip()\n+  parsed = urllib.parse.urlparse(normalized)\n+  if parsed.scheme.lower() != \"https\":\n+    return {\n+        \"ok\": False,\n+        \"status\": 400,\n+        \"error\": \"Only HTTPS URLs are permitted.\",\n+    }\n+  target_url = None\n+  for candidate in ALLOWED_PROBE_URLS:\n+    if normalized == candidate:\n+      target_url = candidate\n+      break\n+  if target_url is None:\n+    return {\n+        \"ok\": False,\n+        \"status\": 400,\n+        \"error\": (\n+            \"URL is not in ALLOWED_PROBE_URLS (\"\n+            + \", \".join(ALLOWED_PROBE_URLS)\n+            + \").\"\n+        ),\n+    }\n+  req = urllib.request.Request(\n+      target_url, headers={\"User-Agent\": \"triage-bot/v2\"}\n+  )\n   try:\n     with urllib.request.urlopen(req, timeout=8) as resp:\n       body = resp.read(200).decode(\"utf-8\", errors=\"replace\").strip()\n-      return {\"ok\": True, \"status\": resp.status, \"body\": body}\n+      return {\n+          \"ok\": True,\n+          \"status\": resp.status,\n+          \"url\": target_url,\n+          \"body\": body,\n+      }\n   except urllib.error.HTTPError as exc:\n     return {\"ok\": False, \"status\": exc.code, \"error\": str(exc)}\n   except Exception as exc:\n"
      },
      "impact": {
        "level": "high",
        "signals": [
          "auth/permission/security logic changed"
        ],
        "rationale": "Highest-impact file (ranked #1 ahead of a 2x larger test diff): closes an arbitrary outbound URL fetch (SSRF) vector by enforcing HTTPS and exact-match `ALLOWED_PROBE_URLS`."
      },
      "intent": {
        "outcome": "Prevent outbound probe requests to non-HTTPS schemes, internal metadata IPs, or arbitrary hosts.",
        "chosenMethod": "Strip whitespace, check `urlparse(normalized).scheme.lower() == 'https'`, and match strictly against a hardcoded tuple `ALLOWED_PROBE_URLS` before passing the canonical `target_url` constant to `urllib.request.Request`.",
        "tradeoffs": "Exact constant matching eliminates host-parsing/userinfo bypasses and keeps zero dependencies; trade-off is requiring a code deploy to add new targets, and `urllib.request.urlopen` still follows HTTP 3xx redirects by default.",
        "alignment": "aligned",
        "alignmentNote": "Explicitly fulfills commit intent 'enforce probe URL allowlist' using a conservative static-constant allowlist pattern.",
        "provenance": "author-stated",
        "evidence": [
          "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py:36-39",
          "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py:93-130"
        ]
      },
      "x": 260,
      "y": 150,
      "w": 240,
      "h": 58,
      "role": "Validates outbound probe URLs against `ALLOWED_PROBE_URLS` (`https://api.github.com/zen`, `https://api.github.com/octocat`) before issuing HTTPS requests.",
      "snippet": "+ALLOWED_PROBE_URLS = (\n+    \"https://api.github.com/zen\",\n+    \"https://api.github.com/octocat\",\n+)\n...\n+  if parsed.scheme.lower() != \"https\":\n+    return {\"ok\": False, \"status\": 400, \"error\": \"Only HTTPS URLs are permitted.\"}\n+  for candidate in ALLOWED_PROBE_URLS:\n+    if normalized == candidate:\n+      target_url = candidate"
    },
    {
      "id": "repo-check-guard",
      "label": "agent.py · Check Guard",
      "sub": "run_repo_check()",
      "path": "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py",
      "layer": "agents",
      "lines": 166,
      "diff": {
        "status": "modified",
        "added": 46,
        "deleted": 5,
        "hunkCount": 4,
        "fullPatchLines": 86,
        "previousPath": null,
        "impactSignals": [
          "auth/permission/security logic changed"
        ],
        "fullPatch": "diff --git a/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py b/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\nindex 11362a6..981bedf 100644\n--- a/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\n+++ b/codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py\n@@ -17,6 +17,7 @@ import os\n from pathlib import Path\n import shutil\n import urllib.error\n+import urllib.parse\n import urllib.request\n \n from google.adk import Agent\n@@ -32,6 +33,10 @@ PATCH_FILE = REPO_DIR / \"fix.patch\"\n PLACEHOLDER_CREDENTIALS = Credentials(\n     token=\"placeholder-injected-by-atenet-egress\"\n )\n+ALLOWED_PROBE_URLS = (\n+    \"https://api.github.com/zen\",\n+    \"https://api.github.com/octocat\",\n+)\n \n \n def ensure_repo_seeded() -> Path:\n@@ -53,8 +58,14 @@ def run_repo_check() -> dict:\n   if spec is None or spec.loader is None:\n     return {\"passed\": False, \"error\": f\"Unable to load {target}\"}\n   mod = importlib.util.module_from_spec(spec)\n-  spec.loader.exec_module(mod)\n-  return mod.run_self_check()\n+  try:\n+    spec.loader.exec_module(mod)\n+    return mod.run_self_check()\n+  except Exception as exc:\n+    return {\n+        \"passed\": False,\n+        \"error\": f\"Error executing {target.name}: {type(exc).__name__}: {exc}\",\n+    }\n \n \n def save_triage_artifact(filename: str, content: str) -> dict:\n@@ -80,12 +91,42 @@ def read_workspace_files() -> dict:\n \n \n def check_external_url(url: str) -> dict:\n-  \"\"\"Fetch an HTTPS URL through atenet-egress to verify live EgressPolicy rules.\"\"\"\n-  req = urllib.request.Request(url, headers={\"User-Agent\": \"triage-bot/v2\"})\n+  \"\"\"Fetch an allowlisted HTTPS URL through atenet-egress to verify live EgressPolicy rules.\"\"\"\n+  normalized = url.strip()\n+  parsed = urllib.parse.urlparse(normalized)\n+  if parsed.scheme.lower() != \"https\":\n+    return {\n+        \"ok\": False,\n+        \"status\": 400,\n+        \"error\": \"Only HTTPS URLs are permitted.\",\n+    }\n+  target_url = None\n+  for candidate in ALLOWED_PROBE_URLS:\n+    if normalized == candidate:\n+      target_url = candidate\n+      break\n+  if target_url is None:\n+    return {\n+        \"ok\": False,\n+        \"status\": 400,\n+        \"error\": (\n+            \"URL is not in ALLOWED_PROBE_URLS (\"\n+            + \", \".join(ALLOWED_PROBE_URLS)\n+            + \").\"\n+        ),\n+    }\n+  req = urllib.request.Request(\n+      target_url, headers={\"User-Agent\": \"triage-bot/v2\"}\n+  )\n   try:\n     with urllib.request.urlopen(req, timeout=8) as resp:\n       body = resp.read(200).decode(\"utf-8\", errors=\"replace\").strip()\n-      return {\"ok\": True, \"status\": resp.status, \"body\": body}\n+      return {\n+          \"ok\": True,\n+          \"status\": resp.status,\n+          \"url\": target_url,\n+          \"body\": body,\n+      }\n   except urllib.error.HTTPError as exc:\n     return {\"ok\": False, \"status\": exc.code, \"error\": str(exc)}\n   except Exception as exc:\n"
      },
      "impact": {
        "level": "medium",
        "signals": [
          "error boundary",
          "dynamic module execution"
        ],
        "rationale": "Wraps dynamic execution of `/workspace/repo/billing.py` in `try/except Exception` so syntax or runtime errors in agent-edited code return structured failure payloads instead of crashing the tool call."
      },
      "intent": {
        "outcome": "Return a structured `{passed: False, error: ...}` response when workspace `billing.py` fails to parse or run.",
        "chosenMethod": "Catch broad `Exception` around `spec.loader.exec_module(mod)` and `mod.run_self_check()`, formatting `{type(exc).__name__}: {exc}`.",
        "tradeoffs": "Prevents unhandled 500s during live agent edits, but catching bare `Exception` treats unexpected loader/environment errors the same as user code bugs without separate logging.",
        "alignment": "needs-verification",
        "alignmentNote": "Satisfies review feedback for syntax-error resilience, though engineers may prefer narrowing caught exceptions or logging unexpected runtime failures.",
        "provenance": "supported-inference",
        "evidence": [
          "codelabs/agent-substrate-upgrade-recovery-gke/agent/agent.py:61-68"
        ]
      },
      "x": 640,
      "y": 150,
      "w": 240,
      "h": 58,
      "role": "Dynamic check runner for `/workspace/repo/billing.py` wrapped in a broad exception boundary to return structured error dicts.",
      "snippet": "   mod = importlib.util.module_from_spec(spec)\n-  spec.loader.exec_module(mod)\n-  return mod.run_self_check()\n+  try:\n+    spec.loader.exec_module(mod)\n+    return mod.run_self_check()\n+  except Exception as exc:\n+    return {\"passed\": False, \"error\": f\"Error executing {target.name}: {type(exc).__name__}: {exc}\"}"
    },
    {
      "id": "bootstrap-clone",
      "label": "bootstrap.sh",
      "sub": "install_kubectl_ate()",
      "path": "codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh",
      "layer": "capabilities",
      "lines": 289,
      "diff": {
        "status": "modified",
        "added": 4,
        "deleted": 4,
        "hunkCount": 1,
        "fullPatchLines": 20,
        "previousPath": null,
        "impactSignals": [],
        "fullPatch": "diff --git a/codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh b/codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh\nindex ad505ce..ed8d20a 100755\n--- a/codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh\n+++ b/codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh\n@@ -85,11 +85,11 @@ install_kubectl_ate() {\n   rm -rf \"$tmp_dir\"\n \n   echo \"==> Prebuilt binary unavailable for ${ver}/${os}-${arch}; building via go install...\"\n-  if [[ ! -d /tmp/substrate ]]; then\n-    git clone --depth 1 --branch \"$ver\" \\\n-      https://github.com/agent-substrate/substrate.git /tmp/substrate\n-  fi\n+  rm -rf /tmp/substrate\n+  git clone --depth 1 --branch \"$ver\" \\\n+    https://github.com/agent-substrate/substrate.git /tmp/substrate\n   (cd /tmp/substrate && go install ./cmd/kubectl-ate)\n+  rm -rf /tmp/substrate\n }\n \n echo \"==> [1/5] Enabling required Google Cloud APIs...\"\n"
      },
      "impact": {
        "level": "medium",
        "signals": [
          "operational setup script",
          "working-tree temp directory hygiene"
        ],
        "rationale": "Independent operational script change: removes stale `/tmp/substrate` reuse when falling back to building `kubectl-ate` from source, illustrating working code with an avoidable concurrency trade-off."
      },
      "intent": {
        "outcome": "Ensure fallback `go install ./cmd/kubectl-ate` always builds the requested `$ver` tag cleanly and leaves no temp clone behind.",
        "chosenMethod": "Replace `if [[ ! -d /tmp/substrate ]]` reuse with `rm -rf /tmp/substrate` before `git clone --branch \"$ver\"` and again after `go install`.",
        "tradeoffs": "Fixes stale-checkout version drift, but hardcodes shared `/tmp/substrate` instead of `mktemp -d` (which line 85 already uses for `$tmp_dir`) and re-clones on every fallback invocation.",
        "alignment": "needs-verification",
        "alignmentNote": "Working code solves stale-tag reuse, yet diverges from the safer `mktemp -d` pattern already established in the same function; concurrent executions can collide on `/tmp/substrate`.",
        "provenance": "supported-inference",
        "evidence": [
          "codelabs/agent-substrate-upgrade-recovery-gke/scripts/bootstrap.sh:85-93"
        ]
      },
      "x": 450,
      "y": 274,
      "w": 240,
      "h": 58,
      "role": "Cluster bootstrap script fallback that clones `agent-substrate/substrate.git` at `$ver` and installs `kubectl-ate` via Go.",
      "snippet": "-  if [[ ! -d /tmp/substrate ]]; then\n-    git clone --depth 1 --branch \"$ver\" \\\n-      https://github.com/agent-substrate/substrate.git /tmp/substrate\n-  fi\n+  rm -rf /tmp/substrate\n+  git clone --depth 1 --branch \"$ver\" \\\n+    https://github.com/agent-substrate/substrate.git /tmp/substrate\n   (cd /tmp/substrate && go install ./cmd/kubectl-ate)\n+  rm -rf /tmp/substrate"
    }
  ],
  "edges": [
    {
      "id": "probe-endpoint>probe-allowlist",
      "from": "probe-endpoint",
      "to": "probe-allowlist",
      "label": "validates URL via",
      "directionLabel": "calls check_external_url(url)",
      "detail": "`app.py`'s `/probe` route delegates outbound URL validation and fetching to `check_external_url()` in `agent.py`, then translates `status == 400` rejections into HTTP 400 responses.",
      "whatFlows": "Caller query parameter `url` in; `{ok, status, url, body|error}` dict out",
      "whyItMatters": "Separating client validation errors (400) from upstream network failures (502) keeps allowlist rejections transparent to callers while returning the canonical allowlisted URL.",
      "verified": true,
      "uncertain": false,
      "evidence": {
        "sourceFile": "codelabs/agent-substrate-upgrade-recovery-gke/agent/app.py",
        "line": 135,
        "quote": "result = check_external_url(url)",
        "verified": true
      }
    },
    {
      "id": "safety-tests>probe-allowlist",
      "from": "safety-tests",
      "to": "probe-allowlist",
      "label": "asserts SSRF block on",
      "directionLabel": "calls mod.check_external_url()",
      "detail": "`AgentSafetyTests` loads `agent.py` with stubbed ADK imports and verifies `check_external_url()` rejects `file://`, `http://`, GCP metadata `169.254.169.254`, and unlisted domains without calling `urlopen`.",
      "whatFlows": "Hostile URLs and whitespace-padded canonical URLs in; `{ok, status, url}` assertions out",
      "whyItMatters": "Locks in the SSRF boundary offline without requiring network access or Google ADK packages, though it bypasses `app.py`'s FastAPI wrapper.",
      "verified": true,
      "uncertain": false,
      "evidence": {
        "sourceFile": "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py",
        "line": 102,
        "quote": "res = mod.check_external_url(bad)",
        "verified": true
      }
    },
    {
      "id": "safety-tests>repo-check-guard",
      "from": "safety-tests",
      "to": "repo-check-guard",
      "label": "verifies syntax guard in",
      "directionLabel": "calls mod.run_repo_check()",
      "detail": "`test_run_repo_check_handles_syntax_error_gracefully` writes invalid Python (`def broken(:`) to `billing.py` and asserts `run_repo_check()` returns `{passed: False}` containing `SyntaxError`.",
      "whatFlows": "Broken workspace `billing.py` fixture in; structured `{passed: False, error}` dict out",
      "whyItMatters": "Proves broken agent-authored patches no longer crash the check tool, while highlighting that only `SyntaxError` is explicitly tested against the broader `except Exception` catch.",
      "verified": true,
      "uncertain": false,
      "evidence": {
        "sourceFile": "codelabs/agent-substrate-upgrade-recovery-gke/tests/test_offline.py",
        "line": 140,
        "quote": "res = mod.run_repo_check()",
        "verified": true
      }
    }
  ],
  "walkthrough": [
    {
      "step": 1,
      "title": "High-Impact Security Guard: `agent.py` Allowlist",
      "focusNode": "probe-allowlist",
      "activeNodes": [
        "probe-allowlist"
      ],
      "activeEdges": [],
      "cues": [
        {
          "phrase": "agent.py ranks first by impact",
          "nodes": [
            "probe-allowlist"
          ],
          "focus": "probe-allowlist",
          "at": 0
        },
        {
          "phrase": "exact-match tuple ALLOWED_PROBE_URLS",
          "nodes": [
            "probe-allowlist"
          ],
          "focus": "probe-allowlist",
          "at": 0.43
        }
      ],
      "summary": "Author-stated goal: block arbitrary outbound probing in `check_external_url()` using an exact HTTPS allowlist (`ALLOWED_PROBE_URLS`).",
      "detailedSummary": "`agent.py` (+46/-5) ranks #1 ahead of a nearly 2x larger test diff because it closes an SSRF vector. The author chose an exact-match constant tuple (`ALLOWED_PROBE_URLS`) instead of host/prefix matching, avoiding URL-parser bypasses with zero dependencies. Trade-offs: adding probe targets requires a redeploy, and `urllib.request.urlopen` still follows HTTP 3xx redirects by default.",
      "intent": "Prevent SSRF and non-HTTPS probing while evaluating the static-tuple allowlist method and its operational trade-offs.",
      "narration": "agent.py ranks first by impact because it closes an outbound SSRF risk on the probe tool. To fulfill the stated goal of enforcing a probe URL allowlist, the author chose an exact-match tuple ALLOWED_PROBE_URLS instead of host or prefix rules. That avoids URL parser confusion with zero dependencies, at the trade-off of requiring a redeploy for new targets and keeping urlopen's default redirect behavior."
    },
    {
      "step": 2,
      "title": "Low-Volume API Contract Fix: `app.py`",
      "focusNode": "probe-endpoint",
      "activeNodes": [
        "probe-endpoint",
        "probe-allowlist"
      ],
      "activeEdges": [
        "probe-endpoint>probe-allowlist"
      ],
      "cues": [
        {
          "phrase": "app.py changes only five lines",
          "nodes": [
            "probe-endpoint"
          ],
          "focus": "probe-endpoint",
          "at": 0.04
        },
        {
          "phrase": "check_external_url in agent.py",
          "nodes": [
            "probe-endpoint",
            "probe-allowlist"
          ],
          "focus": "probe-allowlist",
          "at": 0.41
        }
      ],
      "summary": "Five-line change in `app.py` maps allowlist rejections to HTTP `400` instead of `502` and stops shadowing the canonical URL.",
      "detailedSummary": "In `probe_egress()`, rejecting a disallowed URL previously raised `502` (upstream failure) and echoed the raw untrimmed `url` parameter. Mapping `result.get('status') == 400` to HTTP `400` and returning `{app_version, **result}` aligns HTTP semantics with the allowlist guard, though `AgentSafetyTests` does not yet exercise the FastAPI route directly.",
      "intent": "Keep HTTP client-error semantics accurate for rejected probe requests without widening API surface.",
      "narration": "Next, app.py changes only five lines, yet it corrects the public HTTP contract on slash probe. When check_external_url in agent.py rejects a disallowed URL, probe_egress now raises HTTP 400 instead of 502 and returns the canonical trimmed URL from the result dictionary."
    },
    {
      "step": 3,
      "title": "Exception Boundary & Offline Safety Tests",
      "focusNode": "repo-check-guard",
      "activeNodes": [
        "safety-tests",
        "probe-allowlist",
        "repo-check-guard"
      ],
      "activeEdges": [
        "safety-tests>probe-allowlist",
        "safety-tests>repo-check-guard"
      ],
      "cues": [
        {
          "phrase": "run_repo_check wraps dynamic module execution",
          "nodes": [
            "repo-check-guard"
          ],
          "focus": "repo-check-guard",
          "at": 0.05
        },
        {
          "phrase": "test_offline.py adds ninety lines",
          "nodes": [
            "safety-tests",
            "probe-allowlist",
            "repo-check-guard"
          ],
          "focus": "safety-tests",
          "at": 0.58
        }
      ],
      "summary": "`run_repo_check()` catches broad `Exception` to survive broken workspace edits; `test_offline.py` verifies both guards offline via `sys.modules` stubs.",
      "detailedSummary": "Wrapping `exec_module` and `run_self_check()` in `except Exception` prevents unhandled crashes when an agent writes invalid Python into `billing.py`, but reviewers should check whether catching bare `Exception` masks unexpected import or environment faults. `AgentSafetyTests` stubs Google ADK via `sys.modules` to run offline quickly, trading away end-to-end FastAPI route testing.",
      "intent": "Review whether broad exception catching and stubbed unit tests match the team's reliability and testing standards.",
      "narration": "For error handling, run_repo_check wraps dynamic module execution in a broad except Exception block so broken billing.py edits return a structured failure rather than crashing, though this can also mask unexpected environment bugs. Meanwhile, test_offline.py adds ninety lines of hermetic safety tests using sys.modules stubs, verifying both SSRF blocks and syntax errors offline while leaving app.py route status mapping untested."
    },
    {
      "step": 4,
      "title": "Working Code vs. Hygiene: `bootstrap.sh`",
      "focusNode": "bootstrap-clone",
      "activeNodes": [
        "bootstrap-clone"
      ],
      "activeEdges": [],
      "cues": [
        {
          "phrase": "bootstrap.sh illustrates working code",
          "nodes": [
            "bootstrap-clone"
          ],
          "focus": "bootstrap-clone",
          "at": 0.04
        },
        {
          "phrase": "hardcoded shared /tmp/substrate directory",
          "nodes": [
            "bootstrap-clone"
          ],
          "focus": "bootstrap-clone",
          "at": 0.61
        }
      ],
      "summary": "Fixes stale `/tmp/substrate` checkout drift by deleting before and after clone, but keeps a hardcoded shared temp path instead of `mktemp -d`.",
      "detailedSummary": "Previously, `install_kubectl_ate()` skipped cloning whenever `/tmp/substrate` existed, risking building an outdated version tag. Deleting `/tmp/substrate` before and after `go install` makes single runs clean, yet diverges from the safer `$tmp_dir` (`mktemp -d`) pattern already used on line 85 of the same function—creating an avoidable collision risk under concurrent runs.",
      "intent": "Surface an engineering-intent trade-off where working operational code still introduces a concurrency hygiene flaw.",
      "narration": "Finally, bootstrap.sh illustrates working code that still deserves architectural scrutiny. Replacing directory reuse with rm -rf before and after git clone solves stale version drift, yet it keeps a hardcoded shared /tmp/substrate directory instead of using mktemp -d like the line right above it, risking collisions if two runs overlap."
    }
  ]
};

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

"""Universal repository analyzer for Repo Walkthrough.

Supports three ways of fetching a repository:
1. Local directory path (zero network calls)
2. Public GitHub repository without `gh` CLI:
   - Accepts `owner/repo` or `https://github.com/owner/repo`
   - Fetches repo metadata + recursive tree in 2 calls via `api.github.com`
   - Fetches raw source files via `raw.githubusercontent.com` (CDN, does not
     count against GitHub's 60 req/hr unauthenticated REST API quota)
3. Private (or authenticated) GitHub repository via `gh` CLI:
   - Uses `gh api` with the user's authenticated GitHub session (5,000 req/hr
     plus private repo access)

Outputs ranked architectural candidate files, line counts, symbols, and
suggested 5-layer buckets to help an agent craft a high-signal 12-18 node
`data.js` walkthrough.
"""

from __future__ import annotations

import argparse
import ast
import base64
from collections.abc import Callable, Mapping, Sequence
import hashlib
from http import client as http_client
import json
import math
import ntpath
import os
import pathlib
import posixpath
import re
import shutil
import subprocess
import sys
from typing import Any
from urllib import error as urllib_error
from urllib import parse as urllib_parse
from urllib import request as urllib_request

CODE_EXTENSIONS = {
    ".py",
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    ".cjs",
    ".svelte",
    ".sol",
    ".proto",
    ".go",
    ".rs",
    ".swift",
    ".java",
    ".kt",
    ".rb",
    ".c",
    ".cc",
    ".cpp",
    ".h",
    ".cs",
    ".html",
    ".tmpl",
    ".css",
    ".sh",
    ".sql",
    ".tf",
    ".yaml",
    ".yml",
    ".ipynb",
    ".toml",
    ".json",
    ".md",
}

CODE_FILENAMES = {
    "dockerfile",
    "makefile",
    "cloudbuild.yaml",
    "cloudbuild.yml",
}

SKIP_SUBSTRINGS = (
    "node_modules/",
    "vendor/",
    "dist/",
    "build/",
    ".next/",
    "target/",
    "tests/",
    "test/",
    "__tests__/",
    "test_",
    "_test.",
    ".spec.",
    ".test.",
    "examples/",
    "samples/",
    "migrations/",
    "/_compat.py",
    ".min.js",
    ".d.ts",
    "package-lock.json",
    "manifest.json",
)

LOCKFILE_NAMES = frozenset({
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "cargo.lock",
    "poetry.lock",
    "pipfile.lock",
    "composer.lock",
    "go.sum",
    "gemfile.lock",
    "uv.lock",
    "bun.lock",
    "bun.lockb",
    "shrinkwrap.yaml",
})

MANIFEST_NAMES = frozenset({
    "package.json",
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "requirements.txt",
    "requirements-dev.txt",
    "go.mod",
    "cargo.toml",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "gemfile",
    "composer.json",
    "dockerfile",
    "makefile",
    "plugin.json",
})

CONFIG_EXTENSIONS = frozenset({
    ".json",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".cfg",
    ".conf",
    ".env",
    ".properties",
})

DOCS_EXTENSIONS = frozenset({
    ".md",
    ".rst",
    ".txt",
    ".adoc",
})

GENERATED_MARKERS = (
    "node_modules/",
    "vendor/",
    "dist/",
    "build/",
    ".next/",
    "target/",
    ".min.js",
    ".min.css",
    ".generated.",
    "_pb2.py",
    ".pb.go",
    ".d.ts",
)

_AUTH_SECURITY_PATH_KEYWORDS = (
    "auth",
    "authz",
    "authn",
    "oauth",
    "rbac",
    "acl",
    "perm",
    "policy",
    "guard",
    "security",
    "crypto",
    "jwt",
    "token",
    "session",
    "secret",
    "csrf",
    "cors",
    "sanitiz",
    "middleware",
)

_AUTH_SECURITY_PATCH_KEYWORDS = (
    "authorize",
    "authorization",
    "authenticate",
    "is_admin",
    "has_permission",
    "check_permission",
    "require_auth",
    "verify_token",
    "jwt",
    "rbac",
    "allowlist",
    "denylist",
    "forbidden",
    "unauthorized",
    "csrf",
    "cors",
    "sanitize",
    "escape",
    "onlyowner",
    "require(",
    "msg.sender",
)

_API_CONTRACT_KEYWORDS = (
    "api",
    "route",
    "router",
    "endpoint",
    "handler",
    "controller",
    "contract",
    "interface",
    "schema",
    "graphql",
    "openapi",
    "swagger",
    "rpc",
    "grpc",
    "public",
    "export",
)

_STATE_CONCURRENCY_KEYWORDS = (
    "state",
    "store",
    "transaction",
    "tx",
    "mutex",
    "lock",
    "atomic",
    "concurrent",
    "worker",
    "queue",
    "payment",
    "billing",
    "ledger",
    "balance",
    "vault",
    "cache",
    "db",
    "database",
    "repository",
)

_MIGRATION_PATH_KEYWORDS = (
    "migrations/",
    "migration",
    "alembic/",
    "prisma/migrations/",
    "db/migrate/",
    "flyway/",
    "liquibase/",
)

_TEST_PATH_KEYWORDS = (
    "tests/",
    "test/",
    "__tests__/",
    "spec/",
    "test_",
    "_test.",
    ".test.",
    ".spec.",
)


class FetchError(RuntimeError):
  """Structured actionable error raised during repository or diff fetching."""

  def __init__(
      self,
      message: str,
      *,
      kind: str = "unknown",
      status_code: int | None = None,
      hint: str = "",
  ) -> None:
    super().__init__(message)
    self.kind = kind
    self.status_code = status_code
    self.hint = hint

_HIGH_SIGNAL_FILENAMES = frozenset({
    "__init__.py",
    "index.html",
    "index.tmpl",
    "index.ts",
    "index.js",
    "main.py",
    "main.go",
    "main.rs",
    "lib.rs",
    "mod.rs",
    "app.py",
    "server.py",
    "skill.md",
    "plugin.json",
    "dockerfile",
})

_SCORE_KEYWORD_BUCKETS: tuple[tuple[tuple[str, ...], float], ...] = (
    (
        (
            "cli",
            "server",
            "api",
            "fast_api",
            "router",
            "handler",
            "entry",
            "skill",
            "plugin",
            "frontend",
            "ui",
            "web",
        ),
        18.0,
    ),
    (
        (
            "runner",
            "engine",
            "workflow",
            "orchestrat",
            "dispatch",
            "context",
            "runtime",
            "executor",
            "build_",
            "fetch_",
        ),
        20.0,
    ),
    (
        (
            "agent",
            "controller",
            "service",
            "core",
            "domain",
            "manager",
            "model",
            "client",
            "index.html",
            "index.tmpl",
            "data",
            "bigquery",
            "vertex",
            "gemini",
            "multimodal",
        ),
        16.0,
    ),
    (
        (
            "flow",
            "event",
            "pipeline",
            "stream",
            "state",
            "session",
            "bus",
            "hook",
            "audio",
            "render",
            "query",
            "search",
            "embed",
        ),
        16.0,
    ),
    (
        (
            "tool",
            "plugin",
            "adapter",
            "storage",
            "db",
            "eval",
            "memory",
            "llm",
            "schema",
            "sql",
            "terraform",
            "setup",
        ),
        14.0,
    ),
)

_ENTRY_FILENAMES = frozenset({
    "__init__.py",
    "index.ts",
    "index.js",
    "main.py",
    "main.go",
    "lib.rs",
    "app.py",
    "index.html",
    "index.tmpl",
})

_ENTRY_KEYWORDS = (
    "cli",
    "cmd/",
    "api/",
    "fast_api",
    "server",
    "http",
    "routes",
    "frontend",
    "ui/",
)
_ENGINE_KEYWORDS = (
    "runner",
    "engine",
    "workflow",
    "orchestrat",
    "invocation",
    "runtime",
    "executor",
    "scheduler",
)
_AGENTS_KEYWORDS = (
    "agent",
    "domain",
    "controller",
    "core",
    "entity",
    "hierarchy",
    "service",
    "model",
)
_FLOWS_KEYWORDS = (
    "flow",
    "event",
    "pipeline",
    "stream",
    "bus",
    "middleware",
    "processor",
    "step",
    "query",
    "search",
)

_SKIP_WALK_DIRS = frozenset({
    "node_modules",
    "__pycache__",
    "venv",
    ".venv",
    "dist",
    "build",
    "target",
})

_GITHUB_TARGET_PATTERN = re.compile(
    r"https?://github\.com/([^/]+/[^/#?]+?)(?:\.git)?"
    r"(?:/(?:tree|blob)/([^/#?]+)(?:/([^#?]*))?)?/?"
)
_GITHUB_REPO_PATTERN = re.compile(
    r"https?://github\.com/([^/]+/[^/#?]+?)(?:\.git)?(?:/.*)?"
)
_VALID_REPO_SLUG_PATTERN = re.compile(
    r"^(?![.]{1,2}/)[A-Za-z0-9_.-]+/(?![.]{1,2}$)[A-Za-z0-9_.-]+$"
)
_SYMBOL_DECL_PATTERN = re.compile(
    r"^(?:export\s+)?(?:default\s+)?(?:async\s+)?"
    r"(?:class|interface|type|function|func|struct|enum|contract|library|event|modifier|message|service|rpc)\s+([A-Za-z0-9_]+)"
)
_SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if sys.platform.startswith("win") and not os.environ.get(
    "NoDefaultCurrentDirectoryInExePath"
):
  os.environ["NoDefaultCurrentDirectoryInExePath"] = "1"


def _is_abs_search_dir(entry: str, platform: str) -> bool:
  """Returns True when `entry` is an absolute path on `platform`."""
  if not entry or entry == ".":
    return False
  if platform.startswith("win"):
    return bool(ntpath.splitdrive(entry)[0]) and ntpath.isabs(entry)
  return posixpath.isabs(entry)


def _clean_search_path(
    raw_path: str | None,
    platform: str | None = None,
) -> list[str]:
  """Strips empty, '.', and relative entries from a PATH string."""
  active_platform = sys.platform if platform is None else platform
  if not raw_path:
    return []
  sep = ";" if active_platform.startswith("win") else os.pathsep
  dirs: list[str] = []
  for raw_entry in raw_path.split(sep):
    entry = (
        raw_entry.strip().strip('"')
        if active_platform.startswith("win")
        else raw_entry
    )
    if _is_abs_search_dir(entry, active_platform):
      dirs.append(entry)
  return dirs


def _resolve_executable(
    name: str,
    platform: str | None = None,
) -> str | None:
  """Resolves `name` to an absolute executable path without searching cwd."""
  active_platform = sys.platform if platform is None else platform
  if active_platform.startswith("win") and not os.environ.get(
      "NoDefaultCurrentDirectoryInExePath"
  ):
    os.environ["NoDefaultCurrentDirectoryInExePath"] = "1"
  raw_path = os.environ["PATH"] if "PATH" in os.environ else os.defpath
  safe_dirs = _clean_search_path(raw_path, active_platform)
  if not safe_dirs:
    return None
  is_win = active_platform.startswith("win")
  path_mod = ntpath if is_win else posixpath
  norm = (
      (lambda p: ntpath.normcase(ntpath.normpath(p)))
      if is_win
      else posixpath.normpath
  )
  allowed_parents = {norm(directory) for directory in safe_dirs}

  def _is_allowed_hit(candidate: str | None) -> bool:
    return (
        bool(candidate)
        and _is_abs_search_dir(candidate, active_platform)
        and norm(path_mod.dirname(candidate)) in allowed_parents
    )

  sep = ";" if is_win else os.pathsep
  resolved = shutil.which(name, path=sep.join(safe_dirs))
  if _is_allowed_hit(resolved):
    return resolved
  if resolved:
    for directory in safe_dirs:
      fallback = shutil.which(path_mod.join(directory, name))
      if _is_allowed_hit(fallback):
        return fallback
  return None


def _safe_subprocess_kwargs(platform: str | None = None) -> dict[str, Any]:
  """Returns `cwd` and `env` kwargs isolating child spawns from untrusted cwd."""
  active_platform = sys.platform if platform is None else platform
  kwargs: dict[str, Any] = {"cwd": _SCRIPT_DIR}
  if active_platform.startswith("win"):
    child_env = dict(os.environ)
    child_env["NoDefaultCurrentDirectoryInExePath"] = "1"
    kwargs["env"] = child_env
  return kwargs


def _windows_rundll32_path() -> str:
  """Returns `%SystemRoot%\\System32\\rundll32.exe` using an absolute root."""
  raw_root = (
      os.environ.get("SystemRoot")
      or os.environ.get("SYSTEMROOT")
      or os.environ.get("windir")
      or os.environ.get("WINDIR")
      or r"C:\Windows"
  )
  cleaned_root = raw_root.strip().strip('"')
  if not _is_abs_search_dir(cleaned_root, "win32"):
    cleaned_root = r"C:\Windows"
  return ntpath.join(cleaned_root, "System32", "rundll32.exe")


def _is_plugin_or_repo_root(candidate: pathlib.Path) -> bool:
  """Returns True when `candidate` is the plugin or repository root."""
  web_dir = candidate / "web"
  return (
      (candidate / "plugin.json").exists()
      or (web_dir / "index.html").exists()
      or (web_dir / "index.tmpl").exists()
      or (web_dir / "data-adk.js").exists()
  )


def _is_within_root(target: pathlib.Path, root: pathlib.Path) -> bool:
  """Returns True if `target` resolves inside `root` (blocks external symlinks)."""
  try:
    return target.resolve().is_relative_to(root.resolve())
  except (OSError, ValueError):
    return False


def _validate_repo_slug(repo: str) -> str:
  """Validates a GitHub `owner/repo` slug before building API URLs."""
  cleaned = repo.strip()
  if not _VALID_REPO_SLUG_PATTERN.fullmatch(cleaned):
    raise ValueError(f"Invalid GitHub owner/repo identifier: {repo!r}")
  return cleaned


def _validate_diff_range(diff_range: str) -> str:
  """Validates `diff_range` to prevent git option injection."""
  cleaned = diff_range.strip()
  if not cleaned or cleaned.startswith("-"):
    raise ValueError(f"Invalid git diff range: {diff_range!r}")
  if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
    raise ValueError(f"Invalid control character in git diff range: {diff_range!r}")
  for endpoint in re.split(r"\.{2,3}", cleaned):
    if endpoint.startswith("-"):
      raise ValueError(f"Invalid revision endpoint in git diff range: {diff_range!r}")
  return cleaned


def resolve_repo_root(script_dir: pathlib.Path | None = None) -> pathlib.Path:
  """Resolves the plugin or skill root from `scripts/` or skill subdirectories.

  Args:
    script_dir: Directory containing the script. When `None`, resolves from this
      file's parent directory.

  Returns:
    The resolved plugin root directory when `plugin.json` or `web/` is present,
    or the immediate skill parent directory for standalone skill installs.
  """
  base = (script_dir or pathlib.Path(__file__).resolve().parent).resolve()
  plugin_candidate = base.parent.parent.parent
  direct_candidate = base.parent
  if _is_plugin_or_repo_root(plugin_candidate):
    return plugin_candidate
  if _is_plugin_or_repo_root(direct_candidate):
    return direct_candidate
  return direct_candidate


def resolve_web_index(repo_root: pathlib.Path) -> pathlib.Path | None:
  """Resolves a built `.html` viewer page without ever falling back to `.tmpl`.

  Args:
    repo_root: Repository, plugin, or skill root directory.

  Returns:
    Path to a built `index.html` file if one exists on disk, or `None` when no
    end-product HTML file has been built yet.
  """
  for candidate in (
      repo_root / "web" / "index.html",
      repo_root / "examples" / "self-walkthrough" / "index.html",
  ):
    if candidate.exists():
      return candidate
  return None


def open_target(
    target_path: pathlib.Path,
    platform: str | None = None,
    runner: Callable[..., Any] = subprocess.run,
    startfile_fn: Callable[[str], Any] | None = None,
) -> bool:
  """Opens a built HTML or media file in the default viewer safely.

  Never opens raw `.tmpl` template files or invokes `cmd.exe /c start`.

  Args:
    target_path: Local built HTML or media path to open.
    platform: Platform identifier such as `darwin`, `win32`, or `linux`.
    runner: Subprocess execution callable accepting a command sequence.
    startfile_fn: Optional `os.startfile` override for Windows testing.

  Returns:
    True if the launcher was invoked cleanly, or False on `.tmpl` or OS errors.
  """
  if target_path.suffix.lower() == ".tmpl":
    return False
  active_platform = sys.platform if platform is None else platform
  exec_kwargs = _safe_subprocess_kwargs(active_platform)
  try:
    if active_platform == "darwin":
      open_exe = _resolve_executable("open", active_platform) or "/usr/bin/open"
      runner([open_exe, str(target_path)], check=False, **exec_kwargs)
    elif active_platform.startswith("win"):
      opener = startfile_fn or getattr(os, "startfile", None)
      if opener is not None and runner is subprocess.run:
        opener(str(target_path))
      elif startfile_fn is not None:
        startfile_fn(str(target_path))
      else:
        runner(
            [
                _windows_rundll32_path(),
                "url.dll,FileProtocolHandler",
                str(target_path),
            ],
            check=False,
            **exec_kwargs,
        )
    else:
      xdg_exe = _resolve_executable("xdg-open", active_platform)
      if xdg_exe is None and runner is subprocess.run:
        raise FileNotFoundError("xdg-open")
      runner([xdg_exe or "xdg-open", str(target_path)], check=False, **exec_kwargs)
    return True
  except (OSError, subprocess.SubprocessError):
    print(
        "Could not auto-open browser in this environment. "
        f"Open manually: {target_path}"
    )
    return False


def parse_github_target(target: str) -> tuple[str, str | None, str]:
  """Parses a GitHub target into `(owner/repo, branch, subpath_prefix)`.

  Args:
    target: Raw GitHub URL, `owner/repo` slug, or local path string.

  Returns:
    A 3-tuple `(repo, branch, subpath)` where `branch` is `None` when the target
    does not include an explicit `/tree/<branch>` or `/blob/<branch>` segment.
  """
  cleaned = target.strip()
  match = _GITHUB_TARGET_PATTERN.fullmatch(cleaned)
  if match:
    repo = match.group(1)
    branch = match.group(2) or None
    subpath = (match.group(3) or "").strip("/")
    return repo, branch, subpath
  return normalize_repo_target(cleaned), None, ""


def normalize_repo_target(target: str) -> str:
  """Normalizes `https://github.com/owner/repo(.git)` into `owner/repo`."""
  cleaned = target.strip()
  match = _GITHUB_REPO_PATTERN.fullmatch(cleaned)
  if match:
    return match.group(1)
  return cleaned


def has_gh_cli() -> bool:
  """Returns True if the `gh` CLI is installed and authenticated."""
  gh_exe = _resolve_executable("gh")
  if not gh_exe:
    return False
  try:
    subprocess.run(
        [gh_exe, "auth", "status"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
        **_safe_subprocess_kwargs(),
    )
    return True
  except (OSError, subprocess.CalledProcessError):
    return False


def score_file_path(path: str, size_bytes: int = 0) -> float:
  """Computes a heuristic centrality score to rank candidate source files."""
  path_lower = path.lower()
  name_lower = pathlib.Path(path).name.lower()
  depth = len(pathlib.Path(path).parts)

  score = 50.0 - min(depth * 3.5, 25.0)
  if name_lower in _HIGH_SIGNAL_FILENAMES:
    score += 25.0
  for keywords, weight in _SCORE_KEYWORD_BUCKETS:
    if any(keyword in path_lower for keyword in keywords):
      score += weight

  if 0 < size_bytes < 120 and name_lower != "__init__.py":
    score -= 20.0
  elif size_bytes > 500_000:
    score -= 15.0

  return score


def guess_layer(path: str) -> str:
  """Suggests one of the 5 architectural layers based on path keywords."""
  path_lower = path.lower()
  name_lower = pathlib.Path(path).name.lower()
  if name_lower in _ENTRY_FILENAMES or any(
      keyword in path_lower for keyword in _ENTRY_KEYWORDS
  ):
    return "entry"
  if any(keyword in path_lower for keyword in _ENGINE_KEYWORDS):
    return "engine"
  if any(keyword in path_lower for keyword in _AGENTS_KEYWORDS):
    return "agents"
  if any(keyword in path_lower for keyword in _FLOWS_KEYWORDS):
    return "flows"
  return "capabilities"


def filter_and_rank_paths(
    entries: Sequence[tuple[str, int]],
    max_files: int,
) -> list[str]:
  """Filters non-source paths and returns the top-ranked relative file paths.

  Args:
    entries: Sequence of `(relative_path, size_bytes)` pairs.
    max_files: Maximum number of ranked file paths to return.

  Returns:
    Up to `max_files` relative file paths ordered by descending score.
  """
  scored: list[tuple[float, str]] = []
  for rel_path, size_bytes in entries:
    file_path = pathlib.Path(rel_path)
    name_lower = file_path.name.lower()
    ext = file_path.suffix.lower()
    if ext not in CODE_EXTENSIONS and name_lower not in CODE_FILENAMES:
      continue
    if any(skip in rel_path for skip in SKIP_SUBSTRINGS):
      continue
    scored.append((score_file_path(rel_path, size_bytes), rel_path))
  scored.sort(key=lambda item: (-item[0], item[1]))
  return [rel_path for _, rel_path in scored[:max_files]]


def _scope_blobs(
    tree_items: Sequence[Mapping[str, Any]],
    subpath: str = "",
) -> list[tuple[str, int]]:
  """Extracts `(relative_path, size_bytes)` blob entries scoped to `subpath`."""
  clean_subpath = subpath.strip("/")
  prefix = f"{clean_subpath}/" if clean_subpath else ""
  blobs: list[tuple[str, int]] = []
  for item in tree_items:
    if item.get("type") != "blob":
      continue
    full_path = str(item["path"])
    if prefix:
      if not full_path.startswith(prefix):
        continue
      rel_path = full_path[len(prefix) :]
    else:
      rel_path = full_path
    if not rel_path:
      continue
    blobs.append((rel_path, int(item.get("size", 0))))
  return blobs


def _sanitize_error_detail(text: str, max_len: int = 240) -> str:
  """Trims error output and redacts credential-like patterns before display."""
  cleaned = re.sub(
      r"(?i)(bearer\s+|token\s+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)[A-Za-z0-9_.\-]*",
      "[REDACTED]",
      str(text or ""),
  )
  cleaned = " ".join(cleaned.split())
  return cleaned[:max_len]


def _raise_github_http_error(
    err: urllib_error.HTTPError,
    repo: str,
    context: str,
) -> None:
  """Translates a GitHub HTTP error into an actionable FetchError."""
  code = int(getattr(err, "code", 0) or 0)
  headers = getattr(err, "headers", None) or {}
  remaining = str(headers.get("X-RateLimit-Remaining", "")).strip()
  reset_at = str(headers.get("X-RateLimit-Reset", "")).strip()
  body = ""
  try:
    raw = err.read()
    if isinstance(raw, bytes):
      body = raw.decode("utf-8", errors="replace")
    elif isinstance(raw, str):
      body = raw
  except OSError:
    body = ""
  detail = _sanitize_error_detail(body or getattr(err, "reason", ""))
  lower_body = body.lower()

  if code == 404:
    hint = (
        f"Verify that '{repo}' and its branch exist. If this is a private "
        "repository, authenticate with 'gh auth login' and rerun with '--mode gh'."
    )
    raise FetchError(
        f"GitHub API 404 while {context} for '{repo}': {detail or 'Not Found'}. {hint}",
        kind="not_found",
        status_code=404,
        hint=hint,
    ) from err
  if code == 403 and (remaining == "0" or "rate limit" in lower_body):
    reset_note = f" (reset epoch: {reset_at})" if reset_at else ""
    hint = (
        "GitHub unauthenticated API rate limit reached (60 req/hr). Wait for "
        f"reset{reset_note} or authenticate with 'gh auth login' and use '--mode gh' (5,000 req/hr)."
    )
    raise FetchError(
        f"GitHub API 403 rate limit while {context} for '{repo}'. {hint}",
        kind="rate_limit",
        status_code=403,
        hint=hint,
    ) from err
  if code in (401, 403):
    hint = (
        "Authentication or repository access is required. Run 'gh auth login' "
        "(or check token repository permissions) and rerun with '--mode gh'."
    )
    raise FetchError(
        f"GitHub API {code} access denied while {context} for '{repo}': {detail or 'Forbidden'}. {hint}",
        kind="auth",
        status_code=code,
        hint=hint,
    ) from err
  if code >= 500:
    hint = "GitHub returned a transient server error. Wait a moment and retry."
    raise FetchError(
        f"GitHub API {code} transient error while {context} for '{repo}': {detail}. {hint}",
        kind="network",
        status_code=code,
        hint=hint,
    ) from err
  raise FetchError(
      f"GitHub API HTTP {code} while {context} for '{repo}': {detail}",
      kind="unknown",
      status_code=code,
  ) from err


def _fetch_github_json(
    url: str,
    headers: Mapping[str, str],
    timeout: int,
    repo: str,
    context: str,
) -> dict[str, Any]:
  """Fetches and decodes JSON from GitHub with actionable error diagnostics."""
  req = urllib_request.Request(url, headers=dict(headers))
  try:
    with urllib_request.urlopen(req, timeout=timeout) as response:
      return json.loads(response.read().decode("utf-8"))
  except urllib_error.HTTPError as err:
    _raise_github_http_error(err, repo, context)
    raise  # pragma: no cover
  except (urllib_error.URLError, TimeoutError, http_client.HTTPException, OSError) as err:
    detail = _sanitize_error_detail(getattr(err, "reason", str(err)))
    hint = "Check network connectivity, DNS/proxy settings, or retry shortly (transient network error)."
    raise FetchError(
        f"Network error while {context} for '{repo}': {detail}. {hint}",
        kind="network",
        hint=hint,
    ) from err
  except json.JSONDecodeError as err:
    raise FetchError(
        f"GitHub API returned invalid JSON while {context} for '{repo}': {err}",
        kind="network",
    ) from err


def fetch_github_public(
    repo: str,
    max_files: int = 24,
    branch_override: str | None = None,
    subpath: str = "",
) -> dict[str, Any]:
  """Fetches a public GitHub repository via REST metadata and raw content CDN.

  Args:
    repo: GitHub `owner/repo` identifier.
    max_files: Maximum candidate files whose contents should be downloaded.
    branch_override: Explicit branch or tag ref. When `None`, uses the
      repository's `default_branch` (or `"main"`).
    subpath: Optional monorepo subdirectory prefix.

  Returns:
    Repository metadata, blob list, and downloaded file contents keyed by path.
  """
  repo = _validate_repo_slug(repo)
  headers = {"User-Agent": "repo-walkthrough/1.0"}
  meta_url = f"https://api.github.com/repos/{repo}"
  meta = _fetch_github_json(meta_url, headers, 15, repo, "fetching repository metadata")

  branch = branch_override or meta.get("default_branch", "main")
  encoded_branch = urllib_parse.quote(branch, safe="")
  tree_url = (
      f"https://api.github.com/repos/{repo}/git/trees/"
      f"{encoded_branch}?recursive=1"
  )
  tree_data = _fetch_github_json(tree_url, headers, 20, repo, f"fetching git tree for '{branch}'")

  blobs = _scope_blobs(tree_data.get("tree", []), subpath=subpath)
  selected = filter_and_rank_paths(blobs, max_files)

  clean_subpath = subpath.strip("/")
  prefix = f"{clean_subpath}/" if clean_subpath else ""
  file_contents: dict[str, str] = {}
  fetch_warnings: list[str] = []
  for rel_path in selected:
    full_path = f"{prefix}{rel_path}"
    encoded_path = urllib_parse.quote(full_path)
    raw_url = (
        f"https://raw.githubusercontent.com/{repo}/"
        f"{encoded_branch}/{encoded_path}"
    )
    try:
      file_req = urllib_request.Request(raw_url, headers=headers)
      with urllib_request.urlopen(file_req, timeout=10) as file_response:
        file_contents[rel_path] = file_response.read().decode(
            "utf-8", errors="replace"
        )
    except (
        OSError,
        urllib_error.URLError,
        http_client.HTTPException,
        ValueError,
    ) as err:
      file_contents[rel_path] = ""
      fetch_warnings.append(
          f"Could not fetch raw file '{rel_path}': {_sanitize_error_detail(str(err))}"
      )

  result: dict[str, Any] = {
      "repo": repo,
      "subpath": subpath,
      "branch": branch,
      "description": meta.get("description") or f"GitHub repository {repo}",
      "stars": str(meta.get("stargazers_count", 0)),
      "language": meta.get("language") or "Code",
      "total_files": len(blobs),
      "all_paths": [rel_path for rel_path, _ in blobs],
      "files": file_contents,
  }
  if fetch_warnings:
    result["warnings"] = fetch_warnings
  return result


def _run_gh_api(
    gh_exe: str,
    args: Sequence[str],
    exec_kwargs: Mapping[str, Any],
    repo: str,
    context: str,
) -> str:
  """Runs `gh api` with actionable error messages for auth, 404, rate-limit, and transient failures."""
  try:
    return subprocess.check_output(
        [gh_exe, "api", *args],
        encoding="utf-8",
        errors="replace",
        stderr=subprocess.PIPE,
        **exec_kwargs,
    )
  except subprocess.CalledProcessError as err:
    stderr_text = err.stderr or ""
    detail = _sanitize_error_detail(stderr_text or str(err))
    lower = stderr_text.lower()
    if "404" in lower or "not found" in lower:
      hint = f"Verify '{repo}' exists and your authenticated GitHub account has access."
      raise FetchError(
          f"gh api 404 while {context} for '{repo}': {detail}. {hint}",
          kind="not_found",
          status_code=404,
          hint=hint,
      ) from err
    if "rate limit" in lower or "429" in lower:
      hint = "GitHub API rate limit reached via gh CLI. Wait until the rate limit resets and retry."
      raise FetchError(
          f"gh api rate limit while {context} for '{repo}': {detail}. {hint}",
          kind="rate_limit",
          status_code=403,
          hint=hint,
      ) from err
    if "401" in lower or "403" in lower or "auth" in lower or "forbidden" in lower:
      hint = "Run 'gh auth status' or 'gh auth login' to refresh credentials and check repository permissions."
      raise FetchError(
          f"gh api auth/permission error while {context} for '{repo}': {detail}. {hint}",
          kind="auth",
          status_code=403,
          hint=hint,
      ) from err
    raise FetchError(
        f"gh api failed (exit {err.returncode}) while {context} for '{repo}': {detail}",
        kind="network",
    ) from err


def fetch_github_via_gh(
    repo: str,
    max_files: int = 24,
    branch_override: str | None = None,
    subpath: str = "",
) -> dict[str, Any]:
  """Fetches a private or public GitHub repository via authenticated `gh api`.

  Args:
    repo: GitHub `owner/repo` identifier.
    max_files: Maximum candidate files whose contents should be downloaded.
    branch_override: Explicit branch or tag ref. When `None`, uses the
      repository's `default_branch` (or `"main"`).
    subpath: Optional monorepo subdirectory prefix.

  Returns:
    Repository metadata, blob list, and decoded file contents keyed by path.
  """
  repo = _validate_repo_slug(repo)
  gh_exe = _resolve_executable("gh")
  if not gh_exe:
    raise FileNotFoundError(
        "gh CLI executable not found on PATH. Install GitHub CLI (https://cli.github.com) "
        "and run 'gh auth login', or use '--mode public' for public repositories."
    )
  exec_kwargs = _safe_subprocess_kwargs()
  meta_raw = _run_gh_api(gh_exe, [f"repos/{repo}"], exec_kwargs, repo, "fetching repository metadata")
  meta = json.loads(meta_raw)
  branch = branch_override or meta.get("default_branch", "main")
  encoded_branch = urllib_parse.quote(branch, safe="")

  tree_endpoint = f"repos/{repo}/git/trees/{encoded_branch}?recursive=1"
  tree_raw = _run_gh_api(gh_exe, [tree_endpoint], exec_kwargs, repo, f"fetching git tree for '{branch}'")
  tree_data = json.loads(tree_raw)

  blobs = _scope_blobs(tree_data.get("tree", []), subpath=subpath)
  selected = filter_and_rank_paths(blobs, max_files)

  clean_subpath = subpath.strip("/")
  prefix = f"{clean_subpath}/" if clean_subpath else ""
  file_contents: dict[str, str] = {}
  for rel_path in selected:
    full_path = f"{prefix}{rel_path}"
    encoded_path = urllib_parse.quote(full_path)
    content_endpoint = (
        f"repos/{repo}/contents/{encoded_path}?ref={encoded_branch}"
    )
    try:
      b64_content = subprocess.check_output(
          [gh_exe, "api", content_endpoint, "--jq", ".content"],
          encoding="utf-8",
          errors="replace",
          **exec_kwargs,
      )
      file_contents[rel_path] = base64.b64decode(b64_content).decode(
          "utf-8", errors="replace"
      )
    except (OSError, subprocess.SubprocessError, ValueError):
      file_contents[rel_path] = ""

  return {
      "repo": repo,
      "subpath": subpath,
      "branch": branch,
      "description": meta.get("description") or f"GitHub repository {repo}",
      "stars": str(meta.get("stargazers_count", 0)),
      "language": meta.get("language") or "Code",
      "total_files": len(blobs),
      "all_paths": [rel_path for rel_path, _ in blobs],
      "files": file_contents,
  }


def fetch_local_dir(
    local_path: pathlib.Path,
    max_files: int = 24,
) -> dict[str, Any]:
  """Analyzes a local directory or single file without network requests.

  Args:
    local_path: Local filesystem directory or file path to inspect.
    max_files: Maximum candidate files whose contents should be loaded.

  Returns:
    Repository metadata, discovered file paths, and loaded file contents.

  Raises:
    FileNotFoundError: If `local_path` does not exist.
  """
  local_path = local_path.resolve()
  base_dir = local_path if local_path.is_dir() else local_path.parent
  all_entries: list[tuple[str, int]] = []
  if local_path.is_file():
    all_entries.append((local_path.name, local_path.stat().st_size))
  elif local_path.is_dir():
    for root, dirs, filenames in os.walk(local_path):
      dirs[:] = [
          dirname
          for dirname in dirs
          if not dirname.startswith(".") and dirname not in _SKIP_WALK_DIRS
      ]
      for filename in filenames:
        candidate_path = pathlib.Path(root) / filename
        if candidate_path.is_symlink() and not _is_within_root(
            candidate_path, local_path
        ):
          continue
        rel_path = candidate_path.relative_to(local_path).as_posix()
        is_code = (
            candidate_path.suffix.lower() in CODE_EXTENSIONS
            or candidate_path.name.lower() in CODE_FILENAMES
        )
        if is_code:
          try:
            size_bytes = candidate_path.stat().st_size
          except OSError:
            size_bytes = 0
          all_entries.append((rel_path, size_bytes))
  else:
    raise FileNotFoundError(f"Path not found: {local_path}")

  selected = filter_and_rank_paths(all_entries, max_files)
  file_contents: dict[str, str] = {}
  for rel_path in selected:
    target_file = base_dir / rel_path
    if not _is_within_root(target_file, base_dir):
      continue
    try:
      file_contents[rel_path] = target_file.read_text(
          encoding="utf-8", errors="replace"
      )
    except OSError:
      file_contents[rel_path] = ""

  return {
      "repo": local_path.name,
      "subpath": "",
      "branch": "main",
      "description": f"Local repository at {local_path}",
      "stars": "Local",
      "language": "Code",
      "total_files": len(all_entries),
      "all_paths": [rel_path for rel_path, _ in all_entries],
      "files": file_contents,
  }


def _extract_notebook_source(raw_source: str) -> str:
  """Extracts concatenated code-cell text from an `.ipynb` JSON document."""
  try:
    notebook = json.loads(raw_source)
    code_lines: list[str] = []
    for cell in notebook.get("cells", []):
      if cell.get("cell_type") == "code":
        cell_src = cell.get("source", [])
        if isinstance(cell_src, list):
          code_lines.extend("".join(cell_src).splitlines())
        elif isinstance(cell_src, str):
          code_lines.extend(cell_src.splitlines())
    return "\n".join(code_lines)
  except (json.JSONDecodeError, TypeError, AttributeError):
    # Fall back to raw file text if the notebook JSON is malformed.
    return raw_source


def _extract_python_doc_and_symbols(
    source: str,
    warnings_out: list[str] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
  """Extracts the top-level docstring and public symbols from Python code."""
  doc = ""
  symbols: list[dict[str, Any]] = []
  try:
    tree = ast.parse(source)
  except (SyntaxError, ValueError, RecursionError) as err:
    if warnings_out is not None:
      warnings_out.append(
          f"Python AST parse limitation ({type(err).__name__}: "
          f"{_sanitize_error_detail(str(err), 120)}); used line-based summary."
      )
    return doc, symbols

  raw_doc = ast.get_docstring(tree)
  if raw_doc:
    doc = raw_doc.strip().splitlines()[0]
  for node in tree.body:
    if isinstance(node, ast.ClassDef):
      class_doc = (ast.get_docstring(node) or "").strip().splitlines()
      summary = class_doc[0] if class_doc else f"Class {node.name}"
      symbols.append({"name": node.name, "line": node.lineno, "desc": summary})
    elif isinstance(
        node, (ast.FunctionDef, ast.AsyncFunctionDef)
    ) and not node.name.startswith("_"):
      func_doc = (ast.get_docstring(node) or "").strip().splitlines()
      summary = func_doc[0] if func_doc else f"Function {node.name}()"
      symbols.append(
          {"name": f"{node.name}()", "line": node.lineno, "desc": summary}
      )
  return doc, symbols


def parse_file_metadata(path: str, source: str) -> dict[str, Any]:
  """Extracts line count, header summary, top symbols, and a code snippet."""
  parse_warnings: list[str] = []
  if path.endswith(".ipynb"):
    source = _extract_notebook_source(source)

  lines = source.splitlines()
  line_count = len(lines)
  doc = ""
  symbols: list[dict[str, Any]] = []

  if path.endswith((".py", ".ipynb")):
    doc, symbols = _extract_python_doc_and_symbols(
        source, warnings_out=parse_warnings
    )
  else:
    for line_num, raw_line in enumerate(lines[:120], start=1):
      stripped = raw_line.strip()
      is_comment = stripped.startswith(("//", "/*", "*", "--", "<!--"))
      if not doc and is_comment and len(stripped.lstrip("/*-<!> ")) > 12:
        doc = stripped.lstrip("/*-<!> ").rstrip("-> ").strip()
      match = _SYMBOL_DECL_PATTERN.search(stripped)
      if match:
        symbols.append(
            {"name": match.group(1), "line": line_num, "desc": stripped[:90]}
        )

  comment_prefixes = ("#", "//", "/*", "*", "--")
  non_comment = [
      line
      for line in lines
      if line.strip() and not line.strip().startswith(comment_prefixes)
  ]
  snippet = "\n".join(non_comment[:10])[:420]

  meta: dict[str, Any] = {
      "path": path,
      "label": pathlib.Path(path).name,
      "suggestedLayer": guess_layer(path),
      "lines": line_count,
      "doc": doc,
      "symbols": symbols[:6],
      "snippetPreview": snippet,
  }
  if parse_warnings:
    meta["parseWarnings"] = parse_warnings
  return meta


def _extract_diff_preview(patch_text: str, max_lines: int = 16) -> str:
  """Extracts a compact unified diff snippet for the node inspector."""
  out: list[str] = []
  for line in patch_text.splitlines():
    if line.startswith(("diff --git", "index ", "--- ", "+++ ")):
      continue
    if line.startswith("@@") or line.startswith(("+", "-", " ")):
      out.append(line[:110])
      if len(out) >= max_lines:
        break
  return "\n".join(out)


def _count_diff_hunks(patch_text: str) -> int:
  """Counts unified diff hunk headers (`@@ ... @@`) in `patch_text`."""
  return sum(1 for line in patch_text.splitlines() if line.startswith("@@"))


def classify_diff_file(
    rel_path: str, is_binary: bool = False
) -> tuple[str, bool, str]:
  """Classifies a changed path into a review category without silent drops.

  Returns:
    `(category, supported, reason)` where `supported` indicates whether text
    diff/source parsing is supported for the file.
  """
  if is_binary:
    return "binary", False, "Binary file (non-text diff)"

  path_lower = rel_path.lower().replace("\\", "/")
  file_path = pathlib.Path(rel_path)
  name_lower = file_path.name.lower()
  ext = file_path.suffix.lower()

  if name_lower in LOCKFILE_NAMES or name_lower.endswith(".lock"):
    return "lockfile", True, ""
  if any(marker in path_lower for marker in _MIGRATION_PATH_KEYWORDS):
    return "migration", True, ""
  if any(marker in path_lower for marker in _TEST_PATH_KEYWORDS):
    return "test", True, ""
  if (
      name_lower in MANIFEST_NAMES
      or path_lower.startswith(".github/workflows/")
      or "/.github/workflows/" in path_lower
      or name_lower.startswith("dockerfile")
      or name_lower.startswith("docker-compose")
  ):
    return "manifest", True, ""
  if any(marker in path_lower for marker in GENERATED_MARKERS):
    return "generated", True, ""
  if ext in DOCS_EXTENSIONS or name_lower.startswith("license"):
    return "docs", True, ""
  if ext in CODE_EXTENSIONS or name_lower in CODE_FILENAMES:
    if ext in CONFIG_EXTENSIONS:
      return "config", True, ""
    return "source", True, ""
  if ext in CONFIG_EXTENSIONS or name_lower.startswith("."):
    return "config", True, ""
  ext_label = ext or "(no extension)"
  return (
      "unsupported",
      False,
      f"Unrecognized extension {ext_label}; raw text diff preserved if UTF-8",
  )


def _path_matches_keywords(
    rel_path: str, keywords: tuple[str, ...]
) -> bool:
  """Matches domain keywords against normalized path tokens (excluding file extension)."""
  norm = rel_path.lower().replace("\\", "/")
  pure = pathlib.PurePosixPath(norm)
  stem_path = str(pure.with_suffix("")) if pure.suffix else norm
  tokens = re.findall(r"[a-z0-9]+", stem_path)
  if not tokens:
    return False
  for kw in keywords:
    kw_clean = kw.strip("/").lower()
    if not kw_clean:
      continue
    for tok in tokens:
      if tok == kw_clean:
        return True
      if len(kw_clean) >= 4 and tok.startswith(kw_clean):
        return True
      if kw_clean == "auth" and "auth" in tok:
        return True
  return False


def _is_formatting_only_patch(
    patch_text: str, *, is_docs: bool = False
) -> bool:
  """Returns True when a patch appears to change only whitespace or formatting."""
  added_lines: list[str] = []
  deleted_lines: list[str] = []
  for line in patch_text.splitlines():
    if line.startswith("+++") or line.startswith("---"):
      continue
    if line.startswith("+"):
      added_lines.append(line[1:])
    elif line.startswith("-"):
      deleted_lines.append(line[1:])
  if not added_lines or not deleted_lines:
    return False
  added_compact = re.sub(r"\s+", "", "".join(added_lines))
  deleted_compact = re.sub(r"\s+", "", "".join(deleted_lines))
  if added_compact == deleted_compact:
    return True
  if is_docs:
    # In Markdown/docs, '#' is a heading and '*' is a bullet, not code comments.
    return False
  # Also detect pure comment-only or blank-line-only reformatting in code files
  comment_only = all(
      not ln.strip() or ln.strip().startswith(("#", "//", "/*", "*", "--"))
      for ln in (*added_lines, *deleted_lines)
  )
  return comment_only


def score_diff_impact(
    rel_path: str,
    status: str,
    added: int,
    deleted: int,
    *,
    patch_text: str = "",
    category: str = "source",
    is_binary: bool = False,
) -> tuple[float, list[str]]:
  """Computes an impact-first ranking score and deterministic rationale hints."""
  if is_binary:
    return -100.0, ["binary file (unsupported)"]

  ext = pathlib.Path(rel_path).suffix.lower()
  signals: list[str] = []
  score = 40.0

  # Category baseline adjustments
  if category == "migration":
    score += 46.0
    signals.append("database/schema migration")
  elif category == "manifest":
    score += 32.0
    signals.append("dependency/build manifest")
  elif category == "test":
    score += 20.0
    signals.append("test coverage/regression")
  elif category == "lockfile":
    score -= 28.0
    signals.append("lockfile (low direct review priority)")
  elif category == "generated":
    score -= 32.0
    signals.append("generated/vendored artifact")
  elif category == "docs":
    score -= 10.0
    signals.append("documentation")
  elif category == "unsupported":
    score -= 18.0
    signals.append("unsupported extension")

  # High-impact domain path signals (token-bounded to avoid false positives like .txt -> tx)
  if _path_matches_keywords(rel_path, _AUTH_SECURITY_PATH_KEYWORDS):
    score += 55.0
    signals.append("auth/authorization/security path")
  if ext in (".sol", ".proto"):
    score += 44.0
    signals.append(f"contract/interface schema ({ext})")
  elif _path_matches_keywords(rel_path, _API_CONTRACT_KEYWORDS):
    score += 36.0
    signals.append("public API/contract surface")
  if _path_matches_keywords(rel_path, _STATE_CONCURRENCY_KEYWORDS):
    score += 34.0
    signals.append("state/data integrity or concurrency")

  # Inspect changed patch lines (added/removed only) for security/auth/critical semantics
  changed_patch_lines = [
      line[1:].lower()
      for line in patch_text.splitlines()
      if (line.startswith("+") and not line.startswith("+++"))
      or (line.startswith("-") and not line.startswith("---"))
  ]
  changed_blob = "\n".join(changed_patch_lines)
  if changed_blob and any(
      kw in changed_blob for kw in _AUTH_SECURITY_PATCH_KEYWORDS
  ):
    score += 26.0
    signals.append("auth/permission/security logic changed")

  # Status signals
  if status == "deleted":
    score += 14.0
    signals.append("deleted file")
  elif status == "renamed":
    score += 6.0
    signals.append("renamed file")
  elif status == "added" and category == "source":
    score += 8.0
    signals.append("new source file")

  # Formatting-only noise penalty
  is_docs = category == "docs" or ext in DOCS_EXTENSIONS
  if patch_text and _is_formatting_only_patch(patch_text, is_docs=is_docs):
    score -= 42.0
    signals.append("formatting/whitespace-only diff")

  # Architectural centrality tie-breaker (bounded)
  centrality = max(0.0, min(20.0, (score_file_path(rel_path) - 35.0) * 0.3))
  score += centrality

  # Logarithmic capped change volume so a 2-line critical change outranks 500-line noise
  churn = max(0, added) + max(0, deleted)
  score += min(10.0, math.log1p(churn) * 2.0)
  if 0 < churn <= 10 and score >= 90.0:
    signals.append("low-volume high-impact change")

  return round(score, 2), signals


def _run_git(
    cmd: Sequence[str],
    exec_kwargs: Mapping[str, Any],
    context: str,
    *,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
  """Runs a git command and raises an actionable FetchError on failure."""
  try:
    return subprocess.run(
        list(cmd),
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        check=check,
        **exec_kwargs,
    )
  except FileNotFoundError as err:
    hint = "Install Git and ensure 'git' is on PATH."
    raise FetchError(
        f"Git executable not found while {context}. {hint}",
        kind="git_missing",
        hint=hint,
    ) from err
  except PermissionError as err:
    hint = "Verify execute permissions on the git binary."
    raise FetchError(
        f"Git executable is not runnable while {context}: {_sanitize_error_detail(str(err))}. {hint}",
        kind="git_missing",
        hint=hint,
    ) from err
  except OSError as err:
    raise FetchError(
        f"OS error running git while {context}: {_sanitize_error_detail(str(err))}",
        kind="git_command",
    ) from err
  except subprocess.CalledProcessError as err:
    detail = _sanitize_error_detail(err.stderr or str(err))
    raise FetchError(
        f"Git command failed (exit {err.returncode}) while {context}: {detail}",
        kind="git_command",
    ) from err


def _parse_name_status_z(raw: str) -> list[dict[str, Any]]:
  """Parses `git diff -M --name-status -z` (or newline fallback) into entries."""
  status_map = {
      "A": "added",
      "M": "modified",
      "D": "deleted",
      "R": "renamed",
      "C": "copied",
      "T": "typechange",
      "U": "unmerged",
  }
  entries: list[dict[str, Any]] = []
  if not raw:
    return entries
  if "\x00" in raw:
    tokens = raw.split("\x00")
    idx = 0
    while idx < len(tokens):
      code_token = tokens[idx]
      idx += 1
      if not code_token:
        continue
      code = code_token[0].upper()
      status = status_map.get(code, "modified")
      if code in ("R", "C"):
        if idx + 1 >= len(tokens):
          break
        old_path = tokens[idx]
        new_path = tokens[idx + 1]
        idx += 2
        sim_str = code_token[1:]
        similarity = int(sim_str) if sim_str.isdigit() else None
        entries.append({
            "path": new_path,
            "previousPath": old_path,
            "status": status,
            "renameSimilarity": similarity,
        })
      else:
        if idx >= len(tokens):
          break
        path = tokens[idx]
        idx += 1
        entries.append({
            "path": path,
            "previousPath": None,
            "status": status,
            "renameSimilarity": None,
        })
    return entries

  # Fallback for newline-delimited output
  for line in raw.splitlines():
    parts = line.split("\t")
    if len(parts) < 2:
      continue
    code_token = parts[0].strip()
    if not code_token:
      continue
    code = code_token[0].upper()
    status = status_map.get(code, "modified")
    if code in ("R", "C") and len(parts) >= 3:
      sim_str = code_token[1:]
      entries.append({
          "path": parts[2],
          "previousPath": parts[1],
          "status": status,
          "renameSimilarity": int(sim_str) if sim_str.isdigit() else None,
      })
    else:
      entries.append({
          "path": parts[-1],
          "previousPath": None,
          "status": status,
          "renameSimilarity": None,
      })
  return entries


def _parse_numstat_z(raw: str) -> dict[str, dict[str, Any]]:
  """Parses `git diff -M --numstat -z` (or newline fallback) keyed by new path."""
  stats: dict[str, dict[str, Any]] = {}
  if not raw:
    return stats
  if "\x00" in raw:
    tokens = raw.split("\x00")
    idx = 0
    while idx < len(tokens):
      tok = tokens[idx]
      idx += 1
      if not tok:
        continue
      parts = tok.split("\t", 2)
      if len(parts) < 3:
        continue
      add_str, del_str, path_field = parts[0], parts[1], parts[2]
      prev_path: str | None = None
      if path_field == "":
        # Rename/copy in -z numstat: followed by old_path\0new_path\0
        if idx + 1 >= len(tokens):
          break
        prev_path = tokens[idx]
        rel_path = tokens[idx + 1]
        idx += 2
      else:
        rel_path = path_field
      is_binary = add_str == "-" or del_str == "-"
      stats[rel_path] = {
          "added": None if is_binary else int(add_str),
          "deleted": None if is_binary else int(del_str),
          "isBinary": is_binary,
          "previousPath": prev_path,
      }
    return stats

  for line in raw.splitlines():
    parts = line.split("\t")
    if len(parts) < 3:
      continue
    add_str, del_str, rel_path = parts[0], parts[1], parts[-1]
    is_binary = add_str == "-" or del_str == "-"
    stats[rel_path] = {
        "added": None if is_binary else int(add_str),
        "deleted": None if is_binary else int(del_str),
        "isBinary": is_binary,
        "previousPath": None,
    }
  return stats


def _safe_diff_artifact_filename(rel_path: str) -> str:
  """Returns a safe deterministic JSON filename for a per-file diff artifact."""
  slug = re.sub(r"[^A-Za-z0-9._-]+", "_", rel_path).strip("._-") or "file"
  digest = hashlib.sha256(rel_path.encode("utf-8")).hexdigest()[:10]
  return f"{slug[:60]}-{digest}.json"


def _git_show_blob(
    base_cmd: Sequence[str],
    rev_sha: str,
    repo_rel_path: str,
    exec_kwargs: Mapping[str, Any],
) -> str | None:
  """Reads exact file contents from a Git commit object without touching cwd."""
  if not rev_sha:
    return None
  result = _run_git(
      [*base_cmd, "show", f"{rev_sha}:{repo_rel_path}"],
      exec_kwargs,
      f"reading {repo_rel_path} at {rev_sha[:12]}",
      check=False,
  )
  if result.returncode != 0:
    return None
  return result.stdout


def fetch_git_diff(
    local_path: pathlib.Path,
    diff_range: str,
    max_files: int = 24,
    *,
    working_tree: bool = False,
    diffs_dir: pathlib.Path | None = None,
) -> dict[str, Any]:
  """Analyzes ALL files changed across a git diff range or working tree.

  Enumerates every changed path before ranking (including tests, migrations,
  manifests, lockfiles, configs, generated files, unsupported extensions, and
  binaries), resolves exact base/head/merge-base SHAs, reads committed revision
  source from Git objects rather than an unrelated dirty working tree, and
  retains complete unified diffs for every changed text file.

  Args:
    local_path: Local git repository directory (or subdirectory).
    diff_range: Git revision range such as `main...feat` or `HEAD~1..HEAD`,
      or a single base ref when comparing against the working tree.
    max_files: Maximum supported text files to include in `candidates`.
    working_tree: Explicitly compare `diff_range` (default `HEAD`) against the
      current working tree.
    diffs_dir: Optional directory where per-file data-only JSON diff artifacts
      are written.

  Returns:
    Comprehensive diff inventory, revision provenance, coverage accounting,
    impact-ranked candidates, complete per-file diffs, and revision-accurate
    file contents.

  Raises:
    ValueError: If `diff_range` starts with `-` or contains control characters.
    FetchError: If git is missing/unexecutable or any git command fails.
  """
  diff_range = _validate_diff_range(diff_range)
  git_exe = _resolve_executable("git")
  if not git_exe:
    raise FetchError(
        "Git executable not found on PATH. Install Git and ensure 'git' is available on PATH.",
        kind="git_missing",
    )
  exec_kwargs = _safe_subprocess_kwargs()
  local_path = local_path.resolve()
  base_cmd = [git_exe, "-c", "core.quotePath=false", "-C", str(local_path)]
  diff_base = [*base_cmd, "diff", "--relative", "-M"]

  # Determine comparison mode & resolve exact SHAs
  comparison_mode = "two-dot"
  base_ref = ""
  head_ref = ""
  merge_base_sha: str | None = None
  base_sha: str | None = None
  head_sha: str | None = None
  includes_working_tree = bool(working_tree)
  effective_range = diff_range

  if working_tree:
    comparison_mode = "working-tree"
    base_ref = diff_range
    head_ref = "WORKING_TREE"
    effective_range = diff_range
    base_sha = _run_git(
        [*base_cmd, "rev-parse", "--verify", f"{base_ref}^{{commit}}"],
        exec_kwargs,
        f"resolving base revision '{base_ref}'",
        check=False,
    ).stdout.strip() or None
  elif "..." in diff_range:
    comparison_mode = "three-dot"
    left_raw, right_raw = diff_range.split("...", 1)
    base_ref = left_raw or "HEAD"
    head_ref = right_raw or "HEAD"
    mb_out = _run_git(
        [*base_cmd, "merge-base", base_ref, head_ref],
        exec_kwargs,
        f"resolving merge-base for '{diff_range}'",
    ).stdout.strip()
    head_sha = _run_git(
        [*base_cmd, "rev-parse", "--verify", f"{head_ref}^{{commit}}"],
        exec_kwargs,
        f"resolving head revision '{head_ref}'",
        check=False,
    ).stdout.strip() or None
    if mb_out:
      merge_base_sha = mb_out
      base_sha = mb_out
      effective_range = f"{mb_out}..{head_sha or head_ref}"
    else:
      base_sha = _run_git(
          [*base_cmd, "rev-parse", "--verify", f"{base_ref}^{{commit}}"],
          exec_kwargs,
          f"resolving base revision '{base_ref}'",
          check=False,
      ).stdout.strip() or None
  elif ".." in diff_range:
    comparison_mode = "two-dot"
    left_raw, right_raw = diff_range.split("..", 1)
    base_ref = left_raw or "HEAD"
    head_ref = right_raw or "HEAD"
    base_sha = _run_git(
        [*base_cmd, "rev-parse", "--verify", f"{base_ref}^{{commit}}"],
        exec_kwargs,
        f"resolving base revision '{base_ref}'",
        check=False,
    ).stdout.strip() or None
    head_sha = _run_git(
        [*base_cmd, "rev-parse", "--verify", f"{head_ref}^{{commit}}"],
        exec_kwargs,
        f"resolving head revision '{head_ref}'",
        check=False,
    ).stdout.strip() or None
    if base_sha and head_sha:
      effective_range = f"{base_sha}..{head_sha}"
  else:
    # Single revision without `..` compares that revision to the working tree
    comparison_mode = "working-tree"
    includes_working_tree = True
    base_ref = diff_range
    head_ref = "WORKING_TREE"
    base_sha = _run_git(
        [*base_cmd, "rev-parse", "--verify", f"{base_ref}^{{commit}}"],
        exec_kwargs,
        f"resolving base revision '{base_ref}'",
        check=False,
    ).stdout.strip() or None

  git_prefix = _run_git(
      [*base_cmd, "rev-parse", "--show-prefix"],
      exec_kwargs,
      "resolving repository subdirectory prefix",
      check=False,
  ).stdout.strip()

  wt_status_res = _run_git(
      [*base_cmd, "status", "--porcelain", "--", "."],
      exec_kwargs,
      "checking working tree status",
      check=False,
  )
  dirty_working_tree = bool(
      wt_status_res.returncode == 0 and wt_status_res.stdout.strip()
  )

  numstat_out = _run_git(
      [*diff_base, "--numstat", "-z", effective_range, "--", "."],
      exec_kwargs,
      f"listing diff numstat for '{diff_range}'",
  ).stdout
  status_out = _run_git(
      [*diff_base, "--name-status", "-z", effective_range, "--", "."],
      exec_kwargs,
      f"listing changed files for '{diff_range}'",
  ).stdout
  if includes_working_tree:
    commits_out = ""
  else:
    commits_out = _run_git(
        [*base_cmd, "log", "--oneline", effective_range, "--", "."],
        exec_kwargs,
        f"listing commits for '{diff_range}'",
    ).stdout

  commits = [line.strip() for line in commits_out.splitlines() if line.strip()]
  status_entries = _parse_name_status_z(status_out)
  numstat_by_path = _parse_numstat_z(numstat_out)

  # Union paths from both name-status and numstat so nothing can be dropped
  ordered_meta: dict[str, dict[str, Any]] = {}
  for entry in status_entries:
    ordered_meta[entry["path"]] = dict(entry)
  for rel_path, nstat in numstat_by_path.items():
    if rel_path not in ordered_meta:
      ordered_meta[rel_path] = {
          "path": rel_path,
          "previousPath": nstat.get("previousPath"),
          "status": "renamed" if nstat.get("previousPath") else "modified",
          "renameSimilarity": None,
      }

  file_diffs: dict[str, dict[str, Any]] = {}
  inventory: list[dict[str, Any]] = []
  total_added = 0
  total_deleted = 0

  if diffs_dir is not None:
    diffs_dir = pathlib.Path(diffs_dir).expanduser().resolve()
    diffs_dir.mkdir(parents=True, exist_ok=True)

  for rel_path, meta in ordered_meta.items():
    nstat = numstat_by_path.get(rel_path, {})
    is_binary = bool(nstat.get("isBinary", False))
    added = 0 if is_binary else int(nstat.get("added") or 0)
    deleted = 0 if is_binary else int(nstat.get("deleted") or 0)
    if not is_binary:
      total_added += added
      total_deleted += deleted

    prev_path = meta.get("previousPath") or nstat.get("previousPath")
    status = meta.get("status", "modified")
    category, supported, unsupported_reason = classify_diff_file(
        rel_path, is_binary=is_binary
    )

    patch_raw = ""
    if not is_binary:
      path_args = [prev_path, rel_path] if prev_path else [rel_path]
      patch_raw = _run_git(
          [*diff_base, "-U3", effective_range, "--", *path_args],
          exec_kwargs,
          f"extracting full diff for '{rel_path}'",
      ).stdout

    impact_score, impact_signals = score_diff_impact(
        rel_path,
        status,
        added,
        deleted,
        patch_text=patch_raw,
        category=category,
        is_binary=is_binary,
    )

    patch_preview = "" if is_binary else _extract_diff_preview(patch_raw)
    full_patch_lines = len(patch_raw.splitlines()) if patch_raw else 0
    hunk_count = _count_diff_hunks(patch_raw) if patch_raw else 0
    full_patch_bytes = len(patch_raw.encode("utf-8")) if patch_raw else 0

    diff_entry: dict[str, Any] = {
        "status": status,
        "previousPath": prev_path,
        "renameSimilarity": meta.get("renameSimilarity"),
        "added": None if is_binary else added,
        "deleted": None if is_binary else deleted,
        "isBinary": is_binary,
        "category": category,
        "supported": supported,
        "impactScore": impact_score,
        "impactSignals": impact_signals,
        "hunkCount": hunk_count,
        "fullPatchLines": full_patch_lines,
        "fullPatchBytes": full_patch_bytes,
        "patchPreview": patch_preview,
        "fullPatch": patch_raw,
        "truncatedPreview": full_patch_lines > len(patch_preview.splitlines()),
    }
    if unsupported_reason:
      diff_entry["unsupportedReason"] = unsupported_reason

    if diffs_dir is not None and not is_binary:
      artifact_name = _safe_diff_artifact_filename(rel_path)
      artifact_path = diffs_dir / artifact_name
      artifact_payload = {
          "schemaVersion": "visual-pr.diff-artifact.v1",
          "path": rel_path,
          "previousPath": prev_path,
          "status": status,
          "added": added,
          "deleted": deleted,
          "baseSha": base_sha,
          "headSha": head_sha,
          "includesWorkingTree": includes_working_tree,
          "hunkCount": hunk_count,
          "fullPatchLines": full_patch_lines,
          "fullPatchBytes": full_patch_bytes,
          "patch": patch_raw,
      }
      artifact_path.write_text(
          json.dumps(artifact_payload, indent=2), encoding="utf-8"
      )
      diff_entry["diffArtifact"] = artifact_name

    file_diffs[rel_path] = diff_entry
    inv_item: dict[str, Any] = {
        "path": rel_path,
        "previousPath": prev_path,
        "status": status,
        "category": category,
        "supported": supported,
        "isBinary": is_binary,
        "added": None if is_binary else added,
        "deleted": None if is_binary else deleted,
        "hunkCount": hunk_count,
        "fullPatchLines": full_patch_lines,
        "impactScore": impact_score,
        "impactSignals": impact_signals,
    }
    if unsupported_reason:
      inv_item["reason"] = unsupported_reason
    if diff_entry.get("diffArtifact"):
      inv_item["diffArtifact"] = diff_entry["diffArtifact"]
    inventory.append(inv_item)

  # Rank inventory by impact score descending, deterministic path tie-breaker
  inventory.sort(key=lambda item: (-item["impactScore"], item["path"]))

  # Separate supported/text examination selection from full coverage accounting
  examined_paths: list[str] = []
  skipped_paths: list[str] = []
  unsupported_entries: list[dict[str, str]] = []
  by_category: dict[str, int] = {}

  for item in inventory:
    cat = item["category"]
    by_category[cat] = by_category.get(cat, 0) + 1
    if not item["supported"]:
      item["disposition"] = "unsupported"
      unsupported_entries.append({
          "path": item["path"],
          "category": cat,
          "reason": item.get("reason", "Unsupported file"),
      })
    elif len(examined_paths) < max_files:
      item["disposition"] = "examined"
      examined_paths.append(item["path"])
    else:
      item["disposition"] = "skipped"
      skipped_paths.append(item["path"])

  # Read exact revision source for examined files
  file_contents: dict[str, str] = {}
  for rel_path in examined_paths:
    diff_entry = file_diffs[rel_path]
    status = diff_entry["status"]
    source_text: str | None = None
    if includes_working_tree:
      if status == "deleted":
        repo_path = f"{git_prefix}{diff_entry.get('previousPath') or rel_path}"
        source_text = _git_show_blob(base_cmd, base_sha or base_ref, repo_path, exec_kwargs)
      else:
        full_file = local_path / rel_path
        if full_file.exists() and _is_within_root(full_file, local_path):
          try:
            source_text = full_file.read_text(encoding="utf-8", errors="replace")
          except OSError:
            source_text = None
    else:
      if status == "deleted":
        repo_path = f"{git_prefix}{diff_entry.get('previousPath') or rel_path}"
        source_text = _git_show_blob(base_cmd, base_sha or base_ref, repo_path, exec_kwargs)
      else:
        repo_path = f"{git_prefix}{rel_path}"
        source_text = _git_show_blob(base_cmd, head_sha or head_ref, repo_path, exec_kwargs)

    if source_text is None:
      source_text = diff_entry.get("fullPatch") or diff_entry.get("patchPreview") or ""
    file_contents[rel_path] = source_text

  provenance = {
      "requestedRange": diff_range,
      "comparisonMode": comparison_mode,
      "baseRef": base_ref,
      "headRef": head_ref,
      "baseSha": base_sha,
      "headSha": head_sha,
      "mergeBaseSha": merge_base_sha,
      "effectiveRange": effective_range,
      "includesWorkingTree": includes_working_tree,
      "dirtyWorkingTree": dirty_working_tree,
      "sourceMode": "working-tree" if includes_working_tree else "git-objects",
  }

  coverage = {
      "totalChanged": len(inventory),
      "collected": len(inventory),
      "examined": len(examined_paths),
      "skipped": len(skipped_paths),
      "unsupported": len(unsupported_entries),
      "byCategory": by_category,
      "examinedPaths": examined_paths,
      "skippedPaths": skipped_paths,
      "unsupportedPaths": unsupported_entries,
  }

  return {
      "repo": local_path.name,
      "subpath": "",
      "branch": diff_range,
      "diff_range": diff_range,
      "provenance": provenance,
      "commits": commits,
      "diff_stats": {
          "changedFiles": len(inventory),
          "totalAdded": total_added,
          "totalDeleted": total_deleted,
      },
      "inventory": inventory,
      "coverage": coverage,
      "file_diffs": file_diffs,
      "description": (
          f"Git diff {diff_range} in {local_path.name} "
          f"({len(inventory)} files, +{total_added} / -{total_deleted})"
      ),
      "stars": f"+{total_added} / -{total_deleted}",
      "language": "Diff",
      "total_files": len(inventory),
      "all_paths": [item["path"] for item in inventory],
      "files": file_contents,
  }


def build_analysis_report(info: Mapping[str, Any]) -> dict[str, Any]:
  """Builds the structured JSON analysis report from fetched repository data."""
  file_diffs = info.get("file_diffs", {})
  analyzed: list[dict[str, Any]] = []
  for path, src in info["files"].items():
    meta = parse_file_metadata(path, src)
    diff_entry = file_diffs.get(path)
    if diff_entry is not None:
      meta["diff"] = diff_entry
      meta["category"] = diff_entry.get("category", "source")
      meta["impactScore"] = diff_entry.get("impactScore")
      meta["impactSignals"] = diff_entry.get("impactSignals", [])
      patch_preview = diff_entry.get("patchPreview")
      if patch_preview:
        meta["snippetPreview"] = patch_preview
    analyzed.append(meta)
  report: dict[str, Any] = {
      "repo": info["repo"],
      "subpath": info.get("subpath", ""),
      "branch": info["branch"],
      "description": info["description"],
      "language": info["language"],
      "totalFiles": info["total_files"],
      "allPaths": list(info.get("all_paths", [])),
      "analyzedCount": len(analyzed),
      "candidates": analyzed,
  }
  if info.get("warnings"):
    report["warnings"] = list(info["warnings"])
  if info.get("diff_range"):
    report["diffRange"] = info["diff_range"]
    report["diffStats"] = info.get("diff_stats", {})
    report["commits"] = info.get("commits", [])
    if info.get("provenance"):
      report["provenance"] = info["provenance"]
    if "inventory" in info:
      report["inventory"] = info["inventory"]
    if "coverage" in info:
      report["coverage"] = info["coverage"]
    if file_diffs:
      report["fileDiffs"] = file_diffs
  return report


def export_voice_markdown(
    preset: Mapping[str, Any], out_path: pathlib.Path
) -> None:
  """Exports walkthrough narration into a spoken-friendly markdown draft."""
  lines = [f"# {preset['title']} - Codebase Walkthrough\n"]
  lines.append(f"{preset.get('subtitle', '')}\n")
  for step_item in preset.get("walkthrough", []):
    lines.append(f"## Step {step_item['step']}: {step_item['title']}\n")
    narration = step_item.get("narration") or step_item.get("summary", "")
    lines.append(f"{narration}\n")
    if step_item.get("takeaway"):
      lines.append(f"Key takeaway: {step_item['takeaway']}\n")
  out_path.write_text("\n".join(lines), encoding="utf-8")
  print(f"Wrote spoken walkthrough markdown to: {out_path}")


def _build_arg_parser() -> argparse.ArgumentParser:
  """Creates the command-line argument parser for `fetch_repo.py`."""
  parser = argparse.ArgumentParser(
      description="Fetch and analyze any repository or PR diff for Visual PR / Repo Walkthrough."
  )
  parser.add_argument(
      "target",
      nargs="?",
      default="google/adk-python",
      help=(
          "GitHub owner/repo, GitHub URL (including /tree/<branch>/<subpath>), "
          "or local directory path"
      ),
  )
  parser.add_argument(
      "--mode",
      choices=["auto", "public", "gh", "local"],
      default="auto",
      help=(
          "Fetch strategy: auto (default), public (HTTPS without gh), "
          "gh (gh CLI), or local"
      ),
  )
  parser.add_argument(
      "--diff",
      metavar="REV_RANGE",
      help=(
          "Analyze a git diff range in a local repository "
          "(e.g. main...feature, 5984e02..HEAD, or HEAD~1..HEAD)"
      ),
  )
  parser.add_argument(
      "--working-tree",
      action="store_true",
      help=(
          "Explicitly compare against the current working tree "
          "(uses --diff base ref or HEAD when --diff is omitted)"
      ),
  )
  parser.add_argument(
      "--diffs-dir",
      metavar="DIR",
      help=(
          "Optional directory to write validated data-only JSON diff artifacts "
          "for every changed text file"
      ),
  )
  parser.add_argument(
      "--max-files",
      type=int,
      default=24,
      help="Maximum candidate files to examine in detail (default: 24)",
  )
  parser.add_argument(
      "--json",
      metavar="JSON_PATH",
      help="Write structured candidate analysis JSON to the specified path",
  )
  parser.add_argument(
      "--export-voice",
      metavar="MARKDOWN_PATH",
      help="Export walkthrough narration as spoken-friendly markdown",
  )
  parser.add_argument(
      "--open",
      action="store_true",
      help="Open a built index.html viewer page if available",
  )
  return parser


def main(argv: Sequence[str] | None = None) -> None:
  """CLI entry point for fetching and analyzing a target repository.

  Args:
    argv: Optional CLI argument sequence. When `None`, parses `sys.argv[1:]`.
  """
  args = _build_arg_parser().parse_args(argv)
  repo_root = resolve_repo_root()
  web_index = resolve_web_index(repo_root)

  local_candidate = pathlib.Path(args.target).expanduser()
  norm_target, branch_override, subpath = parse_github_target(args.target)
  scope_label = f"{norm_target}/{subpath}" if subpath else norm_target

  if args.diff or args.working_tree:
    resolved_dir = local_candidate.resolve()
    diff_spec = args.diff or "HEAD"
    mode_tag = "git-diff-working-tree" if args.working_tree else "git-diff"
    print(f"[{mode_tag}] Analyzing git diff {diff_spec} at {resolved_dir}...")
    info = fetch_git_diff(
        local_candidate,
        diff_range=diff_spec,
        max_files=args.max_files,
        working_tree=bool(args.working_tree),
        diffs_dir=pathlib.Path(args.diffs_dir) if args.diffs_dir else None,
    )
  elif args.mode == "local" or (args.mode == "auto" and local_candidate.exists()):
    resolved_dir = local_candidate.resolve()
    print(f"[local] Analyzing local repository at {resolved_dir}...")
    info = fetch_local_dir(local_candidate, max_files=args.max_files)
  elif args.mode == "public" or (args.mode == "auto" and not has_gh_cli()):
    print(
        f"[public-https] Fetching {scope_label} via api.github.com + "
        "raw.githubusercontent.com (no gh CLI needed)..."
    )
    info = fetch_github_public(
        norm_target,
        max_files=args.max_files,
        branch_override=branch_override,
        subpath=subpath,
    )
  else:
    print(f"[gh-cli] Fetching {scope_label} via authenticated gh CLI...")
    try:
      info = fetch_github_via_gh(
          norm_target,
          max_files=args.max_files,
          branch_override=branch_override,
          subpath=subpath,
      )
    except (
        OSError,
        subprocess.SubprocessError,
        json.JSONDecodeError,
        KeyError,
        ValueError,
        FetchError,
    ) as err:
      if args.mode == "gh":
        raise
      print(
          f"[fallback] gh CLI fetch failed ({_sanitize_error_detail(str(err), 120)}); "
          f"falling back to public HTTPS for {scope_label}..."
      )
      info = fetch_github_public(
          norm_target,
          max_files=args.max_files,
          branch_override=branch_override,
          subpath=subpath,
      )

  report = build_analysis_report(info)
  coverage = report.get("coverage")
  if coverage:
    print(
        f"Fetched {scope_label} ({coverage['totalChanged']} changed files: "
        f"{coverage['examined']} examined, {coverage['skipped']} skipped, "
        f"{coverage['unsupported']} unsupported)."
    )
  else:
    print(
        f"Fetched {scope_label} ({report['totalFiles']} total code files, "
        f"{report['analyzedCount']} top architectural files analyzed)."
    )
  for candidate in report["candidates"][:18]:
    syms = ", ".join(sym["name"] for sym in candidate["symbols"][:4])
    sym_str = f" [{syms}]" if syms else ""
    diff_info = candidate.get("diff")
    diff_str = (
        f" (+{diff_info['added']} / -{diff_info['deleted']})"
        if diff_info and not diff_info.get("isBinary")
        else ""
    )
    layer = candidate["suggestedLayer"]
    print(
        f"  • [{layer:<12}] {candidate['path']} "
        f"({candidate['lines']} lines){diff_str}{sym_str}"
    )

  if args.json:
    json_path = pathlib.Path(args.json).expanduser()
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Saved structured analysis JSON to: {json_path}")

  if args.export_voice:
    out_md = pathlib.Path(args.export_voice).expanduser()
    preset = {
        "title": scope_label,
        "subtitle": report["description"],
        "walkthrough": [
            {
                "step": idx + 1,
                "title": candidate["path"],
                "narration": (
                    f"Step {idx + 1} covers {candidate['label']}, "
                    f"containing {candidate['lines']} lines of code."
                ),
                "takeaway": candidate["doc"],
            }
            for idx, candidate in enumerate(report["candidates"][:8])
        ],
    }
    export_voice_markdown(preset, out_md)

  if args.open:
    if web_index is not None:
      open_target(web_index)
    else:
      print(
          "No built index.html found yet. Build the website first with "
          "'node skills/repo-walkthrough/scripts/build_walkthrough.mjs --data "
          "<path/to/data.js> --open'."
      )


if __name__ == "__main__":
  try:
    main()
  except (FetchError, ValueError, FileNotFoundError) as err:
    print(f"Error: {err}", file=sys.stderr)
    raise SystemExit(1) from err

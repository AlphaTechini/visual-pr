# `window.WALKTHROUGH_DATA` & Visual PR V1 Schema Reference

Use this reference when authoring `data.js` and provider-independent V1
evidence/media JSON artifacts. All V1 review fields are backwards-compatible
with existing repository walkthrough datasets.

## 1. Coordinate Grid (Default: 5 Layers, Flexible: 3-6 Layers)

-   **Default Layer Count**: **5 layers** is the recommended default, with
    flexibility to use **3-4 layers** for focused PRs/utilities or **6 layers**
    for deeper systems (`index.html` computes the full-graph `viewBox` height
    dynamically from `DATA.nodes`).
-   **Left Section Headers (`x: 14..190`)**: Reserved exclusively for the
    horizontal layer labels (`x = 26`).
-   **Node Placement (`x >= 200`, `h = 58`)**: Every node must have `x >= 200`
    so node borders never collide with left layer headers.
-   **Recommended Row Y-Coordinates (spaced by `124px`)**:
    -   **Row 0**: `y = 26`, `h = 58`
    -   **Row 1**: `y = 150`, `h = 58`
    -   **Row 2**: `y = 274`, `h = 58`
    -   **Row 3**: `y = 398`, `h = 58`
    -   **Row 4**: `y = 522`, `h = 58`
    -   *(Optional Row 5 for 6-layer graphs: `y = 646`, `h = 58`)*
-   **Recommended X-Column Slots per Row**:
    -   **3 nodes in a row** (`w = 215`): `x = 205`, `x = 495`, `x = 785`
    -   **4 nodes in a row** (`w = 188`): `x = 200`, `x = 410`, `x = 620`, `x = 830`
    -   **2 nodes in a row** (`w = 240`): `x = 260`, `x = 640`

## 2. Complete Visual PR V1 `data.js` Template

```javascript
window.WALKTHROUGH_DATA = {
  repo: "owner/repo",
  subpath: "",
  diffRange: "main...feat/auth-guard",
  branch: "feat/auth-guard",
  title: "PR #42 · Auth Guard Hardening",
  subtitle: "Intent-first Visual PR walkthrough · 8 changed files (5 visualized)",
  reviewMeta: {
    mode: "pr-review",
    provenance: {
      requestedRange: "main...feat/auth-guard",
      comparisonMode: "three-dot", // "three-dot" | "two-dot" | "working-tree"
      baseRef: "main",
      headRef: "feat/auth-guard",
      baseSha: "0123456789abcdef0123456789abcdef01234567",
      headSha: "fedcba9876543210fedcba9876543210fedcba98",
      mergeBaseSha: "0123456789abcdef0123456789abcdef01234567",
      includesWorkingTree: false,
      dirtyWorkingTree: false
    },
    intent: {
      objective: "Require verified bearer tokens on admin routes without breaking cookie sessions.",
      summary: "Blocks unverified requests in `guard.py`, but applies an inline check instead of shared middleware.",
      provenance: "author-stated", // "author-stated" | "supported-inference" | "unknown"
      alignment: "diverges",       // "aligned" | "diverges" | "needs-verification" | "unknown"
      alignmentNote: "Original design asked for centralized policy middleware."
    },
    tradeoffs: [
      "Inline guard minimizes blast radius now, but risks policy drift on future admin endpoints."
    ],
    findings: [
      {
        title: "Missing negative test for expired JWT",
        severity: "medium",
        verified: true,
        evidence: "tests/test_guard.py",
        detail: "Added valid-token happy path, but expired tokens are not covered."
      }
    ],
    coverage: {
      totalChanged: 8,
      collected: 8,
      examined: 6,
      visualized: 5,
      skipped: 1,
      unsupported: 2,
      fullyReviewed: false, // Must NEVER be true when skipped/unsupported/unexamined files exist
      inventory: []         // Automatically populated when building with --analysis <analysis.json>
    }
  },
  layers: [
    { id: "entry", name: "Entry & Auth", color: "#4285F4", accent: "#8AB4F8", bg: "rgba(66, 133, 244, 0.08)" },
    { id: "engine", name: "Core Logic", color: "#FBBC04", accent: "#FDD663", bg: "rgba(251, 188, 4, 0.08)" },
    { id: "capabilities", name: "State & Tests", color: "#34A853", accent: "#81C995", bg: "rgba(52, 168, 83, 0.08)" }
  ],
  nodes: [
    {
      id: "guard",
      label: "guard.py",
      sub: "Admin Token Guard",
      path: "src/auth/guard.py",
      layer: "entry",
      lines: 42,
      diff: {
        status: "modified", // "added" | "modified" | "deleted" | "renamed"
        previousPath: null, // populated when status === "renamed"
        added: 4,
        deleted: 1,
        hunkCount: 1,
        fullPatchLines: 14,
        fullPatch: "@@ -1,3 +1,6 @@\n...", // or artifact: "diffs/<name>.json" for very large diffs
        impactSignals: ["auth/authorization/security path", "low-volume high-impact change"]
      },
      impact: {
        level: "high", // "high" | "medium" | "low"
        signals: ["auth/security", "public API"],
        rationale: "Two-line authorization gate protecting all admin handlers."
      },
      intent: {
        outcome: "Deny unverified requests before reaching admin handlers.",
        chosenMethod: "Inline `verify_token()` call at the top of `can_access()`.",
        tradeoffs: "Zero wiring churn, but duplicates auth checks outside shared middleware.",
        alignment: "diverges",
        alignmentNote: "Inline check diverges from the shared middleware pattern.",
        provenance: "author-stated",
        evidence: ["src/auth/guard.py:2-4"]
      },
      x: 260, y: 26, w: 240, h: 58,
      role: "Validates bearer tokens before delegating to downstream handlers.",
      snippet: "@@ -1,2 +1,4 @@\n+    if not user.verify_token():\n+        return False"
    }
  ],
  edges: [
    {
      id: "guard>store",
      from: "guard",
      to: "store",
      label: "verifies session in",
      directionLabel: "calls session_store.lookup()",
      detail: "`guard.py` checks token revocation status in `session_store.py`.",
      whatFlows: "Parsed bearer token ID and user subject claim",
      whyItMatters: "Revoked tokens are rejected even before JWT expiry.",
      verified: true,
      uncertain: false,
      evidence: {
        sourceFile: "src/auth/guard.py",
        line: 3,
        quote: "user.verify_token()",
        verified: true
      }
    }
  ],
  walkthrough: [
    {
      step: 1,
      title: "High-Impact Gate: `guard.py`",
      focusNode: "guard",
      activeNodes: ["guard", "store"],
      activeEdges: ["guard>store"],
      cues: [
        { at: 0.00, phrase: "guard.py blocks unverified admin requests", nodes: ["guard"], focus: "guard" },
        { at: 0.55, phrase: "checking revocation in session store.py", nodes: ["store"], focus: "store" }
      ],
      summary: "Quick summary of the 2-line auth gate in `guard.py`.",
      detailedSummary: "Detailed explanation comparing the inline token check in `guard.py` against shared middleware and noting the trade-offs.",
      intent: "Prevent unverified tokens from accessing admin actions while highlighting the middleware divergence.",
      narration: "guard.py blocks unverified admin requests using an inline check before checking revocation in session store.py."
    }
  ]
};
```

## 3. Data-Only JSON Schemas (V1)

### A. Per-File Large Diff Artifact (`visual-pr.diff-artifact.v1`)

Stored under `<out-dir>/diffs/<safe-name>-<hash>.json` when full patches exceed
`--large-diff-bytes`:

```json
{
  "schemaVersion": "visual-pr.diff-artifact.v1",
  "path": "src/large_file.ts",
  "previousPath": null,
  "status": "modified",
  "added": 410,
  "deleted": 120,
  "baseSha": "0123...",
  "headSha": "fedc...",
  "hunkCount": 9,
  "fullPatchLines": 620,
  "patch": "diff --git a/src/large_file.ts b/src/large_file.ts\n..."
}
```

### B. Scoped Media Handoff Request (`visual-pr.media-request.v1`)

Generated offline by the viewer's **Scope** panel for host-agent handoff:

```json
{
  "schemaVersion": "visual-pr.media-request.v1",
  "action": "audio-overview",
  "repo": "owner/repo",
  "title": "PR #42 · Auth Guard Hardening",
  "diffRange": "main...feat/auth-guard",
  "provenance": { "baseSha": "...", "headSha": "..." },
  "scope": {
    "mode": "branch",
    "rootNodeId": "guard",
    "direction": "outgoing",
    "fileCount": 2,
    "totalVisualizedNodes": 5,
    "excludedNodeCount": 3,
    "nodeIds": ["guard", "store"],
    "files": [],
    "relationships": []
  },
  "voiceProfile": {
    "tone": "calm, clear, deliberate slower conversational delivery",
    "pitch": "comfortable medium-to-low",
    "articulation": "strong technical pronunciation, intelligible, consistent volume; avoid shrill or high-pitched voices",
    "providerSelection": "discover-approved-local-or-free-first-ask-before-paid"
  },
  "narrationRequirements": [],
  "execution": {
    "mode": "manual-host-handoff",
    "note": "Static HTML cannot invoke the host agent or secret-bearing APIs directly."
  }
}
```

### C. Provider-Independent Audio Timing Manifest (`visual-pr.audio-manifest.v1`)

Accepted by `render_video.mjs --manifest <file.json>` and
`build_walkthrough.mjs --audio-manifest <file.json>` (alongside the legacy
top-level array format). Supports `.wav`, `.mp3`, `.m4a`, `.ogg`, `.flac`, or
`file: null` with `"silent": true`:

```json
{
  "schemaVersion": "visual-pr.audio-manifest.v1",
  "provider": "external-or-local-tts",
  "voice": "calm-medium-low-voice-id",
  "silent": false,
  "steps": [
    {
      "step": 1,
      "title": "High-Impact Gate: guard.py",
      "file": "audio/step-1.mp3",
      "durationSec": 14.5,
      "narration": "guard.py blocks unverified admin requests...",
      "alignedCues": null,
      "segments": [
        { "seg": 0, "startSec": 0.0, "endSec": 7.4, "text": "guard.py blocks unverified admin requests" },
        { "seg": 1, "startSec": 7.6, "endSec": 14.2, "text": "checking revocation in session store.py" }
      ],
      "wordTimestamps": []
    }
  ]
}
```

## 4. Narration & Cue Synchronization Rules

1.  **Intent, Method, and Trade-Offs First**: Explain the objective, why this
    implementation method was selected, what trade-offs it introduces, and
    whether it aligns with engineering intent. Cite key filenames rather than
    reciting raw code syntax.
2.  **Step 1 Full Overview & Steps 2..N Focused Clusters**: Step 1 frames the
    full layered graph (`FULL_VB`). Keep `activeNodes` in Steps 2..N focused on
    the 2-5 nodes discussed in that step.
3.  **Exact Phrase Anchoring**: List `cues` chronologically matching `narration`
    and set `phrase` to an exact substring so `build_walkthrough.mjs` and the
    viewer compute accurate timing even without external alignment timestamps.
4.  **UI vs. Spoken Filenames**: Keep exact filenames in `label`, `title`, and
    `summary`; use natural spoken filenames in `narration`.

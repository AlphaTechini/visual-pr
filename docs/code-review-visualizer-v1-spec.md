# Code review visualization skill — V1 specification
Date: 28 December 2026 | Status: proposed V1 scope from founder's decisions

## 1. Purpose and non-negotiable principle

Engineers need to see not only what an AI changed, but why it chose that change and why it chose that particular implementation. Working software can still be wrong for the intended architecture, trade-offs, tools, conventions or engineering vision.

**Intent-first review principle:** explain (1) the intended outcome of a change, (2) why the chosen implementation method was used, and (3) how the implementation and its trade-offs match or diverge from the developer's stated vision. Make this visible in the graph, written explanations, audio and video. A developer should be able to challenge an implementation decision without having to read every changed line first, while retaining access to exact evidence.

Prefer running the skill with the agent that authored the changes, so it can use available user-visible task context, plans, decisions, commits and implementation evidence. Do not ask for private chain-of-thought, fabricate rationale, or present inferred intent as fact. Label intent as author-stated, supported inference, or unknown. If the original authoring context is unavailable, use the requirement or PR description and ask only if essential.

Positioning for future launch posts: correct output does not necessarily mean correct engineering intent or method. The tool makes that distinction easy to review.

## 2. Foundation and constraints

- Fork GoogleCloudPlatform/devrel-demos; work in agents/repo-walkthrough (Apache 2.0). Starting reference: aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7. Keep upstream notices.
- Reuse the established SVG graph, inspector, camera, narration controls, website builder, headless browser and FFmpeg rendering where practical. Do not recreate the viewer.
- Retain Python and Node.js. Rewrite only after a measured, substantial memory or performance bottleneck justifies it; no language migration for V1.
- Website first; audio or video optional. No mandatory Gemini key, model provider, paid API or external media generation service. The user's host agent performs semantic analysis. Preserve native Linux, macOS and Windows support.
- Ship a small, tested V1 suitable for demonstration by Monday night 28 December or Tuesday morning 29 December (WAT). This is the delivery target, not a promise.
- Explicit OpenCode support and portable agent-skill instructions for Codex, Claude Code, Cursor, Antigravity and other compatible agents. Verify actual installation conventions before implementation; do not claim untested hosts work.

## 3. Analysis: comprehensive evidence, adjustable presentation

Review scope and display scope are different. A concise graph must not imply an exhaustive review; the engineer can request a short overview or deeper review and expand detail without rereading/reanalyzing existing evidence.

- Enumerate all changed files in the requested PR/revision comparison before ranking. Include tests, migrations, dependency manifests/lockfiles, configs, generated files and previously excluded extensions. Identify binaries and unsupported files explicitly; do not silently omit them. Support Svelte, Solidity and protobuf as relevant to the intended stack.
- Record base/head commit identities and exact change status, counts and file paths. Resolve three-dot comparisons using the merge base. Retrieve source for each revision from Git objects, not unrelated current working tree contents. Clearly distinguish deliberately requested working-tree changes.
- Retain the entire relevant diff (all hunks and original lines) for every changed text file, with compact previews for fast browsing. For large diffs, store per-file artifacts and load on demand or paginate without losing lines; document the serving requirement if necessary. Full diff expansion is deterministic and must not invoke an AI agent.
- Show the total changed-file inventory and distinguish collected, examined, visualized, skipped and unsupported. A selected subset must not be reported as fully reviewed. Preserve rename status rather than treating every rename as unrelated deletion/addition where Git can identify it.
- Rank by likely impact, not changed-line count alone: authentication/authorization, public API/contracts, state/data integrity, migrations, concurrency, critical flows, dependency/security changes, tests and regressions. Agent supplies evidence-based ranking, with deterministic path/change signals as supporting hints. An important two-line change can outrank a large formatting diff.
- Retain exact source/diff anchors. AI should check its claimed graph relationships against actual imports, calls, configuration or other evidence and remove unsupported edges. Explicitly mark uncertain links rather than inventing them; no dedicated static-analysis engine in V1.
- Explain relationships at useful depth initially: what flows between two files, the dependency direction, what changed and why it matters. Show more detail via expansion of prepared evidence; additional AI explanation only when explicitly requested and a host agent is available.
- Provide quick and detailed review presentation modes (or equivalent progressive disclosure). The default view is digestible rather than a wall of text. Include actual review findings and risk implications if the requested review produces them, without claiming they are verified unless backed by evidence. More advanced review-management features are deferred.

## 4. Graph interaction and scoped generation

Keep the existing layered view as the initial overview. Add progressive, mind-map-like expansion of related nodes: a user can reveal immediate neighbors, expand one of those neighbors and continue exploring. This is an interaction with the existing directed graph, not a complete tree-layout rewrite.

- Selecting a node opens its existing detail inspector; expanding reveals linked nodes and their context.
- Collapse branches without losing the initial graph or unrelated selections.
- Allow selecting a node, a branch (root plus reachable descendants), or a manually selected group of files. An entire walkthrough remains an option.
- On a selected branch/group, offer audio overview and video walkthrough actions. Include the chosen node and all intended descendants, not unrelated files. Show a selection preview, file count and scope before generating.
- Proposed V1 traversal default: follow outgoing relationships, deduplicate shared nodes, track visited IDs to stop cycles, and allow manual additions/removals. Label the direction clearly; the graph is not inherently a tree. A relationship may be incoming or outgoing depending on semantics, so use explicit direction labels.
- Allow the user to choose only the subset they care about (e.g. related minor changes). No forced five-minute whole-PR audio.
- Selection and full diff inspection should be interactive and offline after the evidence bundle is built.
- A static HTML page does not itself gain authority to invoke the host agent or secret-bearing APIs. Actions create a scoped media request (structured data plus a copyable host-agent instruction). If the host provides an authorized execution bridge, use it after approval; otherwise the user hands the scoped request to the host agent. Do not add a compulsory backend or silently transmit source.

## 5. Provider- and model-agnostic media

### Video
- Let the user's current agent discover its available video/rendering tools or existing approved local workflow. Use suitable installed tools, including Remotion where present, or the existing browser + FFmpeg renderer.
- For simple technical videos, prefer faithful graph/diagram rendering and actual source highlights, not generative animation. An agent's general ability to produce video does not imply that every host has an accessible video tool.
- Reuse upstream browser/FFmpeg path as a deterministic fallback if prerequisites exist. Decouple the video renderer from Gemini-specific audio generation; it should accept externally generated audio and per-step timing metadata, or an explicitly requested silent video.
- Generate video only for the requested scope; embed narration when requested/available. Preserve source accuracy and avoid fabricated code or labels.

### Text-to-speech (TTS)
- Discover available installed tools, configured providers and reusable scripts, without reading or displaying secret values. Ask which already-approved workflow/provider the user wants before paid or third-party calls. If the user points to an existing environment file or central scripts folder, use it as authorized.
- For a provider API, pass credentials via process environment or dotenv-loading code at runtime (explicit path, no secret output, shell history, logging, or inclusion in generated artifacts). Do not read keys into the model context. Never upload the .env file or scan arbitrary private directories. Do not execute untrusted repository scripts merely to discover tools.
- No hardcoded provider default. If no existing tool is available, offer currently available free options first (e.g. local/browser voices if suitable), then paid alternatives ranked on intelligibility, technical pronunciation, naturalness, stability and cost. Verify current pricing and access before recommending. Fish Audio/ElevenLabs are examples to investigate, not requirements; Cartesia is an example of a user-supplied existing workflow. No automatic signup or paid calls.
- Default voice profile: calm, clear, comfortable medium-to-low pitch, deliberate slower conversational delivery, good technical articulation, intelligible and consistent volume. Avoid shrill/high-pitched voices. Select the actual voice ID that naturally satisfies the profile rather than building a large voice-settings UI or forcing rate shifts.
- User may request audio-only, video-with-audio, or no media. Media summarizes intent, method, trade-offs and relevant concerns rather than reading code line-by-line. Include important filenames and evidence pointers.
- Make narration cues provider-independent: structured per-step text, durations, optional word/segment timestamps. If alignment is unavailable, estimate timing transparently or use explicit per-step transitions. Preserve user choice of output and scope.
- Audio rendering and video creation must not require a Gemini key. Website generation must work without any media provider, key or network. Provider-specific requests may only send authorized content; prefer curated narration rather than raw repository contents.

## 6. Reliability improvements from upstream review

- Catch GitHub API 403/404/rate-limit/network errors and provide actionable guidance, with private-repository auth and transient errors distinguished.
- Handle malformed Python AST source (syntax, value and recursion errors) gracefully; record parsing limitations rather than aborting all analysis.
- Handle missing Git executable and command execution errors with useful context and exit status.
- Keep the upstream security fixes. Ensure all added views safely escape diff content and paths, and validate paths/selection IDs. Prefer validated data-only JSON for new evidence/media artifacts; avoid executing repository-supplied JavaScript. Do not weaken upstream tests.

## 7. Explicitly postponed (V2+)

Dedicated deterministic dependency/call graph engine, full before/after architecture comparison, automated blast-radius engine, dedicated security/regression overlays, test-coverage visualization, elaborate severity/confidence dashboards, ingesting external reviewer threads, accept/reject workflows, posting GitHub review comments, persistent backend/collaboration, comprehensive voice customization, large language/runtime rewrite. These do not block V1. Basic evidence-aware review reasoning, exact provenance and safe coverage reporting remain V1 requirements.

## 8. Definition of success

From a single real PR, the skill can produce a local interactive review with a concise impact-ranked overview, exact base/head diffs available on expansion, supported intent/method explanations, validated relationships, an expandable graph and branch/group selection. Website builds without Gemini or API credentials. A selected subset can be handed to the host agent for an audio or video walkthrough using an approved tool with clear cost/availability. Demonstrate the workflow on actual code and report any incomplete or untested capability accurately.

# V1 implementation and demo checklist
Date: 28 December 2026 | Target: demo-ready by 29 December morning WAT
Companion: code-review-visualizer-v1-spec.md

## Strategy

Prioritize a runnable fork and demonstrable intent-first review. Keep the established viewer and pipeline. Implement evidence collection before interaction, and interaction before optional media. No speculative rewrites. This plan is an implementation proposal, not work already completed.

### Phase 0 — Baseline (30–45 min target)
- [ ] Fork upstream, retain Apache 2.0 license/attribution, record upstream SHA aafbc7b902f48a1462d6c4e4ebf12de98a81ccd7.
- [ ] Inspect current code and tests, run analyzer, pipeline and browser tests where prerequisites permit.
- [ ] Record real baseline and current environment. Do not claim unsupported host/OS testing.
- [ ] Choose a manageable real PR fixture (ideally Go or JS/TS, with tests and a migration/lockfile; add fixtures if real PR lacks them).
- [ ] Keep unrelated upstream demo directories outside the implementation scope.

### Phase 1 — Evidence collection and reliability (90–120 min target)
- [ ] Modify fetch_repo.py to inventory every changed path, with exact base/head SHA and merge-base handling.
- [ ] Read source at the selected revisions and preserve full per-file diffs; include deleted files, renames, tests, migrations, manifests/lockfiles, binary/type status, and relevant extensions (.svelte, .sol, .proto).
- [ ] Preserve bounded previews and impact-based ranking; separate file selection from coverage accounting.
- [ ] Graceful API errors, AST failures, missing/unexecutable Git and Git command failures.
- [ ] Regression tests: include a two-line authorization change versus large formatting noise, skipped test/migration, historical range with a different dirty working tree, deleted/renamed files, long diff, Unicode filenames, binary, missing git/API errors/malformed Python.
- [ ] Keep exact output provenance and ensure secrets aren't dumped into logs.

### Phase 2 — Intent-first skill and viewer (90–150 min target)
- [ ] Adapt SKILL.md and schema to produce intent, chosen method, stated/inferred/unknown provenance, evidence references, relationship explanations, impact and coverage.
- [ ] Agent validates relationships against actual source artifacts and removes unsupported claims.
- [ ] Extend existing inspector with expand/collapse for full diff and prepared relationship details. No repeat AI call for existing evidence.
- [ ] Use progressive graph expansion and selection (root, descendant branch, manual group); cycle-safe traversal and deduplication; preserve existing layered overview.
- [ ] Show selected file count, target and scope, with clear quick/detailed presentation and coverage distinctions.
- [ ] Tests for large diff expansion, cycle, shared descendant, unrelated node exclusion, and unchanged existing playback/navigation.
- [ ] Verify mobile/desktop graph and inspector at representative viewports; preserve safe rendering and avoid layout overlap.

### Phase 3 — Agnostic media and host handoff (60–90 min target)
- [ ] Remove Gemini as a mandatory dependency in the build path. Website-only runs with no key and no provider.
- [ ] Define a minimal provider-independent scoped narration request and audio timing manifest.
- [ ] Provide selected-branch/group audio/video action yielding a structured request and copyable host instruction; integrate an authorized host bridge only if readily available. Clearly label manual handoff instead of a fake Generate button.
- [ ] Skill discovers approved existing TTS/video tools and asks user about provider/paid execution or offers current free alternatives first. Runtime credential loading from explicit env location; no key disclosure.
- [ ] Use slow, clear, naturally low/medium-pitched voice profile with appropriate voice ID.
- [ ] Reuse browser + FFmpeg renderer with external audio/timings; support intentional silent output where appropriate. If media prerequisites are absent, keep website usable and supply honest fallback instructions.
- [ ] Test no-key website, deterministic selected-scope request, external audio integration (fixture or existing authorized tool), and rendered output if tools exist. No new paid API charges without approval.

### Phase 4 — Packaging and launch proof (45–60 min target)
- [ ] Package standalone skill and documented OpenCode installation; verify host conventions against current documentation. Retain compatibility with existing supported agents.
- [ ] README: setup, prerequisites, review vs visualization coverage, data privacy, provider choice, examples, known limitations.
- [ ] Run all relevant tests, inspect actual output and capture screenshots/video proof if available.
- [ ] Demo the intent-vs-method mismatch on a real PR and show full diff expansion plus selective branch media.
- [ ] Draft launch post only after testing; communicate the actual shipped capabilities and limitations, not the V2 wishlist.

## Priorities if time runs short

P0 (non-negotiable): reusable viewer; all changed-path inventory; complete revision-accurate diffs; impact ranking; no mandatory Gemini; intent/method summaries with evidence; full-diff expansion; robust error handling; real test/demo.

P1 (same V1 scope, minimize implementation complexity): progressive branch expansion and selection, scope-aware media handoff, external audio rendering, OpenCode packaging. Prefer a reliable manual host handoff with working selection over building a server or pretending media can run from any browser.

Do not remove a user-requested feature or claim it shipped if time or environment prevents it. Flag the blocker and agree on any reduced launch scope.

## Acceptance scenarios
1. A real PR containing low-volume high-risk changes and larger low-risk changes ranks the former higher with evidence.
2. A reviewer expands a long diff and sees every hunk, without prompting the model again.
3. A historical PR remains accurate even if the working tree contains different code.
4. Tests/migrations/lockfiles are present in inventory; unsupported and unexamined items are labeled.
5. A cyclic/shared dependency graph can expand/collapse and select descendants without looping or duplication.
6. Scope preview includes exactly the selected files; narration describes objective and implementation method, not merely what changed.
7. The website renders without Gemini, credentials, or a live semantic/media service once built.
8. Approved TTS workflow uses runtime environment credentials without exposing the key. If unavailable, offer verified free alternatives and transparent costs.
9. Source-derived relationship validation removes unsupported edges; fabricated intent is marked unknown rather than attributed to the original author.
10. Existing visualization and keyboard/playback controls still work; new code passes the relevant regression tests.

## Decisions to revisit only when necessary
- Exact product/repository name (not chosen).
- Whether native host-agent generation can be triggered from the viewer; depends on the selected host. Static fallback is scoped request handoff.
- Exact visual branch expansion style; start from existing graph and minimize layout changes.
- Which TTS tool/voice is actually available and approved in the user's environment.
- Whether a performance rewrite is worth it; only after profiling real workloads.

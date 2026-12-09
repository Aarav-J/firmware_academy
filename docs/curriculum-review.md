# Curriculum review

## Open the gallery

With `npm run dev` running, visit **http://localhost:5173/#/review**.

This route exists only in Vite development mode. The normal learning app is not mounted: no authentication requirement, progress sync, XP awards, or learner draft persistence. The gallery reuses the real reading, visual, prediction, circuit, and exercise/capstone components. Compiler-backed Run/Check work requires the usual local API and compiler setup.

- Search and filter all units and steps by type or review status.
- Previous/Next walks the complete authored sequence, regardless of completion.
- Mark **Looks good**, **Needs work**, or **Not reviewed** and add notes.
- Notes save only in this browser under `firmware-academy:qa-review:v1`; export JSON to share or back them up.
- Answers, source edits and circuit edits are temporary and reset on step navigation or Reset interaction.
- Toggle light/dark. The 390px frame is a convenience for container layout, not a replacement for a real mobile viewport.
- The screenshot contact-sheet link works after a capture run. A missing contact sheet means captures have not been generated on this machine.

## Capture every step

```sh
npm install
npx playwright install chromium
# In another terminal, run npm run dev first.
npm run review:capture
```

Default capture matrix: 1440×1000 and 390×844, each in light and dark. Use `REVIEW_BASE_URL` to target another local development server. Production builds intentionally do not expose this route.

```sh
# One mode or a small lesson subset:
npm run review:capture -- --project desktop-dark
npm run review:capture -- --project mobile-dark --grep first-output
```

Generated, ignored files:

- `artifacts/review/<mode>/index.html`: linked contact sheet of every initial step.
- `artifacts/review/<mode>/*.png`: initial states, correct/incorrect prediction feedback, and Hardware tabs where available.
- `artifacts/review/test-report/index.html`: Playwright results and failures from the latest invocation.

Contact sheets link back to live previews. They include the full inventory even when a filtered run captures only a subset; missing thumbnails are not passing checks. Capture output persists between runs, so remove `artifacts/review` before generating a fully fresh set. Do not combine an old screenshot set with a new curriculum and call it current.

## What is checked automatically

For every step: rendering, title presence, uncaught JavaScript errors, page-wide horizontal overflow, and absence of learner-data keys in the fresh test browser. Predictions additionally check correct and incorrect feedback. Hardware tabs get separate screenshots. Screenshots do not automatically mark review statuses as approved.

## Initial findings

Inventory: **129 authored steps**. Initial matrix: **512 passed, 4 failed** out of 516 checks.

1. Mobile control overflow in `the-game-you-will-build/explore` and `give-behavior-explicit-states/explore`, in both themes. Transport controls lacked wrapping. Shared control-row wrapping was fixed; all four affected mobile checks passed on targeted recheck. The full 516-case matrix was not repeated after that fix.
2. Curriculum question: the reaction-game lesson describes idle/countdown/waiting/timing/result states, while its visual uses a generic idle/active/cooldown model. Human pedagogical review should determine whether to author a game-specific model.
3. In the captured desktop Build view, the board visualization reaches outside its narrow hardware column. Page-level overflow checks do not detect all internal clipping/overlap; this needs visual review.

## Still requires a deliberate audit

- Interaction boundary states for every visual, not just initial screenshots.
- Running starter and solution firmware and exercising each assessment rule.
- Difficulty variants, revealed hints, failed builds, completed work, and capstone completion.
- Physical wiring/topology accuracy and agreement with code/pin assignments.
- Keyboard interaction, screen-reader semantics, contrast, and focus behavior.
- Normal lesson header/footer and navigation: the gallery isolates step content, not the entire authenticated lesson shell.
- Review of prose accuracy, prerequisite order, and whether assessments actually prove the stated objective.

The first matrix is a rendering baseline, **not certification that all lessons are correct**. Use Needs work notes to triage problems, fix high-impact issues in batches, then recapture affected steps.

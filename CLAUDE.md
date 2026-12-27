# Meridian: notes for Claude

Meridian is an offline Risk-style strategy game. Phase 1 is a web app
(TypeScript, React, Vite) played on iPhone in Safari or from the Home Screen.
Phase 2 moves it to iOS. The full spec is in docs/PLAN.md. Read the relevant
section before starting any task.

## About the developer
- Nathan is new to TypeScript and React, and fluent in Python and R.
- Write clear, well-commented TypeScript.
- In every PR description, explain any TypeScript or React concept used for
  the first time, with a Python comparison where it helps.

## Code rules
- src/core has no React and no browser APIs (window, document, localStorage).
- Every game state change goes through applyAction. Components never mutate GameState.
- GameState is plain JSON-safe data: no classes, Maps, Sets or Dates.
- All randomness uses the seeded RNG in GameState. Never use Math.random in src/core.
- TypeScript strict mode. No `any` outside tests.
- Runtime dependencies are react, react-dom and zustand. Ask before adding others.
- Never use the name "Risk" or any Hasbro material in code, assets or user-facing text.

## Workflow
- Write or update tests first. Run `npm run check` before every commit.
- One milestone, or one part of one, per branch. Open a PR with a summary,
  test results and, for UI changes, Playwright screenshots at iPhone size.
- Golden replays in tests/fixtures must keep passing. If a rule change
  alters them, regenerate them in the same PR and say why.
- If the spec is ambiguous, choose the simplest option consistent with
  docs/PLAN.md and note it in the PR.

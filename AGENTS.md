# Agent instructions

## Where the full suite runs

The full suite runs in GitHub Actions, not on a developer's machine. `.github/workflows/ci.yml` runs these jobs on every pull request to `main` and on every push to `main`:

- `pnpm check`, a required check (lint, typecheck, unit and relay tests, build, bundle size, address check)
- `pnpm e2e`, a required check: a gate that reads four browser part jobs, `pnpm e2e part N of 4`, one per GitHub machine. Each part runs Playwright in Chromium against the local Worker, on the files `scripts/e2e-parts.mjs N/4` gives it. A few specs, such as `swipe.spec.ts`, also launch WebKit inside their tests, and run in whichever part holds the file. The gate passes only when all four named parts succeeded, each on its newest attempt.

The four parts should take about 7 minutes instead of 25; that is an estimate until a timed run confirms it.

`scripts/e2e-parts.mjs` takes its file list from Playwright's own listing, so a spec in a subfolder is never left out, and it prints an exact selector for each file, because Playwright reads file arguments as unanchored regexes. It gives the longest files first, each to the part with the least time so far, using the measured seconds in `scripts/e2e-seconds.json`; a spec file with no measured time counts as the median. It exits 1 for an empty part, because `pnpm e2e` with no files would run every test. A part that does not pass uploads its blob report; the gate merges those reports into one `playwright-report` artifact and prints the failed tests.

To rebalance after the tests change a lot, re-measure the seconds per file and replace `scripts/e2e-seconds.json`. To change the number of parts, change all of these together in `.github/workflows/ci.yml`: the matrix's `part` list, the `/4` in the part step's run command, the `for part in 1 2 3 4` loop in the gate, and the four job names the gate reads.

Read the result with `check_change` on the pull request. Do not run `pnpm check` or `pnpm e2e` on the Mac to confirm a change; each run is slow and its output costs tokens. The Cloudflare Workers Builds check is separate and runs alongside these; leave it alone.

`main` is protected on GitHub, administrators included: a merge needs the checks named `pnpm check` and `pnpm e2e` to pass on a branch that is up to date with `main`. After another change merges, a waiting pull request must update its branch and pass again. Keep those two job names as they are; renaming either blocks every merge.

## What to run locally

Run only what your change touches, and read only failures:

- `pnpm exec biome check <changed files>` for formatting and lint on the files you edited.
- `pnpm exec vitest run <test file>` for the unit or relay test you changed or added.
- One Playwright spec with `pnpm exec playwright test e2e/<spec>.spec.ts` only when the spec covers the surface you changed. Local e2e needs `pnpm build` first and the port in `GSR_E2E_PORT` if 8787 is taken.

When a check fails in CI, diagnose it from the job log (`read_workflow`) before changing code. Push the fix and let the pipeline rerun; do not loop local runs of the full suite.

## Keeping the pipeline honest

- Keep `pnpm check` and `pnpm e2e` as the pipeline's commands. If you add a gate, add it to the `check` or `e2e` script so CI picks it up.
- Install with `pnpm install --frozen-lockfile` in CI, so a changed lockfile must be committed with the change that changes it.
- Do not put secrets in the workflow. The pipeline needs none.
- CI runs Node 24.24.0, pinned in `.nvmrc`, which the workflow reads. Size budgets are measured on that exact patch, because gzip output differs between Node patches. Before measuring sizes on your own machine, run `nvm use` (or otherwise use that version), or the numbers will not match CI's; `pnpm size` warns when they differ.

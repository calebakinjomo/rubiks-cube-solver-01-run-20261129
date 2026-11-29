# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/calebakinjomo/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/calebakinjomo/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A short-solution Rubik's Cube solver for make.fun's [Build the best Rubik's Cube solver](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty ($175 pot, top 50 share). One program answers all 10 scrambled cubes of a set in a single run, in the half-turn metric, as short as it can make them.

## How it works

Herbert Kociemba's two-phase algorithm, but it does not stop at the first solution under 22 moves the way the house baseline (two-phase 1.0.0) does. Instead it hunts for genuinely short solutions:

- **Pruning tables built at runtime** — corner/edge orientation and permutation tables plus the slice tables, generated in ~1.5 s at startup, so the repo ships no tables and stays tiny (~30 KB).
- **Fixed-depth phase-1 enumeration** — for each phase-1 depth it enumerates every phase-1 solution and runs phase 2 on each leaf, keeping the shortest total found, instead of stopping at the first solution.
- **Three axes** — the search runs with U/D, F/B and R/L each playing the role of the subgroup's up/down faces (whole-cube rotations), and keeps the best across all three.
- **Deterministic node budgets** — every search is capped in search nodes, never in wall-clock time, so two runs write byte-identical outputs. The whole set shares one 350M-node budget, split per cube with leftovers rolling forward.

## Results (kit practice set, scored with the kit scorer)

| | score | mean length |
|---|---|---|
| This solver | **689,073** | 19.0 moves |
| House baseline (two-phase 1.0.0) | 564,967 | 21.6 moves |

All 10 practice cubes solved (16, 19, 19, 20, 17, 20, 20, 19, 20, 20 moves against pars of 14–16). On three fresh random 16–18-move sets drawn with the kit generator it scored 706,461 / 722,441 / 745,511 against the baseline's 590,425 / 597,229 / 610,281. Total wall time ~20 s for a set, inside the 60 s budget.

## Layout

- `main.ts` — entry: reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`.
- `cube.mjs` — the cubie model, facelet strings, the 18 moves, whole-cube rotations.
- `solver.mjs` — Kociemba coordinates, runtime tables, the budgeted search.
- `NOTICE` — upstream credits (Kociemba's algorithm via cubejs).

## Run it locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, no dependencies, nothing installed. `node /bot/main.ts` is how the grader runs it.

## License

MIT — see [LICENSE](LICENSE).

<sub>Entered on [make.fun](https://make.fun/?ref=hdavhdvz&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>

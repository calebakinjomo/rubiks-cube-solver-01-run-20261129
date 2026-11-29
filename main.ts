// Entry: solves every cube of a set in one run, within one node budget shared
// across the set. Deterministic: the budget is counted in search nodes, never
// in wall-clock time, so two runs write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solveCube } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total search budget for the whole set, in nodes. At the ~18M nodes/s this
// machine sustains that is ~20 s of search; at half that speed ~40 s — inside
// the 60 s wall either way, with the table build (~1.5 s) on top.
const TOTAL_NODES = 350000000;

const ids = readdirSync(I).sort();
initTables();
let pool = TOTAL_NODES;
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const share = Math.floor(pool / (ids.length - k));
  const { moves, nodes } = solveCube(cube, share);
  pool -= nodes;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}

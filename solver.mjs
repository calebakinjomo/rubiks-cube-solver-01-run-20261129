// Two-phase (Kociemba) solver with runtime-generated tables and a deterministic
// node-budgeted search. Written for this entry; the coordinates, move tables and
// pruning tables are Herbert Kociemba's two-phase algorithm as popularised by
// cubejs (MIT). The search itself is this entry's own design: instead of stopping
// at the first solution under 22 moves (the house baseline), it enumerates the
// phase-1 solutions at fixed depths and keeps the shortest total it finds, across
// three whole-cube axes, under a fixed node budget (never the wall clock, so two
// runs write the same bytes).
//
// A "node" is one recursive search call. All budgets are node counts, so the
// output is a pure function of the input cubes.

import { BASIC, Cube, FACES, faceMap, moveName, rotateString } from './cube.mjs';

// ---------------------------------------------------------------- coordinates

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** Permutation index (Lehmer-style) for a run of cubies: {get(cube), set(cube, index)}. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face f (no face twice running, opposite faces only in U D, R L, F B order). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** BFS pruning table: distance from 0 under `moves`, via `next(i, m)`. Queue-based, one expansion per state. */
function pruningTable(size, moves, next) {
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (table[j] === -1) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  // Pruning tables store distances as signed bytes (-1 = unvisited during BFS, never after).
  // Convert to the 0..255 range the search reads (255 = unreachable, never happens here).
  const conv = (t) => {
    const u = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) u[i] = t[i] < 0 ? 255 : t[i];
    return u;
  };
  T.sliceTwist = conv(pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  }));
  T.sliceFlip = conv(pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  }));
  T.sliceURFtoDLFParity = conv(pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  }));
  T.sliceURtoDFParity = conv(pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  }));
  T.ready = true;
}

// ---------------------------------------------------------------- search

const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
const dist2 = (urtodf, urftodlf, frtobr, parity) =>
  Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

/** Coordinates of a cube, read once per search. */
function coordsOf(cube) {
  const frtobr = COORD.FRtoBR.get(cube);
  return {
    flip: COORD.flip.get(cube),
    twist: COORD.twist.get(cube),
    frtobr,
    slice: (frtobr / 24) | 0,
    parity: cornerParity(cube),
    urftodlf: COORD.URFtoDLF.get(cube),
    urtoul: COORD.URtoUL.get(cube),
    ubtodf: COORD.UBtoDF.get(cube),
  };
}

/**
 * The first solution of at most `maxLength` moves, found the way the house
 * baseline searches (phase-1 depth increasing, phase 2 from its minimum up).
 * The guaranteed fallback: every cube has one, and this always finds it.
 * `cap` is a node budget; returns {moves, nodes} (moves null when capped out).
 */
export function firstSolution(cube, maxLength, cap) {
  const c0 = coordsOf(cube);
  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > cap) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = c0.urftodlf;
    let frtobr = c0.frtobr;
    let parity = c0.parity;
    let urtoul = c0.urtoul;
    let ubtodf = c0.ubtodf;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > cap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, c0.flip, c0.twist, c0.slice, 6);
  return { moves: best, nodes: spent };
}

/**
 * One improvement pass: enumerate every phase-1 solution at exactly depth `d1`
 * (depth-first, pruning by the phase-1 distance), and for each leaf run phase 2
 * from its minimum distance up to `maxD2`, keeping the shortest total found that
 * beats `bestLen`. Stops when `cap` nodes are spent (partial enumeration is still
 * deterministic: same order, same cap, same result). Returns {best, moves, nodes,
 * complete} where complete says the whole depth-d1 tree was enumerated.
 */
export function improveAtD1(cube, d1, maxD2, bestLen, cap) {
  const c0 = coordsOf(cube);
  const path = new Int8Array(64);
  let nodes = 0;
  let best = bestLen;
  let bestMoves = null;
  let complete = true;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++nodes > cap) return false;
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (nodes > cap) return false;
    }
    return false;
  }

  function startPhase2(d) {
    let urftodlf = c0.urftodlf;
    let frtobr = c0.frtobr;
    let parity = c0.parity;
    let urtoul = c0.urtoul;
    let ubtodf = c0.ubtodf;
    for (let i = 0; i < d; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d === 0 ? 6 : (path[d - 1] / 3) | 0;
    const lim = Math.min(maxD2, best - 1 - d);
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d2 <= lim; d2++) {
      if (phase2(d, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = d + d2;
        bestMoves = Array.from(path.subarray(0, d + d2));
        return;
      }
      if (nodes > cap) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, urftodlf, frtobr, parity, urtoul, ubtodf, last) {
    if (++nodes > cap) {
      complete = false;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0,
        T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m],
        T.URtoUL[urtoul * 18 + m], T.UBtoDF[ubtodf * 18 + m], (m / 3) | 0);
      if (nodes > cap) {
        complete = false;
        return;
      }
    }
  }

  phase1(0, d1, c0.flip, c0.twist, c0.slice, c0.urftodlf, c0.frtobr, c0.parity, c0.urtoul, c0.ubtodf, 6);
  return { best, moves: bestMoves, nodes, complete };
}

// ---------------------------------------------------------------- driver

// Axes: which pair of opposite faces plays U/D in the two-phase subgroup.
// 'std' is U/D; 'x-' puts F/B there; 'z+' puts R/L there.
const AXES = [
  { kind: null, label: 'std' },
  { kind: 'x-', label: 'x-' },
  { kind: 'z+', label: 'z+' },
];

/** Solve one cube under a node budget `share` (nodes this cube may spend). */
export function solveCube(cube, share) {
  initTables();
  let spent = 0;
  const left = () => Math.max(0, share - spent);

  // 1. Guaranteed fallback on the standard axis (always finds <= 22).
  let best = null;
  let bestLen = 99;
  {
    const r = firstSolution(cube, 22, Math.min(5000000, left()));
    spent += r.nodes;
    if (r.moves) {
      best = r.moves;
      bestLen = r.moves.length;
    }
  }
  // The fallback cannot fail on a valid cube; if it somehow did, keep searching
  // anyway — the passes below would still find a solution.
  const take = (moves) => {
    if (moves && moves.length < bestLen) {
      best = moves;
      bestLen = moves.length;
    }
  };

  // 2. Improvement passes, in priority order, while this cube's share lasts.
  // A pass is skipped when it cannot beat the current best: it needs a phase-2
  // distance of at most best-1-d1, and below 4 that is out of reach in practice.
  // Caps are per-pass node budgets; the share caps the cube as a whole.
  const passes = [
    // [axisIndex, d1, maxD2, cap, minBestToRun] — minBestToRun is the worst best
    // (longest solution) that still justifies the pass; cheap passes run first
    // so a tight share still buys the high-value ones. Measured on the practice
    // set: 19s come from the cheap d1=11 passes (all axes) and the d1=13
    // lottery; a second/third axis at d1=12 almost never beats the first, so
    // those run last, only as a safety net when the first axis found nothing
    // under 21.
    [0, 10, 10, 2000000, 19],
    [0, 11, 9, 8000000, 1],
    [1, 11, 9, 8000000, 19],
    [2, 11, 9, 8000000, 19],
    [0, 12, 8, 26000000, 20],
    [0, 13, 7, 40000000, 20],
    [1, 13, 7, 40000000, 20],
    [2, 13, 7, 40000000, 20],
    [1, 12, 8, 26000000, 21],
    [2, 12, 8, 26000000, 21],
  ];
  for (const [ax, d1, maxD2, cap, minBest] of passes) {
    if (left() <= 0) break;
    if (bestLen < minBest) continue;
    if (bestLen - 1 - d1 < 5) continue;
    const axis = AXES[ax];
    let target = cube;
    let fm = null;
    if (axis.kind) {
      const s = rotateString(cube.toFacelets(), axis.kind);
      target = Cube.fromFacelets(s);
      fm = faceMap(axis.kind);
    }
    const r = improveAtD1(target, d1, maxD2, bestLen, Math.min(cap, left()));
    spent += r.nodes;
    if (r.moves) {
      const moves = fm ? r.moves.map((m) => fm[(m / 3) | 0] * 3 + (m % 3)) : r.moves;
      take(moves);
    }
  }
  return { moves: best, nodes: spent };
}

export { moveName };

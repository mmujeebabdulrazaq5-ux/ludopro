/* Ludo Master Pro: shared game engine (no React, no DOM). Used by the client AND the server. */

/* ============================================================================
   TYPES
============================================================================ */
export type Color = 'red' | 'green' | 'yellow' | 'blue';
export type PlayerKind = 'human' | 'ai';
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type GameMode = 'AI' | 'LOCAL' | 'ONLINE';
export type Screen = 'DASHBOARD' | 'GAME' | 'LOBBY' | 'ONLINE' | 'SHOP' | 'LEADERBOARD' | 'PROFILE' | 'DAILY_SPIN' | 'DOCS';
export type Pieces = Record<Color, number[]>;
export type Phase = 'IDLE' | 'ROLL' | 'ROLLING' | 'SELECT' | 'MOVING' | 'PASSING' | 'OVER';

export interface Point { x: number; y: number }
export interface HouseRules {
  captureRequired: boolean;
  fastMode: boolean;
  noTripleSixRule: boolean;
  turnTimeoutSeconds: number;
}

/* ============================================================================
   BOARD GEOMETRY
   15x15 grid. Cell (x, y) = (column, row). Clockwise: red > green > yellow > blue.

   A token's progress is a single number ("step"):
     -1        in base
     0 .. 50   on the shared 52-cell circuit (0 = that colour's start cell)
     51 .. 55  in the colour's home column (5 cells)
     56        finished (drawn inside the colour's centre triangle)
============================================================================ */
export const BOARD_SIZE = 15;
export const CIRCUIT_LENGTH = 52;
export const CIRCUIT_LAST = 50;
export const HOME_ENTRY = 51;
export const FINISH = 56;

export const MAIN_CIRCUIT: Point[] = [
  { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
  { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }, { x: 6, y: 1 }, { x: 6, y: 0 },
  { x: 7, y: 0 }, { x: 8, y: 0 },
  { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
  { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 }, { x: 14, y: 6 },
  { x: 14, y: 7 }, { x: 14, y: 8 },
  { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
  { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 }, { x: 8, y: 14 },
  { x: 7, y: 14 }, { x: 6, y: 14 },
  { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
  { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 }, { x: 0, y: 8 },
  { x: 0, y: 7 }, { x: 0, y: 6 }
];

export const COLOR_START_INDEX: Record<Color, number> = { red: 0, green: 13, yellow: 26, blue: 39 };

// Start cells + the star cell 8 steps after each start
export const SAFE_INDICES = [0, 8, 13, 21, 26, 34, 39, 47];

// Home columns: 5 cells each, ordered from the circuit towards the centre
export const HOME_COLUMN: Record<Color, Point[]> = {
  red:    [{ x: 1, y: 7 }, { x: 2, y: 7 }, { x: 3, y: 7 }, { x: 4, y: 7 }, { x: 5, y: 7 }],
  green:  [{ x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 3 }, { x: 7, y: 4 }, { x: 7, y: 5 }],
  yellow: [{ x: 13, y: 7 }, { x: 12, y: 7 }, { x: 11, y: 7 }, { x: 10, y: 7 }, { x: 9, y: 7 }],
  blue:   [{ x: 7, y: 13 }, { x: 7, y: 12 }, { x: 7, y: 11 }, { x: 7, y: 10 }, { x: 7, y: 9 }]
};

// Token resting spots inside each base (continuous grid units = the centre of each drawn circle)
export const BASE_SPAWNS: Record<Color, Point[]> = {
  red:    [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 2, y: 4 }, { x: 4, y: 4 }],
  green:  [{ x: 11, y: 2 }, { x: 13, y: 2 }, { x: 11, y: 4 }, { x: 13, y: 4 }],
  yellow: [{ x: 11, y: 11 }, { x: 13, y: 11 }, { x: 11, y: 13 }, { x: 13, y: 13 }],
  blue:   [{ x: 2, y: 11 }, { x: 4, y: 11 }, { x: 2, y: 13 }, { x: 4, y: 13 }]
};

// Where finished tokens sit: inside their colour's triangle in the centre
export const finishSlot = (color: Color, k: number): Point => {
  const along = 6.9 + 0.4 * k;
  switch (color) {
    case 'red': return { x: 6.55, y: along };
    case 'green': return { x: along, y: 6.55 };
    case 'yellow': return { x: 8.45, y: along };
    default: return { x: along, y: 8.45 };
  }
};

export interface Theme { primary: string; secondary: string; light: string; name: string }
export const COLOR_THEMES: Record<Color, Theme> = {
  red: { primary: '#EF4444', secondary: '#991B1B', light: '#FCA5A5', name: 'Red Crimson' },
  green: { primary: '#10B981', secondary: '#065F46', light: '#6EE7B7', name: 'Green Emerald' },
  yellow: { primary: '#F59E0B', secondary: '#92400E', light: '#FCD34D', name: 'Yellow Gold' },
  blue: { primary: '#3B82F6', secondary: '#1E40AF', light: '#93C5FD', name: 'Blue Sapphire' }
};

export const ALL_COLORS: Color[] = ['red', 'green', 'yellow', 'blue'];
export const cap = (c: Color) => c.charAt(0).toUpperCase() + c.slice(1);

// 2 players sit opposite each other, like a real board
export const seatsFor = (count: number): Color[] =>
  count <= 2 ? ['red', 'yellow'] : count === 3 ? ['red', 'green', 'yellow'] : [...ALL_COLORS];

export const absIndex = (color: Color, step: number) => (COLOR_START_INDEX[color] + step) % CIRCUIT_LENGTH;

/** Centre of a token in continuous grid units (cell i spans i .. i+1). */
export function tokenCenter(color: Color, step: number, idx: number, finishedRank = 0): Point {
  if (step < 0) return BASE_SPAWNS[color][idx];
  if (step >= FINISH) return finishSlot(color, finishedRank);
  if (step >= HOME_ENTRY) {
    const p = HOME_COLUMN[color][step - HOME_ENTRY];
    return { x: p.x + 0.5, y: p.y + 0.5 };
  }
  const p = MAIN_CIRCUIT[absIndex(color, step)];
  return { x: p.x + 0.5, y: p.y + 0.5 };
}

export const emptyPieces = (): Pieces => ({
  red: [-1, -1, -1, -1], green: [-1, -1, -1, -1], yellow: [-1, -1, -1, -1], blue: [-1, -1, -1, -1]
});

/* ============================================================================
   RULES (pure functions)
============================================================================ */
export function getValidMoves(color: Color, dice: number, pieces: Pieces, canEnterHome: boolean): number[] {
  const valid: number[] = [];
  pieces[color].forEach((step, idx) => {
    if (step === -1) {
      if (dice === 6) valid.push(idx); // needs a six to leave base
      return;
    }
    if (step >= FINISH) return;
    const target = step + dice;
    if (target > FINISH) return; // exact roll needed to finish
    if (step < HOME_ENTRY && target >= HOME_ENTRY && !canEnterHome) return;
    valid.push(idx);
  });
  return valid;
}

export function resolveCaptures(pieces: Pieces, color: Color, idx: number, players: Color[]) {
  const captured: { color: Color; idx: number }[] = [];
  const step = pieces[color][idx];
  if (step < 0 || step > CIRCUIT_LAST) return { pieces, captured };
  const abs = absIndex(color, step);
  if (SAFE_INDICES.includes(abs)) return { pieces, captured };

  const next: Pieces = { ...pieces };
  players.forEach(opp => {
    if (opp === color) return;
    next[opp] = pieces[opp].map((s, k) => {
      if (s >= 0 && s <= CIRCUIT_LAST && absIndex(opp, s) === abs) {
        captured.push({ color: opp, idx: k });
        return -1;
      }
      return s;
    });
  });
  return { pieces: next, captured };
}

/** If every legal token is equivalent (same step), the choice is automatic. */
export function autoPick(color: Color, pieces: Pieces, valid: number[]): number | null {
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];
  const first = pieces[color][valid[0]];
  return valid.every(i => pieces[color][i] === first) ? valid[0] : null;
}

/* ============================================================================
   AI ENGINE (heuristic scoring)
============================================================================ */
export interface AIContext { needsCapture: boolean }

export class LudoAIEngine {
  static getBestMove(
    color: Color, diceValue: number, pieces: Pieces, validMoves: number[], ctx: AIContext, difficulty: Difficulty
  ): number | null {
    if (validMoves.length === 0) return null;
    if (validMoves.length === 1) return validMoves[0];
    if (difficulty === 'easy') return validMoves[Math.floor(Math.random() * validMoves.length)];

    let bestIdx = validMoves[0];
    let bestScore = -Infinity;
    validMoves.forEach(pieceIdx => {
      const score = this.evaluateMoveScore(color, pieceIdx, diceValue, pieces, ctx, difficulty);
      if (score > bestScore) { bestScore = score; bestIdx = pieceIdx; }
    });
    return bestIdx;
  }

  static evaluateMoveScore(
    color: Color, pieceIdx: number, diceValue: number, pieces: Pieces, ctx: AIContext, difficulty: Difficulty
  ): number {
    const currentStep = pieces[color][pieceIdx];
    let score = 0;

    if (currentStep === -1) {
      score += 600; // opening a token is high priority
    } else {
      const targetStep = currentStep + diceValue;

      if (targetStep === FINISH) score += 1000;
      if (currentStep < HOME_ENTRY && targetStep >= HOME_ENTRY) score += 400;

      const captures = this.checkCapturePotential(color, targetStep, pieces);
      score += captures * (difficulty === 'expert' ? 350 : 250) * (ctx.needsCapture ? 1.6 : 1);

      if (this.isStepSafe(color, targetStep)) score += 180;

      if (difficulty === 'expert' || difficulty === 'hard') {
        const currentThreat = this.assessThreatLevel(color, currentStep, pieces);
        const futureThreat = this.assessThreatLevel(color, targetStep, pieces);
        score += (currentThreat - futureThreat) * 2; // original weight (x150) drowned out finishing/capturing
      }

      score += targetStep * 2;
    }
    return score + Math.random() * 5;
  }

  static isStepSafe(color: Color, step: number): boolean {
    if (step >= HOME_ENTRY) return true;
    return SAFE_INDICES.includes(absIndex(color, step));
  }

  static checkCapturePotential(color: Color, targetStep: number, pieces: Pieces): number {
    if (targetStep < 0 || targetStep > CIRCUIT_LAST) return 0;
    const absTarget = absIndex(color, targetStep);
    if (SAFE_INDICES.includes(absTarget)) return 0;
    let captures = 0;
    ALL_COLORS.forEach(opp => {
      if (opp === color) return;
      pieces[opp].forEach(s => {
        if (s >= 0 && s <= CIRCUIT_LAST && absIndex(opp, s) === absTarget) captures++;
      });
    });
    return captures;
  }

  static assessThreatLevel(color: Color, step: number, pieces: Pieces): number {
    if (step < 0 || step > CIRCUIT_LAST) return 0;
    const absPos = absIndex(color, step);
    if (SAFE_INDICES.includes(absPos)) return 0;
    let threat = 0;
    ALL_COLORS.forEach(opp => {
      if (opp === color) return;
      pieces[opp].forEach(s => {
        if (s >= 0 && s <= CIRCUIT_LAST) {
          const dist = (absPos - absIndex(opp, s) + CIRCUIT_LENGTH) % CIRCUIT_LENGTH;
          if (dist >= 1 && dist <= 6) threat += (7 - dist) * 15;
        }
      });
    });
    return threat;
  }
}

/* ============================================================================
   GAME STATE MACHINE
   One reducer owns the whole match. It is pure (no sounds, no timers, no
   setState-inside-setState), so double-invocation in StrictMode is harmless.

   ROLL > ROLLING > SELECT > MOVING > (ROLL again on bonus | PASSING > next ROLL)
============================================================================ */
export interface Anim { color: Color; idx: number; path: number[]; i: number; dice: number }
export interface GameEvent { id: number; type: 'step' | 'capture' | 'home' | 'win' | 'forfeit' | 'pass' }

export interface GameState {
  matchId: number;
  phase: Phase;
  mode: GameMode;
  difficulty: Difficulty;
  rules: HouseRules;
  players: Color[];
  kinds: Record<Color, PlayerKind>;
  turnIdx: number;
  dice: number;
  sixes: number;
  pieces: Pieces;
  validMoves: number[];
  winner: Color | null;
  hasCaptured: Record<Color, boolean>;
  blockedStreak: number;
  timer: number;
  passDelay: number;
  anim: Anim | null;
  event: GameEvent | null;
  eventSeq: number;
  log: string[];
}

export const DEFAULT_RULES: HouseRules = {
  captureRequired: false,
  fastMode: false,
  noTripleSixRule: false,
  turnTimeoutSeconds: 15
};

export const initialGame: GameState = {
  matchId: 0,
  phase: 'IDLE',
  mode: 'AI',
  difficulty: 'hard',
  rules: DEFAULT_RULES,
  players: [...ALL_COLORS],
  kinds: { red: 'human', green: 'ai', yellow: 'ai', blue: 'ai' },
  turnIdx: 0,
  dice: 0,
  sixes: 0,
  pieces: emptyPieces(),
  validMoves: [],
  winner: null,
  hasCaptured: { red: false, green: false, yellow: false, blue: false },
  blockedStreak: 0,
  timer: DEFAULT_RULES.turnTimeoutSeconds,
  passDelay: 1000,
  anim: null,
  event: null,
  eventSeq: 0,
  log: []
};

export type Action =
  | { type: 'START'; players: Color[]; rules: HouseRules; mode: GameMode; difficulty: Difficulty; kinds: Record<Color, PlayerKind> }
  | { type: 'ROLL_START' }
  | { type: 'ROLL_DONE'; value: number }
  | { type: 'MOVE'; idx: number }
  | { type: 'ANIM_STEP' }
  | { type: 'NEXT_TURN' }
  | { type: 'TICK' }
  | { type: 'SYNC'; state: GameState };                // online: replace the state with what the server says

export const addLog = (log: string[], msg: string) => [msg, ...log].slice(0, 40);
export const withEvent = (s: GameState, type: GameEvent['type']) => ({
  event: { id: s.eventSeq + 1, type } as GameEvent,
  eventSeq: s.eventSeq + 1
});

/** "Capture required" is waived for a colour that has captured, or when every seat is stuck (anti-deadlock). */
export function canEnterHome(s: GameState, color: Color): boolean {
  return !s.rules.captureRequired || s.hasCaptured[color] || s.blockedStreak >= s.players.length * 2;
}

export function gameReducer(s: GameState, a: Action): GameState {
  switch (a.type) {
    case 'START':
      return {
        ...initialGame,
        matchId: s.matchId + 1,
        phase: 'ROLL',
        players: a.players,
        rules: a.rules,
        mode: a.mode,
        difficulty: a.difficulty,
        kinds: a.kinds,
        timer: a.rules.turnTimeoutSeconds,
        log: [`${cap(a.players[0])} starts the match`]
      };

    case 'ROLL_START':
      return s.phase === 'ROLL' ? { ...s, phase: 'ROLLING' } : s;

    case 'ROLL_DONE': {
      if (s.phase !== 'ROLLING') return s;
      const color = s.players[s.turnIdx];
      const value = a.value;
      const sixes = value === 6 ? s.sixes + 1 : 0;

      if (value === 6 && !s.rules.noTripleSixRule && sixes >= 3) {
        return {
          ...s, ...withEvent(s, 'forfeit'),
          phase: 'PASSING', dice: value, sixes: 0, validMoves: [], passDelay: 1200,
          log: addLog(s.log, `${cap(color)} rolled three sixes in a row. Turn forfeited`)
        };
      }

      const moves = getValidMoves(color, value, s.pieces, canEnterHome(s, color));
      if (moves.length === 0) {
        const blockedByRule = getValidMoves(color, value, s.pieces, true).length > 0;
        return {
          ...s, ...withEvent(s, 'pass'),
          phase: 'PASSING', dice: value, sixes: 0, validMoves: [], passDelay: 1100,
          blockedStreak: blockedByRule ? s.blockedStreak + 1 : s.blockedStreak,
          log: addLog(s.log, `${cap(color)} rolled ${value}. No legal move`)
        };
      }
      return { ...s, phase: 'SELECT', dice: value, sixes, validMoves: moves, timer: s.rules.turnTimeoutSeconds };
    }

    case 'MOVE': {
      if (s.phase !== 'SELECT' || !s.validMoves.includes(a.idx)) return s;
      const color = s.players[s.turnIdx];
      const from = s.pieces[color][a.idx];
      const path = from === -1 ? [0] : Array.from({ length: s.dice }, (_, i) => from + 1 + i);
      return {
        ...s, phase: 'MOVING', validMoves: [], blockedStreak: 0,
        anim: { color, idx: a.idx, path, i: 0, dice: s.dice }
      };
    }

    case 'ANIM_STEP': {
      if (s.phase !== 'MOVING' || !s.anim) return s;
      const { color, idx, path, i, dice } = s.anim;
      const step = path[i];
      const placed: Pieces = { ...s.pieces, [color]: s.pieces[color].map((v, k) => (k === idx ? step : v)) };

      if (i + 1 < path.length) {
        return { ...s, pieces: placed, anim: { ...s.anim, i: i + 1 }, ...withEvent(s, 'step') };
      }

      // Final step of the move: resolve captures, finish, win, bonus turn
      const { pieces, captured } = resolveCaptures(placed, color, idx, s.players);
      const reachedHome = step === FINISH;
      const hasCaptured = captured.length ? { ...s.hasCaptured, [color]: true } : s.hasCaptured;
      let log = s.log;
      if (captured.length) {
        const victims = Array.from(new Set(captured.map(c => cap(c.color)))).join(' & ');
        log = addLog(log, `${cap(color)} captured ${victims}!`);
      }
      if (reachedHome) log = addLog(log, `${cap(color)} brought a token home`);

      if (pieces[color].every(v => v === FINISH)) {
        return {
          ...s, pieces, hasCaptured, anim: null, phase: 'OVER', winner: color, dice: 0, validMoves: [],
          log: addLog(log, `${cap(color)} wins the match!`), ...withEvent(s, 'win')
        };
      }

      const evType: GameEvent['type'] = captured.length ? 'capture' : reachedHome ? 'home' : 'step';
      const bonus = dice === 6 || captured.length > 0 || reachedHome;
      if (bonus) {
        return {
          ...s, pieces, hasCaptured, anim: null, phase: 'ROLL', dice: 0, validMoves: [],
          timer: s.rules.turnTimeoutSeconds, log: addLog(log, `${cap(color)} rolls again`), ...withEvent(s, evType)
        };
      }
      return {
        ...s, pieces, hasCaptured, anim: null, phase: 'PASSING', validMoves: [], passDelay: 450,
        log, ...withEvent(s, evType)
      };
    }

    case 'NEXT_TURN':
      if (s.phase !== 'PASSING') return s;
      return {
        ...s, phase: 'ROLL', turnIdx: (s.turnIdx + 1) % s.players.length,
        dice: 0, sixes: 0, validMoves: [], timer: s.rules.turnTimeoutSeconds
      };

    case 'TICK': {
      if (s.phase !== 'ROLL' && s.phase !== 'SELECT') return s;
      if (s.timer > 1) return { ...s, timer: s.timer - 1 };
      const color = s.players[s.turnIdx];
      return {
        ...s, ...withEvent(s, 'pass'),
        phase: 'PASSING', validMoves: [], sixes: 0, passDelay: 800,
        log: addLog(s.log, `${cap(color)} ran out of time`)
      };
    }

    case 'SYNC':
      return a.state;

    default:
      return s;
  }
}



/** Bet sizes offered in online challenges (the server enforces the same list). */
export const BET_OPTIONS = [500, 1000, 1500, 2000, 2500, 3000, 5000];

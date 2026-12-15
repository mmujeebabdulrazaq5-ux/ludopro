import { DEFAULT_RULES, gameReducer, initialGame } from './shared/ludo_engine';
import type { Action, GameEvent, GameState } from './shared/ludo_engine';
import type { ServerMatch } from './online_types';

export const TURN_SECONDS = 20;

/** The database keeps a compact state; the board component wants the full GameState. */
export function toClientState(m: ServerMatch): GameState {
  const s = m.state;
  return {
    ...initialGame,
    matchId: 1,
    phase: s.phase,
    mode: 'ONLINE',
    difficulty: 'hard',
    rules: { ...DEFAULT_RULES, turnTimeoutSeconds: TURN_SECONDS },
    players: s.players,
    kinds: { red: 'human', green: 'human', yellow: 'human', blue: 'human' },
    turnIdx: s.turn,
    dice: s.dice,
    sixes: s.sixes,
    pieces: { ...initialGame.pieces, ...s.pieces },
    validMoves: s.valid,
    winner: s.winner,
    timer: TURN_SECONDS,
    anim: null,
    event: null,
    eventSeq: m.seq,
    log: s.log
  };
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/**
 * The server answers every roll/move instantly with the finished result. This plays those results back
 * one after another the way the offline game looks: the die tumbles, then the token walks cell by cell.
 * It reuses the offline engine for the walking, so what you see always ends exactly on the server's state.
 */
export class Playback {
  private queue: ServerMatch[] = [];
  private running = false;
  private lastSeq = -1;
  private epoch = 0;
  private eventId = 1_000_000;
  shown: GameState | null = null;

  constructor(private dispatch: (a: Action) => void) {}

  reset() {
    this.epoch++;
    this.queue = [];
    this.running = false;
    this.lastSeq = -1;
    this.shown = null;
  }

  push(m: ServerMatch) {
    if (m.seq <= this.lastSeq) return;
    this.queue.push(m);
    void this.pump();
  }

  private show(s: GameState) {
    this.shown = s;
    this.dispatch({ type: 'SYNC', state: s });
  }

  private async pause(ms: number, ep: number) {
    await sleep(ms);
    return ep === this.epoch;
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    const ep = this.epoch;
    while (this.queue.length > 0 && ep === this.epoch) {
      const m = this.queue.shift()!;
      const contiguous = m.seq === this.lastSeq + 1;
      this.lastSeq = m.seq;
      await this.present(m, ep, contiguous && this.queue.length === 0);
    }
    if (ep === this.epoch) this.running = false;
  }

  private async present(m: ServerMatch, ep: number, animate: boolean) {
    const next = toClientState(m);
    const prev = this.shown;
    const last = m.state.last;
    const winEvent = (): GameEvent => ({ id: ++this.eventId, type: 'win' });

    if (!animate || !prev || prev.matchId !== next.matchId || prev.players.join() !== next.players.join()) {
      this.show(m.state.phase === 'OVER' && m.state.last.type === 'forfeit' ? { ...next, event: winEvent() } : next);
      return;
    }

    if (last.type === 'roll') {
      this.show({ ...prev, phase: 'ROLLING', dice: 0, validMoves: [] });
      if (!(await this.pause(550, ep))) return;
      this.show(next);
      return;
    }

    if (last.type === 'pass') {
      if (last.reason === 'nomove' || last.reason === 'three_sixes') {
        this.show({ ...prev, phase: 'ROLLING', dice: 0, validMoves: [] });
        if (!(await this.pause(550, ep))) return;
        this.show({ ...prev, phase: 'PASSING', dice: last.dice ?? 0, validMoves: [], log: next.log });
        if (!(await this.pause(1000, ep))) return;
      }
      this.show(next);
      return;
    }

    if (last.type === 'move' && prev.phase === 'SELECT' && last.idx !== undefined && prev.validMoves.includes(last.idx)) {
      let s = gameReducer(prev, { type: 'MOVE', idx: last.idx });
      this.show(s);
      while (s.phase === 'MOVING') {
        if (!(await this.pause(140, ep))) return;
        s = gameReducer(s, { type: 'ANIM_STEP' });
        this.show(s);
      }
      if (s.phase === 'PASSING' && !(await this.pause(350, ep))) return;
      this.show({ ...next, event: s.event, eventSeq: s.eventSeq });
      return;
    }

    this.show(m.state.phase === 'OVER' && last.type === 'forfeit' ? { ...next, event: winEvent() } : next);
  }
}

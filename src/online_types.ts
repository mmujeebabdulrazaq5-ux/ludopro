import type { Color } from './shared/ludo_engine';

export type PresenceStatus = 'idle' | 'in_room' | 'in_match';

/** av = profile-picture version (0 = none). The picture itself lives in Supabase Storage: avatars/<id>/avatar.jpg */
export interface Person { id: string; username: string; av: number }
export interface SocialFriend extends Person { online: boolean; status: PresenceStatus }
export interface OnlinePlayer extends Person { status: PresenceStatus; wins: number; losses: number }
export interface MatchPlayer extends Person { color: Color }
export interface RoomInfo {
  code: string;
  host: string;
  inMatch: boolean;
  max: number;
  players: (Person & { color: Color | null })[];
}
export interface ChallengeInRow { id: string; from: string; fromId: string; bet: number; secondsLeft: number }
export interface ChallengeOutRow { id: string; to: string; toId: string; bet: number; secondsLeft: number }

/** What get_social() returns (one call refreshes the whole Online screen). */
export interface SocialSnapshot {
  serverNow: string;
  me: Person & { coins: number; wins: number; losses: number; refillReady: boolean };
  friends: SocialFriend[];
  incoming: Person[];
  outgoing: Person[];
  players: OnlinePlayer[];
  challengesIn: ChallengeInRow[];
  challengeOut: ChallengeOutRow | null;
  invites: { from: string; code: string }[];
  room: RoomInfo | null;
  matchId: string | null;
}

export interface ServerLast {
  type: 'start' | 'roll' | 'pass' | 'move' | 'forfeit';
  color?: Color;
  dice?: number;
  reason?: string;
  idx?: number;
  from?: number;
  to?: number;
  captured?: { color: Color; idx: number }[];
  home?: boolean;
}
/** The game state the database keeps for a match. */
export interface ServerState {
  players: Color[];
  turn: number;
  phase: 'ROLL' | 'SELECT' | 'OVER';
  dice: number;
  sixes: number;
  pieces: Record<Color, number[]>;
  valid: number[];
  winner: Color | null;
  left: Color[];
  log: string[];
  last: ServerLast;
}
export interface ServerMatch {
  id: string;
  kind: 'challenge' | 'room' | 'random';
  bet: number;
  status: 'active' | 'finished' | 'aborted';
  seq: number;
  state: ServerState;
  turn_started_at: string;
  server_now: string;
  winner_id: string | null;
  players: MatchPlayer[];
}

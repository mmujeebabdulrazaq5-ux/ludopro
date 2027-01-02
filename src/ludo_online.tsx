import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserPlus, Check, X, Copy, LogOut, Crown, Users, Globe, Flag, Camera, Share2, Send } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BET_OPTIONS, COLOR_THEMES } from './shared/ludo_engine';
import type { Color } from './shared/ludo_engine';
import type { MatchPlayer, PresenceStatus, RoomInfo, ServerMatch, SocialSnapshot } from './online_types';
import { TURN_SECONDS } from './online_playback';

/* ============================================================================
   SUPABASE CONNECTION
   Needs two values in the build environment (Vercel > Settings > Environment Variables, or a .env file):
     VITE_SUPABASE_URL        https://xxxx.supabase.co
     VITE_SUPABASE_ANON_KEY   the anon / publishable key
   Without them the game still works offline (bots + pass & play); only Online is disabled.
============================================================================ */
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ludo-master-pro-auth' }
      })
    : null;
export const onlineConfigured = supabase !== null;

const NOT_CONFIGURED = 'Online play is not set up yet: the Supabase keys are missing from this build.';

/* ---------- profile pictures ---------- */
const avatarUrl = (id: string, av: number) => `${SUPABASE_URL}/storage/v1/object/public/avatars/${id}/avatar.jpg?v=${av}`;

/** Square 128px JPEG from any photo (about 5-12 KB), ready to upload. */
export async function fileToAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('That image is too big (max 10 MB).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Could not read that image.'));
      i.src = url;
    });
    const SIZE = 128;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE; canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser cannot process images.');
    const side = Math.min(img.width, img.height);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const bin = atob(dataUrl.split(',')[1] ?? '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Top players, works for guests too. null = backend unreachable / not configured. */
export async function fetchLeaderboard(): Promise<{ id: string; username: string; wins: number; losses: number; av: number }[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('leaderboard');
  return error ? null : (data as { id: string; username: string; wins: number; losses: number; av: number }[]);
}

/* ============================================================================
   TYPES THE UI USES
============================================================================ */
export type ConnStatus = 'connecting' | 'open' | 'authed' | 'failed';
export interface OnlineMatchInfo {
  id: string;
  kind: 'challenge' | 'room' | 'random';
  bet: number;
  myColor: Color;
  players: MatchPlayer[];
  status: 'active' | 'finished' | 'aborted';
  result: null | { winner: string; winnerId: string | null; payout: number; aborted: boolean };
}
export interface ChallengeIn { id: string; from: string; bet: number; expiresAt: number }
export interface ChallengeOut { id: string; to: string; bet: number; expiresAt: number }
export interface ToastItem { id: number; text: string; tone: 'info' | 'good' | 'bad' }
export interface RoomInvite { from: string; code: string }
export interface OnlineHandlers {
  /** every new state of the running match, in order (isFirst = a match that was just joined or resumed) */
  onSnapshot: (m: ServerMatch, isFirst: boolean) => void;
}

export interface OnlineClient {
  configured: boolean;
  conn: ConnStatus;
  error: string;
  social: SocialSnapshot | null;
  room: RoomInfo | null;
  challengesIn: ChallengeIn[];
  challengeOut: ChallengeOut | null;
  /** quick match: we are waiting in the queue for a random opponent with this bet */
  searching: { bet: number; since: number } | null;
  roomInvites: RoomInvite[];
  match: OnlineMatchInfo | null;
  turnSecondsLeft: number;
  toasts: ToastItem[];
  connect: () => void;
  /** resolves to true when the account was created but the emailed code still has to be entered */
  register: (email: string, username: string, password: string, avatar?: string) => Promise<boolean>;
  /** the four below resolve to an error text, or null when everything worked */
  verifyEmail: (email: string, code: string) => Promise<string | null>;
  resendCode: (email: string) => Promise<string | null>;
  forgotPassword: (email: string) => Promise<string | null>;
  resetPassword: (email: string, code: string, password: string) => Promise<string | null>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setAvatar: (dataUrl: string) => Promise<void>;
  refill: () => void;
  friendRequest: (username: string) => void;
  friendRespond: (id: string, accept: boolean) => void;
  friendCancel: (id: string) => void;
  friendRemove: (id: string) => void;
  createRoom: () => void;
  joinRoom: (code: string) => void;
  leaveRoom: () => void;
  startRoom: () => void;
  inviteToRoom: (id: string) => void;
  challenge: (id: string, bet: number) => void;
  respondChallenge: (id: string, accept: boolean) => void;
  cancelChallenge: (id: string) => void;
  findMatch: (bet: number) => void;
  cancelFindMatch: () => void;
  roll: () => void;
  move: (idx: number) => void;
  forfeit: () => void;
  clearMatch: () => void;
  dismissInvite: (code: string) => void;
  notify: (text: string, tone?: 'info' | 'good' | 'bad') => void;
  /** re-read the wallet and everything else from the server right now */
  refreshNow: () => Promise<void>;
}

function friendlyError(raw: string): string {
  if (/failed to fetch|networkerror|load failed|network request/i.test(raw)) {
    return "Can't reach the game server. Check your internet. (A free Supabase project that was unused for a week is paused: resume it in the Supabase dashboard.)";
  }
  if (/invalid login credentials/i.test(raw)) return 'Wrong email or password.';
  if (/user already registered|already been registered/i.test(raw)) return 'That email already has an account. Sign in instead.';
  if (/database error saving new user/i.test(raw)) return 'That username is not available. Try another one.';
  if (/password should be at least/i.test(raw)) return 'Password must be at least 6 characters.';
  if (/email not confirmed/i.test(raw)) return 'Please confirm your email first. Tap "I have a confirmation code" below.';
  if (/otp|token has expired|token is invalid|expired or is invalid/i.test(raw)) return 'That code is wrong or has expired. Ask for a new code.';
  if (/rate limit|too many/i.test(raw)) return 'Too many attempts. Wait a minute and try again.';
  return raw;
}

/* ============================================================================
   HOOK
   - Supabase Auth for accounts, one get_social() call every 10 s (it also marks you online)
   - Realtime "nudges" make friend requests / challenges / moves show up instantly
   - during a match: game_tick() every 2 s returns the newest state and enforces the turn timer
============================================================================ */
export function useOnlineClient(handlers: OnlineHandlers): OnlineClient {
  const [conn, setConn] = useState<ConnStatus>(supabase ? 'connecting' : 'failed');
  const [error, setError] = useState(supabase ? '' : NOT_CONFIGURED);
  const [uid, setUid] = useState<string | null>(null);
  const [social, setSocial] = useState<SocialSnapshot | null>(null);
  const [socialAt, setSocialAt] = useState(0);
  const [match, setMatch] = useState<OnlineMatchInfo | null>(null);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState(TURN_SECONDS);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [searching, setSearching] = useState<{ bet: number; since: number } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const uidRef = useRef<string | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const snapRef = useRef<ServerMatch | null>(null);
  const lastSeqRef = useRef(-1);
  const skewRef = useRef(0);
  const busyRef = useRef(false);
  const toastSeq = useRef(0);
  const pendingAvatar = useRef<string | null>(null);
  const nudgeTimer = useRef<number | undefined>(undefined);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const notify = useCallback((text: string, tone: 'info' | 'good' | 'bad' = 'info') => {
    const id = ++toastSeq.current;
    setToasts(t => [...t.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500);
  }, []);

  const applyMatch = useCallback((m: ServerMatch) => {
    const me = uidRef.current;
    const mine = m.players.find(p => p.id === me);
    if (!mine) return;
    const isNew = matchIdRef.current !== m.id;
    if (isNew) { matchIdRef.current = m.id; lastSeqRef.current = -1; }
    skewRef.current = Date.parse(m.server_now) - Date.now();
    snapRef.current = m;
    const winner = m.players.find(p => p.id === m.winner_id);
    const info: OnlineMatchInfo = {
      id: m.id, kind: m.kind, bet: m.bet, myColor: mine.color, players: m.players, status: m.status,
      result: m.status === 'active' ? null : {
        winner: winner?.username ?? '', winnerId: m.winner_id,
        payout: m.winner_id === me && m.bet > 0 ? m.bet * m.players.length : 0, aborted: m.status === 'aborted'
      }
    };
    setMatch(prev => (prev && prev.id === info.id && prev.status === info.status && prev.players.length === info.players.length ? prev : info));
    if (m.seq > lastSeqRef.current) {
      lastSeqRef.current = m.seq;
      handlersRef.current.onSnapshot(m, isNew);
    }
  }, []);

  const callMatch = useCallback(async (fn: 'get_match' | 'game_tick', matchId: string) => {
    if (!supabase) return;
    const { data, error: err } = await supabase.rpc(fn, { p_match: matchId });
    if (!err && data) applyMatch(data as ServerMatch);
  }, [applyMatch]);

  const refresh = useCallback(async () => {
    if (!supabase || !uidRef.current) return;
    const { data, error: err } = await supabase.rpc('get_social');
    if (err) {
      if (/sign in|jwt/i.test(err.message)) void supabase.auth.signOut();
      return;
    }
    const snap = data as SocialSnapshot;
    skewRef.current = Date.parse(snap.serverNow) - Date.now();
    setSocial(snap);
    setSocialAt(Date.now());
    setConn('authed');
    if (snap.matchId && snap.matchId !== matchIdRef.current) void callMatch('get_match', snap.matchId);
  }, [callMatch]);

  const uploadAvatar = useCallback(async (dataUrl: string) => {
    if (!supabase || !uidRef.current) return;
    const { error: upErr } = await supabase.storage.from('avatars').upload(`${uidRef.current}/avatar.jpg`, dataUrlToBytes(dataUrl), {
      upsert: true, contentType: 'image/jpeg', cacheControl: '31536000'
    });
    if (upErr) { notify(`Picture upload failed: ${upErr.message}`, 'bad'); return; }
    const { error: rpcErr } = await supabase.rpc('set_avatar');
    if (rpcErr) { notify(rpcErr.message, 'bad'); return; }
    notify('Profile picture updated', 'good');
    await refresh();
  }, [notify, refresh]);

  const startSession = useCallback((id: string) => {
    if (uidRef.current === id) return;
    uidRef.current = id;
    setUid(id);
    setConn('authed');
    setError('');
    void refresh().then(() => {
      if (pendingAvatar.current) { const p = pendingAvatar.current; pendingAvatar.current = null; void uploadAvatar(p); }
    });
  }, [refresh, uploadAvatar]);

  const stopSession = useCallback(() => {
    uidRef.current = null; matchIdRef.current = null; snapRef.current = null; lastSeqRef.current = -1;
    setUid(null); setSocial(null); setMatch(null); setDismissed([]);
    setConn(supabase ? 'open' : 'failed');
  }, []);

  /** Nobody signed in yet: check the backend is reachable and set up, so problems show up before the user types a password. */
  const probe = useCallback(async () => {
    if (!supabase) return;
    const { error: err } = await supabase.rpc('leaderboard');
    if (!err) { setConn('open'); setError(''); return; }
    setConn('failed');
    setError(/could not find the function|schema cache|does not exist|PGRST202/i.test(err.message)
      ? 'The database is not set up yet. In Supabase > SQL Editor, run supabase/schema.sql.'
      : friendlyError(err.message));
  }, []);

  /* ----- sign-in state (saved by supabase-js, survives reloads) ----- */
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      if (data.session) startSession(data.session.user.id); else void probe();
    }).catch(() => { if (alive) { setConn('failed'); setError(friendlyError('Failed to fetch')); } });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // never call supabase from inside this callback directly: hand off to the next tick
      window.setTimeout(() => {
        if (!alive) return;
        if (event === 'SIGNED_OUT') stopSession();
        else if (session) startSession(session.user.id);
      }, 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [startSession, stopSession, probe]);

  /* ----- heartbeat + instant nudges ----- */
  useEffect(() => {
    if (!supabase || !uid) return;
    const sb = supabase;
    const beat = window.setInterval(() => { void refresh(); }, 10000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    const nudge = () => {
      window.clearTimeout(nudgeTimer.current);
      nudgeTimer.current = window.setTimeout(() => {
        void refresh();
        if (matchIdRef.current) void callMatch('get_match', matchIdRef.current);
      }, 250);
    };
    const channel = sb.channel(`ludo-${uid}`);
    ['matches', 'challenges', 'friend_requests', 'friends', 'room_players', 'rooms', 'room_invites'].forEach(table => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, nudge);
    });
    channel.subscribe();
    return () => {
      window.clearInterval(beat);
      window.clearTimeout(nudgeTimer.current);
      document.removeEventListener('visibilitychange', onVisible);
      void sb.removeChannel(channel);
    };
  }, [uid, refresh, callMatch]);

  /* ----- while a match is running: poll + enforce the turn timer ----- */
  const matchActive = match?.status === 'active';
  useEffect(() => {
    if (!matchActive) return;
    const id = matchIdRef.current;
    if (!id) return;
    const poll = window.setInterval(() => { void callMatch('game_tick', id); }, 2000);
    const clock = window.setInterval(() => {
      const m = snapRef.current;
      if (!m || m.state.phase === 'OVER') { setTurnSecondsLeft(TURN_SECONDS); return; }
      const elapsed = (Date.now() + skewRef.current - Date.parse(m.turn_started_at)) / 1000;
      setTurnSecondsLeft(Math.max(0, Math.min(TURN_SECONDS, TURN_SECONDS - Math.floor(elapsed))));
    }, 500);
    return () => { window.clearInterval(poll); window.clearInterval(clock); };
  }, [matchActive, match?.id, callMatch]);

  // wallet and friends change when a match ends
  const matchStatus = match?.status;
  useEffect(() => { if (matchStatus && matchStatus !== 'active') void refresh(); }, [matchStatus, refresh]);

  /* ----- actions ----- */
  const run = useCallback(async (fn: string, args: Record<string, unknown> = {}, quiet = false): Promise<unknown> => {
    if (!supabase) return undefined;
    const { data, error: err } = await supabase.rpc(fn, args);
    if (err) { notify(friendlyError(err.message), 'bad'); void refresh(); return undefined; }
    if (typeof data === 'string' && !quiet && /friends|request|invite|declined|coins/i.test(data)) notify(data, 'good');
    void refresh();
    return data;
  }, [notify, refresh]);

  const play = useCallback(async (fn: 'game_roll' | 'game_move' | 'game_forfeit', extra: Record<string, unknown> = {}) => {
    const id = matchIdRef.current;
    if (!supabase || !id || busyRef.current) return;
    busyRef.current = true;
    try {
      const { data, error: err } = await supabase.rpc(fn, { p_match: id, ...extra });
      if (err) { notify(friendlyError(err.message), 'bad'); await callMatch('get_match', id); return; }
      applyMatch(data as ServerMatch);
    } finally {
      busyRef.current = false;
    }
  }, [applyMatch, callMatch, notify]);

  const login = useCallback(async (email: string, password: string) => {
    if (!supabase) return;
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(friendlyError(err.message));
  }, []);

  const register = useCallback(async (email: string, username: string, password: string, avatar?: string): Promise<boolean> => {
    if (!supabase) return false;
    setError('');
    const name = username.trim();
    try {
      const { data: free, error: freeErr } = await supabase.rpc('username_available', { p_username: name });
      if (freeErr) { setError(friendlyError(freeErr.message)); return false; }
      if (!free) { setError('That username is taken or not valid (3-16 letters, numbers or _).'); return false; }
      pendingAvatar.current = avatar ?? null;
      const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { username: name } } });
      if (err) { pendingAvatar.current = null; setError(friendlyError(err.message)); return false; }
      return !data.session;   // no session = the emailed code has to be entered first (the picture is kept until then)
    } catch (e) {
      setError(friendlyError(e instanceof Error ? e.message : 'Failed to fetch'));
      return false;
    }
  }, []);

  const verifyEmail = useCallback(async (email: string, code: string): Promise<string | null> => {
    if (!supabase) return 'Not connected.';
    const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'signup' });
    return err ? friendlyError(err.message) : null;      // on success Supabase signs the player in by itself
  }, []);

  const resendCode = useCallback(async (email: string): Promise<string | null> => {
    if (!supabase) return 'Not connected.';
    const { error: err } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    return err ? friendlyError(err.message) : null;
  }, []);

  const forgotPassword = useCallback(async (email: string): Promise<string | null> => {
    if (!supabase) return 'Not connected.';
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim());
    return err ? friendlyError(err.message) : null;
  }, []);

  const resetPassword = useCallback(async (email: string, code: string, password: string): Promise<string | null> => {
    if (!supabase) return 'Not connected.';
    if (password.length < 6) return 'Password must be at least 6 characters.';
    const { error: vErr } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'recovery' });
    if (vErr) return friendlyError(vErr.message);
    const { error: uErr } = await supabase.auth.updateUser({ password });
    return uErr ? friendlyError(uErr.message) : null;
  }, []);

  const logout = useCallback(async () => {
    if (!supabase) return;
    if (matchIdRef.current && snapRef.current?.status === 'active') await supabase.rpc('game_forfeit', { p_match: matchIdRef.current });
    await supabase.auth.signOut();
  }, []);

  const setAvatar = useCallback(async (dataUrl: string) => {
    if (!supabase || !uidRef.current) return;
    if (dataUrl === '') {
      const { error: err } = await supabase.rpc('clear_avatar');
      if (err) { notify(err.message, 'bad'); return; }
      void supabase.storage.from('avatars').remove([`${uidRef.current}/avatar.jpg`]);
      notify('Profile picture removed', 'info');
      await refresh();
      return;
    }
    await uploadAvatar(dataUrl);
  }, [notify, refresh, uploadAvatar]);

  const connect = useCallback(() => {
    if (!supabase) return;
    setError('');
    setConn('connecting');
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) { startSession(data.session.user.id); void refresh(); } else void probe();
    }).catch(() => { setConn('failed'); setError(friendlyError('Failed to fetch')); });
  }, [startSession, refresh, probe]);

  /* ----- quick match: ask the server every 4 s until an opponent with the same bet is found (gives up after 60 s) ----- */
  const searchBet = searching?.bet ?? 0;
  useEffect(() => {
    if (!searchBet || !supabase) return;
    const sb = supabase;
    const since = Date.now();
    let stopped = false;
    const ask = async () => {
      if (stopped) return;
      if (Date.now() - since > 60000) {
        stopped = true; setSearching(null);
        void sb.rpc('cancel_find_match');
        notify('No opponent found right now. Try again in a minute, or challenge a friend.', 'info');
        return;
      }
      const { data, error: err } = await sb.rpc('find_match', { p_bet: searchBet });
      if (stopped) return;
      if (err) { stopped = true; setSearching(null); notify(friendlyError(err.message), 'bad'); return; }
      if (data === 'matched') { stopped = true; setSearching(null); notify('Opponent found! Good luck.', 'good'); void refresh(); }
    };
    void ask();
    const id = window.setInterval(() => { void ask(); }, 4000);
    return () => { stopped = true; window.clearInterval(id); };
  }, [searchBet, notify, refresh]);
  // leaving or signing out: take yourself out of the queue
  useEffect(() => { if (!uid) setSearching(null); }, [uid]);

  // derived values (countdowns are measured from the moment the snapshot arrived)
  const challengesIn = useMemo<ChallengeIn[]>(() => (social?.challengesIn ?? []).map(c => ({
    id: c.id, from: c.from, bet: c.bet, expiresAt: socialAt + c.secondsLeft * 1000
  })), [social, socialAt]);
  const challengeOut = useMemo<ChallengeOut | null>(() => social?.challengeOut
    ? { id: social.challengeOut.id, to: social.challengeOut.to, bet: social.challengeOut.bet, expiresAt: socialAt + social.challengeOut.secondsLeft * 1000 }
    : null, [social, socialAt]);
  const roomInvites = useMemo<RoomInvite[]>(() => (social?.invites ?? []).filter(i => !dismissed.includes(i.code)), [social, dismissed]);

  return {
    configured: onlineConfigured, conn, error, social, room: social?.room ?? null, challengesIn, challengeOut, searching, roomInvites,
    match, turnSecondsLeft, toasts,
    connect, register, login, logout, setAvatar, verifyEmail, resendCode, forgotPassword, resetPassword,
    refill: () => { void run('claim_refill'); },
    friendRequest: username => { void run('send_friend_request', { p_username: username }); },
    friendRespond: (id, accept) => { void run('respond_friend_request', { p_from: id, p_accept: accept }); },
    friendCancel: id => { void run('cancel_friend_request', { p_to: id }); },
    friendRemove: id => { void run('remove_friend', { p_friend: id }); },
    createRoom: () => { void run('create_room'); },
    joinRoom: code => { void run('join_room', { p_code: code }); },
    leaveRoom: () => { void run('leave_room'); },
    startRoom: () => { void run('start_room'); },
    inviteToRoom: id => { void run('invite_to_room', { p_to: id }); },
    challenge: (id, bet) => { void run('create_challenge', { p_to: id, p_bet: bet }); },
    respondChallenge: (id, accept) => { void run('respond_challenge', { p_id: id, p_accept: accept }); },
    cancelChallenge: id => { void run('cancel_challenge', { p_id: id }); },
    findMatch: bet => { setSearching({ bet, since: Date.now() }); },
    cancelFindMatch: () => { setSearching(null); if (supabase) void supabase.rpc('cancel_find_match'); },
    roll: () => { void play('game_roll'); },
    move: idx => { void play('game_move', { p_idx: idx }); },
    forfeit: () => { void play('game_forfeit'); },
    clearMatch: () => { matchIdRef.current = null; snapRef.current = null; lastSeqRef.current = -1; setMatch(null); void refresh(); },
    dismissInvite: code => setDismissed(d => [...d, code]),
    notify,
    refreshNow: refresh
  };
}

/* ============================================================================
   SMALL UI HELPERS
============================================================================ */
function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

const Coin: React.FC<{ className?: string }> = ({ className = 'w-4 h-4 text-amber-400' }) => (
  <svg className={className} fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 2a8 8 0 100 16 8 8 0 000-16zM8 7a1 1 0 011-1h2a1 1 0 110 2H9v1h2a2 2 0 010 4H9v1a1 1 0 11-2 0v-1H6a1 1 0 110-2h2V9H6a1 1 0 010-2h2V7z" />
  </svg>
);

const STATUS_TEXT: Record<PresenceStatus, string> = { idle: 'Available', in_room: 'In a room', in_match: 'In a match' };
const STATUS_DOT: Record<PresenceStatus, string> = { idle: 'bg-emerald-400', in_room: 'bg-amber-400', in_match: 'bg-rose-400' };

/** Profile picture when the player has one, otherwise a coloured letter badge. */
export const Avatar: React.FC<{ id?: string; name: string; av?: number; size?: number; className?: string }> = ({ id, name, av = 0, size = 40, className = '' }) => {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [name, av]);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (av > 0 && id && SUPABASE_URL && !broken) {
    return (
      <img
        src={avatarUrl(id, av)}
        alt={`${name}'s picture`}
        width={size} height={size} loading="lazy" onError={() => setBroken(true)}
        className={`shrink-0 rounded-xl object-cover border border-white/10 bg-slate-800 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={`shrink-0 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center font-black text-white border border-white/10 ${className}`}
      style={style}
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
};

/* ---- inviting people who are not (yet) your in-app friends: WhatsApp / share sheet with a link that joins the room ---- */
export const roomLink = (code: string) => `${window.location.origin}/?room=${encodeURIComponent(code)}`;
async function shareRoom(code: string, how: 'whatsapp' | 'share', notify: OnlineClient['notify']) {
  const text = `Join my Ludo room! Code: ${code}\nTap to join: ${roomLink(code)}`;
  if (how === 'whatsapp') { window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); return; }
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ title: 'Ludo Master Pro', text }); return; }
    catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); notify('Invite message copied. Paste it to your friend.', 'good'); }
  catch { notify('Could not share. Tell your friend the code instead.', 'bad'); }
}

const btn = 'px-3 py-2 rounded-xl text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed';
/* neon look of the Online screen */
const NEON_CARD = 'rounded-[1.75rem] border border-indigo-400/35 bg-gradient-to-b from-[#16125c]/95 to-[#0a0832]/95 shadow-[0_0_32px_rgba(99,102,241,0.22)]';
const NEON_ROW = 'rounded-2xl border border-indigo-300/20 bg-[#0d0a40]/80';
const NEON_INPUT = 'bg-[#070626] border border-indigo-300/30 rounded-2xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-fuchsia-400 placeholder:text-slate-500';
const NEON_BTN = 'rounded-full border border-cyan-300/50 bg-gradient-to-r from-violet-600 via-indigo-600 to-fuchsia-600 font-black uppercase tracking-wide shadow-[0_0_22px_rgba(124,58,237,0.7)] hover:brightness-110 active:scale-[0.99] transition disabled:opacity-40 disabled:cursor-not-allowed';
const AMBER_BTN = 'rounded-xl bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 font-black text-xs px-3.5 py-2 shadow-[0_0_14px_rgba(251,146,60,0.55)] hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed';

/* ============================================================================
   SIGN-IN CARD
============================================================================ */
const AuthCard: React.FC<{ client: OnlineClient }> = ({ client }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'verify' | 'forgot' | 'reset'>('login');
  const [code, setCode] = useState('');
  const [info, setInfo] = useState('');      // green message
  const [localErr, setLocalErr] = useState(''); // red message for the code / reset steps
  const [cooldown, setCooldown] = useState(0);
  const [email, setEmail] = useState('');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [pic, setPic] = useState<string | null>(null);
  const [picError, setPicError] = useState('');
  const [working, setWorking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ready = client.configured && client.conn === 'open';
  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());
  const canSubmit = ready && !working && !!email.trim() && !!pass && (mode === 'login' || !!user.trim());
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);
  const go = (m: typeof mode) => { setMode(m); setCode(''); setInfo(''); setLocalErr(''); };

  const submit = async () => {
    if (!canSubmit) return;
    setWorking(true);
    try {
      if (mode === 'login') await client.login(email, pass);
      else if (mode === 'register') {
        const needsCode = await client.register(email, user, pass, pic ?? undefined);
        if (needsCode) { go('verify'); setInfo(`We sent a code to ${email.trim()}. Enter it below.`); setCooldown(30); }
      }
    } finally {
      setWorking(false);
    }
  };
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void submit(); };
  const run = async (fn: () => Promise<string | null>, ok?: () => void) => {
    setWorking(true); setLocalErr(''); setInfo('');
    try { const err = await fn(); if (err) setLocalErr(err); else ok?.(); } finally { setWorking(false); }
  };
  const sendVerifyCode = () => run(() => client.resendCode(email), () => { setInfo('A new code is on its way. Check your inbox and spam folder.'); setCooldown(30); });
  const sendResetCode = () => run(() => client.forgotPassword(email), () => { go('reset'); setInfo(`We sent a code to ${email.trim()}. Enter it with your new password.`); setCooldown(30); });
  const field = 'w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm font-bold focus:outline-none focus:border-blue-500';

  return (
    <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20"><Globe size={24} /></div>
        <div>
          <h2 className="text-xl font-black">Play Online</h2>
          <p className="text-xs text-slate-400">Rooms, friends and coin-bet challenges</p>
        </div>
      </div>

      {(mode === 'login' || mode === 'register') && (
      <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1.5 rounded-2xl border border-slate-800">
        {(['login', 'register'] as const).map(m => (
          <button key={m} onClick={() => go(m)} className={`py-2.5 rounded-xl font-bold text-xs uppercase transition ${mode === m ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>
            {m === 'login' ? 'Sign in' : 'Create account'}
          </button>
        ))}
      </div>
      )}

      {(mode === 'verify' || mode === 'forgot' || mode === 'reset') && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-black">{mode === 'verify' ? 'Confirm your email' : mode === 'forgot' ? 'Forgot your password?' : 'Choose a new password'}</h3>
            <p className="text-xs text-slate-400 mt-1">
              {mode === 'verify' && 'Type the code we emailed you to finish creating your account. If your email shows a link instead of a code, tap that link, then come back here and sign in.'}
              {mode === 'forgot' && 'Enter your account email and we will send you a code to set a new password.'}
              {mode === 'reset' && 'Type the code from the email and pick a new password.'}
            </p>
          </div>
          <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="Email" autoCapitalize="off" autoComplete="email" className={field} />
          {(mode === 'verify' || mode === 'reset') && (
            <input value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" placeholder="Code from your email" className={`${field} tracking-[0.3em] text-center text-lg`} />
          )}
          {mode === 'reset' && (
            <input value={pass} onChange={e => setPass(e.target.value)} type="password" placeholder="New password (6+ characters)" autoComplete="new-password" className={field} />
          )}
          {info && <p className="text-xs font-bold text-emerald-400">{info}</p>}
          {localErr && <p className="text-xs font-bold text-rose-400">{localErr}</p>}

          {mode === 'verify' && (
            <button
              onClick={() => void run(() => client.verifyEmail(email, code))}
              disabled={!ready || working || !emailOk || code.length < 6}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >{working ? 'Please wait…' : 'Confirm and play'}</button>
          )}
          {mode === 'forgot' && (
            <button
              onClick={() => void sendResetCode()}
              disabled={!ready || working || !emailOk}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >{working ? 'Sending…' : 'Send me a code'}</button>
          )}
          {mode === 'reset' && (
            <button
              onClick={() => void run(() => client.resetPassword(email, code, pass))}
              disabled={!ready || working || !emailOk || code.length < 6 || pass.length < 6}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >{working ? 'Please wait…' : 'Save new password and sign in'}</button>
          )}

          <div className="flex items-center justify-between gap-3 text-xs font-bold">
            {mode === 'verify' && (
              <button onClick={() => void sendVerifyCode()} disabled={working || cooldown > 0 || !emailOk} className="text-blue-400 disabled:text-slate-600">
                {cooldown > 0 ? `Send a new code (${cooldown}s)` : 'Send a new code'}
              </button>
            )}
            {mode === 'reset' && (
              <button onClick={() => void sendResetCode()} disabled={working || cooldown > 0 || !emailOk} className="text-blue-400 disabled:text-slate-600">
                {cooldown > 0 ? `Send a new code (${cooldown}s)` : 'Send a new code'}
              </button>
            )}
            <button onClick={() => go('login')} className="text-slate-400 hover:text-slate-200 ml-auto">Back to sign in</button>
          </div>
        </div>
      )}

      {mode === 'register' && (
        <div className="flex items-center gap-4">
          <button onClick={() => fileRef.current?.click()} aria-label="Choose profile picture"
            className="relative w-20 h-20 shrink-0 rounded-2xl bg-slate-950 border-2 border-dashed border-slate-700 hover:border-blue-500 overflow-hidden flex items-center justify-center text-slate-500 transition">
            {pic ? <img src={pic} alt="Your picture" className="w-full h-full object-cover" /> : <Camera size={26} />}
          </button>
          <div className="min-w-0">
            <p className="text-sm font-bold">Profile picture</p>
            <p className="text-xs text-slate-500">Optional. Friends and opponents will see it next to your name.</p>
            {pic && <button onClick={() => setPic(null)} className="text-[11px] font-bold text-rose-400 mt-1">Remove</button>}
          </div>
          <input
            ref={fileRef} type="file" accept="image/*" className="hidden"
            onChange={async e => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try { setPic(await fileToAvatar(f)); setPicError(''); } catch (err) { setPicError(err instanceof Error ? err.message : 'Could not use that image.'); }
            }}
          />
        </div>
      )}
      {picError && <p className="text-xs font-bold text-rose-400">{picError}</p>}

      {(mode === 'login' || mode === 'register') && (<>
      <div className="space-y-3">
        <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={onEnter} type="email" placeholder="Email" autoCapitalize="off" autoComplete="email" className={field} />
        {mode === 'register' && (
          <input value={user} onChange={e => setUser(e.target.value)} onKeyDown={onEnter} placeholder="Username (shown to other players)" maxLength={16} autoCapitalize="off" autoComplete="nickname" className={field} />
        )}
        <input value={pass} onChange={e => setPass(e.target.value)} onKeyDown={onEnter} type="password" placeholder="Password (6+ characters)" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={field} />
      </div>

      {client.error && <p className="text-xs font-bold text-rose-400">{client.error}</p>}
      {client.configured && client.conn === 'connecting' && <p className="text-xs font-bold text-slate-400">Connecting…</p>}

      {client.configured && client.conn === 'failed' ? (
        <button onClick={client.connect} className="w-full py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 font-black text-sm uppercase tracking-wider transition">Retry connection</button>
      ) : (
        <button onClick={() => void submit()} disabled={!canSubmit} className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed">
          {working ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account (5,000 coins)'}
        </button>
      )}
      {mode === 'login' && (
        <div className="flex items-center justify-between gap-3 text-xs font-bold">
          <button onClick={() => go('forgot')} className="text-blue-400 hover:text-blue-300">Forgot password?</button>
          <button onClick={() => go('verify')} className="text-slate-400 hover:text-slate-200">I have a confirmation code</button>
        </div>
      )}
      </>)}
    </motion.div>
  );
};

/* ============================================================================
   BET PICKER (500, 1000, 1500 ...)
============================================================================ */
const BetPicker: React.FC<{ bet: number; setBet: (b: number) => void; coins: number }> = ({ bet, setBet, coins }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-base font-black">Bet per player</h3>
      <span className="text-xs text-slate-300 flex items-center gap-1.5">Winner takes <Coin className="w-4 h-4 text-amber-400" /><b className="text-amber-300 text-sm">{(bet * 2).toLocaleString()}</b></span>
    </div>
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
      {BET_OPTIONS.map((b, i) => (
        <button
          key={b} onClick={() => setBet(b)} disabled={b > coins} aria-pressed={bet === b}
          className={`py-3 rounded-2xl text-sm font-black border transition disabled:opacity-30 disabled:cursor-not-allowed ${i === BET_OPTIONS.length - 1 ? 'col-span-3 sm:col-span-1' : ''} ${
            bet === b
              ? 'bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 border-amber-100/80 shadow-[0_0_16px_rgba(251,146,60,0.8)]'
              : 'bg-[#0d0a40]/80 border-indigo-300/25 text-slate-100 hover:bg-indigo-900/60'
          }`}
        >
          {b.toLocaleString()}
        </button>
      ))}
    </div>
  </div>
);

const TrophyArt: React.FC = () => (
  <svg viewBox="0 0 64 64" width="62" height="62" aria-hidden="true">
    <defs><linearGradient id="hub-trophy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#d97706" /></linearGradient></defs>
    <path d="M18 12H8c0 10 4 16 12 17M46 12h10c0 10-4 16-12 17" fill="none" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
    <path d="M18 8h28v14c0 10-6 17-14 17S18 32 18 22z" fill="url(#hub-trophy)" />
    <rect x="28" y="38" width="8" height="10" fill="#f59e0b" />
    <rect x="20" y="48" width="24" height="8" rx="2" fill="url(#hub-trophy)" />
    <path d="M25 14c0 6 2 10 6 13" stroke="#fff7c2" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.85" />
  </svg>
);

const HubTitle: React.FC<{ art: React.ReactNode; title: string; sub: string }> = ({ art, title, sub }) => (
  <div className="flex items-center gap-3">
    <div className="shrink-0 w-16 h-16 flex items-center justify-center">{art}</div>
    <div className="min-w-0">
      <h2 className="text-2xl font-black leading-tight">{title}</h2>
      <p className="text-sm text-slate-300">{sub}</p>
    </div>
  </div>
);

/* ============================================================================
   ONLINE HUB
============================================================================ */
type Tab = 'challenge' | 'friends' | 'rooms';

export const OnlineHub: React.FC<{ client: OnlineClient; onOpenMatch: () => void; roomChat?: React.ReactNode }> = ({ client, onOpenMatch, roomChat }) => {
  const [tab, setTab] = useState<Tab>('challenge');
  const [bet, setBet] = useState<number>(BET_OPTIONS[0]);
  const [friendName, setFriendName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const now = useNow();

  // whenever you end up in a room (you joined, or created one), show the room itself, not another tab
  const roomCodeNow = client.room?.code ?? null;
  useEffect(() => { if (roomCodeNow) setTab('rooms'); }, [roomCodeNow]);

  const { social, room, match, challengeOut } = client;
  if (client.conn !== 'authed' || !social) {
    return <AuthCard client={client} />;
  }

  const me = social.me;
  const iAmBusy = !!room || (!!match && !match.result);
  const friendNames = new Set(social.friends.map(f => f.username.toLowerCase()));
  const outgoing = new Set(social.outgoing.map(n => n.username.toLowerCase()));
  const canChallenge = (status: PresenceStatus) => status === 'idle' && !challengeOut && !iAmBusy && me.coins >= bet;
  const whyNot = (status: PresenceStatus) =>
    iAmBusy ? 'Leave your room or match first' : challengeOut ? 'You already have a challenge pending'
      : me.coins < bet ? 'Not enough coins for this bet' : status !== 'idle' ? 'This player is busy' : 'Challenge';

  const tabBtn = (id: Tab, label: string, badge = 0, icon?: React.ReactNode) => (
    <button
      onClick={() => setTab(id)} aria-pressed={tab === id}
      className={`relative py-2.5 rounded-full font-black text-xs uppercase tracking-wide flex items-center justify-center gap-1.5 border transition ${
        tab === id ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 border-violet-200/60 text-white shadow-[0_0_16px_rgba(168,85,247,0.8)]' : 'border-transparent text-slate-300 hover:text-white'
      }`}
    >
      {tab === id && icon}{label}
      {badge > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">{badge}</span>}
    </button>
  );

  const sortedFriends = [...social.friends].sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));

  return (
    <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-3xl space-y-4">
      {/* wallet */}
      <div className={`${NEON_CARD} p-4 flex items-center gap-3 sm:gap-4`}>
        <div className="shrink-0 rounded-2xl p-[2px] bg-gradient-to-br from-violet-400 to-fuchsia-500">
          <Avatar id={me.id} name={me.username} av={me.av} size={52} className="!rounded-[0.85rem]" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-black text-xl leading-tight truncate">{me.username}</h2>
          <p className="text-xs text-slate-300">{me.wins} wins · {me.losses} losses</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[10px] uppercase font-bold text-slate-300 tracking-wide">Online wallet</p>
          <p className="flex items-center gap-1.5 justify-end font-black text-xl text-amber-300"><Coin className="w-5 h-5 text-amber-400" />{me.coins.toLocaleString()}</p>
        </div>
        <button onClick={client.logout} aria-label="Sign out" title="Sign out" className="shrink-0 w-11 h-11 rounded-2xl border border-indigo-300/40 bg-indigo-950/70 text-slate-100 flex items-center justify-center hover:bg-indigo-800/70 transition"><LogOut size={18} /></button>
      </div>

      {me.refillReady && (
        <button onClick={client.refill} className="w-full py-3 rounded-2xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 font-bold text-xs hover:bg-emerald-600/30 transition">
          Low on coins: claim 1,000 free coins (once a day)
        </button>
      )}

      {match && !match.result && (
        <button onClick={onOpenMatch} className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 font-black text-xs uppercase tracking-wider hover:brightness-110 transition">
          Match in progress: return to the board
        </button>
      )}

      <div className="grid grid-cols-3 gap-2 p-1.5 rounded-full border border-indigo-300/30 bg-[#0a0832]/90 shadow-[inset_0_0_20px_rgba(79,70,229,0.2)]">
        {tabBtn('challenge', 'Challenge', 0, <Flag size={14} />)}
        {tabBtn('friends', 'Friends', social.incoming.length, <Users size={14} />)}
        {tabBtn('rooms', 'Rooms', 0, <Globe size={14} />)}
      </div>

      {/* ---------- CHALLENGE ---------- */}
      {tab === 'challenge' && (
        <div className={`${NEON_CARD} p-4 sm:p-6 space-y-5`}>
          <HubTitle art={<TrophyArt />} title="Challenge" sub="Play against other players" />
          <BetPicker bet={bet} setBet={setBet} coins={me.coins} />

          {/* random opponent */}
          <div className="p-4 rounded-[1.4rem] border border-fuchsia-300/40 bg-gradient-to-br from-[#5b21b6] via-[#3b1190] to-[#1e0b63] space-y-3 shadow-[0_0_26px_rgba(168,85,247,0.35)]">
            <div className="flex items-start gap-3">
              <svg viewBox="0 0 40 56" width="34" height="48" aria-hidden="true" className="shrink-0 drop-shadow-[0_0_10px_rgba(250,204,21,0.8)]">
                <path d="M24 2 4 32h14l-4 22L36 22H22z" fill="#facc15" stroke="#fde68a" strokeWidth="2" strokeLinejoin="round" />
              </svg>
              <div className="min-w-0">
                <h3 className="text-lg font-black">Quick match</h3>
                <p className="text-xs text-slate-200 leading-snug">Play against a random player who picked the same bet. No friend needed.</p>
              </div>
            </div>
            {client.searching ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold text-purple-100 flex items-center gap-2 min-w-0">
                  <span className="w-3 h-3 rounded-full border-2 border-purple-200 border-t-transparent animate-spin shrink-0" />
                  Looking for an opponent with {client.searching.bet.toLocaleString()} bet… {Math.min(60, Math.floor((now - client.searching.since) / 1000))}s
                </p>
                <button onClick={client.cancelFindMatch} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900 shrink-0`}>Cancel</button>
              </div>
            ) : (
              <button
                onClick={() => client.findMatch(bet)}
                disabled={iAmBusy || !!challengeOut || me.coins < bet}
                title={iAmBusy ? 'Leave your room or match first' : me.coins < bet ? 'Not enough coins for this bet' : 'Find a random opponent'}
                className={`w-full py-3.5 text-sm ${NEON_BTN}`}
              >
                Find opponent - {bet.toLocaleString()} each
              </button>
            )}
          </div>

          {challengeOut && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/40 flex items-center justify-between gap-3">
              <p className="text-xs font-bold text-amber-300 min-w-0">
                Waiting for {challengeOut.to} to accept {challengeOut.bet.toLocaleString()} each… {Math.max(0, Math.ceil((challengeOut.expiresAt - now) / 1000))}s
              </p>
              <button onClick={() => client.cancelChallenge(challengeOut.id)} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900 shrink-0`}>Cancel</button>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-base font-black">Players online ({social.players.length})</h3>
            {social.players.length === 0 && (
              <p className={`text-xs text-slate-300 p-4 ${NEON_ROW}`}>
                Nobody else is online right now. Open the game on another device or browser and create a second account to try it.
              </p>
            )}
            {social.players.map(p => {
              const isFriend = friendNames.has(p.username.toLowerCase());
              const pending = outgoing.has(p.username.toLowerCase());
              return (
                <div key={p.username} className={`p-3 ${NEON_ROW} flex items-center gap-3`}>
                  <Avatar id={p.id} name={p.username} av={p.av} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate">{p.username}</p>
                    <p className="text-[11px] text-slate-300 flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${STATUS_DOT[p.status]}`} />{STATUS_TEXT[p.status]} · {p.wins}W {p.losses}L</p>
                  </div>
                  {!isFriend && (
                    <button onClick={() => client.friendRequest(p.username)} disabled={pending} aria-label={`Add ${p.username} as friend`} title={pending ? 'Request sent' : 'Add friend'} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900 px-2.5`}>
                      {pending ? <Check size={14} /> : <UserPlus size={14} />}
                    </button>
                  )}
                  <button onClick={() => client.challenge(p.id, bet)} disabled={!canChallenge(p.status)} title={whyNot(p.status)} className={AMBER_BTN}>
                    Challenge
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ---------- FRIENDS ---------- */}
      {tab === 'friends' && (
        <div className={`${NEON_CARD} p-4 sm:p-6 space-y-5`}>
          <HubTitle
            art={<span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 border border-white/25 flex items-center justify-center shadow-[0_0_18px_rgba(168,85,247,0.6)]"><Users size={28} /></span>}
            title="Friends" sub="Add friends and challenge them"
          />
          <div className="space-y-2">
            <h3 className="text-base font-black">Add a friend</h3>
            <div className="flex gap-2">
              <input
                value={friendName} onChange={e => setFriendName(e.target.value)} maxLength={16} autoCapitalize="off" placeholder="Their username"
                onKeyDown={e => { if (e.key === 'Enter' && friendName.trim()) { client.friendRequest(friendName.trim()); setFriendName(''); } }}
                className={`flex-1 min-w-0 ${NEON_INPUT}`}
              />
              <button onClick={() => { client.friendRequest(friendName.trim()); setFriendName(''); }} disabled={!friendName.trim()} className={`px-5 text-xs ${NEON_BTN}`}>Send</button>
            </div>
          </div>

          {social.incoming.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-base font-black">Friend requests ({social.incoming.length})</h3>
              {social.incoming.map(r => (
                <div key={r.username} className="p-3 rounded-2xl bg-fuchsia-500/10 border border-fuchsia-400/40 flex items-center gap-3">
                  <Avatar id={r.id} name={r.username} av={r.av} />
                  <p className="flex-1 min-w-0 font-bold text-sm truncate">{r.username}</p>
                  <button onClick={() => client.friendRespond(r.id, true)} className={`${btn} bg-emerald-600 hover:bg-emerald-500`}>Accept</button>
                  <button onClick={() => client.friendRespond(r.id, false)} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900`}>Decline</button>
                </div>
              ))}
            </div>
          )}

          {social.outgoing.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-base font-black">Sent requests</h3>
              {social.outgoing.map(r => (
                <div key={r.username} className={`p-3 ${NEON_ROW} flex items-center gap-3`}>
                  <Avatar id={r.id} name={r.username} av={r.av} />
                  <p className="flex-1 min-w-0 text-sm truncate"><b>{r.username}</b> <span className="text-slate-300 text-xs">· pending</span></p>
                  <button onClick={() => client.friendCancel(r.id)} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900`}>Cancel</button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            <h3 className="text-base font-black">Your friends ({social.friends.length})</h3>
            {social.friends.length > 0 && <BetPicker bet={bet} setBet={setBet} coins={me.coins} />}
            {social.friends.length === 0 && <p className={`text-xs text-slate-300 p-4 ${NEON_ROW}`}>No friends yet. Send a request by username, or tap the + next to someone in the Challenge tab.</p>}
            {sortedFriends.map(f => (
              <div key={f.username} className={`p-3 ${NEON_ROW} flex items-center gap-2 sm:gap-3`}>
                <Avatar id={f.id} name={f.username} av={f.av} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm truncate">{f.username}</p>
                  <p className="text-[11px] flex items-center gap-1.5 text-slate-300">
                    <span className={`w-2 h-2 rounded-full ${f.online ? STATUS_DOT[f.status] : 'bg-slate-600'}`} />
                    {f.online ? (f.status === 'idle' ? 'Online' : STATUS_TEXT[f.status]) : 'Offline'}
                  </p>
                </div>
                {f.online && room && !room.inMatch && f.status === 'idle' && (
                  <button onClick={() => client.inviteToRoom(f.id)} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900`}>Invite</button>
                )}
                <button onClick={() => client.challenge(f.id, bet)} disabled={!f.online || !canChallenge(f.status)} title={f.online ? whyNot(f.status) : 'Offline'} className={AMBER_BTN}>
                  Challenge
                </button>
                <button onClick={() => client.friendRemove(f.id)} aria-label={`Remove ${f.username}`} title="Remove friend" className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-rose-600/60 px-2.5`}><X size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- ROOMS ---------- */}
      {tab === 'rooms' && (
        <div className={`${NEON_CARD} p-4 sm:p-6 space-y-5`}>
          {!room ? (
            <>
              <div className="relative rounded-[1.4rem] border border-violet-300/40 bg-gradient-to-br from-[#3b1a9c] via-[#24107a] to-[#150a52] p-4 overflow-hidden shadow-[0_0_24px_rgba(124,58,237,0.35)]">
                <div className="flex items-center gap-3">
                  <img src="/ui/board-crown.webp" alt="" draggable={false} className="w-[38%] max-w-[170px] shrink-0 select-none pointer-events-none drop-shadow-[0_8px_12px_rgba(0,0,0,0.5)]" />
                  <div className="min-w-0">
                    <h3 className="text-xl font-black leading-tight">Create a private room</h3>
                    <p className="text-xs text-slate-200 mt-1 leading-snug">Up to 4 players. Share the code or invite friends. No bet.</p>
                  </div>
                </div>
                <button onClick={client.createRoom} disabled={iAmBusy} className={`mt-4 w-full py-3.5 text-sm flex items-center justify-center gap-2 ${NEON_BTN}`}>
                  <span className="text-xl leading-none">+</span> Create room
                </button>
              </div>

              <div className={`p-4 ${NEON_ROW} space-y-3`}>
                <h3 className="text-base font-black flex items-center gap-2"><Share2 size={16} className="text-indigo-300" /> Join with a code</h3>
                <div className="flex gap-2">
                  <input
                    value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} maxLength={6} autoCapitalize="characters" placeholder="Enter room code..."
                    onKeyDown={e => { if (e.key === 'Enter' && joinCode.length === 6) client.joinRoom(joinCode); }}
                    className={`flex-1 min-w-0 tracking-widest uppercase ${NEON_INPUT}`}
                  />
                  <button onClick={() => client.joinRoom(joinCode)} disabled={joinCode.length !== 6 || iAmBusy} className={`px-5 text-sm flex items-center gap-2 ${NEON_BTN}`}><Send size={15} /> Join</button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="text-center space-y-2">
                <p className="text-[11px] uppercase font-bold text-slate-300">Room code</p>
                <div className="flex items-center justify-center gap-3">
                  <span className="text-3xl sm:text-4xl font-black tracking-[0.25em] text-white">{room.code}</span>
                  <button
                    onClick={() => { void navigator.clipboard?.writeText(room.code).then(() => client.notify('Code copied', 'good')).catch(() => client.notify('Copy failed', 'bad')); }}
                    aria-label="Copy room code" className="p-2.5 rounded-xl bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900"
                  ><Copy size={16} /></button>
                </div>
                {!room.inMatch && (
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button onClick={() => void shareRoom(room.code, 'whatsapp', client.notify)} className={`${btn} bg-emerald-600 hover:bg-emerald-500 flex items-center gap-1.5`}><Send size={14} /> WhatsApp</button>
                    <button onClick={() => void shareRoom(room.code, 'share', client.notify)} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900 flex items-center gap-1.5`}><Share2 size={14} /> Share link</button>
                  </div>
                )}
                {!room.inMatch && <p className="text-[11px] text-slate-300">Send the code or link to your friends. They join with one tap.</p>}
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-300 flex items-center gap-2"><Users size={14} /> Players ({room.players.length}/{room.max})</h3>
                {room.players.map(p => (
                  <div key={p.username} className="p-3 rounded-2xl bg-[#0d0a40]/80 border border-indigo-300/20 flex items-center gap-3">
                    <Avatar id={p.id} name={p.username} av={p.av} size={36} />
                    <p className="flex-1 min-w-0 font-bold text-sm truncate">{p.username}{p.username === me.username && <span className="text-slate-300 font-medium"> (you)</span>}</p>
                    {p.color && <span className="w-3 h-3 rounded-full" style={{ backgroundColor: COLOR_THEMES[p.color].primary }} />}
                    {p.username === room.host && <Crown size={16} className="text-amber-400" />}
                  </div>
                ))}
              </div>

              {!room.inMatch && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-slate-300">Invite friends</h3>
                  {social.friends.length === 0 ? (
                    <p className="p-3 rounded-2xl bg-[#0d0a40]/80 border border-indigo-300/20 text-xs text-slate-400">
                      Tap <b className="text-emerald-400">WhatsApp</b> or <b className="text-slate-200">Share link</b> above and send it to your friend. They tap the link and join this room by themselves.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {[...social.friends].sort((x, y) => Number(y.online && y.status === 'idle') - Number(x.online && x.status === 'idle')).map(f => {
                        const free = f.online && f.status === 'idle';
                        return (
                          <div key={f.username} className="p-2.5 rounded-2xl bg-[#0d0a40]/80 border border-indigo-300/20 flex items-center gap-3">
                            <Avatar id={f.id} name={f.username} av={f.av} size={32} />
                            <div className="flex-1 min-w-0">
                              <p className="font-bold text-sm truncate">{f.username}</p>
                              <p className="text-[11px] text-slate-300">{!f.online ? 'Offline: send the WhatsApp link above' : free ? 'Online' : 'Busy right now'}</p>
                            </div>
                            <button onClick={() => client.inviteToRoom(f.id)} disabled={!free || room.players.length >= room.max} className={`${btn} bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900`}>Invite</button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {!room.inMatch && roomChat && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-slate-300">Room chat</h3>
                  {roomChat}
                </div>
              )}

              <div className="flex gap-2 sticky bottom-[76px] z-10 bg-slate-900/95 backdrop-blur pt-2 pb-1 -mx-1 px-1 rounded-2xl">
                {room.inMatch ? (
                  <button onClick={onOpenMatch} className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 font-black text-xs uppercase tracking-wider">Return to match</button>
                ) : (
                  <>
                    {room.host === me.username ? (
                      <button onClick={client.startRoom} disabled={room.players.length < 2} className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-xs uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed">
                        {room.players.length < 2 ? 'Waiting for players…' : `Start match (${room.players.length} players)`}
                      </button>
                    ) : (
                      <p className="flex-1 py-3.5 text-center text-xs font-bold text-slate-400">Waiting for {room.host} to start…</p>
                    )}
                    <button onClick={client.leaveRoom} className="px-5 py-3.5 rounded-2xl bg-indigo-950/80 border border-indigo-300/30 hover:bg-indigo-900 font-bold text-xs">Leave</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </motion.div>
  );
};

/* ============================================================================
   GLOBAL OVERLAYS: toasts, room invites, incoming bet challenges (shown on every screen)
============================================================================ */
export const OnlineOverlays: React.FC<{ client: OnlineClient; onOpenHub: () => void }> = ({ client, onOpenHub }) => {
  const now = useNow(500);
  const challenge = client.challengesIn.find(c => c.expiresAt > now);
  const coins = client.social?.me.coins ?? 0;
  const tone = { info: 'border-slate-700 bg-slate-900', good: 'border-emerald-500/40 bg-emerald-950', bad: 'border-rose-500/40 bg-rose-950' };

  return (
    <>
      <div className="fixed top-3 inset-x-0 z-[70] flex flex-col items-center gap-2 px-3 pointer-events-none">
        <AnimatePresence>
          {client.toasts.map(t => (
            <motion.div key={t.id} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className={`max-w-sm w-full px-4 py-2.5 rounded-2xl border text-xs font-bold shadow-xl ${tone[t.tone]}`}>
              {t.text}
            </motion.div>
          ))}
          {client.roomInvites.map(inv => (
            <motion.div key={inv.code} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="pointer-events-auto max-w-sm w-full px-4 py-3 rounded-2xl border border-blue-500/40 bg-slate-900 shadow-xl flex items-center gap-3">
              <p className="flex-1 min-w-0 text-xs font-bold"><b className="text-blue-300">{inv.from}</b> invited you to a room</p>
              <button onClick={() => { client.joinRoom(inv.code); client.dismissInvite(inv.code); onOpenHub(); }} className={`${btn} bg-blue-600 hover:bg-blue-500`}>Join</button>
              <button onClick={() => client.dismissInvite(inv.code)} aria-label="Dismiss" className={`${btn} bg-slate-800 px-2.5`}><X size={14} /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {challenge && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="dialog" aria-label="Challenge received"
            className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
            <motion.div initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm bg-slate-900 border border-amber-500/30 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20"><Flag size={26} /></div>
              <div>
                <h2 className="text-xl font-black">{challenge.from} challenges you!</h2>
                <p className="text-xs text-slate-400 mt-1">1v1 Ludo. Each player bets, the winner takes the pot.</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex justify-around">
                <div><p className="text-[10px] uppercase font-bold text-slate-500">Your bet</p><p className="text-lg font-black text-amber-400">{challenge.bet.toLocaleString()}</p></div>
                <div><p className="text-[10px] uppercase font-bold text-slate-500">Winner gets</p><p className="text-lg font-black text-emerald-400">{(challenge.bet * 2).toLocaleString()}</p></div>
              </div>
              {coins < challenge.bet && <p className="text-xs font-bold text-rose-400">You only have {coins.toLocaleString()} coins.</p>}
              <div className="flex gap-3">
                <button onClick={() => client.respondChallenge(challenge.id, true)} disabled={coins < challenge.bet} className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed">
                  Accept · {Math.max(0, Math.ceil((challenge.expiresAt - now) / 1000))}s
                </button>
                <button onClick={() => client.respondChallenge(challenge.id, false)} className="flex-1 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 font-black text-sm uppercase tracking-wider transition">Decline</button>
              </div>
              {client.challengesIn.length > 1 && <p className="text-[11px] text-slate-500">+{client.challengesIn.length - 1} more waiting</p>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

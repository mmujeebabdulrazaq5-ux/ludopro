import React, { useState, useEffect, useRef, useReducer } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trophy, ShoppingBag, Play, Users, Bot, Volume2, VolumeX, Gift,
  MessageSquare, FileText, LayoutGrid, Crown, SwatchBook, ArrowLeft,
  Send, RotateCw, Pause, Globe, Flag, Camera, Trash2, Mic, MicOff, Plus, Lock, Check
} from 'lucide-react';
import {
  BOARD_SIZE, FINISH, COLOR_THEMES, ALL_COLORS, DEFAULT_RULES, initialGame,
  cap, seatsFor, tokenCenter, autoPick, gameReducer, LudoAIEngine
} from './shared/ludo_engine';
import type {
  Color, PlayerKind, Difficulty, Screen, Pieces, Point, HouseRules
} from './shared/ludo_engine';
import { Avatar, OnlineHub, OnlineOverlays, fetchLeaderboard, fileToAvatar, useOnlineClient, supabase } from './ludo_online';
import { Dice3D } from './dice3d';
import { LOGICAL, getStaticBoard, drawToken, paletteOf } from './board_art';
import { CoinStore } from './store';
import { Playback } from './online_playback';
import { ChatBody, ChatSheet, useChat } from './online_chat';
import { useVoice } from './online_voice';

/* ============================================================================
   SOUND ENGINE (Web Audio synth, no assets)
============================================================================ */
class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;

  private init(): AudioContext | null {
    if (!this.ctx) {
      const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctor = w.AudioContext || w.webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  playTone(freq: number, type: OscillatorType, duration: number, gainVal = 0.1) {
    if (this.muted) return;
    try {
      const ctx = this.init();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch (e) {
      console.warn('Audio play error:', e);
    }
  }

  playDiceRoll() {
    if (this.muted) return;
    let count = 0;
    const interval = setInterval(() => {
      this.playTone(200 + Math.random() * 400, 'square', 0.05, 0.05);
      count++;
      if (count > 8) clearInterval(interval);
    }, 40);
  }

  playStep() { this.playTone(520, 'sine', 0.08, 0.12); }

  playCapture() {
    [800, 600, 400, 200].forEach((freq, idx) => {
      setTimeout(() => this.playTone(freq, 'sawtooth', 0.1, 0.15), idx * 60);
    });
  }

  playHome() {
    [660, 880].forEach((freq, idx) => {
      setTimeout(() => this.playTone(freq, 'triangle', 0.18, 0.18), idx * 110);
    });
  }

  playWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      setTimeout(() => this.playTone(freq, 'triangle', 0.3, 0.2), idx * 150);
    });
  }

  playClick() { this.playTone(400, 'sine', 0.04, 0.08); }
}

const soundFX = new SoundEngine();

/* ============================================================================
   CANVAS BOARD
   Logical drawing space is 600x600; the canvas backing store is scaled by
   devicePixelRatio so it stays sharp on phones/retina screens.
============================================================================ */
interface BoardProps {
  pieces: Pieces;
  players: Color[];
  currentTurn: Color;
  movable: number[];
  onSelectPiece: (idx: number) => void;
  boardSkin: string;
  tokenSkin: string;
}

interface TokenItem {
  key: string;
  color: Color;
  idx: number;
  step: number;
  target: Point;
  r: number;
  movable: boolean;
  groupKey: string | null;
}

function drawTokens(ctx: CanvasRenderingContext2D, p: BoardProps, display: Map<string, Point>, dt: number, now: number) {
  const C = LOGICAL / BOARD_SIZE;
  const items: TokenItem[] = [];
  const groups: Record<string, TokenItem[]> = {};

  p.players.forEach(color => {
    let finished = 0;
    p.pieces[color].forEach((step, idx) => {
      const rank = step >= FINISH ? finished++ : 0;
      const target = tokenCenter(color, step, idx, rank);
      const inPlay = step >= 0 && step < FINISH;
      const groupKey = inPlay ? `${target.x.toFixed(2)}_${target.y.toFixed(2)}` : null;
      const item: TokenItem = {
        key: `${color}${idx}`, color, idx, step, target,
        r: step >= FINISH ? C * 0.17 : C * 0.36,
        movable: color === p.currentTurn && p.movable.includes(idx),
        groupKey
      };
      items.push(item);
      if (groupKey) (groups[groupKey] = groups[groupKey] || []).push(item);
    });
  });

  // Fan out tokens that share a cell
  Object.values(groups).forEach(group => {
    if (group.length < 2) return;
    group.forEach((it, j) => {
      const angle = (j / group.length) * Math.PI * 2 - Math.PI / 2;
      it.target = { x: it.target.x + Math.cos(angle) * 0.2, y: it.target.y + Math.sin(angle) * 0.2 };
      it.r = C * 0.27;
    });
  });

  // Movable tokens on top
  const ordered = [...items].sort((a, b) => Number(a.movable) - Number(b.movable));
  const ease = 1 - Math.exp(-dt * 22);
  const placed: Record<string, Point> = {};

  ordered.forEach(it => {
    let d = display.get(it.key);
    if (!d) { d = { x: it.target.x, y: it.target.y }; display.set(it.key, d); }
    d.x += (it.target.x - d.x) * ease;
    d.y += (it.target.y - d.y) * ease;
    drawToken(ctx, d.x * C, d.y * C, it.r, it.color, p.tokenSkin, it.movable, now);
    placed[it.key] = d;
  });

  // Stack count badges
  Object.values(groups).forEach(group => {
    if (group.length < 2) return;
    const last = group[group.length - 1];
    const d = placed[last.key];
    const bx = d.x * C + last.r * 0.9;
    const by = d.y * C - last.r * 0.9;
    ctx.beginPath();
    ctx.arc(bx, by, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(group.length), bx, by + 0.5);
  });
}

const LudoCanvasBoard: React.FC<BoardProps> = props => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props; // always-fresh props for the animation loop and click handler
  const displayRef = useRef<Map<string, Point>>(new Map());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL * dpr;
    canvas.height = LOGICAL * dpr;

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(getStaticBoard(propsRef.current.boardSkin, dpr), 0, 0, LOGICAL, LOGICAL);
      drawTokens(ctx, propsRef.current, displayRef.current, dt, now);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Select exactly ONE token: the movable one nearest to the click.
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { pieces, currentTurn, movable, onSelectPiece } = propsRef.current;
    const canvas = canvasRef.current;
    if (!canvas || movable.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const gx = ((e.clientX - rect.left) / rect.width) * BOARD_SIZE;
    const gy = ((e.clientY - rect.top) / rect.height) * BOARD_SIZE;

    let best = -1;
    let bestDist = Infinity;
    let finished = 0;
    pieces[currentTurn].forEach((step, idx) => {
      const rank = step >= FINISH ? finished++ : 0;
      if (!movable.includes(idx)) return;
      const c = tokenCenter(currentTurn, step, idx, rank);
      const dist = Math.hypot(c.x - gx, c.y - gy);
      if (dist < bestDist) { bestDist = dist; best = idx; }
    });
    if (best >= 0 && bestDist <= 0.9) {
      soundFX.playClick();
      onSelectPiece(best);
    }
  };

  return (
    <div
      className="relative w-full aspect-square mx-auto rounded-[1.75rem] p-1.5 sm:p-2.5 shadow-2xl shadow-black/60"
      style={{ background: paletteOf(props.boardSkin).frame }}
    >
      <div className="w-full h-full rounded-2xl overflow-hidden ring-1 ring-black/40">
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          role="img"
          aria-label="Ludo board"
          className={`w-full h-full touch-manipulation ${props.movable.length ? 'cursor-pointer' : 'cursor-default'}`}
        />
      </div>
    </div>
  );
};

/* ============================================================================
   PLAYER CORNER PANEL: sits at the same corner of the screen as that colour's base
============================================================================ */
interface CornerProps {
  avatar?: React.ReactNode;
  color: Color;
  side: 'left' | 'right';
  variant: 'row' | 'card';
  present: boolean;
  active: boolean;
  name: string;
  home: number;
  dice: React.ReactNode;
}

const PlayerCorner: React.FC<CornerProps> = ({ color, side, variant, present, active, name, home, dice, avatar }) => {
  const theme = COLOR_THEMES[color];
  const card = variant === 'card';
  if (!present) {
    return (
      <div className={`rounded-2xl border border-dashed border-slate-800 flex items-center justify-center text-[11px] font-bold text-slate-600 ${card ? 'min-h-[200px]' : 'min-h-[84px]'}`}>
        Empty seat
      </div>
    );
  }
  const frame = {
    borderColor: active ? theme.primary : '#1E293B',
    background: active ? `linear-gradient(160deg, ${theme.primary}33, #0F172A 70%)` : '#0F172A',
    boxShadow: active ? `0 0 0 1px ${theme.primary}66, 0 10px 30px ${theme.primary}40` : 'none'
  };
  const homePips = (
    <div className={`flex gap-1 ${card ? 'justify-center' : side === 'right' ? 'justify-end' : ''}`} aria-label={`${home} of 4 home`}>
      {[0, 1, 2, 3].map(i => (
        <span key={i} className="w-2.5 h-2.5 rounded-full border" style={{ borderColor: theme.primary, background: i < home ? theme.primary : 'transparent' }} />
      ))}
    </div>
  );

  if (card) {
    return (
      <div className="rounded-3xl border p-4 flex flex-col items-center gap-3 transition-colors" style={frame}>
        <div className="w-full flex items-center gap-2 min-w-0">
          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: theme.primary, boxShadow: `0 0 10px ${theme.primary}` }} />
          <span className="text-sm font-black capitalize" style={{ color: theme.light }}>{color}</span>
          <span className="ml-auto">{avatar}</span>
        </div>
        <p className="w-full text-xs text-slate-300 font-semibold truncate -mt-1">{name}</p>
        <div className="h-[104px] w-full flex items-center justify-center">
          {dice ?? <div className="w-20 h-20 rounded-2xl border border-dashed border-slate-700/80 flex items-center justify-center text-[10px] font-bold text-slate-600">WAITING</div>}
        </div>
        <div className="w-full flex items-center justify-between">
          {homePips}
          <span className={`text-[10px] font-black uppercase tracking-wider ${active ? '' : 'text-slate-600'}`} style={active ? { color: theme.light } : undefined}>
            {active ? 'Your turn' : `${home}/4 home`}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border p-2.5 flex items-center gap-3 min-h-[88px] transition-colors ${side === 'right' ? 'flex-row-reverse text-right' : ''}`}
      style={frame}
    >
      <div className="shrink-0 w-[68px] h-[68px] flex items-center justify-center">
        {dice ?? <div className="w-12 h-12 rounded-xl border border-dashed border-slate-700" />}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className={`flex items-center gap-1.5 ${side === 'right' ? 'justify-end' : ''}`}>
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: theme.primary }} />
          <span className="text-xs font-black capitalize truncate">{color}</span>
        </div>
        <div className={`flex items-center gap-1.5 ${side === 'right' ? 'justify-end' : ''}`}>
          {avatar}
          <p className="text-[11px] text-slate-400 truncate">{name}</p>
        </div>
        {homePips}
      </div>
    </div>
  );
};

/* ============================================================================
   PROFILE, SHOP, WHEEL DATA
============================================================================ */
interface UserProfile {
  username: string;
  coins: number;
  gems: number;
  xp: number;
  wins: number;
  losses: number;
  owned: string[];
  equippedDice: string;
  equippedTokens: string;
  equippedBoard: string;
  lastSpinAt: number;
}

const PROFILE_KEY = 'ludo-master-pro:profile:v1';
const XP_PER_LEVEL = 200;

const DEFAULT_PROFILE: UserProfile = {
  username: 'Guest',
  coins: 5000,
  gems: 100,
  xp: 0,
  wins: 0,
  losses: 0,
  owned: ['dice-classic', 'tokens-classic', 'board-classic'],
  equippedDice: 'classic',
  equippedTokens: 'classic',
  equippedBoard: 'classic',
  lastSpinAt: 0
};

function loadProfile(): UserProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw) return { ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<UserProfile>) };
  } catch { /* storage unavailable: start fresh */ }
  return DEFAULT_PROFILE;
}

const compactNumber = (n: number) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

const levelOf = (xp: number) => Math.floor(xp / XP_PER_LEVEL);
const RANK_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Grand Master'];
function rankOf(level: number): string {
  const tier = Math.min(Math.floor(level / 5), RANK_TIERS.length - 1);
  if (tier >= 5) return RANK_TIERS[tier];
  const pos = level % 5;
  return `${RANK_TIERS[tier]} ${pos >= 4 ? 'I' : pos >= 2 ? 'II' : 'III'}`;
}

interface ShopItem { id: string; slot: 'dice' | 'tokens' | 'board'; skin: string; title: string; price: number; currency: 'coins' | 'gems' }
const SHOP_ITEMS: ShopItem[] = [
  { id: 'dice-classic', slot: 'dice', skin: 'classic', title: 'Classic Dice', price: 0, currency: 'coins' },
  { id: 'dice-neon', slot: 'dice', skin: 'neon', title: 'Neon Cyber Dice', price: 2000, currency: 'coins' },
  { id: 'dice-gold', slot: 'dice', skin: 'gold', title: 'Golden Dice', price: 3500, currency: 'coins' },
  { id: 'tokens-classic', slot: 'tokens', skin: 'classic', title: 'Classic Pawns', price: 0, currency: 'coins' },
  { id: 'tokens-gold', slot: 'tokens', skin: 'gold', title: 'Royal Gold Pawns', price: 150, currency: 'gems' },
  { id: 'tokens-neon', slot: 'tokens', skin: 'neon', title: 'Neon Glow Pawns', price: 2500, currency: 'coins' },
  { id: 'board-classic', slot: 'board', skin: 'classic', title: 'Classic Board', price: 0, currency: 'coins' },
  { id: 'board-wood', slot: 'board', skin: 'wood', title: 'Royal Wood Board', price: 3000, currency: 'coins' },
  { id: 'board-cyberpunk', slot: 'board', skin: 'cyberpunk', title: 'Cyberpunk 2099 Board', price: 5000, currency: 'coins' }
];

/** Small live preview of a skin for the shop cards. */
const SkinPreview: React.FC<{ item: ShopItem }> = ({ item }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || item.slot === 'dice') return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = 160 * dpr; c.height = 160 * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, 160, 160);
    if (item.slot === 'board') {
      ctx.drawImage(getStaticBoard(item.skin, dpr), 0, 0, 160, 160);
    } else {
      const cols: Color[] = ['red', 'green', 'yellow', 'blue'];
      cols.forEach((col, i) => drawToken(ctx, 46 + (i % 2) * 68, 52 + Math.floor(i / 2) * 60, 24, col, item.skin, false, 0));
    }
  }, [item.slot, item.skin]);

  if (item.slot === 'dice') {
    return (
      <div className="h-32 flex items-center justify-center gap-1">
        <Dice3D value={5} rolling={false} color="red" size={84} interactive={false} skin={item.skin} onRoll={() => undefined} />
      </div>
    );
  }
  return (
    <div className="h-32 flex items-center justify-center">
      <canvas ref={ref} className={`h-28 w-28 ${item.slot === 'board' ? 'rounded-xl shadow-lg ring-2 ring-white/10' : ''}`} />
    </div>
  );
};

interface WheelReward { type: 'coins' | 'gems' | 'xp'; amount: number; label: string }
const WHEEL_REWARDS: WheelReward[] = [
  { type: 'coins', amount: 250, label: '250 COINS' },
  { type: 'gems', amount: 25, label: '25 GEMS' },
  { type: 'coins', amount: 1000, label: '1,000 COINS' },
  { type: 'xp', amount: 100, label: '100 XP' }
];
const WHEEL_COLORS = ['#3B82F6', '#6366F1', '#A855F7', '#06B6D4'];
const SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const OPPOSITE: Record<Color, Color> = { red: 'yellow', yellow: 'red', green: 'blue', blue: 'green' };
const byBoardOrder = (colors: Color[]) => ALL_COLORS.filter(c => colors.includes(c));
/** which seats play against the computer when the human chose colour `mine` */
function aiSeats(count: number, mine: Color): Color[] {
  if (count >= 4) return [...ALL_COLORS];
  if (count <= 2) return byBoardOrder([mine, OPPOSITE[mine]]);
  const drop: Color = mine === 'blue' ? 'green' : 'blue';
  return ALL_COLORS.filter(c => c !== drop);
}

/** a row of four colour buttons */
const ColorPicker: React.FC<{ value: Color; onPick: (c: Color) => void; size?: 'sm' | 'md' }> = ({ value, onPick, size = 'md' }) => (
  <div className="flex gap-1.5" role="radiogroup" aria-label="Choose a colour">
    {ALL_COLORS.map(c => {
      const t = COLOR_THEMES[c];
      const on = value === c;
      return (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={on}
          aria-label={c}
          onClick={() => onPick(c)}
          className={`${size === 'sm' ? 'w-8 h-8' : 'w-10 h-10'} rounded-full flex items-center justify-center transition ${on ? 'scale-110 ring-2 ring-white' : 'opacity-70 hover:opacity-100'}`}
          style={{ background: `radial-gradient(circle at 35% 30%, ${t.light}, ${t.primary} 60%, ${t.secondary})`, boxShadow: on ? `0 0 14px ${t.primary}` : 'none' }}
        >
          {on && <Check size={size === 'sm' ? 14 : 18} className="text-white drop-shadow" strokeWidth={3} />}
        </button>
      );
    })}
  </div>
);

const BOARD_WIDTH = 'min(100%, clamp(300px, calc(100svh - 380px), 540px))';
// desktop: as big as the screen allows, leaving room for the two player columns
const DESKTOP_BOARD_WIDTH = 'clamp(380px, min(calc(100svh - 250px), calc(100vw - 640px)), 760px)';

/* ============================================================================
   APP
============================================================================ */
export default function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('DASHBOARD');
  const [userProfile, setUserProfile] = useState<UserProfile>(loadProfile);

  // Match setup (what the next match will use)
  const [aiDifficulty, setAiDifficulty] = useState<Difficulty>('hard');
  const [playerCount, setPlayerCount] = useState(4);       // Pass & Play / lobby
  const [aiColor, setAiColor] = useState<Color>('red');     // the colour you play against the computer
  // Pass & Play: row i = friend i, each with a name and a colour (colours are always 4 different ones)
  const [seatSetup, setSeatSetup] = useState<{ color: Color; name: string }[]>(
    ALL_COLORS.map((c, i) => ({ color: c, name: `Player ${i + 1}` }))
  );
  const [seatNames, setSeatNames] = useState<Partial<Record<Color, string>>>({}); // names of the match that is running
  // choosing a colour somebody else has swaps the two colours, so nobody ever ends up without one
  const pickSeatColor = (row: number, color: Color) =>
    setSeatSetup(prev => {
      const other = prev.findIndex((r, i) => i !== row && r.color === color);
      const next = prev.map(r => ({ ...r }));
      if (other >= 0) next[other].color = prev[row].color;
      next[row].color = color;
      return next;
    });
  const [aiPlayerCount, setAiPlayerCount] = useState(4);   // Computer mode: you + (n - 1) bots
  const [paused, setPaused] = useState(false);
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [customRules, setCustomRules] = useState<HouseRules>(DEFAULT_RULES);
  const [viewportW, setViewportW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const desktop = viewportW >= 1024;

  // The running match
  const [game, dispatch] = useReducer(gameReducer, initialGame);

  // Online (server-driven) play: the server owns the dice and the rules, we just mirror its state.
  const playback = useRef<Playback | null>(null);
  if (!playback.current) playback.current = new Playback(dispatch);
  const online = useOnlineClient({
    onSnapshot: (m, isFirst) => {
      if (isFirst) {
        playback.current?.reset();
        setPaused(false);
        setConfirmForfeit(false);
        setCurrentScreen('GAME');
      }
      playback.current?.push(m);
    }
  });
  const leaveOnlineMatch = () => { playback.current?.reset(); online.clearMatch(); };
  const inOnline = online.match !== null;
  const myColor = online.match?.myColor ?? null;

  const [chatMessages, setChatMessages] = useState<{ sender: string; text: string }[]>([
    { sender: 'System', text: 'Welcome to Ludo Master Pro! Good luck!' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [spinningWheel, setSpinningWheel] = useState(false);
  const [wheelReward, setWheelReward] = useState<WheelReward | null>(null);
  const [wheelRotation, setWheelRotation] = useState(0);
  const [shopMessage, setShopMessage] = useState('');

  const chatBoxRef = useRef<HTMLDivElement>(null);
  const pictureInputRef = useRef<HTMLInputElement>(null);
  const rewardedMatch = useRef(0);

  const onGame = currentScreen === 'GAME';
  const livePaused = paused && !inOnline;           // online matches can't be paused
  const running = onGame && !livePaused && !inOnline; // every OFFLINE match timer/bot is gated on this
  const currentColor = game.players[game.turnIdx];
  const isHumanTurn = game.kinds[currentColor] === 'human';
  const fast = game.rules.fastMode;
  const account = online.social?.me ?? null;            // signed-in online account (name + picture come from here)
  const displayName = account?.username ?? userProfile.username;
  // a friend opened an invite link (?room=ABC123): sign in if needed, then join that room
  const [friendPromptDone, setFriendPromptDone] = useState<string | null>(null); // match id whose "add friend?" box was closed
  const [pendingRoom, setPendingRoom] = useState<string | null>(() => {
    const c = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() ?? '';
    return /^[A-Z0-9]{6}$/.test(c) ? c : null;
  });
  useEffect(() => {
    if (!pendingRoom) return;
    setCurrentScreen('ONLINE');
    if (!account) return;                                  // the sign-in form is shown; we continue once signed in
    if (!online.social?.room) online.joinRoom(pendingRoom);
    window.history.replaceState(null, '', window.location.pathname);
    setPendingRoom(null);
  }, [pendingRoom, account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const coinBalance = account ? account.coins : userProfile.coins; // ONE wallet everywhere: the online one once you are signed in

  // online chat (text) + voice, for the running match and for the room lobby
  const matchChat = useChat(online.match ? `match:${online.match.id}` : null, account?.id ?? null, {
    open: chatOpen,
    onIncoming: m => online.notify(`${m.username}: ${m.body.slice(0, 60)}`, 'info')
  });
  const roomChat = useChat(online.room && !online.room.inMatch ? `room:${online.room.code}` : null, account?.id ?? null, {
    open: currentScreen === 'ONLINE',
    onIncoming: m => online.notify(`${m.username}: ${m.body.slice(0, 60)}`, 'info')
  });
  const voice = useVoice({
    matchId: online.match?.id ?? null,
    myId: account?.id ?? null,
    memberIds: online.match?.players.map(p => p.id) ?? [],
    active: online.match?.status === 'active',
    mutedIds: matchChat.muted
  });
  useEffect(() => { if (voice.error) online.notify(voice.error, 'bad'); }, [voice.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!inOnline) setChatOpen(false); }, [inOnline]);
  const level = levelOf(userProfile.xp);
  const rank = rankOf(level);
  const matchInProgress = game.phase !== 'IDLE' && game.phase !== 'OVER';

  /* ---------- start / restart ---------- */
  const initNewMatch = (mode: 'AI' | 'LOCAL', difficulty: Difficulty = 'hard', count = 4, rules: HouseRules = customRules) => {
    soundFX.playClick();
    if (online.match) {
      if (!online.match.result) { setCurrentScreen('GAME'); return; } // an online match is still running
      leaveOnlineMatch();
    }
    setAiDifficulty(difficulty);
    if (mode === 'AI') setAiPlayerCount(count);
    else setPlayerCount(count);
    setPaused(false);

    let players: Color[];
    const kinds: Record<Color, PlayerKind> = { red: 'ai', green: 'ai', yellow: 'ai', blue: 'ai' };
    const names: Partial<Record<Color, string>> = {};
    if (mode === 'LOCAL') {
      const rows = seatSetup.slice(0, count);
      players = byBoardOrder(rows.map(r => r.color));
      rows.forEach((r, i) => { kinds[r.color] = 'human'; names[r.color] = r.name.trim().slice(0, 14) || `Player ${i + 1}`; });
    } else {
      players = aiSeats(count, aiColor);
      kinds[aiColor] = 'human';
      names[aiColor] = 'You';
    }
    setSeatNames(names);
    dispatch({ type: 'START', players, rules, mode, difficulty, kinds });
    setCurrentScreen('GAME');
  };

  const openLobby = () => setCurrentScreen('LOBBY');

  /* ---------- pause: button, Escape key, leaving the screen, switching apps/tabs ---------- */
  useEffect(() => {
    if (!onGame && matchInProgress && !inOnline) setPaused(true);
  }, [onGame, matchInProgress, inOnline]);

  useEffect(() => {
    if (!onGame || !matchInProgress || inOnline) return;
    const onVisibility = () => { if (document.hidden) setPaused(true); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPaused(p => !p); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKey);
    };
  }, [onGame, matchInProgress, inOnline]);

  /* ---------- persistence ---------- */
  useEffect(() => {
    try { window.localStorage.setItem(PROFILE_KEY, JSON.stringify(userProfile)); } catch { /* storage unavailable */ }
  }, [userProfile]);

  useEffect(() => {
    const box = chatBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [chatMessages]);

  /* ---------- match driver: every timer lives here, every effect is gated on the GAME screen ---------- */

  // 1. Dice resolves 0.6s after being rolled (human or bot)
  useEffect(() => {
    if (!running || game.phase !== 'ROLLING') return;
    soundFX.playDiceRoll();
    const t = setTimeout(
      () => dispatch({ type: 'ROLL_DONE', value: 1 + Math.floor(Math.random() * 6) }),
      fast ? 350 : 600
    );
    return () => clearTimeout(t);
  }, [running, game.phase, game.matchId, fast]);

  // 2. Bots roll on their own
  useEffect(() => {
    if (!running || game.phase !== 'ROLL' || isHumanTurn) return;
    const t = setTimeout(() => dispatch({ type: 'ROLL_START' }), fast ? 400 : 900);
    return () => clearTimeout(t);
  }, [running, game.phase, game.turnIdx, game.matchId, isHumanTurn, fast]);

  // 3. Bots choose a token; humans only get auto-moved when every option is identical
  useEffect(() => {
    if (!running || game.phase !== 'SELECT') return;
    let idx: number | null;
    let delay: number;
    if (isHumanTurn) {
      idx = autoPick(currentColor, game.pieces, game.validMoves);
      delay = 450;
    } else {
      idx = LudoAIEngine.getBestMove(
        currentColor, game.dice, game.pieces, game.validMoves,
        { needsCapture: game.rules.captureRequired && !game.hasCaptured[currentColor] },
        game.difficulty
      );
      delay = fast ? 500 : 1000;
    }
    if (idx === null) return;
    const chosen = idx;
    const t = setTimeout(() => dispatch({ type: 'MOVE', idx: chosen }), delay);
    return () => clearTimeout(t);
  }, [running, game.phase, game.validMoves, game.matchId, isHumanTurn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 4. Token walks one cell at a time
  useEffect(() => {
    if (!running || game.phase !== 'MOVING' || !game.anim) return;
    const t = setTimeout(() => dispatch({ type: 'ANIM_STEP' }), game.anim.i === 0 ? 60 : fast ? 90 : 140);
    return () => clearTimeout(t);
  }, [running, game.phase, game.anim, fast]);

  // 5. Short pause, then hand over the turn
  useEffect(() => {
    if (!running || game.phase !== 'PASSING') return;
    const t = setTimeout(() => dispatch({ type: 'NEXT_TURN' }), fast ? Math.min(game.passDelay, 600) : game.passDelay);
    return () => clearTimeout(t);
  }, [running, game.phase, game.turnIdx, game.matchId, game.passDelay, fast]);

  // 6. Turn timer counts down only while a human is expected to act
  useEffect(() => {
    if (!running || !isHumanTurn || (game.phase !== 'ROLL' && game.phase !== 'SELECT')) return;
    const id = setInterval(() => dispatch({ type: 'TICK' }), 1000);
    return () => clearInterval(id);
  }, [running, game.phase, game.turnIdx, game.matchId, isHumanTurn]);

  // 6a. Online: when every legal token is equivalent, move automatically (same as offline)
  useEffect(() => {
    if (!inOnline || !onGame || game.phase !== 'SELECT' || currentColor !== myColor) return;
    const idx = autoPick(currentColor, game.pieces, game.validMoves);
    if (idx === null) return;
    const t = setTimeout(() => online.move(idx), 450);
    return () => clearTimeout(t);
  }, [inOnline, onGame, game.phase, game.validMoves, currentColor, myColor]); // eslint-disable-line react-hooks/exhaustive-deps

  // 6a2. Online: a match that was cancelled (nobody played for 10 minutes) returns every bet
  useEffect(() => {
    if (!online.match?.result?.aborted) return;
    online.notify('That match was cancelled and all bets were returned.', 'info');
    leaveOnlineMatch();
    setCurrentScreen('ONLINE');
  }, [online.match?.result?.aborted]); // eslint-disable-line react-hooks/exhaustive-deps

  // 6b. Online: the server runs the timeline, we only play the dice sound
  useEffect(() => {
    if (inOnline && onGame && game.phase === 'ROLLING') soundFX.playDiceRoll();
  }, [inOnline, onGame, game.phase]);

  // 7. Sounds react to state; the reducer stays pure
  useEffect(() => {
    const e = game.event;
    if (!e) return;
    if (e.type === 'step') soundFX.playStep();
    else if (e.type === 'capture' || e.type === 'forfeit') soundFX.playCapture();
    else if (e.type === 'home') soundFX.playHome();
    else if (e.type === 'win') soundFX.playWin();
  }, [game.event]);

  // 8. Career rewards: once per match, only for matches against bots
  useEffect(() => {
    if (!game.winner || rewardedMatch.current === game.matchId) return;
    rewardedMatch.current = game.matchId;
    if (game.mode !== 'AI') return; // local = no rewards, online = server wallet
    if (game.kinds[game.winner] === 'human') {
      setUserProfile(p => ({ ...p, coins: account ? p.coins : p.coins + 500, xp: p.xp + 150, wins: p.wins + 1 }));
    } else {
      setUserProfile(p => ({ ...p, losses: p.losses + 1 }));
    }
  }, [game.winner, game.matchId, game.mode, game.kinds]);

  /* ---------- shop ---------- */
  const handleShopAction = async (item: ShopItem) => {
    const owned = userProfile.owned.includes(item.id);
    if (!owned && item.price > 0) {
      if (item.currency === 'coins') {
        if (coinBalance < item.price) { setShopMessage(`Not enough coins for ${item.title}. Tap "Buy coins" above to top up.`); return; }
        if (account && supabase) {
          const { error } = await supabase.rpc('spend_coins', { p_amount: item.price });
          if (error) { setShopMessage(error.message); void online.refreshNow(); return; }
          void online.refreshNow();
        }
      } else if (userProfile.gems < item.price) {
        setShopMessage(`Not enough gems for ${item.title}.`);
        return;
      }
    }
    const takeLocalCoins = !owned && item.currency === 'coins' && !account;
    setUserProfile(p => ({
      ...p,
      coins: takeLocalCoins ? p.coins - item.price : p.coins,
      gems: !owned && item.currency === 'gems' ? p.gems - item.price : p.gems,
      owned: owned ? p.owned : [...p.owned, item.id],
      equippedDice: item.slot === 'dice' ? item.skin : p.equippedDice,
      equippedTokens: item.slot === 'tokens' ? item.skin : p.equippedTokens,
      equippedBoard: item.slot === 'board' ? item.skin : p.equippedBoard
    }));
    soundFX.playWin();
    setShopMessage(owned ? `${item.title} equipped.` : `Bought and equipped ${item.title}.`);
  };

  const isEquipped = (item: ShopItem) =>
    (item.slot === 'dice' && userProfile.equippedDice === item.skin) ||
    (item.slot === 'tokens' && userProfile.equippedTokens === item.skin) ||
    (item.slot === 'board' && userProfile.equippedBoard === item.skin);

  /* ---------- daily wheel ---------- */
  const remainingMs = Math.max(0, SPIN_COOLDOWN_MS - (Date.now() - userProfile.lastSpinAt));
  const spinReady = remainingMs === 0;
  const remainingText = `${Math.floor(remainingMs / 3600000)}h ${Math.floor((remainingMs % 3600000) / 60000)}m`;

  const handleSpinWheel = async () => {
    if (spinningWheel || !spinReady) return;
    let winIdx = Math.floor(Math.random() * WHEEL_REWARDS.length);
    if (account && supabase) {
      // signed in: the server picks the prize and pays the coins into the online wallet
      const { data, error } = await supabase.rpc('spin_wheel');
      if (error) {
        online.notify(error.message, 'bad');
        if (/already spun/i.test(error.message)) setUserProfile(p => ({ ...p, lastSpinAt: Date.now() }));
        return;
      }
      winIdx = Number(data) % WHEEL_REWARDS.length;
    }
    const win = WHEEL_REWARDS[winIdx];
    const seg = 360 / WHEEL_REWARDS.length;
    const targetAngle = (360 - (winIdx * seg + seg / 2)) % 360; // bring the winning segment under the pointer
    const currentAngle = ((wheelRotation % 360) + 360) % 360;
    const delta = (targetAngle - currentAngle + 360) % 360;

    setWheelReward(null);
    setSpinningWheel(true);
    soundFX.playDiceRoll();
    setWheelRotation(r => r + 360 * 5 + delta);

    window.setTimeout(() => {
      setSpinningWheel(false);
      setWheelReward(win);
      soundFX.playWin();
      if (account) void online.refreshNow();
      setUserProfile(p => ({
        ...p,
        coins: win.type === 'coins' && !account ? p.coins + win.amount : p.coins,
        gems: win.type === 'gems' ? p.gems + win.amount : p.gems,
        xp: win.type === 'xp' ? p.xp + win.amount : p.xp,
        lastSpinAt: Date.now()
      }));
    }, 3000);
  };

  /* ---------- chat ---------- */
  const sendChat = () => {
    const text = chatInput.trim();
    if (!text) return;
    setChatMessages(prev => [...prev, { sender: 'You', text }]);
    setChatInput('');
  };

  /* ---------- game screen helpers ---------- */
  const seatName = (color: Color) => {
    if (inOnline) {
      const p = online.match?.players.find(x => x.color === color);
      return p ? (color === myColor ? `${p.username} (you)` : p.username) : '';
    }
    if (game.kinds[color] === 'ai') return `Bot (${game.difficulty})`;
    if (game.mode === 'LOCAL') return seatNames[color] ?? `Player ${game.players.indexOf(color) + 1}`;
    return seatNames[color] ?? 'You';
  };

  const homeCount = (color: Color) => game.pieces[color].filter(s => s === FINISH).length;

  const canAct = inOnline ? currentColor === myColor : isHumanTurn;
  const actorName = inOnline ? (online.match?.players.find(p => p.color === currentColor)?.username ?? cap(currentColor)) : (game.mode === 'LOCAL' ? (seatNames[currentColor] ?? cap(currentColor)) : cap(currentColor));
  const showTimer = inOnline ? (game.phase === 'ROLL' || game.phase === 'SELECT') : (isHumanTurn && matchInProgress);

  const statusText = (() => {
    switch (game.phase) {
      case 'ROLL': return canAct ? (inOnline ? 'Your turn: roll the dice' : `${actorName}, roll the dice`) : `${actorName} is about to roll`;
      case 'ROLLING': return 'Rolling…';
      case 'SELECT': return canAct ? 'Tap a glowing token to move it' : `${actorName} is choosing a move`;
      case 'MOVING': return 'Moving…';
      default: return game.log[0] ?? '';
    }
  })();

  const humanMovable = !livePaused && game.phase === 'SELECT' && canAct ? game.validMoves : [];

  const renderCorner = (color: Color, side: 'left' | 'right', variant: 'row' | 'card' = 'row') => {
    const present = game.players.includes(color);
    const active = present && game.phase !== 'OVER' && currentColor === color;
    return (
      <PlayerCorner
        key={color}
        color={color}
        side={side}
        variant={variant}
        present={present}
        active={active}
        name={seatName(color)}
        avatar={(() => {
          const mp = online.match?.players.find(x => x.color === color);
          return mp ? <Avatar id={mp.id} name={mp.username} av={mp.av} size={variant === 'card' ? 28 : 20} className={`!rounded-md ${voice.speaking[mp.id] ? 'ring-2 ring-emerald-400' : ''}`} /> : undefined;
        })()}
        home={homeCount(color)}
        dice={
          active ? (
            <Dice3D
              value={game.dice}
              rolling={game.phase === 'ROLLING'}
              color={color}
              size={variant === 'card' ? 96 : 64}
              interactive={!livePaused && game.phase === 'ROLL' && canAct}
              idleLabel={canAct ? 'ROLL' : '…'}
              skin={userProfile.equippedDice}
              onRoll={() => (inOnline ? online.roll() : dispatch({ type: 'ROLL_START' }))}
            />
          ) : null
        }
      />
    );
  };

  const humanWon = game.winner !== null && game.kinds[game.winner] === 'human';
  const careerMatch = game.mode === 'AI';
  const winnerName = inOnline ? (online.match?.players.find(p => p.color === game.winner)?.username ?? '') : '';
  const iWon = inOnline && game.winner !== null && game.winner === myColor;

  const navBtn = (screen: Screen, label: string, icon: React.ReactNode) => (
    <button
      onClick={() => setCurrentScreen(screen)}
      className={`flex flex-col items-center gap-1 transition ${currentScreen === screen ? 'text-blue-400 font-bold' : 'text-slate-400 hover:text-slate-200'}`}
    >
      {icon}
      <span className="text-[10px]">{label}</span>
    </button>
  );



  // Global leaderboard: real players, straight from the server
  const [board, setBoard] = useState<{ id: string; username: string; wins: number; losses: number; av: number }[] | null>(null);
  const [boardError, setBoardError] = useState(false);
  useEffect(() => {
    if (currentScreen !== 'LEADERBOARD') return;
    let cancelled = false;
    setBoardError(false);
    void fetchLeaderboard().then(rows => {
      if (cancelled) return;
      if (rows) setBoard(rows); else { setBoard(null); setBoardError(true); }
    });
    return () => { cancelled = true; };
  }, [currentScreen]);

  // one line that says what voice is doing, so problems are visible instead of silent
  const voiceBanner = (() => {
    if (!voice.joined || !online.match) return null;
    const others = online.match.players.filter(p => p.id !== account?.id);
    const states = others.map(p => voice.peers[p.id]);
    let text = 'Connecting voice…';
    let tone = 'text-amber-300 bg-amber-500/10 border-amber-500/30';
    if (states.length > 0 && states.every(s => s === 'connected')) { text = 'Voice connected: you can talk'; tone = 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'; }
    else if (states.some(s => s === 'failed')) { text = 'Voice connection failed (network). Retrying…'; tone = 'text-rose-300 bg-rose-500/10 border-rose-500/30'; }
    else if (states.every(s => !s)) { text = 'Waiting for the other players to tap the mic button…'; tone = 'text-slate-300 bg-slate-800/60 border-slate-700'; }
    return <p className={`text-[11px] font-bold text-center px-3 py-1.5 rounded-xl border ${tone}`}>{text}</p>;
  })();

  const statusBar = (
              <div className="w-full flex items-center justify-between bg-slate-900 px-4 py-2.5 rounded-2xl border border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: COLOR_THEMES[currentColor].primary }} />
                  <span className="font-bold text-xs sm:text-sm truncate" style={{ color: COLOR_THEMES[currentColor].light }}>
                    {statusText}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-slate-400">{showTimer ? 'Time' : inOnline ? '' : 'Bot'}</span>
                  <span className="font-mono font-black text-sm text-amber-400 w-8 text-right">
                    {showTimer ? `${inOnline ? online.turnSecondsLeft : game.timer}s` : '···'}
                  </span>
                  {!game.winner && (inOnline ? (
                    <>
                      <button
                        onClick={() => { if (!voice.joined) void voice.join(); else voice.toggleMute(); }}
                        aria-label={!voice.joined ? 'Join voice chat' : voice.muted ? 'Unmute microphone' : 'Mute microphone'}
                        className={`ml-1 w-10 h-10 -my-1 rounded-xl flex items-center justify-center transition ${!voice.joined ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : voice.muted ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}
                      >
                        {voice.joined && voice.muted ? <MicOff size={18} /> : <Mic size={18} />}
                      </button>
                      {voice.joined && (
                        <button
                          onClick={voice.toggleSpeaker}
                          aria-label={voice.speakerOff ? 'Turn the speaker on' : 'Turn the speaker off'}
                          className={`w-10 h-10 -my-1 rounded-xl flex items-center justify-center transition ${voice.speakerOff ? 'bg-rose-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}
                        >
                          {voice.speakerOff ? <VolumeX size={18} /> : <Volume2 size={18} />}
                        </button>
                      )}
                      <button
                        onClick={() => setConfirmForfeit(true)}
                        aria-label="Forfeit match"
                        className="w-10 h-10 -my-1 rounded-xl bg-slate-800 hover:bg-rose-600/60 text-slate-200 flex items-center justify-center transition"
                      >
                        <Flag size={18} />
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setPaused(true)}
                      aria-label="Pause game"
                      className="ml-1 w-10 h-10 -my-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition"
                    >
                      <Pause size={18} fill="currentColor" />
                    </button>
                  ))}
                </div>
              </div>
  );
  const logCard = (
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-slate-400 tracking-wider">Match log</h4>
                <ul className="space-y-1.5 text-xs text-slate-300 min-h-[72px]">
                  {game.log.slice(0, 5).map((line, i) => (
                    <li key={`${game.log.length}-${i}`} className={i === 0 ? 'font-bold text-white' : 'text-slate-400'}>{line}</li>
                  ))}
                </ul>
              </div>
  );
  const sideCard = (
    <>
              {inOnline && online.match ? (
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                  <h4 className="text-xs font-bold text-slate-400 tracking-wider">Online match</h4>
                  {online.match.bet > 0 ? (
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Bet each: <b className="text-amber-400">{online.match.bet.toLocaleString()}</b></span>
                      <span className="text-slate-400">Pot: <b className="text-emerald-400">{(online.match.bet * online.match.players.length).toLocaleString()}</b></span>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Friendly room match: no coins at stake.</p>
                  )}
                  <ul className="space-y-1.5">
                    {online.match.players.map(pl => (
                      <li key={pl.username} className="flex items-center gap-2 text-xs">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLOR_THEMES[pl.color].primary }} />
                        <span className="font-bold truncate">{pl.username}</span>
                        <span className="text-slate-500 ml-auto">{homeCount(pl.color)}/4 home</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-slate-500">If you leave or disconnect for 45 s the match counts as a forfeit.</p>
                </div>
              ) : (
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-slate-400 tracking-wider flex items-center gap-2">
                  <MessageSquare size={14} /> In-Game Chat
                </h4>
                <div ref={chatBoxRef} className="h-28 overflow-y-auto space-y-2 pr-1 text-xs font-medium text-slate-300">
                  {chatMessages.map((msg, idx) => (
                    <div key={idx} className="bg-slate-950 p-2 rounded-lg border border-slate-800/80">
                      <span className="font-bold text-blue-400">{msg.sender}:</span> {msg.text}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Send message..."
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') sendChat(); }}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                  <button onClick={sendChat} aria-label="Send message" className="px-3 rounded-xl bg-blue-600 hover:bg-blue-500 transition">
                    <Send size={14} />
                  </button>
                </div>
              </div>
              )}
    </>
  );

  const progressPct = ((userProfile.xp % XP_PER_LEVEL) / XP_PER_LEVEL) * 100;

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-white font-sans flex flex-col justify-between overflow-x-hidden selection:bg-blue-500 selection:text-white">

      <OnlineOverlays client={online} onOpenHub={() => setCurrentScreen('ONLINE')} />

      {/* Top Header Navigation Bar */}
      <header className="sticky top-0 z-50 bg-slate-900/80 backdrop-blur-xl border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 cursor-pointer shrink-0" onClick={() => setCurrentScreen('DASHBOARD')}>
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center font-black text-xl shadow-lg shadow-blue-500/30 border border-white/20">
            L
          </div>
          <div className="hidden sm:block">
            <h1 className="font-black tracking-tight text-base sm:text-lg leading-none whitespace-nowrap bg-gradient-to-r from-white via-slate-200 to-blue-400 bg-clip-text text-transparent">
              LUDO MASTER <span className="text-blue-500 text-xs px-1.5 py-0.5 rounded bg-blue-500/10 border border-blue-500/20">PRO</span>
            </h1>
            <p className="hidden sm:block text-[10px] text-slate-400 font-medium">Ranked #1 Board Game</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={() => setCurrentScreen('SHOP')}
            aria-label="Open the coin shop"
            className="flex items-center gap-1.5 bg-slate-800/80 pl-2.5 pr-1 py-1 rounded-full border border-slate-700 hover:border-amber-400/60 transition"
          >
            <CoinsIcon />
            <span className="text-xs font-bold text-amber-400">
              <span className="sm:hidden">{compactNumber(coinBalance)}</span>
              <span className="hidden sm:inline">{coinBalance.toLocaleString()}</span>
            </span>
            <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center"><Plus size={13} strokeWidth={3} /></span>
          </button>
          <div className="flex items-center gap-1.5 bg-slate-800/80 px-2.5 py-1.5 rounded-full border border-slate-700">
            <GemIcon />
            <span className="text-xs font-bold text-cyan-400">{userProfile.gems}</span>
          </div>

          <button
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              soundFX.muted = !next;
            }}
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>

          <button
            onClick={() => setCurrentScreen('PROFILE')}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 p-1.5 rounded-xl border border-blue-400/30 hover:brightness-110 transition"
          >
            <Avatar id={account?.id} name={displayName} av={account?.av ?? 0} size={28} className="!rounded-lg" />
            <span className="text-xs font-bold pr-1 hidden md:inline max-w-[120px] truncate">{displayName}</span>
          </button>
        </div>
      </header>

      {/* Main Dynamic View Controller */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 flex flex-col justify-center items-center">

        {/* ---------------- SCREEN 1: DASHBOARD HUB ---------------- */}
        {currentScreen === 'DASHBOARD' && (
          <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-5xl space-y-8">
            <div className="relative rounded-3xl overflow-hidden bg-gradient-to-r from-blue-900/60 via-indigo-900/40 to-slate-900 border border-slate-800 p-6 sm:p-8 md:p-12 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-8">
              <div className="space-y-4 max-w-xl text-center md:text-left">
                <span className="px-3 py-1 rounded-full text-xs font-black tracking-widest bg-blue-500/20 text-blue-400 border border-blue-500/30 uppercase">
                  SEASON 4 IS LIVE
                </span>
                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-white leading-none">
                  DOMINATE THE <br /><span className="bg-gradient-to-r from-blue-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent">GLOBAL BOARD</span>
                </h2>
                <p className="text-slate-400 text-sm">
                  Play real Ludo rules with smooth token movement, smart AI bots, private room codes, and customizable rule configurations.
                </p>
                <div className="flex flex-wrap gap-4 pt-2 justify-center md:justify-start">
                  {matchInProgress && (
                    <button
                      onClick={() => { setPaused(false); setCurrentScreen('GAME'); }}
                      className="px-6 sm:px-8 py-4 w-full sm:w-auto justify-center rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/25 hover:brightness-110 transition flex items-center gap-2"
                    >
                      <RotateCw size={18} /> Resume Match
                    </button>
                  )}
                  <button
                    onClick={() => initNewMatch('AI', aiDifficulty, aiPlayerCount)}
                    className="px-6 sm:px-8 py-4 w-full sm:w-auto justify-center rounded-2xl bg-gradient-to-r from-blue-500 to-indigo-600 font-black text-sm uppercase tracking-wider shadow-lg shadow-blue-500/25 hover:brightness-110 transition flex items-center gap-2"
                  >
                    <Play size={18} fill="white" /> Quick AI Match
                  </button>
                  <button
                    onClick={() => setCurrentScreen('ONLINE')}
                    className="px-6 sm:px-8 py-4 w-full sm:w-auto justify-center rounded-2xl bg-gradient-to-r from-fuchsia-600 to-purple-600 font-black text-sm uppercase tracking-wider shadow-lg shadow-purple-500/25 hover:brightness-110 transition flex items-center gap-2"
                  >
                    <Globe size={18} /> Play Online
                  </button>
                  <button
                    onClick={openLobby}
                    className="px-6 sm:px-8 py-4 w-full sm:w-auto justify-center rounded-2xl bg-slate-800 border border-slate-700 font-bold text-sm uppercase tracking-wider hover:bg-slate-700 transition flex items-center gap-2"
                  >
                    <Users size={18} /> Pass & Play
                  </button>
                </div>
              </div>

              <div className="relative hidden sm:flex w-48 h-48 items-center justify-center">
                <div className="absolute inset-0 bg-blue-500/20 rounded-full blur-3xl animate-pulse" />
                <motion.div animate={{ rotate: [0, 10, -10, 0] }} transition={{ repeat: Infinity, duration: 6 }} className="w-36 h-36 bg-gradient-to-tr from-blue-600 to-indigo-500 rounded-3xl border-4 border-white/20 p-4 shadow-2xl flex flex-col justify-between">
                  <div className="flex justify-between"><div className="w-6 h-6 rounded-full bg-white shadow-inner" /><div className="w-6 h-6 rounded-full bg-white shadow-inner" /></div>
                  <div className="flex justify-center"><div className="w-6 h-6 rounded-full bg-white shadow-inner" /></div>
                  <div className="flex justify-between"><div className="w-6 h-6 rounded-full bg-white shadow-inner" /><div className="w-6 h-6 rounded-full bg-white shadow-inner" /></div>
                </motion.div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 transition space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
                  <Bot size={24} />
                </div>
                <h3 className="font-bold text-lg">Computer Challenge</h3>
                <p className="text-xs text-slate-400">Test your skills against 4 difficulty levels, from Easy to Expert AI.</p>
                <div className="flex gap-2">
                  {(['easy', 'medium', 'hard', 'expert'] as Difficulty[]).map(diff => (
                    <button
                      key={diff}
                      onClick={() => setAiDifficulty(diff)}
                      className={`flex-1 py-1.5 rounded-lg text-[10px] font-black uppercase transition ${
                        aiDifficulty === diff ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {diff}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    {[2, 3, 4].map(num => (
                      <button
                        key={num}
                        onClick={() => setAiPlayerCount(num)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-black transition ${
                          aiPlayerCount === num ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {num} Players
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">You + {aiPlayerCount - 1} bot{aiPlayerCount - 1 > 1 ? 's' : ''}</p>
                </div>
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Your colour</p>
                  <ColorPicker value={aiColor} onPick={setAiColor} />
                </div>
                <button onClick={() => initNewMatch('AI', aiDifficulty, aiPlayerCount)} className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 font-bold text-xs uppercase tracking-wider transition">
                  Start Game
                </button>
              </div>

              <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 transition space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                  <Users size={24} />
                </div>
                <h3 className="font-bold text-lg">Pass & Play (Local)</h3>
                <p className="text-xs text-slate-400">Play locally on a single device with 2, 3, or 4 friends or family members.</p>
                <div className="flex gap-2">
                  {[2, 3, 4].map(num => (
                    <button
                      key={num}
                      onClick={() => setPlayerCount(num)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-black transition ${
                        playerCount === num ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {num} Players
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5" aria-label="Colours of the players">
                  {seatSetup.slice(0, playerCount).map(r => (
                    <span key={r.color} className="w-5 h-5 rounded-full" style={{ background: COLOR_THEMES[r.color].primary }} />
                  ))}
                  <span className="text-[11px] text-slate-500 ml-1">Pick names and colours next</span>
                </div>
                <button onClick={openLobby} className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 font-bold text-xs uppercase tracking-wider transition">
                  Choose Players & Start
                </button>
              </div>

              <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 transition space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
                  <Gift size={24} />
                </div>
                <h3 className="font-bold text-lg">Daily Lucky Wheel</h3>
                <p className="text-xs text-slate-400">Spin the wheel once every 24 hours to collect free Coins, Gems, and XP bonuses.</p>
                <button onClick={() => setCurrentScreen('DAILY_SPIN')} className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 font-bold text-xs uppercase tracking-wider hover:brightness-110 transition">
                  {spinReady ? 'Spin Now' : `Next spin in ${remainingText}`}
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-purple-900/40 to-slate-900 border border-purple-500/20 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 shrink-0 rounded-2xl bg-purple-500/10 text-purple-300 flex items-center justify-center"><Globe size={24} /></div>
                <div className="min-w-0">
                  <h3 className="font-bold text-lg">Online Rooms, Friends & Bet Challenges</h3>
                  <p className="text-xs text-slate-400">
                    {online.social
                      ? `Signed in as ${online.social.me.username} · ${online.social.players.length} other player${online.social.players.length === 1 ? '' : 's'} online`
                      : 'Add friends, see who is online, and challenge anyone for 500, 1,000, 1,500 coins or more.'}
                  </p>
                </div>
              </div>
              <button onClick={() => setCurrentScreen('ONLINE')} className="w-full sm:w-auto px-6 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold text-xs uppercase tracking-wider transition shrink-0">
                Open online
              </button>
            </div>
          </motion.div>
        )}

        {/* ---------------- SCREEN 2: GAME LOBBY & HOUSE RULES ---------------- */}
        {currentScreen === 'LOBBY' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-black">Pass & Play: Players & Rules</h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-300">Players</h3>
              <div className="flex gap-2">
                {[2, 3, 4].map(num => (
                  <button
                    key={num}
                    onClick={() => setPlayerCount(num)}
                    className={`flex-1 py-2 rounded-lg text-xs font-black transition ${
                      playerCount === num ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {num} Players
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-300">Names and colours</h3>
              <p className="text-xs text-slate-500">Everyone types a name and taps a colour. Pick a colour that is already taken and the two players swap colours.</p>
              <div className="space-y-2">
                {seatSetup.slice(0, playerCount).map((row, i) => (
                  <div key={i} className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center gap-3" style={{ borderLeft: `4px solid ${COLOR_THEMES[row.color].primary}` }}>
                    <input
                      value={row.name}
                      onChange={e => setSeatSetup(prev => prev.map((r, k) => (k === i ? { ...r, name: e.target.value.slice(0, 14) } : r)))}
                      onFocus={e => e.target.select()}
                      maxLength={14}
                      placeholder={`Player ${i + 1}`}
                      aria-label={`Name of player ${i + 1}`}
                      className="flex-1 min-w-0 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm font-bold focus:outline-none focus:border-blue-500"
                    />
                    <ColorPicker value={row.color} onPick={c => pickSeatColor(i, c)} size="sm" />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-300">Custom House Rules Config</h3>
              <div className="space-y-3">
                <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-950/60 border border-slate-800 cursor-pointer">
                  <span className="text-xs font-medium">Capture an opponent before entering the home column</span>
                  <input
                    type="checkbox"
                    checked={customRules.captureRequired}
                    onChange={e => setCustomRules({ ...customRules, captureRequired: e.target.checked })}
                    className="w-4 h-4 rounded accent-blue-500"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-950/60 border border-slate-800 cursor-pointer">
                  <span className="text-xs font-medium">No Triple Six Penalty (Keep Turns)</span>
                  <input
                    type="checkbox"
                    checked={customRules.noTripleSixRule}
                    onChange={e => setCustomRules({ ...customRules, noTripleSixRule: e.target.checked })}
                    className="w-4 h-4 rounded accent-blue-500"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-950/60 border border-slate-800 cursor-pointer">
                  <span className="text-xs font-medium">Fast Mode (faster dice, bots and token movement)</span>
                  <input
                    type="checkbox"
                    checked={customRules.fastMode}
                    onChange={e => setCustomRules({ ...customRules, fastMode: e.target.checked })}
                    className="w-4 h-4 rounded accent-blue-500"
                  />
                </label>
              </div>
            </div>

            <button
              onClick={() => initNewMatch('LOCAL', aiDifficulty, playerCount)}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-sm uppercase tracking-wider shadow-lg shadow-blue-500/25 hover:brightness-110 transition"
            >
              Launch Match Now
            </button>
          </motion.div>
        )}

        {/* ---------------- ONLINE HUB ---------------- */}
        {currentScreen === 'ONLINE' && (
          <OnlineHub
            client={online}
            onOpenMatch={() => setCurrentScreen('GAME')}
            roomChat={online.room && !online.room.inMatch && account ? (
              <ChatBody chat={roomChat} myId={account.id} people={online.room.players.map(p => ({ id: p.id, username: p.username }))} heightClass="h-44" />
            ) : null}
          />
        )}

        {/* ---------------- SCREEN 3: ACTIVE GAMEPLAY BOARD ---------------- */}
        {currentScreen === 'GAME' && (
          <div className="w-full max-w-[1400px] py-2">

            {desktop ? (
              /* Desktop: dice and players sit on both sides of a big board */
              <div className="w-full flex items-stretch justify-center gap-5">
                <div className="w-[250px] shrink-0 flex flex-col justify-between gap-4">
                  {renderCorner('red', 'left', 'card')}
                  {logCard}
                  {renderCorner('blue', 'left', 'card')}
                </div>
                <div className="flex flex-col gap-3 shrink-0" style={{ width: DESKTOP_BOARD_WIDTH }}>
                  {statusBar}
                  {voiceBanner}
                  <LudoCanvasBoard
                pieces={game.pieces}
                players={game.players}
                currentTurn={currentColor}
                movable={humanMovable}
                onSelectPiece={idx => (inOnline ? online.move(idx) : dispatch({ type: 'MOVE', idx }))}
                boardSkin={userProfile.equippedBoard}
                tokenSkin={userProfile.equippedTokens}
              />
                </div>
                <div className="w-[250px] shrink-0 flex flex-col justify-between gap-4">
                  {renderCorner('green', 'right', 'card')}
                  {sideCard}
                  {renderCorner('yellow', 'right', 'card')}
                </div>
              </div>
            ) : (
              <div className="w-full flex flex-col items-center gap-6">
                <div className="flex flex-col gap-3" style={{ width: BOARD_WIDTH }}>
                  {statusBar}
                  {voiceBanner}
                  <div className="grid grid-cols-2 gap-2">
                    {renderCorner('red', 'left')}
                    {renderCorner('green', 'right')}
                  </div>
                  <LudoCanvasBoard
                pieces={game.pieces}
                players={game.players}
                currentTurn={currentColor}
                movable={humanMovable}
                onSelectPiece={idx => (inOnline ? online.move(idx) : dispatch({ type: 'MOVE', idx }))}
                boardSkin={userProfile.equippedBoard}
                tokenSkin={userProfile.equippedTokens}
              />
                  <div className="grid grid-cols-2 gap-2">
                    {renderCorner('blue', 'left')}
                    {renderCorner('yellow', 'right')}
                  </div>
                </div>
                <aside className="w-full max-w-xl space-y-4">
                  {logCard}
                  {sideCard}
                </aside>
              </div>
            )}

            {/* Online chat: floating button + slide-up panel */}
            {inOnline && account && online.match && !game.winner && !chatOpen && (
              <button
                onClick={() => setChatOpen(true)}
                aria-label="Open chat"
                className="fixed bottom-4 right-4 z-40 w-14 h-14 rounded-full bg-blue-600 hover:bg-blue-500 shadow-xl shadow-blue-900/50 flex items-center justify-center transition"
              >
                <MessageSquare size={22} />
                {matchChat.unread > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-[11px] font-black flex items-center justify-center">{matchChat.unread}</span>
                )}
              </button>
            )}
            <AnimatePresence>
              {chatOpen && inOnline && account && online.match && (
                <ChatSheet onClose={() => setChatOpen(false)}>
                  <ChatBody
                    chat={matchChat}
                    voice={voice}
                    myId={account.id}
                    people={online.match.players.map(p => ({ id: p.id, username: p.username, color: p.color }))}
                    heightClass="h-56"
                  />
                </ChatSheet>
              )}
            </AnimatePresence>

            {/* Pause Menu */}
            <AnimatePresence>
              {livePaused && !game.winner && (
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  role="dialog" aria-label="Game paused"
                  className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
                >
                  <motion.div
                    initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }}
                    className="w-full max-w-xs bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-5 shadow-2xl"
                  >
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20">
                      <Pause size={26} fill="currentColor" />
                    </div>
                    <h2 className="text-2xl font-black">Game paused</h2>
                    <div className="space-y-3">
                      <button
                        onClick={() => setPaused(false)}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition flex items-center justify-center gap-2"
                      >
                        <Play size={18} fill="white" /> Resume
                      </button>
                      <button
                        onClick={() => initNewMatch(game.mode === 'LOCAL' ? 'LOCAL' : 'AI', game.difficulty, game.players.length, game.rules)}
                        className="w-full py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 font-bold text-sm transition flex items-center justify-center gap-2"
                      >
                        <RotateCw size={16} /> Restart
                      </button>
                      <button
                        onClick={() => setCurrentScreen('DASHBOARD')}
                        className="w-full py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 font-bold text-sm transition flex items-center justify-center gap-2"
                      >
                        <ArrowLeft size={16} /> Menu
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Forfeit confirmation (online) */}
            <AnimatePresence>
              {confirmForfeit && inOnline && !game.winner && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="dialog" aria-label="Forfeit match"
                  className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
                  <motion.div initial={{ scale: 0.9, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-xs bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-5 shadow-2xl">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/10 text-rose-400 flex items-center justify-center border border-rose-500/20"><Flag size={26} /></div>
                    <div className="space-y-1">
                      <h2 className="text-xl font-black">Forfeit this match?</h2>
                      <p className="text-xs text-slate-400">
                        {online.match && online.match.bet > 0
                          ? `You will lose your ${online.match.bet.toLocaleString()} coin bet and your opponent takes the pot.`
                          : 'The others will carry on without you.'}
                      </p>
                    </div>
                    <div className="space-y-3">
                      <button onClick={() => setConfirmForfeit(false)} className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-sm uppercase tracking-wider">Keep playing</button>
                      <button onClick={() => { online.forfeit(); setConfirmForfeit(false); }} className="w-full py-3.5 rounded-2xl bg-slate-800 hover:bg-rose-600/60 font-bold text-sm transition">Forfeit</button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Victory Modal Overlay */}
            <AnimatePresence>
              {game.winner && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
                  <motion.div initial={{ scale: 0.8, y: 20 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center space-y-6 shadow-2xl">
                    <div className="w-20 h-20 mx-auto rounded-3xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
                      <Crown size={40} />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-3xl font-black uppercase tracking-tight" style={{ color: COLOR_THEMES[game.winner].primary }}>
                        {inOnline ? (iWon ? 'YOU WIN!' : `${winnerName || game.winner} WINS`) : `${(game.mode === 'LOCAL' ? seatNames[game.winner] : undefined) ?? game.winner} ${game.mode === 'LOCAL' ? 'WINS!' : 'VICTORY!'}`}
                      </h2>
                      <p className="text-xs text-slate-400">
                        {inOnline
                          ? (online.match?.result ? (iWon ? 'Great game! Your wallet has been updated.' : 'Better luck next time.') : 'Settling the match…')
                          : !careerMatch
                          ? 'Pass & Play match finished. Local games do not award career rewards.'
                          : humanWon
                            ? 'Match concluded. Rewards have been added to your career profile.'
                            : 'A bot took this one. The loss has been recorded. Rematch?'}
                      </p>
                    </div>

                    {inOnline && online.match && (
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex justify-around">
                        {online.match.bet > 0 ? (
                          <>
                            <div>
                              <p className="text-[10px] text-slate-500 uppercase font-bold">Net result</p>
                              <p className={`text-lg font-black ${iWon ? 'text-emerald-400' : 'text-rose-400'}`}>{iWon ? '+' : '-'}{online.match.bet.toLocaleString()}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-500 uppercase font-bold">Online wallet</p>
                              <p className="text-lg font-black text-amber-400">{(online.social?.me.coins ?? 0).toLocaleString()}</p>
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-slate-400">Friendly room match: no coins at stake.</p>
                        )}
                      </div>
                    )}

                    {inOnline && online.match?.result && !online.match.result.aborted && online.match.id !== friendPromptDone && (() => {
                      const soc = online.social;
                      const strangers = online.match.players.filter(p =>
                        p.id !== account?.id && !soc?.friends.some(f => f.id === p.id));
                      if (strangers.length === 0) return null;
                      return (
                        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 text-left">
                          <p className="text-xs font-bold text-slate-300">Enjoyed the game? Add {strangers.length > 1 ? 'players' : strangers[0].username} as a friend to play again later.</p>
                          {strangers.map(p => {
                            const sent = !!soc?.outgoing.some(o => o.id === p.id);
                            return (
                              <div key={p.id} className="flex items-center gap-3">
                                <Avatar id={p.id} name={p.username} av={p.av} size={32} />
                                <span className="flex-1 min-w-0 text-sm font-bold truncate">{p.username}</span>
                                <button
                                  onClick={() => online.friendRequest(p.username)}
                                  disabled={sent}
                                  className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-emerald-300 transition"
                                >
                                  {sent ? 'Request sent' : 'Add friend'}
                                </button>
                              </div>
                            );
                          })}
                          <button onClick={() => setFriendPromptDone(online.match?.id ?? null)} className="w-full py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-300 transition">No thanks</button>
                        </div>
                      );
                    })()}

                    {!inOnline && careerMatch && humanWon && (
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex justify-around">
                        {!account && (
                        <div>
                          <p className="text-[10px] text-slate-500 uppercase font-bold">Coins Earned</p>
                          <p className="text-lg font-black text-amber-400">+500</p>
                        </div>
                        )}
                        <div>
                          <p className="text-[10px] text-slate-500 uppercase font-bold">XP Gained</p>
                          <p className="text-lg font-black text-blue-400">+150 XP</p>
                        </div>
                      </div>
                    )}

                    {inOnline ? (
                      <button
                        onClick={() => { leaveOnlineMatch(); setCurrentScreen('ONLINE'); }}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-xs uppercase tracking-wider hover:brightness-110 transition"
                      >
                        Back to Online
                      </button>
                    ) : (
                    <div className="flex gap-3">
                      <button
                        onClick={() => initNewMatch(game.mode === 'LOCAL' ? 'LOCAL' : 'AI', game.difficulty, game.players.length, game.rules)}
                        className="flex-1 py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 font-black text-xs uppercase tracking-wider hover:brightness-110 transition"
                      >
                        Play Again
                      </button>
                      <button
                        onClick={() => setCurrentScreen('DASHBOARD')}
                        className="flex-1 py-4 rounded-2xl bg-slate-800 hover:bg-slate-700 font-black text-xs uppercase tracking-wider transition"
                      >
                        Dashboard
                      </button>
                    </div>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* ---------------- SCREEN 4: DAILY LUCKY WHEEL ---------------- */}
        {currentScreen === 'DAILY_SPIN' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-black">Daily Lucky Wheel</h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="relative w-64 h-64 mx-auto flex items-center justify-center">
              <motion.div
                initial={{ rotate: wheelRotation }}
                animate={{ rotate: wheelRotation }}
                transition={{ duration: spinningWheel ? 3 : 0, ease: [0.17, 0.67, 0.12, 1] }}
                className="w-full h-full rounded-full border-8 border-slate-800 shadow-2xl relative overflow-hidden"
                style={{
                  background: `conic-gradient(from 0deg, ${WHEEL_COLORS.map((c, i) => `${c} ${i * 90}deg ${(i + 1) * 90}deg`).join(', ')})`
                }}
              >
                {WHEEL_REWARDS.map((r, i) => (
                  <span
                    key={r.label}
                    className="absolute left-1/2 top-1/2 text-[10px] font-black text-white whitespace-nowrap drop-shadow"
                    style={{ transform: `translate(-50%, -50%) rotate(${i * 90 + 45}deg) translateY(-78px)` }}
                  >
                    {r.label}
                  </span>
                ))}
              </motion.div>
              <div className="absolute w-12 h-12 rounded-full bg-slate-900 border-4 border-white z-10 flex items-center justify-center font-black text-xs text-white">
                LUDO
              </div>
              <div className="absolute top-0 transform -translate-y-2 w-0 h-0 border-l-8 border-r-8 border-t-[16px] border-l-transparent border-r-transparent border-t-amber-400 z-20" />
            </div>

            {wheelReward && !spinningWheel && (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold text-sm">
                YOU WON {wheelReward.label}!
              </div>
            )}

            <button
              onClick={() => void handleSpinWheel()}
              disabled={spinningWheel || !spinReady}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 font-black text-sm uppercase tracking-wider text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {spinningWheel ? 'Spinning...' : spinReady ? 'Spin for Free Rewards' : `Come back in ${remainingText}`}
            </button>
          </motion.div>
        )}

        {/* ---------------- SCREEN 5: SHOP (real-money coins + skins) ---------------- */}
        {currentScreen === 'SHOP' && (
          <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-4xl space-y-8">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-black">Shop</h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-6 rounded-3xl bg-slate-900/80 border border-slate-800">
              <CoinStore online={online} onSignIn={() => setCurrentScreen('ONLINE')} />
            </div>

            <section className="space-y-4">
              <div>
                <h3 className="text-lg font-black flex items-center gap-2"><SwatchBook size={18} className="text-blue-400" /> Skins</h3>
                <p className="text-xs text-slate-400">Dice, pawns and boards. Skins are paid for with your coin wallet ({coinBalance.toLocaleString()} coins).</p>
              </div>

              {shopMessage && (
                <div className="px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300">{shopMessage}</div>
              )}

              {(['dice', 'tokens', 'board'] as const).map(slot => (
                <div key={slot} className="space-y-3">
                  <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">{slot === 'tokens' ? 'Pawns' : slot === 'board' ? 'Boards' : 'Dice'}</h4>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                    {SHOP_ITEMS.filter(i => i.slot === slot).map(item => {
                      const owned = userProfile.owned.includes(item.id);
                      const equipped = isEquipped(item);
                      const short = !owned && item.currency === 'coins' && coinBalance < item.price;
                      return (
                        <div key={item.id} className={`p-3 sm:p-4 rounded-3xl bg-slate-900 border space-y-3 ${equipped ? 'border-emerald-500/60' : 'border-slate-800'}`}>
                          <SkinPreview item={item} />
                          <div className="text-center">
                            <h3 className="font-bold text-sm">{item.title}</h3>
                          </div>
                          <button
                            onClick={() => void handleShopAction(item)}
                            disabled={equipped}
                            className={`w-full py-2.5 rounded-xl font-bold text-xs uppercase transition flex items-center justify-center gap-1.5 ${
                              equipped ? 'bg-emerald-600/25 text-emerald-300 cursor-default' : owned ? 'bg-blue-600 hover:bg-blue-500' : short ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 hover:brightness-110'
                            }`}
                          >
                            {equipped ? <><Check size={14} /> Equipped</> : owned ? 'Equip' : <>{short && <Lock size={12} />} {item.price.toLocaleString()} {item.currency}</>}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          </motion.div>
        )}

        {/* ---------------- SCREEN 6: LEADERBOARD ---------------- */}
        {currentScreen === 'LEADERBOARD' && (
          <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-black flex items-center gap-2">
                <Trophy className="text-amber-400" /> Global Season Leaderboard
              </h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="space-y-3">
              {boardError && (
                <p className="text-xs text-slate-400 p-4 rounded-2xl bg-slate-950 border border-slate-800">
                  The global leaderboard needs the online server and could not be reached right now. Try again in a minute.
                </p>
              )}
              {!boardError && board === null && <p className="text-xs text-slate-500 p-4">Loading…</p>}
              {board !== null && board.length === 0 && (
                <p className="text-xs text-slate-400 p-4 rounded-2xl bg-slate-950 border border-slate-800">No ranked online matches yet. Win a challenge to be the first on the board!</p>
              )}
              {board?.map((item, i) => {
                const you = account?.username.toLowerCase() === item.username.toLowerCase();
                return (
                  <div key={item.username} className={`p-3 sm:p-4 rounded-2xl bg-slate-950 border flex items-center justify-between gap-3 ${you ? 'border-blue-500/50' : 'border-slate-800/80'}`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 shrink-0 font-black text-amber-400 text-lg">#{i + 1}</span>
                      <Avatar id={item.id} name={item.username} av={item.av} size={36} />
                      <h4 className="font-bold text-sm text-slate-200 truncate">{item.username}{you ? ' (You)' : ''}</h4>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-black text-sm text-blue-400">{item.wins} Wins</span>
                      <p className="text-[10px] text-slate-500">{item.losses} losses</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* ---------------- SCREEN 7: CAREER PROFILE ---------------- */}
        {currentScreen === 'PROFILE' && (
          <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-black">Player Career Stats</h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="flex items-center gap-4 sm:gap-6 p-4 sm:p-6 rounded-2xl bg-slate-950 border border-slate-800">
              <Avatar id={account?.id} name={displayName} av={account?.av ?? 0} size={80} className="!rounded-2xl border-2 !border-blue-500 w-16 h-16 sm:w-20 sm:h-20" />
              <div className="flex-1 min-w-0">
                <h3 className="text-2xl font-black truncate">{displayName}</h3>
                <p className="text-[11px] text-slate-500 font-bold uppercase">{account ? 'Online account' : 'Guest · offline profile'}</p>
                <p className="text-xs text-blue-400 font-bold uppercase mt-0.5">{rank} • Level {level}</p>
                <p className="text-xs text-slate-500 mt-1">{userProfile.xp} XP accumulated</p>
                <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full" style={{ width: `${progressPct}%` }} />
                </div>
              </div>
            </div>

            {account ? (
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <input ref={pictureInputRef} type="file" accept="image/*" className="hidden"
                    onChange={async e => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try { await online.setAvatar(await fileToAvatar(f)); } catch (err) { online.notify(err instanceof Error ? err.message : 'Could not use that image.', 'bad'); }
                    }} />
                  <button onClick={() => pictureInputRef.current?.click()} className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold flex items-center gap-2 transition">
                    <Camera size={14} /> {account.av > 0 ? 'Change picture' : 'Add picture'}
                  </button>
                  {account.av > 0 && (
                    <button onClick={() => { void online.setAvatar(''); }} className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-2 transition">
                      <Trash2 size={14} /> Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div><p className="text-[10px] text-slate-500 uppercase font-bold">Online wins</p><p className="text-lg font-black text-emerald-400">{account.wins}</p></div>
                  <div><p className="text-[10px] text-slate-500 uppercase font-bold">Online losses</p><p className="text-lg font-black text-rose-400">{account.losses}</p></div>
                  <div><p className="text-[10px] text-slate-500 uppercase font-bold">Online coins</p><p className="text-lg font-black text-amber-400">{account.coins.toLocaleString()}</p></div>
                </div>
              </div>
            ) : (
              <button onClick={() => setCurrentScreen('ONLINE')} className="w-full p-4 rounded-2xl bg-purple-600/15 border border-purple-500/30 text-left hover:bg-purple-600/25 transition">
                <p className="font-bold text-sm text-purple-200">Create your online account</p>
                <p className="text-xs text-slate-400 mt-0.5">Your own name and profile picture, friends, and coin-bet challenges.</p>
              </button>
            )}

            <p className="text-[11px] font-bold uppercase text-slate-500 -mb-3">Offline progress (this device)</p>
            <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                <p className="text-[10px] text-slate-500 uppercase font-bold">Total Matches</p>
                <p className="text-2xl font-black text-white">{userProfile.wins + userProfile.losses}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                <p className="text-[10px] text-slate-500 uppercase font-bold">Victories</p>
                <p className="text-2xl font-black text-emerald-400">{userProfile.wins}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                <p className="text-[10px] text-slate-500 uppercase font-bold">Win Rate</p>
                <p className="text-2xl font-black text-blue-400">
                  {Math.round((userProfile.wins / (userProfile.wins + userProfile.losses || 1)) * 100)}%
                </p>
              </div>
            </div>
          </motion.div>
        )}

        {/* ---------------- SCREEN 8: SYSTEM DOCS & ARCHITECTURE ---------------- */}
        {currentScreen === 'DOCS' && (
          <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6 text-slate-300">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-black text-white flex items-center gap-2">
                <FileText className="text-blue-400" /> Technical System Architecture
              </h2>
              <button onClick={() => setCurrentScreen('DASHBOARD')} aria-label="Back" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400">
                <ArrowLeft size={18} />
              </button>
            </div>

            <div className="space-y-4 text-xs leading-relaxed overflow-y-auto max-h-[500px] pr-2">
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <h3 className="font-bold text-blue-400 text-sm">1. Match engine</h3>
                <p>
                  A single reducer owns the whole match (roll, select, move, capture, pass). It is pure, so every rule can be tested without the UI. Sounds and timers live in effects that react to its state.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <h3 className="font-bold text-amber-400 text-sm">2. AI heuristics</h3>
                <p>
                  Bots score every legal move on finishing, entering the home column, captures, safe cells, threat from opponents within six cells, and progress. Easy picks at random.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <h3 className="font-bold text-emerald-400 text-sm">3. Online play</h3>
                <p>
                  Online mode talks to ludo_server.js over a WebSocket. The server runs the same reducer as this app, rolls the dice, validates every move and holds all coin balances. Bets are escrowed when a challenge is accepted and the winner receives the pot. A dropped player has 45 seconds to reconnect before the match counts as a forfeit.
                </p>
              </div>
            </div>
          </motion.div>
        )}

      </main>

      {/* Bottom Floating Navigation Toolbar */}
      <footer className={`sticky bottom-0 z-40 bg-slate-900/90 backdrop-blur-xl border-t border-slate-800 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] ${currentScreen === 'GAME' ? 'hidden md:block' : ''}`}>
        <div className="max-w-md mx-auto flex items-center justify-around">
          {navBtn('DASHBOARD', 'Home', <LayoutGrid size={18} />)}
          {navBtn('ONLINE', 'Online', <Globe size={18} />)}
          {navBtn('SHOP', 'Shop', <ShoppingBag size={18} />)}
          {navBtn('LEADERBOARD', 'Ranks', <Trophy size={18} />)}
          {navBtn('DOCS', 'Docs', <FileText size={18} />)}
        </div>
      </footer>

    </div>
  );
}

// Helper SVG Currency Icons
function CoinsIcon() {
  return (
    <svg className="w-4 h-4 text-amber-400" fill="currentColor" viewBox="0 0 20 20">
      <path d="M10 2a8 8 0 100 16 8 8 0 000-16zM8 7a1 1 0 011-1h2a1 1 0 110 2H9v1h2a2 2 0 010 4H9v1a1 1 0 11-2 0v-1H6a1 1 0 110-2h2V9H6a1 1 0 010-2h2V7z" />
    </svg>
  );
}

function GemIcon() {
  return (
    <svg className="w-4 h-4 text-cyan-400" fill="currentColor" viewBox="0 0 20 20">
      <path d="M10 2l6 4-6 12-6-12 6-4z" />
    </svg>
  );
}

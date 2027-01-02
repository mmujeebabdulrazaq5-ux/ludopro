import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Users, Palette, Settings as Cog, ShieldCheck, Play, Star, Crown, Pencil, RotateCw, UserRound } from 'lucide-react';
import { ALL_COLORS, COLOR_THEMES } from './shared/ludo_engine';
import type { Color, Difficulty, HouseRules } from './shared/ludo_engine';

/* ============================================================================
   Shared "neon" look for the set-up screens and the lucky wheel
============================================================================ */
const PANEL_STYLE: React.CSSProperties = {
  background: 'linear-gradient(180deg, #17125a 0%, #0c0936 38%, #070621 100%)',
  boxShadow: '0 0 0 1px rgba(129,140,248,0.35), 0 0 42px rgba(99,102,241,0.28), inset 0 0 40px rgba(79,70,229,0.12)'
};

const Panel: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
    className={`relative w-full rounded-[1.9rem] border border-indigo-400/40 ${className}`}
    style={PANEL_STYLE}
  >
    {children}
  </motion.div>
);

const Title: React.FC<{ first: string; second: string; sub: string; onBack: () => void; art?: React.ReactNode; artWidth?: string }> = ({ first, second, sub, onBack, art, artWidth = '112px' }) => (
  <div className="relative flex items-start gap-3 px-5 pt-5 pb-3" style={{ minHeight: 112 }}>
    {art && <div className="relative shrink-0" style={{ width: artWidth }}>{art}</div>}
    <div className="flex-1 min-w-0 pt-2">
      <h2 className="text-[1.65rem] sm:text-3xl font-black leading-tight">
        {first} <span className="bg-gradient-to-r from-violet-400 to-fuchsia-500 bg-clip-text text-transparent">{second}</span>
      </h2>
      <p className="text-sm text-slate-300 mt-0.5">{sub}</p>
    </div>
    <button onClick={onBack} aria-label="Back" className="shrink-0 w-10 h-10 rounded-full border border-indigo-300/50 bg-indigo-950/70 text-white flex items-center justify-center hover:bg-indigo-800/70 transition shadow-[0_0_14px_rgba(129,140,248,0.5)]">
      <ArrowLeft size={18} />
    </button>
  </div>
);

const Section: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({ icon, title, children }) => (
  <section className="space-y-3">
    <h3 className="flex items-center gap-2.5 text-[15px] font-black text-slate-50"><span className="text-slate-200">{icon}</span>{title}</h3>
    {children}
  </section>
);

const pill = (on: boolean) =>
  `flex-1 py-3 rounded-2xl text-sm font-black flex items-center justify-center gap-1.5 border transition ${
    on
      ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 border-violet-200/70 text-white shadow-[0_0_18px_rgba(168,85,247,0.75)]'
      : 'bg-indigo-950/70 border-indigo-300/20 text-slate-200 hover:bg-indigo-900/70'
  }`;

const PlayersPills: React.FC<{ value: number; onPick: (n: number) => void }> = ({ value, onPick }) => (
  <div className="flex gap-2.5">
    {[2, 3, 4].map(n => (
      <button key={n} onClick={() => onPick(n)} className={pill(value === n)} aria-pressed={value === n}>
        {value === n && <Users size={16} />} {n} Players
      </button>
    ))}
  </div>
);

const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button
    role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
    className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${on ? 'bg-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.8)]' : 'bg-slate-600'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);

const RuleRow: React.FC<{ label: string; on: boolean; onChange: (v: boolean) => void }> = ({ label, on, onChange }) => (
  <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border border-indigo-300/20 bg-indigo-950/50">
    <span className="text-[13px] leading-snug text-slate-100">{label}</span>
    <Toggle on={on} onChange={onChange} label={label} />
  </div>
);

const Rules: React.FC<{ rules: HouseRules; onChange: (r: HouseRules) => void }> = ({ rules, onChange }) => (
  <Section icon={<ShieldCheck size={20} className="text-emerald-400" />} title="Custom House Rules Config">
    <div className="space-y-2">
      <RuleRow label="Capture an opponent before entering the home column" on={rules.captureRequired} onChange={v => onChange({ ...rules, captureRequired: v })} />
      <RuleRow label="No Triple Six Penalty (Keep Turns)" on={rules.noTripleSixRule} onChange={v => onChange({ ...rules, noTripleSixRule: v })} />
      <RuleRow label="Fast Mode (faster dice, bots and token movement)" on={rules.fastMode} onChange={v => onChange({ ...rules, fastMode: v })} />
    </div>
  </Section>
);

const PlayButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    onClick={onClick}
    className="w-full py-4 rounded-full border border-cyan-300/60 bg-gradient-to-r from-violet-600 via-indigo-600 to-fuchsia-600 font-black text-base uppercase tracking-wide flex items-center justify-center gap-3 shadow-[0_0_28px_rgba(124,58,237,0.75)] hover:brightness-110 active:scale-[0.99] transition"
  >
    <Play size={20} fill="white" /> Play match
  </button>
);

const Dot: React.FC<{ color: Color; selected: boolean; onClick: () => void; size?: number }> = ({ color, selected, onClick, size = 44 }) => {
  const t = COLOR_THEMES[color];
  return (
    <button
      type="button" role="radio" aria-checked={selected} aria-label={color} onClick={onClick}
      className="rounded-full flex items-center justify-center transition active:scale-95"
      style={{
        width: size, height: size,
        background: `radial-gradient(circle at 35% 30%, ${t.light}, ${t.primary} 60%, ${t.secondary})`,
        boxShadow: selected ? `0 0 0 3px #0c0936, 0 0 0 5px #e879f9, 0 0 16px ${t.primary}` : `0 0 8px ${t.primary}66`
      }}
    >
      {selected && <span className="text-white font-black drop-shadow" style={{ fontSize: size * 0.5 }}>✓</span>}
    </button>
  );
};

const Pawn: React.FC<{ color: Color }> = ({ color }) => {
  const t = COLOR_THEMES[color];
  const id = `pawn-${color}`;
  return (
    <svg width="26" height="34" viewBox="0 0 26 34" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={t.secondary} /><stop offset="0.45" stopColor={t.light} /><stop offset="1" stopColor={t.secondary} />
        </linearGradient>
      </defs>
      <ellipse cx="13" cy="30" rx="11" ry="3.5" fill={t.secondary} />
      <path d="M4 30 Q5 17 10 14 H16 Q21 17 22 30 Z" fill={`url(#${id})`} />
      <circle cx="13" cy="8.5" r="6.5" fill={`url(#${id})`} />
      <circle cx="10.8" cy="6.3" r="1.8" fill="#fff" opacity="0.65" />
    </svg>
  );
};

/* ============================================================================
   SET-UP SCREEN (Computer mode and Pass & Play)
============================================================================ */
export interface SetupProps {
  mode: 'AI' | 'LOCAL';
  aiPlayerCount: number; setAiPlayerCount: (n: number) => void;
  aiColor: Color; setAiColor: (c: Color) => void;
  difficulty: Difficulty; setDifficulty: (d: Difficulty) => void;
  playerCount: number; setPlayerCount: (n: number) => void;
  seats: { color: Color; name: string }[];
  setSeatName: (i: number, name: string) => void;
  pickSeatColor: (i: number, c: Color) => void;
  rules: HouseRules; setRules: (r: HouseRules) => void;
  onBack: () => void; onPlay: () => void;
}

const DIFFS: { id: Difficulty; label: string; icon?: React.ReactNode }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard', icon: <Star size={15} fill="currentColor" /> },
  { id: 'expert', label: 'Expert', icon: <Crown size={15} /> }
];

export const SetupScreen: React.FC<SetupProps> = (p) => {
  const ai = p.mode === 'AI';
  const nameRefs = useRef<(HTMLInputElement | null)[]>([]);
  return (
    <Panel className="max-w-xl">
      <Title
        first={ai ? 'Computer' : 'Pass &'} second={ai ? 'Mode' : 'Play'}
        sub={ai ? 'Play against smart bots' : 'Play with your friends'}
        onBack={p.onBack}
        artWidth={ai ? '104px' : '96px'}
        art={
          <img
            src={ai ? '/ui/robot.webp' : '/ui/pawns.webp'} alt="" draggable={false}
            className="absolute left-0 select-none pointer-events-none drop-shadow-[0_8px_12px_rgba(0,0,0,0.5)]"
            style={ai ? { width: 112, top: -34 } : { width: 100, top: -18 }}
          />
        }
      />
      <div className="mx-3 mb-3 rounded-[1.5rem] border border-indigo-400/30 bg-[#070621]/80 p-4 sm:p-5 space-y-6">
        {ai ? (
          <>
            <Section icon={<Users size={20} />} title="How many players?">
              <PlayersPills value={p.aiPlayerCount} onPick={p.setAiPlayerCount} />
              <p className="text-xs text-slate-400">You + {p.aiPlayerCount - 1} bot{p.aiPlayerCount - 1 > 1 ? 's' : ''}</p>
            </Section>

            <Section icon={<Palette size={20} />} title="Your colour">
              <div className="flex items-center gap-4 px-1" role="radiogroup" aria-label="Your colour">
                {ALL_COLORS.map(c => <Dot key={c} color={c} selected={p.aiColor === c} onClick={() => p.setAiColor(c)} size={50} />)}
              </div>
            </Section>

            <Section icon={<Cog size={20} />} title="Difficulty">
              <div className="grid grid-cols-4 gap-2">
                {DIFFS.map(d => {
                  const on = p.difficulty === d.id;
                  return (
                    <button
                      key={d.id} onClick={() => p.setDifficulty(d.id)} aria-pressed={on}
                      className={`py-3 rounded-2xl text-[12px] sm:text-[13px] font-black uppercase flex items-center justify-center gap-1 border transition ${
                        on ? 'bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 border-amber-100/80 shadow-[0_0_16px_rgba(251,146,60,0.8)]'
                           : 'bg-indigo-950/70 border-indigo-300/20 text-slate-100 hover:bg-indigo-900/70'
                      }`}
                    >
                      {d.icon}{d.label}
                    </button>
                  );
                })}
              </div>
            </Section>
          </>
        ) : (
          <>
            <Section icon={<Users size={20} />} title="Players">
              <PlayersPills value={p.playerCount} onPick={p.setPlayerCount} />
            </Section>

            <Section icon={<Pencil size={19} />} title="Names and colours">
              <p className="text-xs text-slate-400 -mt-1">Type a name and tap a colour. Pick a colour that is taken and the two players swap.</p>
              <div className="space-y-2">
                {p.seats.slice(0, p.playerCount).map((row, i) => (
                  <div key={i} className="flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-2xl border border-indigo-300/20 bg-indigo-950/50">
                    <Pawn color={row.color} />
                    <input
                      ref={el => { nameRefs.current[i] = el; }}
                      value={row.name}
                      onChange={e => p.setSeatName(i, e.target.value.slice(0, 14))}
                      onFocus={e => e.target.select()}
                      maxLength={14}
                      placeholder={`Player ${i + 1}`}
                      aria-label={`Name of player ${i + 1}`}
                      className="flex-1 min-w-0 bg-transparent text-[15px] font-bold focus:outline-none placeholder:text-slate-500"
                    />
                    <div className="flex items-center gap-2" role="radiogroup" aria-label={`Colour of player ${i + 1}`}>
                      {ALL_COLORS.map(c => <Dot key={c} color={c} selected={row.color === c} onClick={() => p.pickSeatColor(i, c)} size={26} />)}
                    </div>
                    <button onClick={() => nameRefs.current[i]?.focus()} aria-label="Edit name" className="shrink-0 w-8 h-8 rounded-full border border-indigo-300/30 bg-indigo-900/60 text-slate-200 flex items-center justify-center">
                      <Pencil size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </Section>
          </>
        )}

        <Rules rules={p.rules} onChange={p.setRules} />
        <PlayButton onClick={p.onPlay} />
      </div>
    </Panel>
  );
};

/* ============================================================================
   DAILY LUCKY WHEEL (coins only)
============================================================================ */
export interface WheelPrize { amount: number; label: string }

const SEG_COLORS = ['#ef4444', '#7c3aed', '#2563eb', '#f59e0b', '#16a34a', '#db2777', '#0891b2', '#ea580c'];
const pt = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [200 + r * Math.sin(a), 200 - r * Math.cos(a)];
};

const Gift: React.FC = () => (
  <svg viewBox="0 0 80 80" width="84" height="84" aria-hidden="true">
    <defs>
      <linearGradient id="gf-box" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e879f9" /><stop offset="1" stopColor="#7c3aed" /></linearGradient>
      <linearGradient id="gf-rib" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#f59e0b" /></linearGradient>
    </defs>
    <rect x="12" y="34" width="56" height="38" rx="5" fill="url(#gf-box)" />
    <rect x="8" y="26" width="64" height="14" rx="4" fill="#c026d3" />
    <rect x="35" y="26" width="10" height="46" fill="url(#gf-rib)" />
    <path d="M40 26 C28 6 12 14 22 24 C26 28 36 27 40 26 Z" fill="url(#gf-rib)" />
    <path d="M40 26 C52 6 68 14 58 24 C54 28 44 27 40 26 Z" fill="url(#gf-rib)" />
    <circle cx="40" cy="26" r="5" fill="#fbbf24" />
  </svg>
);

export interface WheelProps {
  prizes: WheelPrize[];
  rotation: number;
  spinning: boolean;
  spinReady: boolean;
  remainingText: string;
  reward: WheelPrize | null;
  onSpin: () => void;
  onBack: () => void;
}

export const WheelScreen: React.FC<WheelProps> = ({ prizes, rotation, spinning, spinReady, remainingText, reward, onSpin, onBack }) => {
  const n = prizes.length;
  const seg = 360 / n;
  return (
    <Panel className="max-w-md overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(60% 40% at 50% 62%, rgba(168,85,247,0.35), transparent 70%)' }} />
      <div className="relative flex items-start gap-3 px-5 pt-5">
        <div className="shrink-0 -mt-1"><Gift /></div>
        <div className="flex-1 min-w-0 pt-1">
          <h2 className="text-[1.6rem] font-black leading-tight">
            Daily Lucky <br /><span className="bg-gradient-to-r from-violet-400 to-fuchsia-500 bg-clip-text text-transparent">Wheel</span>
          </h2>
          <p className="text-[13px] text-slate-300 mt-1">Spin &amp; win free coins every day!</p>
        </div>
        <button onClick={onBack} aria-label="Back" className="shrink-0 w-10 h-10 rounded-full border border-indigo-300/50 bg-indigo-950/70 text-white flex items-center justify-center hover:bg-indigo-800/70 transition shadow-[0_0_14px_rgba(129,140,248,0.5)]">
          <ArrowLeft size={18} />
        </button>
      </div>

      <div className="relative px-5 pt-5 pb-3">
        <div className="relative mx-auto w-[300px] h-[300px] sm:w-[340px] sm:h-[340px]">
          <img src="/ui/coin.webp" alt="" className="absolute -left-3 bottom-2 w-11 rotate-[-18deg] drop-shadow-lg pointer-events-none" />
          <img src="/ui/coin.webp" alt="" className="absolute -right-2 bottom-10 w-8 rotate-[14deg] drop-shadow-lg pointer-events-none" />
          <img src="/ui/gem.webp" alt="" className="absolute -right-4 top-10 w-10 drop-shadow-lg pointer-events-none" />
          <img src="/ui/gem.webp" alt="" className="absolute -left-4 top-16 w-7 rotate-[-12deg] drop-shadow-lg pointer-events-none" />

          {/* gold rim with lights (does not spin) */}
          <svg viewBox="0 0 400 400" className="absolute inset-0 w-full h-full" aria-hidden="true">
            <defs>
              <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#f5a623" /><stop offset="1" stopColor="#a35a06" /></linearGradient>
            </defs>
            <circle cx="200" cy="200" r="198" fill="url(#rim)" />
            <circle cx="200" cy="200" r="170" fill="#24104f" />
            {Array.from({ length: 24 }).map((_, i) => {
              const [x, y] = pt(184, i * 15);
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r="9" fill="#fff7c2" opacity="0.35" />
                  <circle cx={x} cy={y} r="5" fill={i % 2 ? '#ffffff' : '#fde047'} />
                </g>
              );
            })}
          </svg>

          {/* the wheel itself (spins) */}
          <motion.div
            initial={{ rotate: rotation }} animate={{ rotate: rotation }}
            transition={{ duration: spinning ? 4 : 0, ease: [0.17, 0.67, 0.12, 1] }}
            className="absolute inset-0"
          >
            <svg viewBox="0 0 400 400" className="w-full h-full" role="img" aria-label={`Wheel with prizes ${prizes.map(p => p.label).join(', ')}`}>
              <defs>
                <radialGradient id="gloss" cx="0.5" cy="0.35" r="0.7"><stop offset="0" stopColor="#fff" stopOpacity="0.35" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
              </defs>
              {prizes.map((pz, i) => {
                const [x1, y1] = pt(164, i * seg);
                const [x2, y2] = pt(164, (i + 1) * seg);
                const mid = i * seg + seg / 2;
                const big = pz.amount >= 1000;
                return (
                  <g key={i}>
                    <path d={`M200 200 L${x1} ${y1} A164 164 0 0 1 ${x2} ${y2} Z`} fill={SEG_COLORS[i % SEG_COLORS.length]} stroke="rgba(255,255,255,0.55)" strokeWidth="2" />
                    <g transform={`rotate(${mid} 200 200)`}>
                      <image href="/ui/coin.webp" x="184" y="48" width="32" height="34" />
                      <text
                        x="200" y="122" textAnchor="middle" fontWeight="900" fontSize={big ? 25 : 30}
                        fill="#fff" stroke="#1e1147" strokeWidth="5" paintOrder="stroke" strokeLinejoin="round"
                        style={{ fontFamily: 'inherit' }}
                      >
                        {pz.amount}
                      </text>
                    </g>
                  </g>
                );
              })}
              <circle cx="200" cy="200" r="164" fill="url(#gloss)" />
            </svg>
          </motion.div>

          {/* centre badge + pointer (do not spin) */}
          <svg viewBox="0 0 400 400" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
            <defs>
              <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="1" stopColor="#e39a12" /></linearGradient>
            </defs>
            <circle cx="200" cy="200" r="50" fill="url(#gold)" />
            <circle cx="200" cy="200" r="41" fill="#3b0f86" />
            <circle cx="200" cy="200" r="41" fill="none" stroke="#a78bfa" strokeWidth="2" />
            <path d="M178 186 L184 172 L192 182 L200 168 L208 182 L216 172 L222 186 Z" fill="url(#gold)" />
            <text x="200" y="214" textAnchor="middle" fontWeight="900" fontSize="22" fill="#fff" style={{ fontFamily: 'inherit' }}>LUDO</text>
            <path d="M200 54 L181 22 A22 22 0 1 1 219 22 Z" fill="url(#gold)" stroke="#a35a06" strokeWidth="2" />
            <circle cx="200" cy="22" r="7" fill="#fff7c2" opacity="0.9" />
          </svg>
        </div>
      </div>

      <div className="relative px-5 pb-5 space-y-3">
        {reward && !spinning && (
          <div className={`p-3.5 rounded-2xl border text-center font-black text-sm ${reward.amount > 0 ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-300' : 'bg-slate-500/10 border-slate-400/30 text-slate-300'}`}>
            {reward.amount > 0 ? <>YOU WON {reward.amount.toLocaleString()} COINS!</> : <>No coins this time. Try again tomorrow!</>}
          </div>
        )}
        <button
          onClick={onSpin}
          disabled={spinning || !spinReady}
          className="w-full py-4 rounded-2xl border border-amber-100/70 bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 font-black text-base uppercase tracking-wide flex items-center justify-center gap-2.5 shadow-[0_0_24px_rgba(251,146,60,0.6)] hover:brightness-110 transition disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <RotateCw size={20} className={spinning ? 'animate-spin' : ''} />
          {spinning ? 'Spinning...' : spinReady ? 'Spin now' : `Come back in ${remainingText}`}
        </button>
        <p className="text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5"><UserRound size={12} /> One free spin every 24 hours. Prizes from 0 to 1,000 coins.</p>
      </div>
    </Panel>
  );
};

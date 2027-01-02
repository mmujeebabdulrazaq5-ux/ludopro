import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Play, Users, Bot, Gift, Globe, RotateCw, ChevronRight, Flame } from 'lucide-react';

interface HomeProps {
  matchInProgress: boolean;
  onResume: () => void;
  onPlayOnline: () => void;
  onPassPlay: () => void;
  onComputer: () => void;
  onWheel: () => void;
  spinLabel: string;
  onlineLine: string;
  signedIn: boolean;
}

type Tone = 'amber' | 'green' | 'blue' | 'violet';
const BTN: Record<Tone, string> = {
  amber: 'from-amber-300 to-orange-500 text-slate-950',
  green: 'from-lime-300 to-green-500 text-slate-950',
  blue: 'from-sky-300 to-blue-500 text-slate-950',
  violet: 'from-violet-500 to-fuchsia-600 text-white'
};
const ICON_BG: Record<Tone, string> = {
  amber: 'from-violet-500 to-indigo-600',
  green: 'from-green-400 to-emerald-600',
  blue: 'from-blue-400 to-indigo-600',
  violet: 'from-violet-500 to-indigo-600'
};

const ModeCard: React.FC<{
  bg: string; art: string; tone: Tone; icon: React.ReactNode; title: string; desc: string; cta: string;
  onClick: () => void; artClass?: string; extra?: React.ReactNode;
}> = ({ bg, art, tone, icon, title, desc, cta, onClick, artClass = '', extra }) => (
  <motion.div whileTap={{ scale: 0.985 }} className="relative rounded-[1.7rem] shadow-xl shadow-black/50 min-h-[170px]">
    {/* background picture of the mode */}
    <div className="absolute inset-0 rounded-[1.7rem] overflow-hidden border border-white/15">
      <img src={bg} alt="" draggable={false} className="w-full h-full object-cover select-none" />
      <div className="absolute inset-0 bg-gradient-to-r from-black/0 via-black/20 to-black/55" />
    </div>
    <div className="relative flex items-center gap-3 p-3.5 sm:p-4 h-full">
      <div className="w-[38%] shrink-0 flex items-center justify-center">
        <img src={art} alt="" loading="lazy" draggable={false} className={`w-full h-auto select-none pointer-events-none drop-shadow-[0_10px_14px_rgba(0,0,0,0.45)] ${artClass}`} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br ${ICON_BG[tone]} border border-white/25 flex items-center justify-center text-white shadow-lg`}>{icon}</span>
          <h3 className="text-[1.08rem] sm:text-xl font-black leading-tight drop-shadow">{title}</h3>
        </div>
        {desc && <p className="text-[13px] leading-snug text-slate-100/90">{desc}</p>}
        {extra}
        <button
          onClick={onClick}
          className={`mt-0.5 w-full py-3 rounded-xl bg-gradient-to-r ${BTN[tone]} border border-white/30 font-black text-[13px] uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg hover:brightness-110 active:brightness-95 transition relative`}
        >
          <Play size={15} fill="currentColor" /> {cta}
          <ChevronRight size={18} className="absolute right-3 opacity-70" />
        </button>
      </div>
    </div>
  </motion.div>
);

/** the crown board with a neon halo behind it */
const HeroBoard: React.FC = () => {
  const reduce = useReducedMotion();
  return (
    <div className="relative justify-self-end w-full max-w-[520px] aspect-[6/5]">
      {/* soft purple-blue glow */}
      <div aria-hidden="true" className="absolute inset-[-10%] rounded-full blur-2xl"
        style={{ background: 'radial-gradient(closest-side, rgba(168,85,247,0.6), rgba(59,130,246,0.3) 55%, transparent 80%)' }} />
      {/* neon rings on the floor */}
      <div aria-hidden="true" className="absolute left-1/2 -translate-x-1/2 bottom-[4%] w-[100%] h-[40%] rounded-[50%] border-2 border-fuchsia-400/70 shadow-[0_0_22px_rgba(217,70,239,0.85),inset_0_0_20px_rgba(217,70,239,0.35)]" />
      <div aria-hidden="true" className="absolute left-1/2 -translate-x-1/2 bottom-[9%] w-[86%] h-[30%] rounded-[50%] border-2 border-cyan-300/80 shadow-[0_0_20px_rgba(34,211,238,0.9),inset_0_0_18px_rgba(34,211,238,0.4)]" />
      {/* sparkles */}
      <span aria-hidden="true" className="absolute left-[6%] top-[22%] w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_10px_3px_rgba(34,211,238,0.9)] animate-pulse" />
      <span aria-hidden="true" className="absolute right-[4%] top-[34%] w-1.5 h-1.5 rounded-full bg-fuchsia-300 shadow-[0_0_10px_3px_rgba(217,70,239,0.9)] animate-pulse" />
      <span aria-hidden="true" className="absolute right-[18%] top-[6%] w-2 h-2 rounded-full bg-white shadow-[0_0_10px_3px_rgba(255,255,255,0.8)] animate-pulse" />
      <motion.img
        src="/ui/board-crown.webp" alt="" draggable={false}
        animate={reduce ? undefined : { y: [0, -7, 0] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        className="relative w-full h-auto select-none pointer-events-none drop-shadow-[0_16px_24px_rgba(0,0,0,0.55)]"
      />
    </div>
  );
};

export const HomeScreen: React.FC<HomeProps> = ({
  matchInProgress, onResume, onPlayOnline, onPassPlay, onComputer, onWheel, spinLabel, onlineLine, signedIn
}) => (
  <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="relative w-full max-w-5xl space-y-5">
    <div aria-hidden="true" className="pointer-events-none absolute -z-10 inset-x-[-20%] -top-24 h-[560px]"
      style={{ background: 'radial-gradient(45% 55% at 75% 25%, rgba(124,58,237,0.38), transparent 70%), radial-gradient(40% 45% at 15% 55%, rgba(37,99,235,0.28), transparent 70%)' }} />

    {matchInProgress && (
      <button
        onClick={onResume}
        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 text-slate-950 font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-500/25 hover:brightness-110 transition flex items-center justify-center gap-2"
      >
        <RotateCw size={18} /> Resume match
      </button>
    )}

    {/* hero */}
    <section className="relative space-y-4">
      <div className="grid grid-cols-[0.85fr_1.15fr] sm:grid-cols-2 items-center gap-1 sm:gap-8 overflow-hidden">
        <div className="space-y-3 min-w-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-950/70 px-3 py-1.5 text-xs font-bold text-slate-100">
            <span className="w-2 h-2 rounded-full bg-emerald-400" /> Season 4 is live <Flame size={14} className="text-orange-400" />
          </span>
          <h2 className="text-[1.65rem] sm:text-5xl lg:text-6xl font-black italic leading-[1.04] tracking-tight">
            DOMINATE THE <br />
            <span className="bg-gradient-to-r from-green-300 via-emerald-400 to-green-500 bg-clip-text text-transparent">GLOBAL BOARD</span>
          </h2>
        </div>
        <HeroBoard />
      </div>
      <p className="text-[13px] sm:text-sm text-slate-300 leading-snug max-w-xl">
        Play real Ludo rules with smooth token movement, smart AI bots, private room codes, and customizable rule configurations.
      </p>
      <div className="flex flex-wrap gap-3 pt-1">
        <button
          onClick={onPlayOnline}
          className="flex-1 min-w-[150px] py-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 border border-violet-300/30 font-black text-sm uppercase tracking-wide shadow-lg shadow-violet-600/30 hover:brightness-110 transition flex items-center justify-center gap-2 relative"
        >
          <Play size={17} fill="white" /> Play online <ChevronRight size={18} className="absolute right-3 opacity-80" />
        </button>
        <button
          onClick={onPassPlay}
          className="flex-1 min-w-[150px] py-4 rounded-2xl bg-indigo-950/60 border border-indigo-300/30 font-black text-sm uppercase tracking-wide hover:bg-indigo-900/60 transition flex items-center justify-center gap-2"
        >
          <Users size={18} /> Pass &amp; play
        </button>
      </div>
    </section>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-3">
      <ModeCard
        bg="/ui/bg-computer.webp" art="/ui/robot.webp" tone="amber" icon={<Bot size={20} />} artClass="scale-[1.12] -mt-5"
        title="Computer Mode" desc="Play against smart bots. Choose how many players, your colour and difficulty level."
        cta="Set up & play" onClick={onComputer}
      />
      <ModeCard
        bg="/ui/bg-pass.webp" art="/ui/pawns.webp" tone="green" icon={<Users size={20} />}
        title="Pass & Play" desc="2 to 4 friends on one phone. Everyone types a name and picks a colour."
        cta="Set up & play" onClick={onPassPlay}
      />
      <ModeCard
        bg="/ui/bg-online.webp" art="/ui/online.webp" tone="violet" icon={<Globe size={20} />}
        title="Online Rooms, Friends & Bet Challenges"
        desc={signedIn ? '' : 'Add friends, see who is online, and challenge anyone for coins.'}
        extra={signedIn ? <p className="text-[12px] text-slate-100 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />{onlineLine}</p> : undefined}
        cta="Open online" onClick={onPlayOnline}
      />
      <ModeCard
        bg="/ui/bg-wheel.webp" art="/ui/wheel.webp" tone="blue" icon={<Gift size={20} />}
        title="Daily Lucky Wheel" desc="Spin the wheel once every 24 hours and win free coins, from 0 up to 1,000."
        cta={spinLabel} onClick={onWheel}
      />
    </div>
  </motion.div>
);

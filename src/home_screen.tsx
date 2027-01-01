import React from 'react';
import { motion } from 'framer-motion';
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
const TONES: Record<Tone, { btn: string; icon: string; glow: string }> = {
  amber: { btn: 'from-amber-300 to-orange-500 text-slate-950', icon: 'from-violet-500 to-indigo-600', glow: 'rgba(251,146,60,0.18)' },
  green: { btn: 'from-lime-300 to-green-500 text-slate-950', icon: 'from-green-400 to-emerald-600', glow: 'rgba(74,222,128,0.16)' },
  blue: { btn: 'from-sky-400 to-blue-600 text-white', icon: 'from-blue-400 to-indigo-600', glow: 'rgba(56,189,248,0.16)' },
  violet: { btn: 'from-violet-500 to-fuchsia-600 text-white', icon: 'from-violet-500 to-indigo-600', glow: 'rgba(192,132,252,0.2)' }
};

const ModeCard: React.FC<{
  art: string; tone: Tone; icon: React.ReactNode; title: string; desc: React.ReactNode; cta: string;
  onClick: () => void; artClass?: string; extra?: React.ReactNode;
}> = ({ art, tone, icon, title, desc, cta, onClick, artClass = '', extra }) => {
  const t = TONES[tone];
  return (
    <motion.div
      whileTap={{ scale: 0.985 }}
      className="relative flex items-stretch gap-3 rounded-[1.7rem] border border-indigo-400/25 p-3.5 sm:p-4 shadow-xl shadow-black/40"
      style={{ background: `radial-gradient(120% 120% at 0% 50%, ${t.glow}, transparent 55%), linear-gradient(135deg, #1c1755 0%, #120e40 55%, #0c0930 100%)` }}
    >
      <div className="relative w-[36%] shrink-0 flex items-center justify-center">
        <img src={art} alt="" loading="lazy" draggable={false} className={`w-full h-auto select-none pointer-events-none ${artClass}`} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br ${t.icon} flex items-center justify-center text-white shadow-lg`}>{icon}</span>
          <h3 className="text-[1.15rem] sm:text-xl font-black leading-tight">{title}</h3>
        </div>
        <p className="text-[13px] leading-snug text-slate-300">{desc}</p>
        {extra}
        <button
          onClick={onClick}
          className={`mt-1 w-full py-3 rounded-xl bg-gradient-to-r ${t.btn} font-black text-[13px] uppercase tracking-wide flex items-center justify-center gap-2 shadow-lg hover:brightness-110 active:brightness-95 transition relative`}
        >
          <Play size={15} fill="currentColor" /> {cta}
          <ChevronRight size={18} className="absolute right-3 opacity-70" />
        </button>
      </div>
    </motion.div>
  );
};

export const HomeScreen: React.FC<HomeProps> = ({
  matchInProgress, onResume, onPlayOnline, onPassPlay, onComputer, onWheel, spinLabel, onlineLine, signedIn
}) => (
  <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="relative w-full max-w-5xl space-y-5">
    {/* soft colour glows behind everything */}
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
    <section className="relative">
      <div className="relative z-10 max-w-[62%] sm:max-w-[55%] space-y-3 pt-1">
        <span className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-950/70 px-3 py-1.5 text-xs font-bold text-slate-100">
          <span className="w-2 h-2 rounded-full bg-emerald-400" /> Season 4 is live <Flame size={14} className="text-orange-400" />
        </span>
        <h2 className="text-[2.15rem] sm:text-5xl font-black italic leading-[1.02] tracking-tight">
          DOMINATE THE <br />
          <span className="bg-gradient-to-r from-green-300 via-emerald-400 to-green-500 bg-clip-text text-transparent">GLOBAL BOARD</span>
        </h2>
        <p className="text-[13px] sm:text-sm text-slate-300 leading-snug">
          Play real Ludo rules with smooth token movement, smart AI bots, private room codes, and customizable rule configurations.
        </p>
      </div>
      <img
        src="/home/hero.webp" alt="" draggable={false}
        className="absolute right-[-6%] top-[-2%] w-[52%] sm:w-[46%] max-w-[380px] select-none pointer-events-none"
      />
      <div className="relative z-10 mt-5 flex flex-wrap gap-3">
        <button
          onClick={onPlayOnline}
          className="flex-1 min-w-[150px] py-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 border border-violet-300/30 font-black text-sm uppercase tracking-wide shadow-lg shadow-violet-600/30 hover:brightness-110 transition flex items-center justify-center gap-2 relative"
        >
          <Play size={17} fill="white" /> Play online <ChevronRight size={18} className="absolute right-3 opacity-80" />
        </button>
        <button
          onClick={onPassPlay}
          className="flex-1 min-w-[150px] py-4 rounded-2xl bg-indigo-950/50 border border-indigo-300/30 font-black text-sm uppercase tracking-wide hover:bg-indigo-900/60 transition flex items-center justify-center gap-2"
        >
          <Users size={18} /> Pass &amp; play
        </button>
      </div>
    </section>

    {/* modes */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
      <ModeCard
        art="/home/robot.webp" artClass="scale-110 -mt-2" tone="amber" icon={<Bot size={20} />}
        title="Computer Mode" desc="Play against smart bots. Choose how many players, your colour and difficulty level."
        cta="Set up & play" onClick={onComputer}
      />
      <ModeCard
        art="/home/pawns.webp" tone="green" icon={<Users size={20} />}
        title="Pass & Play" desc="2 to 4 friends on one phone. Everyone types a name and picks a colour."
        cta="Set up & play" onClick={onPassPlay}
      />
      <ModeCard
        art="/home/wheel.webp" tone="blue" icon={<Gift size={20} />}
        title="Daily Lucky Wheel" desc="Spin the wheel once every 24 hours to collect free Coins, Gems, and XP bonuses."
        cta={spinLabel} onClick={onWheel}
      />
      <ModeCard
        art="/home/online.webp" tone="violet" icon={<Globe size={20} />}
        title="Online Rooms, Friends & Bet Challenges"
        desc={signedIn ? '' : 'Add friends, see who is online, and challenge anyone for coins.'}
        extra={signedIn ? <p className="text-[12px] text-slate-300 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400" />{onlineLine}</p> : undefined}
        cta="Open online" onClick={onPlayOnline}
      />
    </div>
  </motion.div>
);

import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Volume2, Music, Smartphone, LogIn, LogOut, UserRound, BookOpen, Download, Info } from 'lucide-react';
import type { Settings } from './settings';
import { APK_URL, runsAsApp } from './install_banner';

export const APP_VERSION = '1.0';

const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button
    role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
    className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-600'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);

const Row: React.FC<{ icon: React.ReactNode; title: string; hint?: string; right: React.ReactNode; onClick?: () => void }> = ({ icon, title, hint, right, onClick }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl bg-indigo-950/60 border border-indigo-300/15 text-left ${onClick ? 'hover:bg-indigo-900/60 transition' : ''}`}>
      <span className="shrink-0 w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-200 flex items-center justify-center">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold truncate">{title}</span>
        {hint && <span className="block text-[11px] text-slate-400 leading-tight">{hint}</span>}
      </span>
      {right}
    </Tag>
  );
};

interface Props {
  settings: Settings;
  onChange: (next: Settings) => void;
  onClose: () => void;
  signedInAs: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onProfile: () => void;
  onHowToPlay: () => void;
}

export const SettingsSheet: React.FC<Props> = ({ settings, onChange, onClose, signedInAs, onSignIn, onSignOut, onProfile, onHowToPlay }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const showApk = /Android/i.test(navigator.userAgent) && !runsAsApp();
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
      onClick={onClose}
      role="dialog" aria-label="Settings"
    >
      <motion.div
        initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-[2rem] border border-indigo-300/20 bg-gradient-to-b from-[#1a1552] to-[#0c0930] p-5 space-y-5 shadow-2xl"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black">Settings</h2>
          <button onClick={onClose} aria-label="Close settings" className="p-2 rounded-full bg-indigo-950/80 border border-indigo-300/20 text-slate-300 hover:text-white"><X size={18} /></button>
        </div>

        <section className="space-y-2">
          <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1">Sound</h3>
          <Row icon={<Volume2 size={18} />} title="Sound effects" hint="Dice, moves, captures and wins" right={<Switch on={settings.sfx} onChange={v => set({ sfx: v })} label="Sound effects" />} />
          <Row icon={<Music size={18} />} title="Music" hint="Soft background tune" right={<Switch on={settings.music} onChange={v => set({ music: v })} label="Music" />} />
          {canVibrate && (
            <Row icon={<Smartphone size={18} />} title="Vibration" hint="Small buzz on dice rolls and captures" right={<Switch on={settings.vibrate} onChange={v => set({ vibrate: v })} label="Vibration" />} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1">Account</h3>
          {signedInAs ? (
            <>
              <Row icon={<UserRound size={18} />} title={signedInAs} hint="Signed in. Your coins and stats are saved." right={<span className="text-xs font-bold text-indigo-300">Profile</span>} onClick={() => { onClose(); onProfile(); }} />
              <Row icon={<LogOut size={18} />} title="Sign out" right={null} onClick={() => { onClose(); onSignOut(); }} />
            </>
          ) : (
            <Row icon={<LogIn size={18} />} title="Sign in or create account" hint="Play online, save your coins, join the leaderboard" right={<span className="text-xs font-bold text-emerald-300">Go</span>} onClick={() => { onClose(); onSignIn(); }} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1">Help</h3>
          <Row icon={<BookOpen size={18} />} title="How to play and rules" right={null} onClick={() => { onClose(); onHowToPlay(); }} />
          {showApk && (
            <a href={APK_URL} download="Ludo-Master-Pro.apk" className="block">
              <Row icon={<Download size={18} />} title="Get the Android app" hint="Install Ludo Master Pro on your phone" right={null} />
            </a>
          )}
          <Row icon={<Info size={18} />} title="Ludo Master Pro" hint={`Version ${APP_VERSION}`} right={null} />
        </section>
      </motion.div>
    </motion.div>
  );
};

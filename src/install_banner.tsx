import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

// Where the APK lives. Default: the file public/ludo-master-pro.apk of this site.
// To host it somewhere else (Google Drive, etc.) set VITE_APK_URL in Vercel.
export const APK_URL = ((import.meta.env.VITE_APK_URL as string | undefined) ?? '').trim() || '/ludo-master-pro.apk';
const HIDE_KEY = 'ludo.installBanner.hiddenUntil';
const HIDE_DAYS = 3;

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** true when the game already runs as an installed app (home-screen icon or the APK) */
export function runsAsApp(): boolean {
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone) return true;
  return document.referrer.startsWith('android-app://');
}

export const InstallBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if (runsAsApp() || !/Android/i.test(navigator.userAgent)) return;
    try {
      const until = Number(window.localStorage.getItem(HIDE_KEY) ?? 0);
      if (until > Date.now()) return;
    } catch { /* storage blocked: just show it */ }

    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as InstallPromptEvent); };
    const onInstalled = () => setVisible(false);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    const t = window.setTimeout(() => setVisible(true), 2500); // let the game appear first
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const hide = () => {
    setVisible(false);
    try { window.localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 86400000)); } catch { /* ignore */ }
  };

  if (!visible) return null;
  return (
    <div
      role="dialog"
      aria-label="Get the Ludo app"
      className="fixed inset-x-3 z-[80] max-w-md mx-auto rounded-2xl border border-emerald-500/40 bg-slate-900/95 backdrop-blur shadow-2xl shadow-black/60 p-3 flex items-center gap-3"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}
    >
      <img src="/icon-192.png" alt="" width={44} height={44} className="rounded-xl shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-black leading-tight">Get the Ludo app</p>
        <p className="text-[11px] text-slate-400 leading-tight">Faster, full screen, and one tap to play.</p>
      </div>
      {prompt ? (
        <button
          onClick={() => { void prompt.prompt(); void prompt.userChoice.then(() => { setPrompt(null); hide(); }); }}
          className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black flex items-center gap-1.5 transition"
        >
          <Download size={14} /> Install
        </button>
      ) : (
        <a
          href={APK_URL}
          download="Ludo-Master-Pro.apk"
          onClick={() => window.setTimeout(hide, 500)}
          className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black flex items-center gap-1.5 transition"
        >
          <Download size={14} /> Download
        </a>
      )}
      <button onClick={hide} aria-label="Close" className="shrink-0 p-1.5 rounded-lg text-slate-500 hover:text-slate-300"><X size={16} /></button>
    </div>
  );
};

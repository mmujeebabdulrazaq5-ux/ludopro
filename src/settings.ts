export interface Settings { sfx: boolean; music: boolean; vibrate: boolean }
const KEY = 'ludo.settings.v1';
const DEFAULTS: Settings = { sfx: true, music: false, vibrate: true };

export function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Settings>;
    return { sfx: p.sfx ?? DEFAULTS.sfx, music: p.music ?? DEFAULTS.music, vibrate: p.vibrate ?? DEFAULTS.vibrate };
  } catch { return DEFAULTS; }
}
export function saveSettings(s: Settings) {
  try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked: the settings just last for this visit */ }
}

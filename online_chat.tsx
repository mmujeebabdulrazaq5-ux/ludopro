import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Mic, MicOff, Send, X } from 'lucide-react';
import { COLOR_THEMES } from './shared/ludo_engine';
import type { Color } from './shared/ludo_engine';
import { supabase } from './ludo_online';
import type { VoiceApi } from './online_voice';

/* ============================================================================
   TEXT CHAT: a "scope" is 'match:<id>' or 'room:<code>'. Messages live in the database (chat_messages),
   only members of that match/room can read or write them. We fetch every 2.5 s and instantly
   when Supabase Realtime announces a new row.
============================================================================ */
export interface ChatMessage { id: number; userId: string; username: string; body: string; at: string }

export interface ChatApi {
  messages: ChatMessage[];
  unread: number;
  muted: string[];
  error: string;
  send: (text: string) => Promise<boolean>;
  toggleMute: (userId: string) => void;
}

const MUTE_KEY = 'ludo-master-pro:muted-users';
const loadMuted = (): string[] => { try { return JSON.parse(window.localStorage.getItem(MUTE_KEY) || '[]') as string[]; } catch { return []; } };

export function useChat(scope: string | null, myId: string | null, opts: { open: boolean; onIncoming?: (m: ChatMessage) => void }): ChatApi {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  const [muted, setMuted] = useState<string[]>(loadMuted);
  const [error, setError] = useState('');
  const lastId = useRef(0);
  const first = useRef(true);
  const busy = useRef(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const poll = useCallback(async () => {
    if (!supabase || !scope || !myId || busy.current) return;
    busy.current = true;
    try {
      const { data, error: err } = await supabase.rpc('get_chat', { p_scope: scope, p_after: lastId.current });
      if (err) return;
      const rows = data as ChatMessage[];
      if (rows.length === 0) { first.current = false; return; }
      lastId.current = rows[rows.length - 1].id;
      setMessages(prev => [...prev, ...rows].slice(-100));
      const fresh = rows.filter(r => r.userId !== myId && !mutedRef.current.includes(r.userId));
      if (!first.current && fresh.length > 0) {
        if (!optsRef.current.open) {
          setUnread(u => u + fresh.length);
          optsRef.current.onIncoming?.(fresh[fresh.length - 1]);
        }
      }
      first.current = false;
    } finally {
      busy.current = false;
    }
  }, [scope, myId]);

  // new scope = new conversation
  useEffect(() => {
    lastId.current = 0; first.current = true; setMessages([]); setUnread(0); setError('');
    if (!scope) return;
    void poll();
    const t = window.setInterval(() => { void poll(); }, 2500);
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      channel = supabase.channel(`chat-${scope}`);
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, () => { void poll(); });
      channel.subscribe();
    }
    return () => { window.clearInterval(t); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [scope, poll]);

  useEffect(() => { if (opts.open) setUnread(0); }, [opts.open, messages.length]);

  const send = useCallback(async (text: string) => {
    if (!supabase || !scope) return false;
    const { error: err } = await supabase.rpc('send_chat', { p_scope: scope, p_body: text });
    if (err) { setError(err.message); window.setTimeout(() => setError(''), 3000); return false; }
    setError('');
    void poll();
    return true;
  }, [scope, poll]);

  const toggleMute = useCallback((userId: string) => {
    setMuted(prev => {
      const next = prev.includes(userId) ? prev.filter(x => x !== userId) : [...prev, userId];
      try { window.localStorage.setItem(MUTE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);

  return { messages, unread, muted, error, send, toggleMute };
}

/* ============================================================================
   CHAT UI
============================================================================ */
export interface ChatPerson { id: string; username: string; color?: Color | null }

const QUICK = ['GG', 'Nice move! 👏', 'Oops 😅', 'Hurry up ⏳', 'Well played', 'Rematch?'];

export const ChatBody: React.FC<{
  chat: ChatApi;
  voice?: VoiceApi;
  myId: string;
  people: ChatPerson[];
  heightClass?: string;
}> = ({ chat, voice, myId, people, heightClass = 'h-64' }) => {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const others = people.filter(p => p.id !== myId);
  const byId = new Map(people.map(p => [p.id, p]));

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length]);

  const submit = async (t: string) => {
    const body = t.trim();
    if (!body) return;
    if (await chat.send(body)) setText('');
  };

  const visible = chat.messages.filter(m => m.userId === myId || !chat.muted.includes(m.userId));

  return (
    <div className="space-y-3">
      {voice && (
        <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold text-slate-300 flex-1">Voice chat</p>
            {!voice.joined ? (
              <button onClick={() => { void voice.join(); }} disabled={!voice.supported}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition">
                <Mic size={14} /> Join voice
              </button>
            ) : (
              <>
                <button onClick={voice.toggleMute} aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${voice.muted ? 'bg-rose-600 hover:bg-rose-500' : 'bg-slate-800 hover:bg-slate-700'}`}>
                  {voice.muted ? <MicOff size={14} /> : <Mic size={14} />} {voice.muted ? 'Muted' : 'Mic on'}
                </button>
                <button onClick={voice.leave} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold transition">Leave</button>
              </>
            )}
          </div>
          {voice.error && <p className="text-[11px] font-bold text-rose-400">{voice.error}</p>}
          {voice.joined && others.length > 0 && (
            <ul className="space-y-1">
              {others.map(p => {
                const st = voice.peers[p.id];
                return (
                  <li key={p.id} className="flex items-center gap-2 text-[11px]">
                    <span className={`w-2.5 h-2.5 rounded-full ${voice.speaking[p.id] ? 'bg-emerald-400 animate-pulse' : st === 'connected' ? 'bg-emerald-700' : st === 'failed' ? 'bg-rose-500' : 'bg-slate-600'}`} />
                    <span className="font-bold truncate">{p.username}</span>
                    <span className="text-slate-500 ml-auto">
                      {st === 'connected' ? 'connected' : st === 'failed' ? "can't connect (network blocks voice)" : st === 'connecting' ? 'connecting…' : 'not in voice yet'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {!voice.joined && <p className="text-[11px] text-slate-500">Talk to the other players. Everyone has to tap "Join voice". Needs microphone permission.</p>}
        </div>
      )}

      <div ref={listRef} className={`${heightClass} overflow-y-auto space-y-1.5 pr-1`} aria-live="polite">
        {visible.length === 0 && <p className="text-xs text-slate-500 p-3">No messages yet. Say hi 👋</p>}
        {visible.map(m => {
          const mine = m.userId === myId;
          const color = byId.get(m.userId)?.color;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] px-3 py-1.5 rounded-2xl text-sm break-words ${mine ? 'bg-blue-600 rounded-br-md' : 'bg-slate-800 rounded-bl-md'}`}>
                {!mine && <p className="text-[10px] font-black" style={{ color: color ? COLOR_THEMES[color].light : '#94A3B8' }}>{m.username}</p>}
                {m.body}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {QUICK.map(q => (
          <button key={q} onClick={() => { void submit(q); }} className="shrink-0 px-3 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-xs font-bold transition">{q}</button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          value={text} onChange={e => setText(e.target.value)} maxLength={200} placeholder="Type a message…"
          onKeyDown={e => { if (e.key === 'Enter') void submit(text); }}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-base focus:outline-none focus:border-blue-500"
        />
        <button onClick={() => { void submit(text); }} aria-label="Send message" className="px-4 rounded-xl bg-blue-600 hover:bg-blue-500 transition"><Send size={16} /></button>
      </div>
      {chat.error && <p className="text-[11px] font-bold text-rose-400">{chat.error}</p>}

      {others.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {others.map(p => (
            <button key={p.id} onClick={() => chat.toggleMute(p.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${chat.muted.includes(p.id) ? 'bg-rose-600/30 text-rose-300' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}>
              {chat.muted.includes(p.id) ? `Unmute ${p.username}` : `Mute ${p.username}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** Slide-up panel for use during a match. */
export const ChatSheet: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => (
  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="dialog" aria-label="Chat"
    className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:justify-end p-0 sm:p-6"
    onClick={onClose}>
    <motion.div initial={{ y: 40 }} animate={{ y: 0 }} onClick={e => e.stopPropagation()}
      className="w-full sm:w-96 max-h-[88dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-black text-lg">Chat</h3>
        <button onClick={onClose} aria-label="Close chat" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700"><X size={16} /></button>
      </div>
      {children}
    </motion.div>
  </motion.div>
);

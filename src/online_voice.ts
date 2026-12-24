import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './ludo_online';

/* ============================================================================
   VOICE CHAT (WebRTC, player to player)
   The audio never touches the server. Supabase only carries the small "handshake" messages
   (hello / offer / answer / ice) through the send_signal / get_signals functions.

   Rule that avoids both sides offering at once: when two players discover each other,
   the one with the smaller id makes the offer.
   Most networks connect directly through STUN. Some mobile / office networks need a TURN relay:
   set VITE_TURN_URL, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL (see README).
============================================================================ */
export type PeerState = 'connecting' | 'connected' | 'failed';

export interface VoiceApi {
  supported: boolean;
  joined: boolean;
  muted: boolean;
  /** true = everybody else is silenced on this device (their voice stops coming out of your speaker) */
  speakerOff: boolean;
  peers: Record<string, PeerState>;
  speaking: Record<string, boolean>;
  error: string;
  join: () => Promise<void>;
  leave: () => void;
  toggleMute: () => void;
  toggleSpeaker: () => void;
}

interface Signal { id: number; from: string; kind: 'hello' | 'bye' | 'offer' | 'answer' | 'ice'; payload: Record<string, unknown> }

function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  const turn = (import.meta.env.VITE_TURN_URL ?? '').trim();
  if (turn) {
    list.push({
      urls: turn.split(',').map(u => u.trim()).filter(Boolean),
      username: import.meta.env.VITE_TURN_USERNAME,
      credential: import.meta.env.VITE_TURN_CREDENTIAL
    });
  }
  return list;
}

interface Meter { an: AnalyserNode; buf: Uint8Array }

export function useVoice(opts: { matchId: string | null; myId: string | null; memberIds: string[]; active: boolean; mutedIds: string[] }): VoiceApi {
  const { matchId, myId, memberIds, active, mutedIds } = opts;
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOff, setSpeakerOff] = useState(false);
  const [peers, setPeers] = useState<Record<string, PeerState>>({});
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');

  const st = useRef({
    stream: null as MediaStream | null,
    ctx: null as AudioContext | null,
    pcs: new Map<string, RTCPeerConnection>(),
    remoteSid: new Map<string, string>(),
    pending: new Map<string, RTCIceCandidateInit[]>(),
    helloed: new Set<string>(),
    audios: new Map<string, HTMLAudioElement>(),
    meters: new Map<string, Meter>(),
    sid: '',
    lastId: 0,
    busy: false,
    poll: 0,
    meter: 0,
    joined: false,
    matchId: null as string | null,
    myId: null as string | null,
    muted: false,
    speakerOff: false,
    recov: new Map<string, { timer: number; tries: number }>(),
    onVis: null as (() => void) | null
  }).current;
  st.matchId = matchId;
  st.myId = myId;

  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof RTCPeerConnection !== 'undefined';

  const sendSignal = useCallback(async (to: string, kind: Signal['kind'], payload: Record<string, unknown>) => {
    if (!supabase || !st.matchId) return;
    const { error: err } = await supabase.rpc('send_signal', { p_match: st.matchId, p_to: to, p_kind: kind, p_payload: payload });
    if (err) setError(`Voice could not reach the other player: ${err.message}`);
  }, [st]);

  const setPeer = useCallback((id: string, state: PeerState | null) => {
    setPeers(prev => {
      const next = { ...prev };
      if (state === null) delete next[id]; else next[id] = state;
      return next;
    });
  }, []);

  const addMeter = useCallback((id: string, stream: MediaStream) => {
    if (!st.ctx) return;
    try {
      const an = st.ctx.createAnalyser();
      an.fftSize = 512;
      st.ctx.createMediaStreamSource(stream).connect(an);
      st.meters.set(id, { an, buf: new Uint8Array(an.fftSize) });
    } catch { /* metering is only a nicety */ }
  }, [st]);

  const closePeer = useCallback((id: string) => {
    st.pcs.get(id)?.close();
    st.pcs.delete(id);
    st.pending.delete(id);
    const a = st.audios.get(id);
    if (a) { a.pause(); a.srcObject = null; st.audios.delete(id); }
    st.meters.delete(id);
    setPeer(id, null);
    setSpeaking(prev => { if (!prev[id]) return prev; const n = { ...prev }; delete n[id]; return n; });
  }, [st, setPeer]);

  const makePeer = useCallback((id: string): RTCPeerConnection => {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    st.stream?.getTracks().forEach(t => pc.addTrack(t, st.stream as MediaStream));
    pc.onicecandidate = e => {
      if (e.candidate) void sendSignal(id, 'ice', { candidate: e.candidate.toJSON(), sid: st.sid, forSid: st.remoteSid.get(id) ?? '' });
    };
    pc.ontrack = e => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      let a = st.audios.get(id);
      if (!a) { a = new Audio(); a.autoplay = true; st.audios.set(id, a); }
      a.srcObject = stream;
      a.muted = st.speakerOff || mutedRef.current.includes(id);
      a.setAttribute('playsinline', 'true');
      void a.play().catch(() => undefined);
      addMeter(id, stream);
    };
    pc.onconnectionstatechange = () => {
      if (st.pcs.get(id) !== pc) return; // an old connection that was already replaced
      const s = pc.connectionState;
      setPeer(id, s === 'connected' ? 'connected' : s === 'failed' ? 'failed' : 'connecting');
      if (s === 'connected') {
        const r = st.recov.get(id);
        if (r) { window.clearTimeout(r.timer); st.recov.delete(id); }
      } else if (s === 'disconnected') {
        recoverRef.current?.(id, 4000); // brief dropouts often fix themselves, so wait a little first
      } else if (s === 'failed') {
        recoverRef.current?.(id, 400);
      }
    };
    st.pcs.set(id, pc);
    setPeer(id, 'connecting');
    recoverRef.current?.(id, 15000); // if it is still not connected after 15 s, retry and explain
    return pc;
  }, [st, sendSignal, setPeer, addMeter]);

  const mutedRef = useRef<string[]>(mutedIds);
  mutedRef.current = mutedIds;
  useEffect(() => { st.audios.forEach((a, id) => { a.muted = st.speakerOff || mutedIds.includes(id); }); }, [mutedIds, st]);

  /* ---- keep a call alive: after a few minutes a phone or router often changes the network path
     (NAT timeout, wifi <-> mobile data). The connection then "disconnects" or "fails". We first try to
     restart ICE on the same connection and, if that does not help, rebuild the connection from scratch. ---- */
  const recoverRef = useRef<((id: string, delay: number) => void) | null>(null);
  const hardReset = useCallback((id: string) => {
    const sid = st.sid;
    void sendSignal(id, 'bye', { sid });
    closePeer(id);
    st.remoteSid.delete(id);
    st.helloed.delete(id);
    st.helloed.add(id);
    void sendSignal(id, 'hello', { sid });
  }, [st, sendSignal, closePeer]);

  const attemptRecover = useCallback((id: string) => {
    const pc = st.pcs.get(id);
    const rec = st.recov.get(id);
    if (!rec) return;
    if (!st.joined || (pc && pc.connectionState === 'connected')) { st.recov.delete(id); return; }
    rec.tries += 1;
    if (rec.tries === 2 && !(import.meta.env.VITE_TURN_URL ?? '').trim()) {
      setError('Voice cannot connect directly on these networks (mobile data often blocks it). The game owner must add a free TURN server: see README, "Voice chat".');
    }
    if (rec.tries > 8) { st.recov.delete(id); return; }
    if (!pc) {
      void sendSignal(id, 'hello', { sid: st.sid });              // nothing to repair: ask again
    } else if (rec.tries === 1 && st.myId && st.myId < id && pc.signalingState === 'stable') {
      void (async () => {                                           // gentle fix: restart ICE on the same connection
        try {
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          await sendSignal(id, 'offer', { sdp: offer.sdp, sid: st.sid, forSid: st.remoteSid.get(id) ?? '' });
        } catch { /* the next attempt rebuilds everything */ }
      })();
    } else {
      hardReset(id);                                                // strong fix: start the connection again
    }
    rec.timer = window.setTimeout(() => attemptRecover(id), 8000);
  }, [st, sendSignal, hardReset]);

  recoverRef.current = (id, delay) => {
    if (st.recov.has(id) || !st.joined) return;
    st.recov.set(id, { tries: 0, timer: window.setTimeout(() => attemptRecover(id), delay) });
  };

  const flushPending = useCallback(async (id: string) => {
    const pc = st.pcs.get(id);
    const list = st.pending.get(id);
    if (!pc || !list) return;
    st.pending.delete(id);
    for (const c of list) await pc.addIceCandidate(c).catch(() => undefined);
  }, [st]);

  const startOffer = useCallback(async (id: string) => {
    const pc = makePeer(id);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal(id, 'offer', { sdp: offer.sdp, sid: st.sid, forSid: st.remoteSid.get(id) ?? '' });
  }, [makePeer, sendSignal, st]);

  const handleSignal = useCallback(async (sig: Signal) => {
    const from = sig.from;
    const p = sig.payload as { sid?: string; forSid?: string; sdp?: string; candidate?: RTCIceCandidateInit };
    switch (sig.kind) {
      case 'hello': {
        if (!p.sid) return;
        if (st.remoteSid.get(from) !== p.sid) { closePeer(from); st.remoteSid.set(from, p.sid); }
        if (!st.helloed.has(from)) { st.helloed.add(from); void sendSignal(from, 'hello', { sid: st.sid }); }
        if (st.myId && st.myId < from && !st.pcs.has(from)) await startOffer(from);
        return;
      }
      case 'offer': {
        if (!p.sid || !p.sdp || (p.forSid && p.forSid !== st.sid)) return;
        if (st.remoteSid.get(from) !== p.sid) { closePeer(from); st.remoteSid.set(from, p.sid); }
        const pc = st.pcs.get(from) ?? makePeer(from);
        await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp });
        await flushPending(from);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendSignal(from, 'answer', { sdp: answer.sdp, sid: st.sid, forSid: p.sid });
        return;
      }
      case 'answer': {
        if (p.forSid !== st.sid || !p.sdp) return;
        const pc = st.pcs.get(from);
        if (pc && pc.signalingState === 'have-local-offer') { await pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }); await flushPending(from); }
        return;
      }
      case 'ice': {
        if ((p.forSid && p.forSid !== st.sid) || !p.candidate) return;
        const pc = st.pcs.get(from);
        if (pc && pc.remoteDescription) await pc.addIceCandidate(p.candidate).catch(() => undefined);
        else st.pending.set(from, [...(st.pending.get(from) ?? []), p.candidate]);
        return;
      }
      case 'bye': {
        if (p.sid && p.sid === st.remoteSid.get(from)) { closePeer(from); st.remoteSid.delete(from); st.helloed.delete(from); }
        return;
      }
    }
  }, [st, closePeer, makePeer, flushPending, sendSignal, startOffer]);

  const leave = useCallback(() => {
    if (!st.joined) return;
    st.joined = false;
    window.clearInterval(st.poll);
    window.clearInterval(st.meter);
    st.recov.forEach(r => window.clearTimeout(r.timer));
    st.recov.clear();
    if (st.onVis) { document.removeEventListener('visibilitychange', st.onVis); st.onVis = null; }
    const sid = st.sid;
    st.pcs.forEach((_pc, id) => { void sendSignal(id, 'bye', { sid }); });
    [...st.pcs.keys()].forEach(closePeer);
    st.stream?.getTracks().forEach(t => t.stop());
    st.stream = null;
    void st.ctx?.close().catch(() => undefined);
    st.ctx = null;
    st.meters.clear();
    st.remoteSid.clear();
    st.helloed.clear();
    setJoined(false); setMuted(false); st.muted = false; setSpeakerOff(false); st.speakerOff = false; setPeers({}); setSpeaking({});
  }, [st, sendSignal, closePeer]);

  const join = useCallback(async () => {
    if (!supabase || !st.matchId || !st.myId || st.joined) return;
    if (!supported) { setError('Voice chat needs a modern browser and an https:// page.'); return; }
    setError('');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch {
      setError('Microphone access was blocked. Allow the microphone for this site and try again.');
      return;
    }
    st.stream = stream;
    st.sid = Math.random().toString(36).slice(2, 10);
    st.helloed.clear(); st.remoteSid.clear();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    st.ctx = Ctx ? new Ctx() : null;
    void st.ctx?.resume();
    if (st.myId) addMeter(st.myId, stream);
    stream.getAudioTracks().forEach(t => { t.onended = () => setError('Your microphone stopped (another app may have taken it). Leave and join voice chat again.'); });
    // coming back to the tab / unlocking the phone: wake the audio up again
    st.onVis = () => {
      if (document.visibilityState !== 'visible') return;
      void st.ctx?.resume().catch(() => undefined);
      st.audios.forEach(a => { void a.play().catch(() => undefined); });
    };
    document.addEventListener('visibilitychange', st.onVis);

    // ignore handshake messages from earlier voice sessions: start from "now"
    const { data, error: sigErr } = await supabase.rpc('get_signals', { p_match: st.matchId, p_after: 0 });
    if (sigErr) { setError(`Voice setup failed: ${sigErr.message}. Run the latest supabase/schema.sql.`); }
    st.lastId = Math.max(0, ...((data as Signal[] | null) ?? []).map(s => s.id));
    st.joined = true;
    setJoined(true);
    memberIdsRef.current.filter(id => id !== st.myId).forEach(id => { st.helloed.add(id); void sendSignal(id, 'hello', { sid: st.sid }); });

    st.poll = window.setInterval(() => {
      if (st.busy || !supabase || !st.matchId) return;
      st.busy = true;
      void (async () => {
        try {
          const { data: rows } = await supabase.rpc('get_signals', { p_match: st.matchId, p_after: st.lastId });
          for (const sig of (rows as Signal[] | null) ?? []) {
            st.lastId = Math.max(st.lastId, sig.id);
            try { await handleSignal(sig); } catch { /* one bad signal must not stop the others */ }
          }
        } finally { st.busy = false; }
      })();
    }, 700);

    st.meter = window.setInterval(() => {
      const next: Record<string, boolean> = {};
      st.meters.forEach((m, id) => {
        m.an.getByteTimeDomainData(m.buf as Uint8Array<ArrayBuffer>);
        let sum = 0;
        for (let i = 0; i < m.buf.length; i++) { const v = (m.buf[i] - 128) / 128; sum += v * v; }
        const loud = Math.sqrt(sum / m.buf.length) > 0.04;
        next[id] = loud && !(id === st.myId && st.muted);
      });
      setSpeaking(prev => {
        const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
        for (const k of keys) if (!!prev[k] !== !!next[k]) return next;
        return prev;
      });
    }, 200);
  }, [st, supported, addMeter, sendSignal, handleSignal]);

  const memberIdsRef = useRef(memberIds);
  memberIdsRef.current = memberIds;

  const toggleMute = useCallback(() => {
    if (!st.stream) return;
    const next = !st.muted;
    st.muted = next;
    st.stream.getAudioTracks().forEach(t => { t.enabled = !next; });
    setMuted(next);
  }, [st]);

  const toggleSpeaker = useCallback(() => {
    const next = !st.speakerOff;
    st.speakerOff = next;
    setSpeakerOff(next);
    st.audios.forEach((a, id) => { a.muted = next || mutedRef.current.includes(id); });
  }, [st]);

  // leave automatically when the match ends or changes
  useEffect(() => { if (!active || !matchId) leave(); }, [active, matchId, leave]);
  useEffect(() => () => { leave(); }, [leave]);

  return { supported, joined, muted, speakerOff, peers, speaking, error, join, leave, toggleMute, toggleSpeaker };
}

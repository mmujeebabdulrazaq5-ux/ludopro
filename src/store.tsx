import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Copy, Check, X, ShieldCheck, Clock, BadgeCheck, XCircle, Sparkles, Smartphone, Landmark } from 'lucide-react';
import { supabase } from './ludo_online';
import type { OnlineClient } from './ludo_online';

/* ============================================================================
   COIN PACKS (real money, PKR)
   The database keeps its own copy of these prices (public.coin_packs in supabase/schema.sql) and that copy
   is the one that counts. If you change a number here, change it there too.
============================================================================ */
export interface CoinPack { id: string; coins: number; price: number; tag?: string }
export const COIN_PACKS: CoinPack[] = [
  { id: 'starter', coins: 5000,   price: 100 },
  { id: 'regular', coins: 12000,  price: 200, tag: 'POPULAR' },
  { id: 'plus',    coins: 35000,  price: 500 },
  { id: 'pro',     coins: 80000,  price: 1000, tag: 'BEST VALUE' },
  { id: 'mega',    coins: 200000, price: 2000 },
  { id: 'legend',  coins: 550000, price: 5000, tag: 'MAX BONUS' }
];
const BASE_RATE = 50; // coins per rupee without a bonus (the Rs 100 pack)
const bonusPct = (p: CoinPack) => Math.round((p.coins / (p.price * BASE_RATE) - 1) * 100);

type Method = 'jazzcash' | 'easypaisa' | 'bank';
const env = import.meta.env;
const PAY: Record<Method, { label: string; detail: string }> = {
  jazzcash: { label: 'JazzCash', detail: (env.VITE_PAY_JAZZCASH ?? '').trim() },
  easypaisa: { label: 'Easypaisa', detail: (env.VITE_PAY_EASYPAISA ?? '').trim() },
  bank: { label: 'Bank transfer', detail: (env.VITE_PAY_BANK ?? '').trim() }
};
const PAY_NAME = (env.VITE_PAY_NAME ?? '').trim();
const METHODS = (Object.keys(PAY) as Method[]).filter(m => PAY[m].detail);

interface OrderRow { id: string; coins: number; price: number; method: Method; trx: string; status: 'pending' | 'approved' | 'rejected'; at: string }
interface AdminRow extends OrderRow { user: string; phone: string }

const STATUS_STYLE: Record<OrderRow['status'], string> = {
  pending: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  approved: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  rejected: 'text-rose-300 bg-rose-500/10 border-rose-500/30'
};
const STATUS_LABEL: Record<OrderRow['status'], string> = { pending: 'Checking payment', approved: 'Coins added', rejected: 'Rejected' };

const rs = (n: number) => `Rs ${n.toLocaleString('en-PK')}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : 'Something went wrong.');

/** Gold coin stack drawn with SVG; bigger packs get more coins. */
export const CoinStack: React.FC<{ level: number; size?: number }> = ({ level, size = 72 }) => {
  const n = Math.min(6, level + 2);
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
      <defs>
        <linearGradient id="cs-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FEF08A" /><stop offset="0.5" stopColor="#FBBF24" /><stop offset="1" stopColor="#B45309" />
        </linearGradient>
      </defs>
      {Array.from({ length: n }).map((_, i) => {
        const y = 56 - i * 7;
        const x = 36 + (i % 2 ? 4 : -4);
        return (
          <g key={i}>
            <ellipse cx={x} cy={y + 5} rx="22" ry="9" fill="#92400E" />
            <ellipse cx={x} cy={y} rx="22" ry="9" fill="url(#cs-g)" stroke="#FDE68A" strokeWidth="1.5" />
            <ellipse cx={x} cy={y} rx="14" ry="5.5" fill="none" stroke="#B45309" strokeOpacity="0.55" strokeWidth="1.5" />
          </g>
        );
      })}
    </svg>
  );
};

/* ============================================================================
   BUY COINS
============================================================================ */
export const CoinStore: React.FC<{ online: OnlineClient; onSignIn: () => void }> = ({ online, onSignIn }) => {
  const account = online.social?.me ?? null;
  const [pack, setPack] = useState<CoinPack | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [admin, setAdmin] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!supabase || !account) return;
    const [o, a] = await Promise.all([supabase.rpc('my_coin_orders'), supabase.rpc('is_admin')]);
    if (!o.error && Array.isArray(o.data)) setOrders(o.data as OrderRow[]);
    if (!a.error) setAdmin(a.data === true);
  }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadOrders();
    const id = window.setInterval(() => { void loadOrders(); void online.refreshNow(); }, 15000);
    return () => window.clearInterval(id);
  }, [loadOrders]); // eslint-disable-line react-hooks/exhaustive-deps

  // when an order flips to approved, tell the player and update the wallet
  const approvedKey = orders.filter(o => o.status === 'approved').map(o => o.id).join(',');
  const [seenApproved, setSeenApproved] = useState<string | null>(null);
  useEffect(() => {
    if (seenApproved === null) { setSeenApproved(approvedKey); return; }
    if (approvedKey !== seenApproved) {
      setSeenApproved(approvedKey);
      online.notify('Your coins were added to your wallet!', 'good');
      void online.refreshNow();
    }
  }, [approvedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-black flex items-center gap-2"><Sparkles size={18} className="text-amber-400" /> Buy coins</h3>
          <p className="text-xs text-slate-400">Pay with real rupees. Coins go straight to your online wallet and can be used for bets and skins.</p>
        </div>
        {account && (
          <div className="shrink-0 text-right">
            <p className="text-[10px] uppercase font-bold text-slate-500">Your wallet</p>
            <p className="font-black text-amber-400">{account.coins.toLocaleString()}</p>
          </div>
        )}
      </div>

      {!account && (
        <button onClick={onSignIn} className="w-full text-left p-4 rounded-2xl bg-purple-600/15 border border-purple-500/30 hover:bg-purple-600/25 transition">
          <p className="font-bold text-sm text-purple-200">Sign in to buy coins</p>
          <p className="text-xs text-slate-400 mt-0.5">Bought coins are saved on your online account, so you need one. It takes a minute.</p>
        </button>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {COIN_PACKS.map((p, i) => {
          const bonus = bonusPct(p);
          return (
            <button
              key={p.id}
              onClick={() => (account ? setPack(p) : onSignIn())}
              className="group relative text-center p-4 sm:p-5 rounded-3xl bg-gradient-to-b from-slate-800/90 to-slate-900 border border-slate-700/70 hover:border-amber-400/60 hover:-translate-y-0.5 transition overflow-hidden"
            >
              {p.tag && (
                <span className="absolute top-0 right-0 text-[9px] font-black tracking-wider px-2.5 py-1 rounded-bl-xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950">{p.tag}</span>
              )}
              <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-amber-400/10 to-transparent pointer-events-none" />
              <div className="relative flex justify-center"><CoinStack level={i} /></div>
              <p className="relative mt-1 text-xl sm:text-2xl font-black text-amber-300 tabular-nums">{p.coins.toLocaleString()}</p>
              <p className="relative text-[10px] font-bold uppercase tracking-wider text-slate-500">coins</p>
              <p className="relative h-4 mt-1 text-[11px] font-black text-emerald-400">{bonus > 0 ? `+${bonus}% bonus` : ''}</p>
              <span className="relative mt-3 block py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 group-hover:brightness-110 text-sm font-black transition">{rs(p.price)}</span>
            </button>
          );
        })}
      </div>

      {orders.length > 0 && (
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
          <h4 className="text-xs font-bold text-slate-400 tracking-wider">Your coin orders</h4>
          <ul className="space-y-2">
            {orders.slice(0, 5).map(o => (
              <li key={o.id} className="flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-bold truncate">{o.coins.toLocaleString()} coins <span className="text-slate-500 font-medium">· {rs(o.price)}</span></p>
                  <p className="text-[10px] text-slate-500 truncate">{PAY[o.method].label} · {o.trx}</p>
                </div>
                <span className={`shrink-0 px-2.5 py-1 rounded-full border text-[10px] font-black ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {admin && <AdminOrders online={online} />}

      <AnimatePresence>
        {pack && <Checkout pack={pack} onClose={() => setPack(null)} onDone={() => { setPack(null); void loadOrders(); }} online={online} />}
      </AnimatePresence>
    </section>
  );
};

/* ============================================================================
   CHECKOUT: pay outside the app, then send the transaction ID
============================================================================ */
const CopyBtn: React.FC<{ text: string }> = ({ text }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }).catch(() => undefined); }}
      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold flex items-center gap-1 transition"
    >
      {done ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />} {done ? 'Copied' : 'Copy'}
    </button>
  );
};

const Checkout: React.FC<{ pack: CoinPack; onClose: () => void; onDone: () => void; online: OnlineClient }> = ({ pack, onClose, onDone, online }) => {
  const [method, setMethod] = useState<Method | null>(METHODS[0] ?? null);
  const [trx, setTrx] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (!supabase || !method) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('place_coin_order', { p_pack: pack.id, p_method: method, p_trx: trx, p_phone: phone });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    online.notify(typeof data === 'string' ? data : 'Order sent.', 'good');
    onDone();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      role="dialog" aria-label="Buy coins"
      className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black">Buy {pack.coins.toLocaleString()} coins</h2>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400"><X size={16} /></button>
        </div>

        <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <CoinStack level={COIN_PACKS.findIndex(p => p.id === pack.id)} size={56} />
          <div className="flex-1">
            <p className="text-2xl font-black text-amber-300 tabular-nums">{pack.coins.toLocaleString()}</p>
            <p className="text-[11px] text-slate-500 font-bold uppercase">coins</p>
          </div>
          <p className="text-2xl font-black text-emerald-400">{rs(pack.price)}</p>
        </div>

        {METHODS.length === 0 ? (
          <p className="text-xs text-rose-300 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20">
            Payment accounts are not set up yet. The owner must add VITE_PAY_JAZZCASH / VITE_PAY_EASYPAISA in the site settings.
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase text-slate-500">1. Send {rs(pack.price)} to</p>
              <div className="flex gap-2">
                {METHODS.map(m => (
                  <button key={m} onClick={() => setMethod(m)}
                    className={`flex-1 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition ${method === m ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
                    {m === 'bank' ? <Landmark size={14} /> : <Smartphone size={14} />} {PAY[m].label}
                  </button>
                ))}
              </div>
              {method && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-black text-sm break-all">{PAY[method].detail}</p>
                    {PAY_NAME && <p className="text-[11px] text-slate-500">Account title: {PAY_NAME}</p>}
                  </div>
                  <CopyBtn text={PAY[method].detail} />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase text-slate-500">2. Enter your payment details</p>
              <input
                value={trx} onChange={e => setTrx(e.target.value.toUpperCase())} placeholder="Transaction ID (from the SMS)"
                autoCapitalize="characters" autoComplete="off" maxLength={32}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-3 text-sm focus:outline-none focus:border-emerald-500"
              />
              <input
                value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone number you paid from (03XX…)"
                inputMode="tel" autoComplete="tel" maxLength={16}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-3 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            {err && <p className="text-xs font-bold text-rose-400 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">{err}</p>}

            <button
              onClick={() => void submit()}
              disabled={busy || !method || trx.trim().length < 6 || phone.trim().length < 10}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 font-black text-sm uppercase tracking-wider hover:brightness-110 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? 'Sending…' : 'I have paid, add my coins'}
            </button>
            <p className="text-[11px] text-slate-500 flex items-start gap-1.5"><Clock size={12} className="mt-0.5 shrink-0" /> Coins are added automatically when your payment arrives, usually within a minute. If it takes longer we check it by hand. Wrong or fake IDs are rejected.</p>
          </>
        )}
      </motion.div>
    </motion.div>
  );
};

/* ============================================================================
   ADMIN: approve or reject orders (only shown to accounts listed in public.admins)
============================================================================ */
const AdminOrders: React.FC<{ online: OnlineClient }> = ({ online }) => {
  const [rows, setRows] = useState<AdminRow[]>([]);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('admin_coin_orders');
    if (!error && Array.isArray(data)) setRows(data as AdminRow[]);
  }, []);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 20000);
    return () => window.clearInterval(id);
  }, [load]);

  const review = async (id: string, approve: boolean) => {
    if (!supabase) return;
    setBusy(id);
    const { data, error } = await supabase.rpc('admin_review_order', { p_order: id, p_approve: approve });
    setBusy('');
    if (error) online.notify(errText(error), 'bad'); else online.notify(String(data), approve ? 'good' : 'info');
    void load();
  };

  const pending = rows.filter(r => r.status === 'pending');
  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 space-y-3">
      <h4 className="text-sm font-black text-amber-300 flex items-center gap-2"><ShieldCheck size={16} /> Admin: coin orders ({pending.length} waiting)</h4>
      <p className="text-[11px] text-slate-500">Open your JazzCash / Easypaisa app, check that the transaction ID, amount and sender number match, then approve.</p>
      {rows.length === 0 && <p className="text-xs text-slate-500">No orders yet.</p>}
      <ul className="space-y-2">
        {rows.slice(0, 20).map(r => (
          <li key={r.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-start justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="font-black truncate">{r.user} <span className="text-slate-500 font-medium">· {r.coins.toLocaleString()} coins · {rs(r.price)}</span></p>
                <p className="text-[11px] text-slate-400 break-all">{PAY[r.method]?.label ?? r.method} · ID <b className="text-slate-200">{r.trx}</b> · from {r.phone}</p>
                <p className="text-[10px] text-slate-600">{new Date(r.at).toLocaleString()}</p>
              </div>
              {r.status !== 'pending' && (
                <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-black ${STATUS_STYLE[r.status]}`}>{r.status}</span>
              )}
            </div>
            {r.status === 'pending' && (
              <div className="flex gap-2">
                <button disabled={busy === r.id} onClick={() => void review(r.id, true)} className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 transition"><BadgeCheck size={14} /> Approve</button>
                <button disabled={busy === r.id} onClick={() => void review(r.id, false)} className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-rose-600/60 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 transition"><XCircle size={14} /> Reject</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

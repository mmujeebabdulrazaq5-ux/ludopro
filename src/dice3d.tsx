import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { COLOR_THEMES } from './shared/ludo_engine';
import type { Color } from './shared/ludo_engine';

const DOTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[27, 27], [73, 73]],
  3: [[27, 27], [50, 50], [73, 73]],
  4: [[27, 27], [73, 27], [27, 73], [73, 73]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[27, 25], [73, 25], [27, 50], [73, 50], [27, 75], [73, 75]]
};

// cube rotation [x, y] (degrees) that brings each number to the front.  Opposite faces add up to 7.
const SHOW: Record<number, [number, number]> = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] };
// where each number sits on the cube
const PLACE: Record<number, string> = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 2: 'rotateX(90deg)', 5: 'rotateX(-90deg)' };

export interface DiceProps {
  value: number;
  rolling: boolean;
  color: Color;
  size?: number;
  interactive: boolean;
  idleLabel?: string;
  skin?: string;
  onRoll: () => void;
}

/** A real 3D cube: it tumbles while rolling and lands on the rolled number. */
export const Dice3D: React.FC<DiceProps> = ({ value, rolling, color, size = 56, interactive, idleLabel = 'ROLL', skin = 'classic', onRoll }) => {
  const theme = COLOR_THEMES[color];
  const start = SHOW[value >= 1 ? value : 1];
  const rot = useRef({ x: start[0], y: start[1] });
  const [, force] = useState(0);

  useEffect(() => {
    if (!rolling) return;
    const spin = () => {
      rot.current = {
        x: rot.current.x + 360 + 90 * (1 + Math.floor(Math.random() * 3)),
        y: rot.current.y + 360 + 90 * (1 + Math.floor(Math.random() * 3))
      };
      force(n => n + 1);
    };
    spin();
    const id = window.setInterval(spin, 280);
    return () => window.clearInterval(id);
  }, [rolling]);

  useEffect(() => {
    if (rolling || value < 1) return;
    const [fx, fy] = SHOW[value];
    const land = (cur: number, face: number) => Math.ceil((cur - face) / 360) * 360 + face + 360;
    rot.current = { x: land(rot.current.x, fx), y: land(rot.current.y, fy) };
    force(n => n + 1);
  }, [rolling, value]);

  const side = Math.round(size * 0.7);
  const half = side / 2;
  const pip = Math.max(5, Math.round(side * 0.19));
  const neon = skin === 'neon';
  const gold = skin === 'gold';

  const faceBg = neon
    ? 'linear-gradient(145deg,#0F172A,#020617)'
    : gold ? 'linear-gradient(145deg,#FEF3C7,#F59E0B 60%,#B45309)'
    : 'linear-gradient(145deg,#FFFFFF,#E2E8F0)';
  const faceBorder = neon ? `1.5px solid ${theme.light}` : gold ? '1px solid #FDE68A' : '1px solid rgba(15,23,42,0.14)';
  const pipBg = neon
    ? `radial-gradient(circle at 35% 30%, #fff, ${theme.light})`
    : gold ? 'radial-gradient(circle at 35% 30%, #7C2D12, #451A03)'
    : `radial-gradient(circle at 35% 30%, ${theme.light}, ${theme.primary} 55%, ${theme.secondary})`;
  const pipShadow = neon ? `0 0 ${pip}px ${theme.light}` : 'inset 0 -1px 2px rgba(0,0,0,0.35)';

  const ring = interactive ? `0 0 0 3px ${theme.light}aa, 0 0 22px ${theme.primary}` : 'none';

  return (
    <motion.button
      type="button"
      onClick={() => { if (interactive) onRoll(); }}
      disabled={!interactive}
      whileHover={{ scale: interactive ? 1.06 : 1 }}
      whileTap={{ scale: interactive ? 0.93 : 1 }}
      animate={interactive ? { y: [0, -4, 0] } : { y: 0 }}
      transition={interactive ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
      aria-label={interactive ? 'Roll the dice' : `Dice shows ${value || 'nothing yet'}`}
      className={`relative shrink-0 flex items-center justify-center rounded-3xl ${interactive ? 'cursor-pointer' : 'cursor-default'}`}
      style={{ width: size, height: size, perspective: size * 4, boxShadow: ring, background: interactive ? `${theme.primary}22` : 'transparent' }}
    >
      {/* floor shadow */}
      <span
        className="absolute left-1/2 -translate-x-1/2 rounded-[50%] bg-black/40 blur-[3px]"
        style={{ bottom: size * 0.04, width: side * 0.9, height: side * 0.16, opacity: rolling ? 0.35 : 0.6 }}
      />
      <div style={{ width: side, height: side, transformStyle: 'preserve-3d', transform: 'rotateX(-18deg) rotateY(-22deg)' }}>
        <motion.div
          animate={{ rotateX: rot.current.x, rotateY: rot.current.y }}
          transition={rolling ? { duration: 0.28, ease: 'linear' } : { duration: 0.75, ease: [0.18, 0.8, 0.25, 1] }}
          style={{ width: side, height: side, position: 'relative', transformStyle: 'preserve-3d' }}
        >
          {[1, 2, 3, 4, 5, 6].map(n => (
            <div
              key={n}
              style={{
                position: 'absolute', inset: 0, borderRadius: side * 0.2, background: faceBg, border: faceBorder,
                transform: `${PLACE[n]} translateZ(${half}px)`, backfaceVisibility: 'hidden',
                boxShadow: 'inset 0 0 ' + Math.round(side * 0.18) + 'px rgba(0,0,0,0.14)'
              }}
            >
              {n === 1 && value === 0 && !rolling ? (
                <span className="absolute inset-0 flex items-center justify-center font-black tracking-wider" style={{ fontSize: Math.max(9, side * 0.24), color: neon ? theme.light : '#475569' }}>
                  {idleLabel}
                </span>
              ) : (
                DOTS[n].map(([x, y], i) => (
                  <span
                    key={i}
                    className="absolute rounded-full"
                    style={{ left: `${x}%`, top: `${y}%`, width: pip, height: pip, transform: 'translate(-50%,-50%)', background: pipBg, boxShadow: pipShadow }}
                  />
                ))
              )}
            </div>
          ))}
        </motion.div>
      </div>
    </motion.button>
  );
};

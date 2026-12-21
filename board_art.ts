import { BOARD_SIZE, SAFE_INDICES, MAIN_CIRCUIT, COLOR_THEMES } from './shared/ludo_engine';
import type { Color, Theme } from './shared/ludo_engine';

/** Logical drawing space of the board canvas; the backing store is scaled by devicePixelRatio. */
export const LOGICAL = 600;

interface Palette {
  bg: [string, string];          // background gradient
  cell: [string, string];        // track cell gradient (top, bottom)
  cellStroke: string;
  yard: string;                  // inner yard of each base
  yardStroke: string;
  neon: boolean;
  grain: boolean;
  star: string;                  // star on a safe cell
  frame: string;                 // CSS background of the frame around the canvas
  centreRing: string;
}

export const PALETTES: Record<string, Palette> = {
  classic: {
    bg: ['#FDF8EC', '#F1E7CF'], cell: ['#FFFFFF', '#EEF2F7'], cellStroke: 'rgba(15,23,42,0.16)',
    yard: '#FFFFFF', yardStroke: 'rgba(15,23,42,0.12)', neon: false, grain: false, star: '#F59E0B',
    frame: 'linear-gradient(135deg,#334155,#0F172A 55%,#1E293B)', centreRing: '#FACC15'
  },
  cyberpunk: {
    bg: ['#0A1020', '#050912'], cell: ['#101B31', '#0B1426'], cellStroke: 'rgba(34,211,238,0.55)',
    yard: '#0B1426', yardStroke: 'rgba(34,211,238,0.5)', neon: true, grain: false, star: '#22D3EE',
    frame: 'linear-gradient(135deg,#22D3EE,#7C3AED 50%,#EC4899)', centreRing: '#22D3EE'
  },
  wood: {
    bg: ['#8B5A2B', '#5C3A1B'], cell: ['#FBEFD5', '#E9D3A8'], cellStroke: 'rgba(92,58,27,0.45)',
    yard: '#F6E7C6', yardStroke: 'rgba(92,58,27,0.4)', neon: false, grain: true, star: '#B45309',
    frame: 'linear-gradient(135deg,#B7791F,#6B4423 50%,#92602B)', centreRing: '#FDE68A'
  }
};
export const paletteOf = (skin: string): Palette => PALETTES[skin] ?? PALETTES.classic;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, fill: string, stroke: string) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / 5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outer);
  for (let i = 0; i < 5; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
    rot += step;
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

/** Everything that never moves, drawn once into a cached canvas. */
function paintBoard(ctx: CanvasRenderingContext2D, skin: string) {
  const pal = paletteOf(skin);
  const C = LOGICAL / BOARD_SIZE;

  // background (+ wood grain)
  const bg = ctx.createLinearGradient(0, 0, LOGICAL, LOGICAL);
  bg.addColorStop(0, pal.bg[0]); bg.addColorStop(1, pal.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, LOGICAL, LOGICAL);
  if (pal.grain) {
    ctx.strokeStyle = 'rgba(0,0,0,0.07)';
    ctx.lineWidth = 1;
    for (let y = 4; y < LOGICAL; y += 9) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(LOGICAL * 0.3, y + 5, LOGICAL * 0.6, y - 5, LOGICAL, y + 2);
      ctx.stroke();
    }
  }

  const glow = (color: string, blur: number) => { if (pal.neon) { ctx.shadowColor = color; ctx.shadowBlur = blur; } };
  const noGlow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; };

  // ---- bases
  const drawBase = (gx: number, gy: number, t: Theme) => {
    const x = gx * C + 3, y = gy * C + 3, s = 6 * C - 6;
    const g = ctx.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, t.light); g.addColorStop(0.35, t.primary); g.addColorStop(1, t.secondary);
    glow(t.primary, 16);
    rr(ctx, x, y, s, s, C * 0.55);
    ctx.fillStyle = g;
    ctx.fill();
    noGlow();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.stroke();

    // inner yard
    const yx = (gx + 1) * C, yy = (gy + 1) * C, ys = 4 * C;
    rr(ctx, yx, yy, ys, ys, C * 0.45);
    ctx.fillStyle = pal.yard;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.yardStroke;
    ctx.stroke();
    // soft inner shadow
    const sh = ctx.createLinearGradient(yx, yy, yx, yy + ys);
    sh.addColorStop(0, 'rgba(0,0,0,0.10)'); sh.addColorStop(0.25, 'rgba(0,0,0,0)');
    rr(ctx, yx, yy, ys, ys, C * 0.45);
    ctx.fillStyle = sh;
    ctx.fill();

    // four token spots
    [[2, 2], [4, 2], [2, 4], [4, 4]].forEach(([ox, oy]) => {
      const cx = (gx + ox) * C, cy = (gy + oy) * C;
      const rg = ctx.createRadialGradient(cx - C * 0.15, cy - C * 0.15, C * 0.05, cx, cy, C * 0.62);
      rg.addColorStop(0, t.light); rg.addColorStop(1, t.primary);
      ctx.beginPath();
      ctx.arc(cx, cy, 0.62 * C, 0, Math.PI * 2);
      ctx.fillStyle = rg;
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = t.primary;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 0.62 * C - 5, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.stroke();
    });
  };
  drawBase(0, 0, COLOR_THEMES.red);
  drawBase(9, 0, COLOR_THEMES.green);
  drawBase(9, 9, COLOR_THEMES.yellow);
  drawBase(0, 9, COLOR_THEMES.blue);

  // ---- track and home columns
  const START: Record<string, Color> = { '6,1': 'red', '1,8': 'green', '8,13': 'yellow', '13,6': 'blue' };
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const inBase = (r < 6 && c < 6) || (r < 6 && c > 8) || (r > 8 && c < 6) || (r > 8 && c > 8);
      const inCentre = r >= 6 && r <= 8 && c >= 6 && c <= 8;
      if (inBase || inCentre) continue;

      let tint: Theme | null = null;
      if (r === 7 && c > 0 && c < 6) tint = COLOR_THEMES.red;
      else if (c === 7 && r > 0 && r < 6) tint = COLOR_THEMES.green;
      else if (r === 7 && c > 8 && c < 14) tint = COLOR_THEMES.yellow;
      else if (c === 7 && r > 8 && r < 14) tint = COLOR_THEMES.blue;
      const startColor = START[`${r},${c}`];
      if (startColor) tint = COLOR_THEMES[startColor];

      const x = c * C + 1.5, y = r * C + 1.5, s = C - 3;
      rr(ctx, x, y, s, s, C * 0.16);
      if (tint) {
        const g = ctx.createLinearGradient(x, y, x, y + s);
        g.addColorStop(0, tint.light); g.addColorStop(0.5, tint.primary); g.addColorStop(1, tint.secondary);
        glow(tint.primary, 8);
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(x, y, x, y + s);
        g.addColorStop(0, pal.cell[0]); g.addColorStop(1, pal.cell[1]);
        ctx.fillStyle = g;
      }
      ctx.fill();
      noGlow();
      ctx.lineWidth = 1;
      ctx.strokeStyle = tint ? 'rgba(255,255,255,0.45)' : pal.cellStroke;
      ctx.stroke();
    }
  }

  // arrows along the home columns (they point to the centre)
  const chevron = (cx: number, cy: number, dx: number, dy: number) => {
    const a = C * 0.17;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath();
    ctx.moveTo(-a, -a * 1.2); ctx.lineTo(a * 0.7, 0); ctx.lineTo(-a, a * 1.2);
    ctx.lineWidth = Math.max(2, C * 0.07);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.stroke();
    ctx.restore();
  };
  for (let i = 1; i <= 5; i++) {
    chevron((i + 0.5) * C, 7.5 * C, 1, 0);          // red  >
    chevron(7.5 * C, (i + 0.5) * C, 0, 1);          // green v
    chevron((14 - i + 0.5) * C, 7.5 * C, -1, 0);    // yellow <
    chevron(7.5 * C, (14 - i + 0.5) * C, 0, -1);    // blue ^
  }

  // safe-cell stars
  SAFE_INDICES.forEach(idx => {
    const p = MAIN_CIRCUIT[idx];
    const isStart = idx % 13 === 0;
    star(ctx, (p.x + 0.5) * C, (p.y + 0.5) * C, C * 0.32, C * 0.14, isStart ? '#FFFFFF' : pal.star, isStart ? 'rgba(15,23,42,0.35)' : 'rgba(120,53,15,0.6)');
  });

  // ---- centre: four triangles meeting in a jewel
  const mid = 7.5 * C;
  const tri = (ax: number, ay: number, bx: number, by: number, t: Theme) => {
    const g = ctx.createLinearGradient((ax + bx) / 2 * C, (ay + by) / 2 * C, mid, mid);
    g.addColorStop(0, t.primary); g.addColorStop(1, t.light);
    ctx.beginPath();
    ctx.moveTo(ax * C, ay * C); ctx.lineTo(bx * C, by * C); ctx.lineTo(mid, mid);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.stroke();
  };
  tri(6, 6, 6, 9, COLOR_THEMES.red);
  tri(6, 6, 9, 6, COLOR_THEMES.green);
  tri(9, 6, 9, 9, COLOR_THEMES.yellow);
  tri(6, 9, 9, 9, COLOR_THEMES.blue);

  ctx.beginPath();
  ctx.arc(mid, mid, C * 0.5, 0, Math.PI * 2);
  const jg = ctx.createRadialGradient(mid - 5, mid - 5, 2, mid, mid, C * 0.5);
  jg.addColorStop(0, '#FFFFFF'); jg.addColorStop(1, pal.centreRing);
  ctx.fillStyle = jg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();
  star(ctx, mid, mid, C * 0.3, C * 0.13, '#F59E0B', 'rgba(120,53,15,0.6)');

  // outer edge
  ctx.lineWidth = 3;
  ctx.strokeStyle = pal.neon ? 'rgba(34,211,238,0.8)' : 'rgba(15,23,42,0.35)';
  ctx.strokeRect(1.5, 1.5, LOGICAL - 3, LOGICAL - 3);
}

const cache = new Map<string, HTMLCanvasElement>();
/** The finished (static) board for a skin at a pixel ratio. Draw it with drawImage(c, 0, 0, LOGICAL, LOGICAL). */
export function getStaticBoard(skin: string, dpr: number): HTMLCanvasElement {
  const key = `${skin}@${dpr}`;
  let c = cache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = Math.round(LOGICAL * dpr);
    c.height = Math.round(LOGICAL * dpr);
    const ctx = c.getContext('2d');
    if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); paintBoard(ctx, skin); }
    cache.set(key, c);
  }
  return c;
}

/** A pawn: round base, tapered body and a glossy head. */
export function drawToken(
  ctx: CanvasRenderingContext2D, px: number, py: number, r: number,
  color: Color, skin: string, movable: boolean, now: number
) {
  const theme = COLOR_THEMES[color];
  const gold = skin === 'gold';
  const neon = skin === 'neon';

  // floor shadow
  ctx.beginPath();
  ctx.ellipse(px, py + r * 0.82, r * 0.95, r * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.fill();

  if (movable) {
    const pulse = 4 + Math.sin(now / 160) * 2.5;
    ctx.beginPath();
    ctx.arc(px, py, r + pulse + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
  }

  const light = gold ? '#FDE68A' : theme.light;
  const main = gold ? '#F59E0B' : theme.primary;
  const dark = gold ? '#B45309' : theme.secondary;
  const w = r * 0.98;

  if (neon) { ctx.shadowColor = theme.light; ctx.shadowBlur = 10; }

  // body
  const bodyG = ctx.createLinearGradient(px - w, py, px + w, py);
  bodyG.addColorStop(0, dark); bodyG.addColorStop(0.45, main); bodyG.addColorStop(1, dark);
  ctx.beginPath();
  ctx.moveTo(px - w, py + r * 0.78);
  ctx.quadraticCurveTo(px - w * 0.95, py + r * 0.2, px - w * 0.36, py - r * 0.1);
  ctx.lineTo(px + w * 0.36, py - r * 0.1);
  ctx.quadraticCurveTo(px + w * 0.95, py + r * 0.2, px + w, py + r * 0.78);
  ctx.closePath();
  ctx.fillStyle = bodyG;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.1);
  ctx.strokeStyle = gold ? '#FEF3C7' : 'rgba(255,255,255,0.9)';
  ctx.stroke();

  // collar
  ctx.beginPath();
  ctx.ellipse(px, py - r * 0.08, w * 0.5, r * 0.13, 0, 0, Math.PI * 2);
  ctx.fillStyle = light;
  ctx.fill();

  // head
  const hg = ctx.createRadialGradient(px - r * 0.2, py - r * 0.7, r * 0.05, px, py - r * 0.45, r * 0.55);
  hg.addColorStop(0, light); hg.addColorStop(0.5, main); hg.addColorStop(1, dark);
  ctx.beginPath();
  ctx.arc(px, py - r * 0.45, r * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.1);
  ctx.strokeStyle = gold ? '#FEF3C7' : 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;

  if (gold) {
    // keep the owner readable on gold pawns
    ctx.beginPath();
    ctx.arc(px, py - r * 0.45, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = theme.primary;
    ctx.fill();
  }

  // gloss
  ctx.beginPath();
  ctx.arc(px - r * 0.17, py - r * 0.62, r * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fill();
}

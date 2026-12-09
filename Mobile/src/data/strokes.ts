import strokesRaw from './strokes.json';

export interface StrokeEntry {
  s: string[]; // SVG path d strings in 109x109 viewBox
  n: [number, number][]; // stroke number coordinates
}

export const STROKES = strokesRaw as unknown as Record<string, StrokeEntry>;

export type Point = [number, number];

// Pure-JS SVG path sampler for M, L, H, V, C, S, Q, T commands in KanjiVG 109x109 paths.
export function sampleSvgPath(d: string, numPts = 24): { pts: Point[]; len: number } {
  const polyline = flattenSvgPath(d);
  const len = polyLength(polyline);
  const pts = resamplePoints(polyline, numPts);
  return { pts, len };
}

export const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function polyLength(pts: Point[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1], pts[i]);
  }
  return total;
}

export function resamplePoints(pts: Point[], n = 24): Point[] {
  if (!pts.length) return Array.from({ length: n }, () => [0, 0]);
  if (pts.length < 2) return Array.from({ length: n }, () => pts[0]);
  const L = polyLength(pts);
  if (L === 0) return Array.from({ length: n }, () => pts[0]);
  const out: Point[] = [pts[0]];
  let acc = 0;
  let k = 1;
  const step = L / (n - 1);
  let prev = pts[0];
  while (out.length < n - 1 && k < pts.length) {
    const d = dist(prev, pts[k]);
    if (acc + d >= step && d > 0) {
      const r = (step - acc) / d;
      prev = [prev[0] + r * (pts[k][0] - prev[0]), prev[1] + r * (pts[k][1] - prev[1])];
      out.push(prev);
      acc = 0;
    } else {
      acc += d;
      prev = pts[k];
      k++;
    }
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}

export function matchesStroke(userPts: Point[], expected: { pts: Point[]; len: number }): boolean {
  const u = resamplePoints(userPts, 24);
  const ulen = polyLength(userPts);
  const short = expected.len < 22;
  const tol = short ? 17 : 14;
  if (short) {
    return (
      dist(u[0], expected.pts[0]) < tol * 1.6 &&
      dist(u[23], expected.pts[23]) < tol * 1.8 &&
      ulen < Math.max(40, expected.len * 3)
    );
  }
  let avg = 0;
  for (let k = 0; k < u.length; k++) avg += dist(u[k], expected.pts[k]);
  avg /= u.length;
  return (
    avg < tol &&
    dist(u[0], expected.pts[0]) < tol * 1.7 &&
    dist(u[23], expected.pts[23]) < tol * 1.7 &&
    ulen > expected.len * 0.45 &&
    ulen < expected.len * 2
  );
}

function flattenSvgPath(d: string): Point[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const pts: Point[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCp: Point | null = null;

  const num = () => parseFloat(tokens[i++]);
  const isCmd = (tok: string) => /^[a-zA-Z]$/.test(tok);

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx;
        cy = sy;
        pts.push([cx, cy]);
        lastCp = null;
        continue;
      }
    }
    switch (cmd) {
      case 'M':
      case 'm': {
        const rel = cmd === 'm';
        const nx = num() + (rel ? cx : 0);
        const ny = num() + (rel ? cy : 0);
        cx = nx;
        cy = ny;
        sx = nx;
        sy = ny;
        pts.push([cx, cy]);
        cmd = rel ? 'l' : 'L';
        lastCp = null;
        break;
      }
      case 'L':
      case 'l': {
        const rel = cmd === 'l';
        cx = num() + (rel ? cx : 0);
        cy = num() + (rel ? cy : 0);
        pts.push([cx, cy]);
        lastCp = null;
        break;
      }
      case 'H':
      case 'h': {
        cx = num() + (cmd === 'h' ? cx : 0);
        pts.push([cx, cy]);
        lastCp = null;
        break;
      }
      case 'V':
      case 'v': {
        cy = num() + (cmd === 'v' ? cy : 0);
        pts.push([cx, cy]);
        lastCp = null;
        break;
      }
      case 'C':
      case 'c': {
        const rel = cmd === 'c';
        const x1 = num() + (rel ? cx : 0);
        const y1 = num() + (rel ? cy : 0);
        const x2 = num() + (rel ? cx : 0);
        const y2 = num() + (rel ? cy : 0);
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        for (let t = 1; t <= 8; t++) {
          const u = t / 8;
          const m = 1 - u;
          pts.push([
            m * m * m * cx + 3 * m * m * u * x1 + 3 * m * u * u * x2 + u * u * u * x,
            m * m * m * cy + 3 * m * m * u * y1 + 3 * m * u * u * y2 + u * u * u * y,
          ]);
        }
        lastCp = [x2, y2];
        cx = x;
        cy = y;
        break;
      }
      case 'S':
      case 's': {
        const rel = cmd === 's';
        const x1: number = lastCp ? 2 * cx - lastCp[0] : cx;
        const y1: number = lastCp ? 2 * cy - lastCp[1] : cy;
        const x2 = num() + (rel ? cx : 0);
        const y2 = num() + (rel ? cy : 0);
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        for (let t = 1; t <= 8; t++) {
          const u = t / 8;
          const m = 1 - u;
          pts.push([
            m * m * m * cx + 3 * m * m * u * x1 + 3 * m * u * u * x2 + u * u * u * x,
            m * m * m * cy + 3 * m * m * u * y1 + 3 * m * u * u * y2 + u * u * u * y,
          ]);
        }
        lastCp = [x2, y2];
        cx = x;
        cy = y;
        break;
      }
      case 'Q':
      case 'q': {
        const rel = cmd === 'q';
        const x1 = num() + (rel ? cx : 0);
        const y1 = num() + (rel ? cy : 0);
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        for (let t = 1; t <= 6; t++) {
          const u = t / 6;
          const m = 1 - u;
          pts.push([
            m * m * cx + 2 * m * u * x1 + u * u * x,
            m * m * cy + 2 * m * u * y1 + u * u * y,
          ]);
        }
        lastCp = [x1, y1];
        cx = x;
        cy = y;
        break;
      }
      case 'T':
      case 't': {
        const rel = cmd === 't';
        const x1: number = lastCp ? 2 * cx - lastCp[0] : cx;
        const y1: number = lastCp ? 2 * cy - lastCp[1] : cy;
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        for (let t = 1; t <= 6; t++) {
          const u = t / 6;
          const m = 1 - u;
          pts.push([
            m * m * cx + 2 * m * u * x1 + u * u * x,
            m * m * cy + 2 * m * u * y1 + u * u * y,
          ]);
        }
        lastCp = [x1, y1];
        cx = x;
        cy = y;
        break;
      }
      default:
        i++;
        break;
    }
  }
  return pts;
}

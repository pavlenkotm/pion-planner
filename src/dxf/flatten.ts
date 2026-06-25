// Превращение примитивов DXF в полилинии (наборы точек).
// Дуги, окружности, эллипсы и сплайны дискретизируются; результат прореживается
// алгоритмом Рамера—Дугласа—Пекера, чтобы держать геометрию компактной.
// автор: pavlenkotm

import type { DxfEntity, PolyVertex } from './parser';
import type { Point } from '../geometry/types';

export interface FlatPath {
  layer: string;
  points: Point[];
  closed: boolean;
}

const TAU = Math.PI * 2;

function arcSegments(angleSpan: number): number {
  const n = Math.ceil(Math.abs(angleSpan) / (TAU / 72));
  return Math.max(2, Math.min(180, n));
}

function flattenArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): Point[] {
  let a0 = (startDeg * Math.PI) / 180;
  let a1 = (endDeg * Math.PI) / 180;
  // дуга DXF всегда против часовой стрелки от start к end
  while (a1 < a0) a1 += TAU;
  const span = a1 - a0;
  const steps = arcSegments(span);
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (span * i) / steps;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

function flattenEllipse(e: Extract<DxfEntity, { type: 'ELLIPSE' }>): Point[] {
  const majLen = Math.hypot(e.mx, e.my);
  if (majLen < 1e-9) return [{ x: e.cx, y: e.cy }];
  const ux = e.mx / majLen;
  const uy = e.my / majLen;
  const minLen = majLen * e.ratio;
  let t0 = e.start;
  let t1 = e.end;
  while (t1 < t0) t1 += TAU;
  const span = t1 - t0;
  const steps = arcSegments(span);
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = t0 + (span * i) / steps;
    const ca = Math.cos(t) * majLen;
    const sa = Math.sin(t) * minLen;
    // точка = центр + ca*большая_ось + sa*малая_ось (малая ось — перпендикуляр)
    pts.push({ x: e.cx + ca * ux - sa * uy, y: e.cy + ca * uy + sa * ux });
  }
  return pts;
}

// Дуга, заданная выпуклостью (bulge) между двумя вершинами полилинии.
function flattenBulge(a: PolyVertex, b: PolyVertex): Point[] {
  const seg = [{ x: b.x, y: b.y }];
  if (!Number.isFinite(a.bulge) || Math.abs(a.bulge) < 1e-9) return seg;
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 1e-9) return seg; // совпадающие вершины
  const theta = 4 * Math.atan(a.bulge);
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-12) return seg;
  const r = chord / (2 * sinHalf);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // r уже знаковый (sin(theta/2) меняет знак для отрицательного bulge), поэтому
  // dist — знаковая апофема и сама ставит центр на нужную сторону хорды.
  const dist = (r * Math.cos(theta / 2));
  const nx = -(b.y - a.y) / chord;
  const ny = (b.x - a.x) / chord;
  const cx = mid.x + nx * dist;
  const cy = mid.y + ny * dist;
  let a0 = Math.atan2(a.y - cy, a.x - cx);
  let a1 = Math.atan2(b.y - cy, b.x - cx);
  if (a.bulge > 0) {
    while (a1 < a0) a1 += TAU;
  } else {
    while (a1 > a0) a1 -= TAU;
  }
  const span = a1 - a0;
  const steps = arcSegments(span);
  const pts: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const ang = a0 + (span * i) / steps;
    pts.push({ x: cx + Math.abs(r) * Math.cos(ang), y: cy + Math.abs(r) * Math.sin(ang) });
  }
  return pts;
}

// Вычисление точки B-сплайна по алгоритму Де Бура.
function deBoor(u: number, degree: number, knots: number[], ctrl: { x: number; y: number }[]): Point {
  const m = knots.length - 1;
  let k = degree;
  while (k < m - degree && u >= knots[k + 1]) k++;
  const d: Point[] = [];
  for (let j = 0; j <= degree; j++) {
    const idx = Math.min(Math.max(j + k - degree, 0), ctrl.length - 1);
    d.push({ x: ctrl[idx].x, y: ctrl[idx].y });
  }
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = j + k - degree;
      const denom = knots[i + degree - r + 1] - knots[i];
      const alpha = Math.abs(denom) < 1e-12 ? 0 : (u - knots[i]) / denom;
      d[j] = {
        x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
        y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
      };
    }
  }
  return d[degree];
}

// Интерполяционная кривая Катмулла—Рома через опорные точки (для сплайнов,
// заданных только fit-точками, как при «рисовании по точкам» в КОМПАС).
function catmullRom(points: Point[], closed: boolean): Point[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const get = (i: number): Point =>
    closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))];
  const seg = 12;
  const out: Point[] = [];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let k = 0; k < seg; k++) {
      const t = k / seg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(get(last));
  return out;
}

function flattenSpline(s: Extract<DxfEntity, { type: 'SPLINE' }>): Point[] {
  const degree = Math.min(s.degree, Math.max(1, s.ctrl.length - 1));
  // полноценный зажатый B-сплайн: узлов хватает на degree + ctrl + 1
  const validBspline = s.ctrl.length >= 2 && s.knots.length >= s.ctrl.length + degree + 1;
  if (validBspline) {
    const m = s.knots.length - 1;
    const uMin = s.knots[degree];
    const uMax = s.knots[m - degree];
    if (uMax > uMin) {
      const steps = Math.max(16, Math.min(160, s.ctrl.length * 6));
      const pts: Point[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = uMin + ((uMax - uMin) * i) / steps;
        const uu = i === steps ? uMax - 1e-9 : u;
        pts.push(deBoor(uu, degree, s.knots, s.ctrl));
      }
      return pts;
    }
  }
  // сплайн задан опорными (fit) точками — строим кривую через них
  if (s.fit.length >= 2) return catmullRom(s.fit, s.closed);
  if (s.ctrl.length >= 2) return s.ctrl.slice();
  return [];
}

function flattenPolyline(verts: PolyVertex[], closed: boolean): Point[] {
  if (verts.length === 0) return [];
  const pts: Point[] = [{ x: verts[0].x, y: verts[0].y }];
  const limit = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < limit; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    pts.push(...flattenBulge(a, b));
  }
  return pts;
}

// Упрощение полилинии (Рамер—Дуглас—Пекер).
export function simplify(points: Point[], tol: number): Point[] {
  if (points.length <= 2) return points;
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    const a = points[s];
    const b = points[e];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    for (let i = s + 1; i < e; i++) {
      const p = points[i];
      // для замкнутых контуров концы совпадают (len≈0) — тогда берём расстояние
      // от опорной точки, иначе все промежуточные точки ошибочно отбрасываются
      const d =
        len < 1e-9
          ? Math.hypot(p.x - a.x, p.y - a.y)
          : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tol && idx !== -1) {
      keep[idx] = true;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export interface FlattenOptions {
  tolerance?: number; // мм, допуск упрощения (0 — без упрощения)
}

export function flattenEntities(entities: DxfEntity[], opts: FlattenOptions = {}): FlatPath[] {
  const tol = opts.tolerance ?? 0;
  const out: FlatPath[] = [];
  for (const e of entities) {
    let points: Point[] = [];
    let closed = false;
    switch (e.type) {
      case 'LINE':
        points = [
          { x: e.x1, y: e.y1 },
          { x: e.x2, y: e.y2 },
        ];
        break;
      case 'CIRCLE':
        points = flattenArc(e.cx, e.cy, e.r, 0, 360);
        closed = true;
        break;
      case 'ARC':
        points = flattenArc(e.cx, e.cy, e.r, e.start, e.end);
        break;
      case 'ELLIPSE':
        points = flattenEllipse(e);
        closed = Math.abs(Math.abs(e.end - e.start) - TAU) < 1e-3;
        break;
      case 'POLYLINE':
        points = flattenPolyline(e.verts, e.closed);
        closed = e.closed;
        break;
      case 'SPLINE':
        points = flattenSpline(e);
        closed = e.closed;
        break;
    }
    if (points.length < 2) continue;
    if (tol > 0) points = simplify(points, tol);
    if (points.length < 2) continue;
    out.push({ layer: e.layer, points, closed });
  }
  return out;
}

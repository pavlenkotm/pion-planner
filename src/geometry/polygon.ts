// Операции над полигонами: выпуклая оболочка, проверки пересечения и вложенности.
// Оболочки оборудования и зон падения всегда выпуклые, поэтому для проверки
// перекрытия применяется теорема о разделяющей оси (SAT) — быстро и точно.
// автор: pavlenkotm

import type { Point } from './types';

const EPS = 1e-6;

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// Выпуклая оболочка набора точек (алгоритм Эндрю, monotone chain).
// Результат — против часовой стрелки, без повторяющейся замыкающей точки.
export function convexHull(input: Point[]): Point[] {
  const pts = input
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice()
    .sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const n = pts.length;
  if (n < 3) return dedupe(pts);

  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  return hull.length >= 3 ? hull : dedupe(pts);
}

function dedupe(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    if (!out.some((q) => Math.abs(q.x - p.x) < EPS && Math.abs(q.y - p.y) < EPS)) out.push(p);
  }
  return out;
}

// Проекция полигона на ось n; возвращает [min, max].
function project(poly: Point[], nx: number, ny: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = p.x * nx + p.y * ny;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

// Перекрываются ли два ВЫПУКЛЫХ полигона (касание краями не считается перекрытием).
export function convexOverlap(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      // нормаль к ребру
      const nx = -(p2.y - p1.y);
      const ny = p2.x - p1.x;
      const len = Math.hypot(nx, ny);
      if (len < EPS) continue;
      const [amin, amax] = project(a, nx / len, ny / len);
      const [bmin, bmax] = project(b, nx / len, ny / len);
      // нашлась разделяющая ось — полигоны не перекрываются
      if (amax <= bmin + EPS || bmax <= amin + EPS) return false;
    }
  }
  return true;
}

// Точка внутри произвольного (в т.ч. невыпуклого) полигона — алгоритм трассировки луча
// с полуоткрытым правилом для рёбер (корректно считает вершины). Точки ровно на границе
// классифицируются детерминированно, но без гарантии «внутри»; для контроля выхода за
// контур площадки этого достаточно (координаты целые в мм, попадание точно на ребро
// практически не встречается).
export function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const intersect =
      a.y > pt.y !== b.y > pt.y &&
      pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

// Полностью ли полигон inner лежит внутри произвольного полигона outer.
// Используется для проверки, что оборудование не вышло за контур площадки.
export function polygonInsidePolygon(inner: Point[], outer: Point[]): boolean {
  for (const p of inner) {
    if (!pointInPolygon(p, outer)) return false;
  }
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % inner.length];
    for (let j = 0; j < outer.length; j++) {
      const c = outer[j];
      const d = outer[(j + 1) % outer.length];
      if (segIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

// Точка внутри региона из нескольких колец (правило чётности — учитывает дыры).
export function pointInRings(pt: Point, rings: Point[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function ringsBounds(rings: Point[][]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings)
    for (const p of r) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  return [minX, minY, maxX, maxY];
}

// Перекрываются ли два региона (наборы колец). Корректно для вогнутых форм и
// колец с дырами: проверяем пересечение рёбер и взаимное вложение вершин.
export function regionsOverlap(a: Point[][], b: Point[][]): boolean {
  if (!a.length || !b.length) return false;
  // быстрый отсев по габаритам
  const [aMinX, aMinY, aMaxX, aMaxY] = ringsBounds(a);
  const [bMinX, bMinY, bMaxX, bMaxY] = ringsBounds(b);
  if (aMaxX < bMinX || bMaxX < aMinX || aMaxY < bMinY || bMaxY < aMinY) return false;

  for (const ra of a) {
    for (let i = 0; i < ra.length; i++) {
      const a1 = ra[i];
      const a2 = ra[(i + 1) % ra.length];
      for (const rb of b) {
        for (let j = 0; j < rb.length; j++) {
          if (segIntersect(a1, a2, rb[j], rb[(j + 1) % rb.length])) return true;
        }
      }
    }
  }
  for (const ra of a) for (const p of ra) if (pointInRings(p, b)) return true;
  for (const rb of b) for (const p of rb) if (pointInRings(p, a)) return true;
  return false;
}

// Лёгкое сжатие кольца к центру (мм) — чтобы объект, лежащий ровно на границе
// контура, считался внутри, а не снаружи из-за неоднозначности границы.
function insetRing(ring: Point[], d: number): Point[] {
  let cx = 0;
  let cy = 0;
  for (const p of ring) {
    cx += p.x;
    cy += p.y;
  }
  cx /= ring.length;
  cy /= ring.length;
  return ring.map((p) => {
    const dx = cx - p.x;
    const dy = cy - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const t = Math.min(d / len, 0.49);
    return { x: p.x + dx * t, y: p.y + dy * t };
  });
}

// Полностью ли регион (набор колец) лежит внутри контура (с допуском ~2 мм).
export function ringsInsidePolygon(rings: Point[][], outer: Point[]): boolean {
  return rings.every((r) => polygonInsidePolygon(insetRing(r, 2), outer));
}

// Габаритный прямоугольник минимальной площади (метод вращающихся опор по
// выпуклой оболочке). Даёт реальные размеры площадки даже после поворота, в
// отличие от осевого bbox. Возвращает стороны (большую и меньшую) в тех же
// единицах, что и точки.
export function minAreaBox(points: Point[]): { long: number; short: number } {
  const hull = convexHull(points);
  if (hull.length < 2) return { long: 0, short: 0 };
  let best = { w: Infinity, h: Infinity, area: Infinity };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const c = hull[(i + 1) % hull.length];
    const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    const ux = (c.x - a.x) / len;
    const uy = (c.y - a.y) / len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const w = maxU - minU;
    const h = maxV - minV;
    if (w * h < best.area) best = { w, h, area: w * h };
  }
  return { long: Math.max(best.w, best.h), short: Math.min(best.w, best.h) };
}

export function polygonArea(poly: Point[]): number {
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    area += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
  }
  return Math.abs(area) / 2;
}

// Поворот точки на angle (градусы) вокруг начала координат и сдвиг на (tx, ty).
export function transform(p: Point, angleDeg: number, tx: number, ty: number): Point {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s + tx, y: p.x * s + p.y * c + ty };
}

export function transformAll(pts: Point[], angleDeg: number, tx: number, ty: number): Point[] {
  return pts.map((p) => transform(p, angleDeg, tx, ty));
}

// Импорт контура площадки из пользовательского DXF.
// Берём наибольший замкнутый контур; открытые сегменты при необходимости
// сшиваются по совпадающим концам. Результат отражается по Y и центрируется.
// автор: pavlenkotm

import { parseDxf } from '../dxf/parser';
import { flattenEntities } from '../dxf/flatten';
import { polygonArea, convexHull } from '../geometry/polygon';
import { bboxOf } from '../geometry/types';
import type { Point } from '../geometry/types';

const TOL = 8; // мм, допуск совпадения концов

function near(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < TOL && Math.abs(a.y - b.y) < TOL;
}

function chainLoops(polys: Point[][]): Point[][] {
  const used = new Array(polys.length).fill(false);
  const loops: Point[][] = [];
  for (let i = 0; i < polys.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain = polys[i].slice();
    let extended = true;
    while (extended) {
      extended = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];
      for (let j = 0; j < polys.length; j++) {
        if (used[j]) continue;
        const seg = polys[j];
        const a = seg[0];
        const b = seg[seg.length - 1];
        // присоединяем сегмент и к хвосту, и к голове цепочки (в любом направлении)
        if (near(tail, a)) chain.push(...seg.slice(1));
        else if (near(tail, b)) chain.push(...seg.slice(0, -1).reverse());
        else if (near(head, b)) chain.unshift(...seg.slice(0, -1));
        else if (near(head, a)) chain.unshift(...seg.slice(1).reverse());
        else continue;
        used[j] = true;
        extended = true;
        break;
      }
    }
    loops.push(chain);
  }
  return loops;
}

function isClosed(loop: Point[]): boolean {
  return loop.length >= 3 && near(loop[0], loop[loop.length - 1]);
}

const MIN_AREA = 1000; // мм², отсекаем вырожденные петли

export type ContourResult = { outline: Point[] } | { error: 'no-geometry' | 'no-contour' };

// Распознаёт контур площадки из DXF (экранное пространство, центрирован).
export function loadContourFromDxf(text: string): ContourResult {
  const flat = flattenEntities(parseDxf(text), { tolerance: 5 });
  if (!flat.length) return { error: 'no-geometry' };

  // кандидаты: замкнутые пути + реально замкнувшиеся петли из открытых сегментов
  const candidates: Point[][] = [];
  for (const f of flat) {
    if (f.closed && f.points.length >= 3) candidates.push(f.points);
  }
  const openPaths = flat.filter((f) => !f.closed).map((f) => f.points);
  for (const loop of chainLoops(openPaths)) {
    if (isClosed(loop)) candidates.push(loop);
  }

  // берём кандидата с наибольшей площадью
  let outline: Point[] | null = null;
  let bestArea = MIN_AREA;
  for (const c of candidates) {
    const a = polygonArea(c);
    if (a > bestArea) {
      bestArea = a;
      outline = c;
    }
  }

  // последняя попытка — выпуклая оболочка всех точек (может огрубить вогнутый контур)
  if (!outline) {
    const hull = convexHull(flat.flatMap((f) => f.points));
    if (hull.length >= 3 && polygonArea(hull) > MIN_AREA) outline = hull;
  }
  if (!outline) return { error: 'no-contour' };

  // отражаем по Y и центрируем
  const flipped = outline.map((p) => ({ x: p.x, y: -p.y }));
  const box = bboxOf(flipped);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return { outline: flipped.map((p) => ({ x: Math.round(p.x - cx), y: Math.round(p.y - cy) })) };
}

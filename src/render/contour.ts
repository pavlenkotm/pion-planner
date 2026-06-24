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
      const end = chain[chain.length - 1];
      for (let j = 0; j < polys.length; j++) {
        if (used[j]) continue;
        const seg = polys[j];
        if (near(end, seg[0])) {
          chain.push(...seg.slice(1));
          used[j] = true;
          extended = true;
          break;
        }
        if (near(end, seg[seg.length - 1])) {
          chain.push(...seg.slice(0, -1).reverse());
          used[j] = true;
          extended = true;
          break;
        }
      }
    }
    loops.push(chain);
  }
  return loops;
}

const MIN_AREA = 1000; // мм², отсекаем вырожденные петли

// Возвращает контур площадки (экранное пространство, центрирован) либо null.
export function loadContourFromDxf(text: string): Point[] | null {
  const entities = parseDxf(text);
  const flat = flattenEntities(entities, { tolerance: 5 });
  if (!flat.length) return null;

  // кандидаты: замкнутые пути + петли, сшитые из открытых сегментов
  const candidates: Point[][] = [];
  for (const f of flat) {
    if (f.closed && f.points.length >= 3) candidates.push(f.points);
  }
  const openPaths = flat.filter((f) => !f.closed).map((f) => f.points);
  for (const loop of chainLoops(openPaths)) {
    if (loop.length >= 3) candidates.push(loop);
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

  // запасной вариант — выпуклая оболочка всех точек
  if (!outline || outline.length < 3) {
    outline = convexHull(flat.flatMap((f) => f.points));
  }
  if (!outline || outline.length < 3) return null;

  // отражаем по Y и центрируем
  const flipped = outline.map((p) => ({ x: p.x, y: -p.y }));
  const box = bboxOf(flipped);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return flipped.map((p) => ({ x: Math.round(p.x - cx), y: Math.round(p.y - cy) }));
}

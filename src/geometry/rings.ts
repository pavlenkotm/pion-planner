// Сборка замкнутых колец из набора путей (отрезков). Используется и для зон
// падения / тел оборудования, и для контура площадки.
// автор: pavlenkotm

import type { Point } from './types';
import { polygonArea, convexHull } from './polygon';

const TOL = 8; // мм, допуск совпадения концов по умолчанию

// Евклидово расстояние, а не «квадрат» по осям, иначе диагональный зазор до
// ~1.41·tol ошибочно считается совпадением.
export function near(a: Point, b: Point, tol = TOL): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy < tol * tol;
}

export function isClosedLoop(loop: Point[], tol = TOL): boolean {
  return loop.length >= 3 && near(loop[0], loop[loop.length - 1], tol);
}

// Сшивает открытые ломаные в цепочки, присоединяя сегменты и к хвосту, и к голове.
export function chainLoops(polys: Point[][], tol = TOL): Point[][] {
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
        if (near(tail, a, tol)) chain.push(...seg.slice(1));
        else if (near(tail, b, tol)) chain.push(...seg.slice(0, -1).reverse());
        else if (near(head, b, tol)) chain.unshift(...seg.slice(0, -1));
        else if (near(head, a, tol)) chain.unshift(...seg.slice(1).reverse());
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

// Реальные кольца региона: замкнутые пути напрямую + сшитые замкнувшиеся петли.
// Если ничего не замкнулось — выпуклая оболочка всех точек как одно кольцо.
export function chainRings(paths: { points: Point[]; closed: boolean }[]): Point[][] {
  const rings: Point[][] = [];
  for (const p of paths) {
    if (p.closed && p.points.length >= 3) rings.push(p.points);
  }
  const open = paths.filter((p) => !p.closed).map((p) => p.points);
  for (const loop of chainLoops(open)) {
    if (isClosedLoop(loop)) rings.push(loop);
  }
  const real = rings.filter((r) => polygonArea(r) > 1);
  if (real.length) return real;
  const hull = convexHull(paths.flatMap((p) => p.points));
  return hull.length >= 3 ? [hull] : [];
}

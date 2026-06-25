// Импорт контура площадки из пользовательского DXF.
// Берём наибольший замкнутый контур; открытые сегменты при необходимости
// сшиваются по совпадающим концам. Результат отражается по Y и центрируется.
// автор: pavlenkotm

import { parseDxf } from '../dxf/parser';
import { flattenEntities } from '../dxf/flatten';
import { polygonArea } from '../geometry/polygon';
import { chainLoops, isClosedLoop } from '../geometry/rings';
import { bboxOf } from '../geometry/types';
import type { Point } from '../geometry/types';

const MIN_AREA = 1000; // мм², отсекаем вырожденные петли

export type ContourResult = { outline: Point[] } | { error: 'no-geometry' | 'no-contour' };

export interface ContourCandidate {
  outline: Point[]; // в единицах файла, ось Y как в DXF
  area: number; // площадь в единицах файла²
}

export interface ContourPreview {
  candidates: ContourCandidate[]; // отсортированы по убыванию площади
  insUnits: number; // код $INSUNITS (0 если не задан)
}

// Код $INSUNITS из заголовка ($INSUNITS \n 70 \n <код>).
export function readInsUnits(text: string): number {
  const lines = text.split(/\r\n|\r|\n/);
  const i = lines.findIndex((l) => l.trim() === '$INSUNITS');
  const code = i >= 0 ? parseInt((lines[i + 2] ?? '').trim(), 10) : NaN;
  return Number.isFinite(code) ? code : 0;
}

// Коэффициент перевода единиц DXF в миллиметры по коду $INSUNITS.
export function unitScale(code: number): number {
  switch (code) {
    case 1:
      return 25.4; // дюймы
    case 2:
      return 304.8; // футы
    case 5:
      return 10; // сантиметры
    case 6:
      return 1000; // метры
    default:
      return 1; // миллиметры или не указано
  }
}

const mmPerUnit = (text: string): number => unitScale(readInsUnits(text));

// Все замкнутые контуры-кандидаты (в единицах файла) для предпросмотра импорта.
export function parseContourCandidates(text: string): ContourPreview {
  const flat = flattenEntities(parseDxf(text), { tolerance: 0 });
  // точки здесь в единицах файла, поэтому допуск сшивки (8 мм) переводим в них
  const tol = 8 / mmPerUnit(text);
  const raw: Point[][] = [];
  for (const f of flat) if (f.closed && f.points.length >= 3) raw.push(f.points);
  const open = flat.filter((f) => !f.closed).map((f) => f.points);
  for (const loop of chainLoops(open, tol)) if (isClosedLoop(loop, tol)) raw.push(loop);
  const candidates = raw
    .map((outline) => ({ outline, area: polygonArea(outline) }))
    .filter((c) => c.area > 0)
    .sort((a, b) => b.area - a.area);
  return { candidates, insUnits: readInsUnits(text) };
}

// Финализация выбранного контура: масштаб в мм, отражение по Y, центрирование.
export function finalizeContour(outline: Point[], mmScale: number): Point[] {
  const flipped = outline.map((p) => ({ x: p.x * mmScale, y: -p.y * mmScale }));
  const box = bboxOf(flipped);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return flipped.map((p) => ({ x: Math.round(p.x - cx), y: Math.round(p.y - cy) }));
}

// Распознаёт контур площадки из DXF (экранное пространство, центрирован, в мм).
export function loadContourFromDxf(text: string): ContourResult {
  const scale = mmPerUnit(text);
  // допуск упрощения задан в мм, а геометрия пока в единицах файла
  const flat = flattenEntities(parseDxf(text), { tolerance: 5 / scale }).map((f) => ({
    ...f,
    points: f.points.map((p) => ({ x: p.x * scale, y: p.y * scale })),
  }));
  if (!flat.length) return { error: 'no-geometry' };

  // кандидаты: замкнутые пути + реально замкнувшиеся петли из открытых сегментов
  const candidates: Point[][] = [];
  for (const f of flat) {
    if (f.closed && f.points.length >= 3) candidates.push(f.points);
  }
  const openPaths = flat.filter((f) => !f.closed).map((f) => f.points);
  for (const loop of chainLoops(openPaths)) {
    if (isClosedLoop(loop)) candidates.push(loop);
  }

  // берём замкнутого кандидата с наибольшей площадью; «выдумывать» контур из
  // выпуклой оболочки случайных линий не будем — лучше честная ошибка
  let outline: Point[] | null = null;
  let bestArea = MIN_AREA;
  for (const c of candidates) {
    const a = polygonArea(c);
    if (a > bestArea) {
      bestArea = a;
      outline = c;
    }
  }
  if (!outline) return { error: 'no-contour' };

  // отражаем по Y и центрируем
  const flipped = outline.map((p) => ({ x: p.x, y: -p.y }));
  const box = bboxOf(flipped);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return { outline: flipped.map((p) => ({ x: Math.round(p.x - cx), y: Math.round(p.y - cy) })) };
}

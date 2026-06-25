// Подсчёт площадей: площадь контура и площадь покрытия (объединение зон падения).
// Площадь объединения считается растеризацией — точно для перекрывающихся зон.
// автор: pavlenkotm

import type { EquipmentDef, Instance, Plot } from './types';
import type { Point } from '../geometry/types';
import { polygonArea, pointInRings, transformAll } from '../geometry/polygon';
import { bboxOf } from '../geometry/types';

export interface AreaStats {
  plotM2: number; // площадь контура, м²
  coverM2: number; // площадь зон падения (под покрытие), м²
  count: number; // число изделий
}

// Зоны падения каждого экземпляра в мировых координатах (для отрисовки/площади).
function placedDisplayRegions(instances: Instance[], defsById: Map<string, EquipmentDef>): Point[][][] {
  const regions: Point[][][] = [];
  for (const inst of instances) {
    const def = defsById.get(inst.defId);
    if (!def) continue;
    for (const dz of def.displayZones) {
      regions.push(dz.rings.map((r) => transformAll(r, inst.rotation, inst.x, inst.y)));
    }
  }
  return regions;
}

// Площадь объединения зон падения (м²) растровым методом.
function unionAreaM2(regions: Point[][][]): number {
  if (!regions.length) return 0;
  const all: Point[] = regions.flat(2);
  const box = bboxOf(all);
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  if (!(w > 0) || !(h > 0)) return 0;
  // мелкая нижняя граница ячейки уточняет узкие зоны; верхняя плотность для
  // крупных площадок не растёт, чтобы не терять производительность
  const cell = Math.min(400, Math.max(20, Math.max(w, h) / 320));
  let covered = 0;
  for (let y = box.minY + cell / 2; y < box.maxY; y += cell) {
    for (let x = box.minX + cell / 2; x < box.maxX; x += cell) {
      const p = { x, y };
      if (regions.some((rings) => pointInRings(p, rings))) covered += 1;
    }
  }
  return (covered * cell * cell) / 1e6;
}

export function computeStats(
  instances: Instance[],
  defsById: Map<string, EquipmentDef>,
  plot: Plot | null,
): AreaStats {
  return {
    plotM2: plot && plot.outline.length >= 3 ? polygonArea(plot.outline) / 1e6 : 0,
    coverM2: unionAreaM2(placedDisplayRegions(instances, defsById)),
    count: instances.length,
  };
}

// Сводка по изделиям для спецификации: артикул, наименование, категория, количество.
export interface SpecRow {
  article: string;
  name: string;
  category: string;
  count: number;
}

export function equipmentSpec(instances: Instance[], defsById: Map<string, EquipmentDef>): SpecRow[] {
  const byDef = new Map<string, SpecRow>();
  for (const inst of instances) {
    const def = defsById.get(inst.defId);
    if (!def) continue;
    const row = byDef.get(def.id);
    if (row) row.count += 1;
    else byDef.set(def.id, { article: def.article, name: def.name, category: def.category, count: 1 });
  }
  return [...byDef.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

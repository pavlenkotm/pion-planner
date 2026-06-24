// Движок правил расстановки.
//
// Правила:
//   1. Тело (конструкция) одного оборудования не может пересекаться с телом другого — никогда.
//   2. ПП качелей / карусели / горки нельзя пересекать с ЛЮБЫМ ПП другого оборудования.
//   3. ПП песочницы и ПП прочее можно пересекать с другими ПП.
//      => пара ПП запрещена, если хотя бы одно из них «строгое».
//   4. Оборудование должно оставаться внутри контура площадки (если контур задан).
// автор: pavlenkotm

import type { EquipmentDef, Instance, LayerKind, Plot } from './types';
import type { Point } from '../geometry/types';
import { convexOverlap, polygonInsidePolygon, transformAll } from '../geometry/polygon';
import { isStrictZone } from './layers';

export interface PlacedHulls {
  uid: string;
  body: Point[];
  zones: { kind: LayerKind; hull: Point[] }[];
}

export interface UidStatus {
  bodyConflict: boolean;
  bodyInZone: boolean;
  zoneConflicts: Set<LayerKind>;
  outside: boolean;
}

export type Evaluation = Map<string, UidStatus>;

export function placeHulls(inst: Instance, def: EquipmentDef): PlacedHulls {
  return {
    uid: inst.uid,
    body: transformAll(def.bodyHull, inst.rotation, inst.x, inst.y),
    zones: def.zones.map((z) => ({
      kind: z.kind,
      hull: transformAll(z.hull, inst.rotation, inst.x, inst.y),
    })),
  };
}

function emptyStatus(): UidStatus {
  return { bodyConflict: false, bodyInZone: false, zoneConflicts: new Set(), outside: false };
}

export function evaluate(
  instances: Instance[],
  defsById: Map<string, EquipmentDef>,
  plot: Plot | null,
): Evaluation {
  const result: Evaluation = new Map();
  const placed: PlacedHulls[] = [];

  for (const inst of instances) {
    const def = defsById.get(inst.defId);
    if (!def) continue;
    placed.push(placeHulls(inst, def));
    result.set(inst.uid, emptyStatus());
  }

  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      const sa = result.get(a.uid)!;
      const sb = result.get(b.uid)!;

      // правило 1: тело vs тело
      if (convexOverlap(a.body, b.body)) {
        sa.bodyConflict = true;
        sb.bodyConflict = true;
      }

      // правила 2–3: пары пространств падения
      for (const za of a.zones) {
        for (const zb of b.zones) {
          if (!(isStrictZone(za.kind) || isStrictZone(zb.kind))) continue;
          if (convexOverlap(za.hull, zb.hull)) {
            sa.zoneConflicts.add(za.kind);
            sb.zoneConflicts.add(zb.kind);
          }
        }
      }

      // правило 5: строгая ЗП должна быть свободна и от тел другого оборудования
      if (a.zones.some((z) => isStrictZone(z.kind) && convexOverlap(z.hull, b.body))) {
        sb.bodyInZone = true;
      }
      if (b.zones.some((z) => isStrictZone(z.kind) && convexOverlap(z.hull, a.body))) {
        sa.bodyInZone = true;
      }
    }
  }

  // правило 4: тело и зоны падения должны оставаться внутри контура площадки
  if (plot && plot.outline.length >= 3) {
    for (const p of placed) {
      const st = result.get(p.uid)!;
      const inside =
        polygonInsidePolygon(p.body, plot.outline) &&
        p.zones.every((z) => polygonInsidePolygon(z.hull, plot.outline));
      if (!inside) st.outside = true;
    }
  }

  return result;
}

export function hasConflict(st: UidStatus): boolean {
  return st.bodyConflict || st.bodyInZone || st.outside || st.zoneConflicts.size > 0;
}

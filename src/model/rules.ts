// Движок правил расстановки.
//
// Правила (ЗП — зона падения):
//   1. Тело (конструкция) одного оборудования не может пересекаться с телом другого — никогда.
//   2. ЗП качелей / карусели / горки нельзя пересекать с ЛЮБОЙ ЗП другого оборудования.
//   3. ЗП песочницы и ЗП прочее можно пересекать с другими ЗП.
//      => пара ЗП запрещена, если хотя бы одна из них «строгая».
//   4. Оборудование должно оставаться внутри контура площадки (если контур задан).
//   5. Любая ЗП не может пересекаться с телом другого оборудования.
// автор: pavlenkotm

import type { EquipmentDef, Instance, LayerKind, Plot } from './types';
import type { Point } from '../geometry/types';
import { regionsOverlap, ringsInsidePolygon, transformAll } from '../geometry/polygon';
import { isStrictZone } from './layers';

export interface PlacedRegions {
  uid: string;
  body: Point[][];
  zones: { kind: LayerKind; rings: Point[][] }[];
}

export interface UidStatus {
  bodyConflict: boolean;
  bodyInZone: boolean;
  zoneConflicts: Set<LayerKind>;
  outside: boolean;
}

export type Evaluation = Map<string, UidStatus>;

const place = (rings: Point[][], inst: Instance): Point[][] =>
  rings.map((r) => transformAll(r, inst.rotation, inst.x, inst.y));

export function placeRegions(inst: Instance, def: EquipmentDef): PlacedRegions {
  return {
    uid: inst.uid,
    body: place(def.body, inst),
    zones: def.zones.map((z) => ({ kind: z.kind, rings: place(z.rings, inst) })),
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
  const placed: PlacedRegions[] = [];

  for (const inst of instances) {
    const def = defsById.get(inst.defId);
    if (!def) continue;
    placed.push(placeRegions(inst, def));
    result.set(inst.uid, emptyStatus());
  }

  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      const sa = result.get(a.uid)!;
      const sb = result.get(b.uid)!;

      // правило 1: тело vs тело
      if (regionsOverlap(a.body, b.body)) {
        sa.bodyConflict = true;
        sb.bodyConflict = true;
      }

      // правила 2–3: пары зон падения
      for (const za of a.zones) {
        for (const zb of b.zones) {
          if (!(isStrictZone(za.kind) || isStrictZone(zb.kind))) continue;
          if (regionsOverlap(za.rings, zb.rings)) {
            sa.zoneConflicts.add(za.kind);
            sb.zoneConflicts.add(zb.kind);
          }
        }
      }

      // правило 5: ЛЮБАЯ зона падения должна быть свободна от тел другого
      // оборудования. Подсвечиваем и нарушителя (тело), и зону-владельца.
      for (const z of a.zones) {
        if (regionsOverlap(z.rings, b.body)) {
          sb.bodyInZone = true;
          sa.zoneConflicts.add(z.kind);
        }
      }
      for (const z of b.zones) {
        if (regionsOverlap(z.rings, a.body)) {
          sa.bodyInZone = true;
          sb.zoneConflicts.add(z.kind);
        }
      }
    }
  }

  // правило 4: тело и зоны падения должны оставаться внутри контура площадки
  if (plot && plot.outline.length >= 3) {
    for (const p of placed) {
      const st = result.get(p.uid)!;
      const inside =
        ringsInsidePolygon(p.body, plot.outline) &&
        p.zones.every((z) => ringsInsidePolygon(z.rings, plot.outline));
      if (!inside) st.outside = true;
    }
  }

  return result;
}

export function hasConflict(st: UidStatus): boolean {
  return st.bodyConflict || st.bodyInZone || st.outside || st.zoneConflicts.size > 0;
}

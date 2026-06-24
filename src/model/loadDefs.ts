// Загрузка справочника оборудования. В DXF ось Y направлена вверх, а на холсте —
// вниз, поэтому при загрузке геометрия один раз отражается по Y. Дальше всё
// приложение (отрисовка и коллизии) работает в одном экранном пространстве.
// автор: pavlenkotm

import raw from '../data/equipment.json';
import type { EquipmentDef } from './types';
import type { Point } from '../geometry/types';

const flipPts = (pts: Point[]): Point[] => pts.map((p) => ({ x: p.x, y: -p.y }));
const flipRings = (rings: Point[][]): Point[][] => rings.map(flipPts);

export function loadDefs(): EquipmentDef[] {
  const defs = raw as unknown as EquipmentDef[];
  return defs.map((d) => ({
    ...d,
    render: d.render.map((p) => ({ ...p, points: flipPts(p.points) })),
    body: flipRings(d.body),
    zones: d.zones.map((z) => ({ ...z, rings: flipRings(z.rings) })),
    displayZones: d.displayZones.map((z) => ({ ...z, rings: flipRings(z.rings) })),
  }));
}

// Формирование DXF с расставленным оборудованием для открытия в AutoCAD.
// Геометрия приложения в экранном пространстве (Y вниз) — для DXF возвращаем
// ось Y вверх (отражаем обратно). Кириллица в подписях — через \U+ escape.
// автор: pavlenkotm

import type { EquipmentDef, Instance, LayerKind, Plot } from './model/types';
import type { Point } from './geometry/types';
import { transform } from './geometry/polygon';
import { ZONE_TITLES } from './model/layers';

function layerName(kind: LayerKind): string {
  return kind === 'body' ? 'Оборудование' : ZONE_TITLES[kind] ?? 'ПП';
}

const n = (v: number): string => v.toFixed(2);

function lwpolyline(layer: string, pts: Point[], closed: boolean): string[] {
  const out = ['0', 'LWPOLYLINE', '8', layer, '90', String(pts.length), '70', closed ? '1' : '0'];
  for (const p of pts) out.push('10', n(p.x), '20', n(p.y));
  return out;
}

// Кириллицу в TEXT кодируем escape-последовательностями AutoCAD (\U+XXXX).
function dxfText(s: string): string {
  return [...s]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code > 127 ? `\\U+${code.toString(16).toUpperCase().padStart(4, '0')}` : ch;
    })
    .join('');
}

function textEntity(layer: string, p: Point, height: number, s: string): string[] {
  return ['0', 'TEXT', '8', layer, '10', n(p.x), '20', n(p.y), '40', height.toFixed(1), '1', dxfText(s)];
}

// мировая точка экземпляра -> координаты DXF (ось Y вверх)
function toDxf(local: Point, inst: Instance): Point {
  const w = transform(local, inst.rotation, inst.x, inst.y);
  return { x: w.x, y: -w.y };
}

export function buildLayoutDxf(
  instances: Instance[],
  defsById: Map<string, EquipmentDef>,
  plot: Plot | null,
): string {
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1027', // AutoCAD 2013 — DXF трактуется как UTF-8
    '9', '$INSUNITS', '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  if (plot && plot.outline.length >= 3) {
    lines.push(...lwpolyline('Контур площадки', plot.outline.map((p) => ({ x: p.x, y: -p.y })), true));
  }

  for (const inst of instances) {
    const def = defsById.get(inst.defId);
    if (!def) continue;
    for (const path of def.render) {
      if (path.points.length < 2) continue;
      lines.push(...lwpolyline(layerName(path.kind), path.points.map((p) => toDxf(p, inst)), path.closed));
    }
    const center = toDxf({ x: 0, y: 0 }, inst);
    lines.push(...textEntity('Подписи', center, 200, `${def.article} ${def.name}`));
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\r\n');
}

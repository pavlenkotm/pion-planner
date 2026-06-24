// Препроцессинг исходных DXF в компактный справочник equipment.json.
// Запуск: npm run data
// автор: pavlenkotm

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseDxf, decodeDxf } from '../src/dxf/parser';
import { flattenEntities, type FlatPath } from '../src/dxf/flatten';
import { classifyLayer, isCollisionZone } from '../src/model/layers';
import { convexHull } from '../src/geometry/polygon';
import { bboxOf } from '../src/geometry/types';
import type { Point } from '../src/geometry/types';
import type { DefPath, DefZone, DisplayZone, EquipmentDef, LayerKind } from '../src/model/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, '..', 'source');
const OUT = join(HERE, '..', 'src', 'data', 'equipment.json');

const SIMPLIFY_TOL = 3; // мм

function categoryFor(name: string, zoneKinds: Set<LayerKind>): string {
  if (zoneKinds.has('fz-swing')) return 'Качели';
  if (zoneKinds.has('fz-carousel')) return 'Карусель';
  if (zoneKinds.has('fz-slide')) return 'Горка';
  if (zoneKinds.has('fz-sandbox')) return 'Песочница';
  const n = name.toLowerCase();
  if (n.includes('скам')) return 'Скамья';
  if (n.includes('песочниц')) return 'Песочница';
  return 'Оборудование';
}

function parseName(file: string): { article: string; name: string } {
  const base = file.replace(/\.dxf$/i, '');
  const parts = base.split(' _ ');
  if (parts.length >= 2) {
    const article = parts[0].replace(/\s+ПП\s*$/i, '').trim();
    return { article, name: parts.slice(1).join(' _ ').trim() };
  }
  return { article: base.trim(), name: base.trim() };
}

function round(p: Point): Point {
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

function buildDef(file: string): EquipmentDef {
  const text = decodeDxf(readFileSync(join(SOURCE, file)));
  const entities = parseDxf(text);
  const flat: FlatPath[] = flattenEntities(entities, { tolerance: SIMPLIFY_TOL });

  // центр по габаритам тела (конструкции)
  const bodyPoints: Point[] = [];
  for (const f of flat) {
    if (classifyLayer(f.layer) === 'body') bodyPoints.push(...f.points);
  }
  const bodyBox = bboxOf(bodyPoints.length ? bodyPoints : flat.flatMap((f) => f.points));
  const cx = (bodyBox.minX + bodyBox.maxX) / 2;
  const cy = (bodyBox.minY + bodyBox.maxY) / 2;
  const shift = (p: Point): Point => ({ x: p.x - cx, y: p.y - cy });

  const render: DefPath[] = [];
  const zonePoints = new Map<LayerKind, Point[]>();
  const bodyHullPoints: Point[] = [];
  const unionPoints: Point[] = [];

  for (const f of flat) {
    const kind = classifyLayer(f.layer);
    const pts = f.points.map((p) => round(shift(p)));
    render.push({ kind, layer: f.layer, points: pts, closed: f.closed });
    if (kind === 'body') {
      bodyHullPoints.push(...pts);
    } else if (kind === 'fz-union') {
      unionPoints.push(...pts);
    } else if (isCollisionZone(kind)) {
      if (!zonePoints.has(kind)) zonePoints.set(kind, []);
      zonePoints.get(kind)!.push(...pts);
    }
  }

  const zones: DefZone[] = [];
  for (const [kind, pts] of zonePoints) {
    const hull = convexHull(pts).map(round);
    if (hull.length >= 3) zones.push({ kind, hull });
  }

  // зоны для отрисовки: если есть «ПП общее» — рисуем его одним пятном,
  // иначе рисуем каждую коллизионную зону отдельно
  let displayZones: DisplayZone[];
  if (unionPoints.length) {
    const hull = convexHull(unionPoints).map(round);
    displayZones = [{ kind: 'fz-union', covers: zones.map((z) => z.kind), hull }];
  } else {
    displayZones = zones.map((z) => ({ kind: z.kind, covers: [z.kind], hull: z.hull }));
  }

  const bodyHull = convexHull(bodyHullPoints).map(round);
  const { article, name } = parseName(file);
  const zoneKinds = new Set<LayerKind>(zones.map((z) => z.kind));
  const size = {
    w: Math.round(bodyBox.maxX - bodyBox.minX),
    h: Math.round(bodyBox.maxY - bodyBox.minY),
  };

  return {
    id: article.replace(/[^\w-]+/g, '_'),
    article,
    name,
    category: categoryFor(name, zoneKinds),
    size,
    render,
    bodyHull,
    zones,
    displayZones,
  };
}

function main(): void {
  const files = readdirSync(SOURCE).filter((f) => /\.dxf$/i.test(f));
  files.sort();
  const defs = files.map(buildDef);
  writeFileSync(OUT, JSON.stringify(defs));
  const kb = (JSON.stringify(defs).length / 1024).toFixed(0);
  for (const d of defs) {
    const pts = d.render.reduce((s, p) => s + p.points.length, 0);
    console.log(`${d.article}  «${d.name}»  [${d.category}]  путей=${d.render.length} точек=${pts} зон=${d.zones.length}`);
  }
  console.log(`Записано ${defs.length} позиций в equipment.json (${kb} КБ)`);
}

main();

// Препроцессинг исходных DXF в компактный справочник equipment.json.
// Запуск: npm run data
// автор: pavlenkotm

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseDxf, decodeDxf } from '../src/dxf/parser';
import { flattenEntities, simplify, type FlatPath } from '../src/dxf/flatten';
import { classifyLayer, isCollisionZone } from '../src/model/layers';
import { convexHull } from '../src/geometry/polygon';
import { chainRings, chainLoops, isClosedLoop } from '../src/geometry/rings';
import { bboxOf } from '../src/geometry/types';
import type { Point } from '../src/geometry/types';
import type { DefPath, DefZone, DisplayZone, EquipmentDef, LayerKind } from '../src/model/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, '..', 'source');
const OUT = join(HERE, '..', 'src', 'data', 'equipment.json');

const SIMPLIFY_TOL = 3; // мм
const RENDER_BUDGET = 2500; // целевой потолок точек отрисовки тела на модель
const RENDER_TOL_MAX = 40; // мм, предел упрощения отрисовки

// Сжатие отрисовки тела: исходные DXF часто «взрывают» кривые на тысячи
// отрезков по 2 точки. Склеиваем их по общим концам в непрерывные ломаные и
// прорежаем RDP; у больших моделей допуск растёт, пока не уложимся в бюджет.
// Геометрия коллизий (силуэт, кольца зон) этим не затрагивается.
function compactBodyRender(segs: Point[][], layer: string): DefPath[] {
  if (!segs.length) return [];
  const chains = chainLoops(segs, 1.5);
  const total = (chs: Point[][]): number => chs.reduce((s, c) => s + c.length, 0);
  let tol = SIMPLIFY_TOL;
  let out = chains.map((c) => simplify(c, tol));
  while (total(out) > RENDER_BUDGET && tol < RENDER_TOL_MAX) {
    tol = Math.round(tol * 1.7);
    out = chains.map((c) => simplify(c, tol));
  }
  return out
    .filter((c) => c.length >= 2)
    .map((c) => ({ kind: 'body' as LayerKind, layer, points: c, closed: isClosedLoop(c, 1.5) }));
}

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

  type Seg = { points: Point[]; closed: boolean };
  const render: DefPath[] = [];
  const zonePaths = new Map<LayerKind, Seg[]>();
  const bodyPaths: Seg[] = [];
  const unionPaths: Seg[] = [];

  for (const f of flat) {
    const kind = classifyLayer(f.layer);
    const pts = f.points.map((p) => round(shift(p)));
    const seg: Seg = { points: pts, closed: f.closed };
    render.push({ kind, layer: f.layer, points: pts, closed: f.closed });
    if (kind === 'body') bodyPaths.push(seg);
    else if (kind === 'fz-union') unionPaths.push(seg);
    else if (isCollisionZone(kind)) {
      if (!zonePaths.has(kind)) zonePaths.set(kind, []);
      zonePaths.get(kind)!.push(seg);
    }
  }

  // отрисовка тела — склеенная и прорежённая; зоны в render оставляем как есть,
  // их читает экспорт DXF (по слоям). Силуэт и кольца коллизий не трогаем.
  const bodyLayer = render.find((p) => p.kind === 'body')?.layer ?? '0';
  const bodySegsForRender = render.filter((p) => p.kind === 'body').map((p) => p.points);
  const nonBodyRender = render.filter((p) => p.kind !== 'body');
  const renderOut: DefPath[] = [...compactBodyRender(bodySegsForRender, bodyLayer), ...nonBodyRender];

  const roundRings = (rings: Point[][]): Point[][] => rings.map((r) => r.map(round));

  const zones: DefZone[] = [];
  for (const [kind, segs] of zonePaths) {
    const rings = roundRings(chainRings(segs));
    if (rings.length) zones.push({ kind, rings });
  }

  // зоны для отрисовки: «ПП общее» одним регионом, иначе каждая зона отдельно
  let displayZones: DisplayZone[];
  if (unionPaths.length) {
    const rings = roundRings(chainRings(unionPaths));
    displayZones = [{ kind: 'fz-union', covers: zones.map((z) => z.kind), rings }];
  } else {
    displayZones = zones.map((z) => ({ kind: z.kind, covers: [z.kind], rings: z.rings }));
  }

  // тело — единый выпуклый силуэт (footprint): быстро и устойчиво для правила
  // «тела не пересекаются». Точная форма важна для зон падения, не для каркаса.
  const bodyHull = convexHull(bodyPaths.flatMap((s) => s.points)).map(round);
  const body = bodyHull.length >= 3 ? [bodyHull] : [];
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
    render: renderOut,
    body,
    zones,
    displayZones,
  };
}

function validate(defs: EquipmentDef[]): void {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Map<string, number>();
  for (const d of defs) {
    ids.set(d.id, (ids.get(d.id) ?? 0) + 1);
    if (d.body.length === 0) errors.push(`${d.article}: пустое тело (нет геометрии конструкции)`);
    if (!Number.isFinite(d.size.w) || !Number.isFinite(d.size.h) || d.size.w <= 0 || d.size.h <= 0) {
      errors.push(`${d.article}: некорректный размер ${d.size.w}×${d.size.h}`);
    }
    if (d.size.w > 50000 || d.size.h > 50000) warnings.push(`${d.article}: подозрительно большой размер ${d.size.w}×${d.size.h} мм`);
    if (d.zones.length === 0 && d.displayZones.length > 0) {
      warnings.push(`${d.article}: зона есть только для отрисовки и не проверяется в коллизиях`);
    }
    for (const z of d.zones) if (z.rings.some((r) => r.length < 3)) warnings.push(`${d.article}: вырожденное кольцо в зоне ${z.kind}`);
  }
  for (const [id, n] of ids) if (n > 1) errors.push(`дублируется id «${id}» (${n} раз)`);

  for (const w of warnings) console.warn('  предупреждение:', w);
  if (errors.length) {
    for (const e of errors) console.error('  ОШИБКА:', e);
    throw new Error(`Валидация не пройдена: ${errors.length} ошибок`);
  }
}

function main(): void {
  const files = readdirSync(SOURCE).filter((f) => /\.dxf$/i.test(f));
  files.sort();
  const defs = files.map(buildDef);
  validate(defs);
  writeFileSync(OUT, JSON.stringify(defs));
  const kb = (JSON.stringify(defs).length / 1024).toFixed(0);
  for (const d of defs) {
    const pts = d.render.reduce((s, p) => s + p.points.length, 0);
    console.log(`${d.article}  «${d.name}»  [${d.category}]  путей=${d.render.length} точек=${pts} зон=${d.zones.length}`);
  }
  console.log(`Записано ${defs.length} позиций в equipment.json (${kb} КБ)`);
}

main();

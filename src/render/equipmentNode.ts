// Построение Konva-группы для размещённого оборудования и её стилизация.
// Геометрия дефиниций уже в экранном пространстве (ось Y инвертирована загрузчиком).
// автор: pavlenkotm

import Konva from 'konva';
import type { EquipmentDef, LayerKind } from '../model/types';
import type { UidStatus } from '../model/rules';
import type { Point } from '../geometry/types';
import { convexHull } from '../geometry/polygon';
import { COLORS, STROKE } from './theme';

const CELL_MM = 160; // шаг точечной заливки зон, мм

function dotPattern(color: string): HTMLCanvasElement {
  const px = 16;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(px / 2, px / 2, 1.7, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

let bluePattern: HTMLCanvasElement | null = null;
let redPattern: HTMLCanvasElement | null = null;
const patternScale = { x: CELL_MM / 16, y: CELL_MM / 16 };

// Konva типизирует fillPatternImage как HTMLImageElement, но в рантайме
// корректно принимает и canvas — приводим тип единожды здесь.
function patterns(): { blue: HTMLImageElement; red: HTMLImageElement } {
  if (!bluePattern) bluePattern = dotPattern(COLORS.zoneDot);
  if (!redPattern) redPattern = dotPattern(COLORS.conflictDot);
  return {
    blue: bluePattern as unknown as HTMLImageElement,
    red: redPattern as unknown as HTMLImageElement,
  };
}

function flat(points: Point[]): number[] {
  const out: number[] = [];
  for (const p of points) out.push(p.x, p.y);
  return out;
}

export function buildInstanceGroup(def: EquipmentDef, uid: string): Konva.Group {
  const group = new Konva.Group({ name: 'equipment', draggable: true });
  group.setAttr('uid', uid);

  const { blue } = patterns();

  // зоны падения (под телом) — по реальным кольцам, поэтому вогнутые формы
  // заливаются корректно
  const zonesGroup = new Konva.Group({ name: 'zones' });
  for (const dz of def.displayZones) {
    for (const ring of dz.rings) {
      if (ring.length < 3) continue;
      const line = new Konva.Line({
        name: 'zone',
        points: flat(ring),
        closed: true,
        fill: COLORS.zoneFill,
        fillPatternImage: blue,
        fillPatternRepeat: 'repeat',
        fillPatternScale: patternScale,
        fillPriority: 'pattern',
        stroke: COLORS.zoneStroke,
        strokeWidth: STROKE.zone,
        strokeScaleEnabled: false,
        listening: false,
      });
      line.setAttr('covers', dz.covers);
      zonesGroup.add(line);
    }
  }
  group.add(zonesGroup);

  // тело (линейная графика). За попадания отвечает отдельный hit-полигон по
  // габариту, поэтому само тело не участвует в hit-тесте (иначе строился бы
  // дорогой hit-граф на тысячи путей).
  const body = new Konva.Shape({
    name: 'body',
    stroke: COLORS.equipment,
    strokeWidth: STROKE.equipment,
    strokeScaleEnabled: false,
    listening: false,
    sceneFunc: (ctx, shape) => {
      ctx.beginPath();
      for (const path of def.render) {
        if (path.kind !== 'body') continue;
        const pts = path.points;
        if (pts.length < 2) continue;
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        if (path.closed) ctx.closePath();
      }
      ctx.strokeShape(shape);
    },
  });
  // зона захвата для выделения/перетаскивания — выпуклая оболочка тела
  const hit = new Konva.Line({
    name: 'hit',
    points: flat(convexHull(def.body.flat())),
    closed: true,
    fill: 'rgba(0,0,0,0.001)',
    listening: true,
  });
  group.add(hit);
  group.add(body);

  return group;
}

export function styleInstance(group: Konva.Group, status: UidStatus | undefined): void {
  const { blue, red } = patterns();
  const bodyBad = !!status && (status.bodyConflict || status.outside || status.bodyInZone);
  const body = group.findOne<Konva.Shape>('.body');
  if (body) body.stroke(bodyBad ? COLORS.equipmentConflict : COLORS.equipment);

  const zoneConflicts = status?.zoneConflicts;
  group.find<Konva.Line>('.zone').forEach((line) => {
    const covers = (line.getAttr('covers') as LayerKind[]) ?? [];
    const hot = !!zoneConflicts && covers.some((k) => zoneConflicts.has(k));
    if (hot) {
      line.fill(COLORS.conflictFill);
      line.fillPatternImage(red);
      line.stroke(COLORS.conflictStroke);
      line.dash([14, 9]);
    } else {
      line.fill(COLORS.zoneFill);
      line.fillPatternImage(blue);
      line.stroke(COLORS.zoneStroke);
      line.dash([]);
    }
  });
}

// Миниатюра для карточки каталога (data URL).
export function renderThumbnail(def: EquipmentDef, size = 104): string {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const consider = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  for (const dz of def.displayZones) for (const ring of dz.rings) ring.forEach(consider);
  for (const path of def.render) if (path.kind === 'body') path.points.forEach(consider);
  if (!Number.isFinite(minX)) return c.toDataURL();

  const pad = 9;
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;
  const s = Math.min((size - pad * 2) / w, (size - pad * 2) / h);
  const ox = pad + (size - pad * 2 - w * s) / 2;
  const oy = pad + (size - pad * 2 - h * s) / 2;
  const tx = (x: number) => ox + (x - minX) * s;
  const ty = (y: number) => oy + (y - minY) * s;

  // зоны
  ctx.fillStyle = 'rgba(99,162,207,0.18)';
  ctx.strokeStyle = COLORS.zoneStroke;
  ctx.lineWidth = 1;
  for (const dz of def.displayZones) {
    for (const ring of dz.rings) {
      if (ring.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(tx(ring[0].x), ty(ring[0].y));
      for (const p of ring.slice(1)) ctx.lineTo(tx(p.x), ty(p.y));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  // тело
  ctx.strokeStyle = COLORS.equipment;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const path of def.render) {
    if (path.kind !== 'body') continue;
    const pts = path.points;
    if (pts.length < 2) continue;
    ctx.moveTo(tx(pts[0].x), ty(pts[0].y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(tx(pts[i].x), ty(pts[i].y));
  }
  ctx.stroke();
  return c.toDataURL();
}

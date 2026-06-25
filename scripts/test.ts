// Тесты ядра: тесселяция DXF, правила расстановки, импорт контура, блоки, кодировка.
// Запуск: npm test
// автор: pavlenkotm

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseDxf, decodeDxf } from '../src/dxf/parser';
import { flattenEntities, simplify } from '../src/dxf/flatten';
import { loadContourFromDxf, parseContourCandidates, finalizeContour, unitScale } from '../src/render/contour';
import { polygonArea, regionsOverlap, ringsInsidePolygon } from '../src/geometry/polygon';
import { loadDefs } from '../src/model/loadDefs';
import { evaluate, hasConflict } from '../src/model/rules';
import { equipmentSpec } from '../src/model/stats';
import { buildLayoutDxf } from '../src/dxfExport';
import type { Instance } from '../src/model/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, '..', 'source');

let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean): void {
  if (cond) {
    passed += 1;
  } else {
    failed += 1;
    console.error('FAIL ' + name);
  }
}

// ── тесселяция ──────────────────────────────────────────────
const square = [
  { x: 0, y: 0 },
  { x: 1000, y: 0 },
  { x: 1000, y: 1000 },
  { x: 0, y: 1000 },
  { x: 0, y: 0 },
];
ok('simplify не схлопывает замкнутый контур', simplify(square, 3).length >= 4);

const rectDxf = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0', '10', '5000', '20', '0', '10', '5000', '20', '4000', '10', '0', '20', '4000',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const rectFlat = flattenEntities(parseDxf(rectDxf), { tolerance: 5 })[0];
ok('замкнутый LWPOLYLINE сохраняет точки', !!rectFlat && rectFlat.points.length >= 4);
ok('площадь прямоугольника ~20 м²', !!rectFlat && Math.abs(polygonArea(rectFlat.points) / 1e6 - 20) < 0.1);

function bulgeApex(bulge: number): number {
  const d = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '0',
    '10', '0', '20', '0', '42', String(bulge), '10', '1000', '20', '0', '0', 'ENDSEC', '0', 'EOF'].join('\r\n');
  const f = flattenEntities(parseDxf(d), { tolerance: 0 })[0];
  let my = 0;
  for (const p of f.points) if (Math.abs(p.y) > Math.abs(my)) my = p.y;
  return my;
}
ok('bulge зеркальный по знаку', Math.sign(bulgeApex(1)) === -Math.sign(bulgeApex(-1)) && Math.abs(bulgeApex(1)) > 100);
// несимметричная дуга: стрелка прогиба = bulge·хорда/2 = 0.5·500 = 250 мм.
// До фикса знака центра отрицательный bulge давал апекс ~1000 вместо ~250.
ok('bulge: апекс равен стрелке прогиба для обоих знаков',
  Math.abs(Math.abs(bulgeApex(0.5)) - 250) < 5 &&
  Math.abs(Math.abs(bulgeApex(-0.5)) - 250) < 5 &&
  Math.sign(bulgeApex(0.5)) === -Math.sign(bulgeApex(-0.5)));

// ── пересечение регионов (вогнутые/кольца) ──────────────────
const sq = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
ok('два раздельных квадрата не пересекаются', !regionsOverlap([sq(0, 0, 100)], [sq(500, 0, 100)]));
ok('два налегающих квадрата пересекаются', regionsOverlap([sq(0, 0, 100)], [sq(50, 50, 100)]));
// кольцо: внешний квадрат + внутренняя дыра
const ring = [sq(0, 0, 1000), sq(300, 300, 400)];
ok('объект в дырке кольца НЕ конфликтует', !regionsOverlap(ring, [sq(400, 400, 200)]));
ok('объект на ободе кольца конфликтует', regionsOverlap(ring, [sq(200, 200, 200)]));
// объект ровно по границе контура считается внутри (допуск)
ok('объект на границе контура — внутри', ringsInsidePolygon([sq(0, 0, 1000)], sq(0, 0, 1000)));
ok('объект явно за контуром — снаружи', !ringsInsidePolygon([sq(1200, 0, 200)], sq(0, 0, 1000)));

// ── блоки (INSERT) ──────────────────────────────────────────
const insDxf = [
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'B', '10', '0', '20', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '100', '21', '0',
  '0', 'ENDBLK',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '2', 'B', '10', '1000', '20', '2000', '50', '90',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const insEnts = parseDxf(insDxf);
const insLine = insEnts.find((e) => e.type === 'LINE') as { x1: number; y1: number; x2: number; y2: number } | undefined;
ok('INSERT подставляет и поворачивает блок',
  !!insLine && Math.abs(insLine.x1 - 1000) < 1 && Math.abs(insLine.y1 - 2000) < 1 &&
  Math.abs(insLine.x2 - 1000) < 1 && Math.abs(insLine.y2 - 2100) < 1);

// зеркальный масштаб (sx=-1): дуга 0..90 должна уйти в квадрант -X/+Y
const arcMirrorDxf = [
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'A', '10', '0', '20', '0',
  '0', 'ARC', '8', '0', '10', '0', '20', '0', '40', '10', '50', '0', '51', '90',
  '0', 'ENDBLK', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '2', 'A', '10', '0', '20', '0', '41', '-1', '42', '1',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const arcPts = flattenEntities(parseDxf(arcMirrorDxf), { tolerance: 0 })[0].points;
const arcXs = arcPts.map((p) => p.x);
ok('INSERT mirror X: дуга отражается в нужный квадрант',
  Math.max(...arcXs) < 0.5 && Math.min(...arcXs) < -9 && arcPts.every((p) => p.y > -0.5));

// массив вставок (70/71 — столбцы/строки, 44/45 — шаг) разворачивается в сетку
const arrDxf = [
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'C', '10', '0', '20', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '10', '21', '0',
  '0', 'ENDBLK', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '2', 'C', '10', '0', '20', '0', '70', '2', '71', '2', '44', '500', '45', '500',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const arrX1 = (parseDxf(arrDxf).filter((e) => e.type === 'LINE') as { x1: number }[]).map((l) => l.x1);
ok('INSERT массив 2×2 разворачивается в 4 копии',
  arrX1.length === 4 &&
  arrX1.filter((x) => Math.abs(x) < 1).length === 2 &&
  arrX1.filter((x) => Math.abs(x - 500) < 1).length === 2);

// зеркальный масштаб инвертирует знак bulge у полилинии блока
const plBulgeDxf = [
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'D', '10', '0', '20', '0',
  '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '0', '10', '0', '20', '0', '42', '0.5', '10', '100', '20', '0',
  '0', 'ENDBLK', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '2', 'D', '10', '0', '20', '0', '41', '-1', '42', '1',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const plEnt = parseDxf(plBulgeDxf).find((e) => e.type === 'POLYLINE') as { verts: { bulge: number }[] } | undefined;
ok('INSERT mirror: знак bulge полилинии инвертируется',
  !!plEnt && Math.abs(plEnt.verts[0].bulge + 0.5) < 1e-9);

// ── кодировка ───────────────────────────────────────────────
ok('decodeDxf: UTF-8 проходит как есть', decodeDxf(new TextEncoder().encode('Системный слой')) === 'Системный слой');
ok('decodeDxf: cp1251 распознаётся', decodeDxf(new Uint8Array([0xcf, 0xeb, 0xe0, 0xed])) === 'План');

// ── импорт контура ──────────────────────────────────────────
function contourArea(text: string): number {
  const r = loadContourFromDxf(text);
  return 'outline' in r ? polygonArea(r.outline) / 1e6 : -1;
}
for (const f of ['104014-2 _ Карусель Кувшинка.dxf', '105771.00.00 ПП _ Спираль.dxf', '107271 _ Горка Чаща.dxf']) {
  ok('контур ' + f.slice(0, 10) + ' площадь > 5 м²', contourArea(decodeDxf(readFileSync(join(SOURCE, f)))) > 5);
}

// контур, построенный сплайном на fit-точках (как при «рисовании по точкам»)
const fitSplineDxf = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'SPLINE', '8', '0', '70', '1', '71', '3', '74', '4',
  '11', '0', '21', '0', '11', '4000', '21', '0', '11', '4000', '21', '3000', '11', '0', '21', '3000',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
ok('контур из fit-point сплайна распознаётся', contourArea(fitSplineDxf) > 5);

// предпросмотр импорта: два замкнутых контура (рамка 20x15 и площадка 10x8) в метрах
const twoContours = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1', '10', '0', '20', '0', '10', '20', '20', '0', '10', '20', '20', '15', '10', '0', '20', '15',
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1', '10', '2', '20', '2', '10', '12', '20', '2', '10', '12', '20', '10', '10', '2', '20', '10',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
const preview = parseContourCandidates(twoContours);
ok('кандидаты контуров отсортированы по площади', preview.candidates.length === 2 && preview.candidates[0].area > preview.candidates[1].area);
ok('единицы определены как метры', preview.insUnits === 6 && unitScale(preview.insUnits) === 1000);
const finalized = finalizeContour(preview.candidates[1].outline, 1000);
const fxs = finalized.map((p) => p.x);
ok('финализация контура масштабирует в мм', Math.abs(Math.max(...fxs) - Math.min(...fxs) - 10000) < 10);
ok('пустой DXF -> ошибка no-geometry', (() => {
  const r = loadContourFromDxf(['0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF'].join('\r\n'));
  return 'error' in r && r.error === 'no-geometry';
})());

// контур в метрах ($INSUNITS=6) переводится в мм
const metersDxf = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0', '10', '4', '20', '0', '10', '4', '20', '3', '10', '0', '20', '3',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
ok('контур в метрах переводится в мм (≈12 м²)', Math.abs(contourArea(metersDxf) - 12) < 0.1);

// набор открытых незамкнутых линий -> честная ошибка, без «выдуманного» контура
const openDxf = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '5000', '21', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '3000', '11', '5000', '21', '3000',
  '0', 'ENDSEC', '0', 'EOF',
].join('\r\n');
ok('две параллельные линии -> ошибка no-contour', (() => {
  const r = loadContourFromDxf(openDxf);
  return 'error' in r && r.error === 'no-contour';
})());

// ── правила расстановки ─────────────────────────────────────
const defs = loadDefs();
const byId = new Map(defs.map((d) => [d.id, d]));
const id = (cat: string): string => defs.find((d) => d.category === cat)!.id;
let seq = 0;
const mk = (defId: string, x: number, y: number, r = 0): Instance => ({ uid: `u${++seq}`, defId, x, y, rotation: r });
const zoneConf = (i: Instance[]): boolean => [...evaluate(i, byId, null).values()].some((s) => s.zoneConflicts.size > 0);
const bodyConf = (i: Instance[]): boolean => [...evaluate(i, byId, null).values()].some((s) => s.bodyConflict);
const bodyInZone = (i: Instance[]): boolean => [...evaluate(i, byId, null).values()].some((s) => s.bodyInZone);

ok('качели×песочница ПП — запрет', zoneConf([mk(id('Качели'), 0, 0), mk(id('Песочница'), 5000, 0)]));
// зоны двух песочниц перекрываются, но тела вне чужих зон -> free×free разрешено
ok('песочница×песочница ПП — разрешено', !zoneConf([mk(id('Песочница'), 0, 0), mk(id('Песочница'), 5700, 0)]));
ok('горка×песочница ПП — запрет', zoneConf([mk(id('Горка'), 0, 0), mk(id('Песочница'), 3500, 0)]));
ok('тела в одной точке — запрет', bodyConf([mk(id('Качели'), 0, 0), mk(id('Качели'), 0, 0)]));
ok('тело скамьи в строгой ЗП качелей — запрет', bodyInZone([mk(id('Качели'), 0, 0), mk(id('Скамья'), 0, 0)]));
ok('тело скамьи в СВОБОДНОЙ ЗП песочницы — тоже запрет', bodyInZone([mk(id('Песочница'), 0, 0), mk(id('Скамья'), 2500, 0)]));
ok('далеко — без конфликтов', !hasConflictAny([mk(id('Качели'), 0, 0), mk(id('Песочница'), 30000, 0)]));

// контур: внутри/снаружи
const plot = { outline: [{ x: -6000, y: -6000 }, { x: 6000, y: -6000 }, { x: 6000, y: 6000 }, { x: -6000, y: 6000 }], rotation: 0 };
const inside = evaluate([mk(id('Скамья'), 0, 0)], byId, plot);
ok('скамья внутри контура — не «снаружи»', ![...inside.values()][0].outside);
const outside = evaluate([mk(id('Скамья'), 20000, 0)], byId, plot);
ok('скамья вне контура — «снаружи»', [...outside.values()][0].outside);

function hasConflictAny(i: Instance[]): boolean {
  return [...evaluate(i, byId, null).values()].some(hasConflict);
}

// ── спецификация и экспорт ──────────────────────────────────
const spec = equipmentSpec([mk(id('Качели'), 0, 0), mk(id('Качели'), 9000, 0), mk(id('Скамья'), 0, 9000)], byId);
ok('спецификация группирует по изделию', spec.length === 2 && spec.some((r) => r.category === 'Качели' && r.count === 2));
const dxfOut = buildLayoutDxf([mk(id('Качели'), 1000, 2000)], byId, { outline: [{ x: -4000, y: -4000 }, { x: 4000, y: -4000 }, { x: 4000, y: 4000 }, { x: -4000, y: 4000 }], rotation: 0 });
ok('DXF-выгрузка содержит полилинии и EOF', dxfOut.includes('LWPOLYLINE') && dxfOut.includes('Контур площадки') && dxfOut.trim().endsWith('EOF'));

console.log(`\nТесты: ${passed} пройдено, ${failed} провалено`);
if (failed > 0) process.exit(1);

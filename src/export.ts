// Экспорт плана: PNG с сеткой и масштабом, PDF со спецификацией, DXF с
// расстановкой. Документ собирается на canvas (корректная кириллица без
// встроенных шрифтов), затем сохраняется как изображение/страница PDF.
// автор: pavlenkotm

import { jsPDF } from 'jspdf';
import type { Scene } from './render/scene';
import type { Store } from './state';
import { computeStats, equipmentSpec, type SpecRow } from './model/stats';
import { evaluate, hasConflict } from './model/rules';
import { buildLayoutDxf } from './dxfExport';
import { minAreaBox } from './geometry/polygon';

function download(href: string, filename: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (href.startsWith('blob:')) window.setTimeout(() => URL.revokeObjectURL(href), 10000);
}

function stamp(): string {
  const d = new Date();
  const p = (x: number): string => String(x).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function dateLabel(): string {
  const d = new Date();
  const p = (x: number): string => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function safeName(s: string): string {
  return (s.trim() || 'pion-plan').replace(/[^\wа-яёА-ЯЁ.-]+/gi, '_').slice(0, 60);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось отрисовать снимок плана'));
    img.src = url;
  });
}

function niceLengthMM(raw: number): number {
  const steps = [200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  let best = steps[0];
  for (const s of steps) if (s <= raw) best = s;
  return best;
}

const SC = 4; // пикселей на миллиметр страницы (A4)
const PW = 297 * SC;
const PH = 210 * SC;

interface TablePart {
  rows: SpecRow[];
  start: number;
  grandTotal: number | null; // итог показываем только на последней странице
}

async function buildDocumentCanvas(scene: Scene, store: Store, table: TablePart | null): Promise<HTMLCanvasElement> {
  try {
    await (document as unknown as { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
  } catch {
    /* шрифты не критичны */
  }
  const cap = scene.capture();
  const img = await loadImage(cap.url);
  const stats = computeStats(store.instances, store.defsById, store.plot);
  const proj = store.project;
  let violations = 0;
  for (const st of evaluate(store.instances, store.defsById, store.plot).values()) {
    if (hasConflict(st)) violations += 1;
  }

  const c = document.createElement('canvas');
  c.width = PW;
  c.height = PH;
  const ctx = c.getContext('2d')!;
  const mm = (v: number): number => v * SC;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PW, PH);

  // — шапка —
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1e293b';
  ctx.font = `700 ${mm(6.5)}px Poppins, Arial, sans-serif`;
  ctx.fillText(proj.name || 'План расстановки оборудования', mm(10), mm(9));
  ctx.font = `${mm(3.4)}px "Open Sans", Arial, sans-serif`;
  ctx.fillStyle = '#475569';
  let hy = mm(18);
  if (proj.object) {
    ctx.fillText(`Объект: ${proj.object}`, mm(10), hy);
    hy += mm(4.6);
  }
  ctx.fillText(`Дата: ${dateLabel()}`, mm(10), hy);

  // предупреждение о нарушениях зон безопасности
  if (violations > 0) {
    ctx.fillStyle = '#e4493b';
    ctx.font = `700 ${mm(3.6)}px "Open Sans", Arial, sans-serif`;
    ctx.fillText(
      `Внимание: оборудование расставлено с нарушениями зон безопасности (${violations})`,
      mm(10),
      hy + mm(5.2),
    );
  }

  ctx.textAlign = 'right';
  let ay = mm(9);
  const areaLines: string[] = [];
  if (store.plot) {
    // ориентированный габарит — реальные размеры даже у повёрнутой площадки
    const gab = minAreaBox(store.plot.outline);
    areaLines.push(`Габарит: ${(gab.long / 1000).toFixed(1)} × ${(gab.short / 1000).toFixed(1)} м`);
  }
  if (stats.plotM2 > 0) areaLines.push(`Площадь площадки: ${stats.plotM2.toFixed(1)} м²`);
  areaLines.push(`Покрытие (зоны падения): ${stats.coverM2.toFixed(1)} м²`);
  areaLines.push(`Изделий: ${stats.count}`);
  for (const l of areaLines) {
    ctx.fillText(l, PW - mm(10), ay);
    ay += mm(4.6);
  }
  ctx.textAlign = 'left';

  const top = mm(31);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(mm(10), top);
  ctx.lineTo(PW - mm(10), top);
  ctx.stroke();

  // — области плана и таблицы —
  const contentTop = top + mm(4);
  const contentBot = PH - mm(14);
  const tableW = table ? mm(96) : 0;
  const planX = mm(10);
  const planW = PW - mm(10) - planX - (table ? tableW + mm(6) : 0);
  const planH = contentBot - contentTop;

  const fit = Math.min(planW / img.width, planH / img.height);
  const dw = img.width * fit;
  const dh = img.height * fit;
  const dx = planX + (planW - dw) / 2;
  const dy = contentTop + (planH - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);

  // — масштабная линейка —
  const mmPerPagePx = cap.mmPerPx / fit;
  const lenMM = niceLengthMM(160 * mmPerPagePx);
  const barPx = lenMM / mmPerPagePx;
  const bx = dx + mm(4);
  const by = dy + dh - mm(5);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.moveTo(bx, by - 7);
  ctx.lineTo(bx, by + 7);
  ctx.moveTo(bx + barPx, by - 7);
  ctx.lineTo(bx + barPx, by + 7);
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = `${mm(3)}px "Open Sans", Arial, sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${lenMM / 1000} м`, bx, by - 9);
  ctx.textBaseline = 'top';

  // — таблица спецификации —
  if (table) {
    drawSpecTable(ctx, mm, table, PW - mm(10) - tableW, contentTop, tableW);
  }

  // — подвал —
  ctx.fillStyle = '#94a3b8';
  ctx.font = `${mm(2.6)}px "Open Sans", Arial, sans-serif`;
  ctx.fillText('ООО ПИОН · планировщик детской площадки', mm(10), PH - mm(10));
  ctx.textAlign = 'right';
  ctx.fillText('pavlenkotm', PW - mm(10), PH - mm(10));
  ctx.textAlign = 'left';

  return c;
}

type Mm = (v: number) => number;

function drawSpecTable(ctx: CanvasRenderingContext2D, mm: Mm, table: TablePart, tx: number, top: number, tableW: number): void {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let ty = top;
  ctx.fillStyle = '#1e293b';
  ctx.font = `600 ${mm(4.2)}px Poppins, Arial, sans-serif`;
  ctx.fillText(table.start > 0 ? 'Спецификация (продолжение)' : 'Спецификация оборудования', tx, ty);
  ty += mm(8);

  const cols = [
    { title: '№', x: 0 },
    { title: 'Артикул', x: mm(8) },
    { title: 'Наименование', x: mm(34) },
    { title: 'Кол-во', x: tableW - mm(14) },
  ];
  const nameW = cols[3].x - cols[2].x - mm(3);
  ctx.font = `600 ${mm(2.9)}px "Open Sans", Arial, sans-serif`;
  ctx.fillStyle = '#64748b';
  for (const col of cols) ctx.fillText(col.title, tx + col.x, ty);
  ty += mm(5);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx, ty - mm(1));
  ctx.lineTo(tx + tableW, ty - mm(1));
  ctx.stroke();

  ctx.font = `${mm(2.9)}px "Open Sans", Arial, sans-serif`;
  const rowH = mm(5.4);
  table.rows.forEach((row, i) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillText(String(table.start + i + 1), tx + cols[0].x, ty);
    ctx.fillText(row.article, tx + cols[1].x, ty);
    let name = row.name;
    while (ctx.measureText(name).width > nameW && name.length > 4) name = name.slice(0, -2);
    if (name !== row.name) name += '…';
    ctx.fillText(name, tx + cols[2].x, ty);
    ctx.fillText(String(row.count), tx + cols[3].x, ty);
    ty += rowH;
  });

  if (table.grandTotal !== null) {
    ty += mm(1);
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + tableW, ty);
    ctx.stroke();
    ty += mm(3);
    ctx.font = `600 ${mm(3)}px "Open Sans", Arial, sans-serif`;
    ctx.fillStyle = '#1e293b';
    ctx.fillText('Итого изделий:', tx + cols[1].x, ty);
    ctx.fillText(String(table.grandTotal), tx + cols[3].x, ty);
  }
}

// страница-продолжение спецификации (без плана)
function buildSpecPage(store: Store, table: TablePart, pageNum: number, pages: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = PW;
  c.height = PH;
  const ctx = c.getContext('2d')!;
  const mm: Mm = (v) => v * SC;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PW, PH);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1e293b';
  ctx.font = `700 ${mm(6.5)}px Poppins, Arial, sans-serif`;
  ctx.fillText(store.project.name || 'План расстановки оборудования', mm(10), mm(9));
  const top = mm(24);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(mm(10), top);
  ctx.lineTo(PW - mm(10), top);
  ctx.stroke();

  drawSpecTable(ctx, mm, table, mm(10), top + mm(4), PW - mm(20));

  ctx.fillStyle = '#94a3b8';
  ctx.font = `${mm(2.6)}px "Open Sans", Arial, sans-serif`;
  ctx.fillText('ООО ПИОН · планировщик детской площадки', mm(10), PH - mm(10));
  ctx.textAlign = 'right';
  ctx.fillText(`Страница ${pageNum} из ${pages} · pavlenkotm`, PW - mm(10), PH - mm(10));
  ctx.textAlign = 'left';
  return c;
}

export async function exportPng(scene: Scene, store: Store): Promise<void> {
  const canvas = await buildDocumentCanvas(scene, store, null);
  download(canvas.toDataURL('image/png'), `${safeName(store.project.name)}-${stamp()}.png`);
}

export async function exportPdf(scene: Scene, store: Store): Promise<void> {
  const spec = equipmentSpec(store.instances, store.defsById);
  const grand = spec.reduce((s, r) => s + r.count, 0);
  const ROWS_P1 = 22;
  const ROWS_PN = 28; // больше не влезает: последняя строка иначе налезает на футер
  const chunks: SpecRow[][] = [];
  if (spec.length <= ROWS_P1) {
    chunks.push(spec);
  } else {
    chunks.push(spec.slice(0, ROWS_P1));
    for (let i = ROWS_P1; i < spec.length; i += ROWS_PN) chunks.push(spec.slice(i, i + ROWS_PN));
  }

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let start = 0;
  for (let pi = 0; pi < chunks.length; pi++) {
    const part: TablePart = { rows: chunks[pi], start, grandTotal: pi === chunks.length - 1 ? grand : null };
    const canvas = pi === 0 ? await buildDocumentCanvas(scene, store, part) : buildSpecPage(store, part, pi + 1, chunks.length);
    if (pi > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
    start += chunks[pi].length;
  }
  pdf.save(`${safeName(store.project.name)}-${stamp()}.pdf`);
}

export function exportDxf(store: Store): void {
  const dxf = buildLayoutDxf(store.instances, store.defsById, store.plot);
  const blob = new Blob([dxf], { type: 'application/dxf' });
  download(URL.createObjectURL(blob), `${safeName(store.project.name)}-${stamp()}.dxf`);
}

export function saveDraft(store: Store): void {
  const blob = new Blob([store.serialize()], { type: 'application/json' });
  download(URL.createObjectURL(blob), `${safeName(store.project.name)}-${stamp()}.json`);
}

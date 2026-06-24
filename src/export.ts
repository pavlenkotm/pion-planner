// Экспорт плана (PNG/PDF) и сохранение/загрузка проекта.
// автор: pavlenkotm

import { jsPDF } from 'jspdf';
import type { Scene } from './render/scene';
import type { Store } from './state';

function download(href: string, filename: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

// Снимок на белом фоне (исходный PNG прозрачный).
function onWhite(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      resolve(c);
    };
    img.src = url;
  });
}

export async function exportPng(scene: Scene): Promise<void> {
  const { url } = scene.capture(2);
  const canvas = await onWhite(url);
  download(canvas.toDataURL('image/png'), `pion-plan-${stamp()}.png`);
}

export async function exportPdf(scene: Scene): Promise<void> {
  const { url, width, height } = scene.capture(2);
  const canvas = await onWhite(url);
  const landscape = width >= height;
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2 - 10;
  const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
  const w = canvas.width * ratio;
  const h = canvas.height * ratio;
  pdf.setFontSize(13);
  pdf.text('ООО ПИОН — план расстановки оборудования', margin, margin);
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin, margin + 6, w, h);
  pdf.save(`pion-plan-${stamp()}.pdf`);
}

export function saveDraft(store: Store): void {
  const blob = new Blob([store.serialize()], { type: 'application/json' });
  download(URL.createObjectURL(blob), `pion-project-${stamp()}.json`);
}

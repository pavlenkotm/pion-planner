// Верхняя панель инструментов: сетка, зоны, привязка, импорт контура, экспорт.
// автор: pavlenkotm

import type { Store } from '../state';
import type { Scene } from '../render/scene';
import { ICONS } from './icons';
import { decodeDxf } from '../dxf/parser';
import { exportPng, exportPdf, exportDxf, saveDraft } from '../export';
import { openProjectDialog } from './projectDialog';
import { openImportDialog } from './importDialog';
import { showToast } from './toast';

interface ToolbarRefs {
  toolbar: HTMLElement;
  store: Store;
  scene: Scene;
}

function button(html: string, label: string, title: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'btn';
  b.type = 'button';
  b.title = title;
  b.innerHTML = label ? `${html}<span>${label}</span>` : html;
  if (!label) {
    b.classList.add('btn--icon');
    b.setAttribute('aria-label', title);
  }
  return b;
}

export function buildToolbar({ toolbar, store, scene }: ToolbarRefs): () => void {
  toolbar.innerHTML = '';

  // — история —
  const gHist = document.createElement('div');
  gHist.className = 'tool-group';
  const undoBtn = button(ICONS.undo, '', 'Отменить (Ctrl+Z)');
  undoBtn.classList.add('btn--icon');
  const redoBtn = button(ICONS.redo, '', 'Повторить (Ctrl+Y)');
  redoBtn.classList.add('btn--icon');
  gHist.append(undoBtn, redoBtn);

  // — отображение —
  const gView = document.createElement('div');
  gView.className = 'tool-group';
  const grid = button(ICONS.grid, 'Сетка', 'Показать/скрыть сетку');
  const zones = button(ICONS.zones, 'Зоны падения', 'Показать/скрыть зоны падения');
  const snap = button(ICONS.magnet, 'Привязка', 'Привязка к сетке при перемещении');
  gView.append(grid, zones, snap);

  // — шаг сетки —
  const gStep = document.createElement('div');
  gStep.className = 'tool-group';
  const stepLabel = document.createElement('span');
  stepLabel.className = 'tool-group__label';
  stepLabel.textContent = 'Шаг';
  const seg = document.createElement('div');
  seg.className = 'seg';
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Шаг сетки');
  const step05 = document.createElement('button');
  step05.className = 'seg__opt';
  step05.textContent = '0,5 м';
  const step1 = document.createElement('button');
  step1.className = 'seg__opt';
  step1.textContent = '1 м';
  seg.append(step05, step1);
  gStep.append(stepLabel, seg);

  // — проект и площадка —
  const gPlot = document.createElement('div');
  gPlot.className = 'tool-group';
  const projectBtn = button(ICONS.folder, 'Проект', 'Название площадки и объект');
  projectBtn.classList.add('btn--primary');
  const importBtn = button(ICONS.contour, 'Контур DXF', 'Загрузить контур площадки из DXF');
  const removeContour = button(ICONS.contourOff, '', 'Убрать контур площадки');
  gPlot.append(projectBtn, importBtn, removeContour);

  // — файл —
  const gProj = document.createElement('div');
  gProj.className = 'tool-group';
  const save = button(ICONS.save, '', 'Сохранить проект (JSON)');
  const open = button(ICONS.open, '', 'Открыть проект (JSON)');
  const clear = button(ICONS.clear, '', 'Очистить площадку');
  gProj.append(save, open, clear);

  // — экспорт —
  const gExp = document.createElement('div');
  gExp.className = 'tool-group';
  const png = button(ICONS.image, 'PNG', 'Экспорт в PNG (план с сеткой и масштабом)');
  const pdf = button(ICONS.pdf, 'PDF', 'Экспорт в PDF со спецификацией');
  const dxf = button(ICONS.cad, 'DXF', 'Экспорт расстановки в DXF для AutoCAD');
  gExp.append(png, pdf, dxf);

  toolbar.append(gHist, gView, gStep, gPlot, gProj, gExp);

  // скрытые input[type=file]
  const dxfInput = document.createElement('input');
  dxfInput.type = 'file';
  dxfInput.accept = '.dxf,.dwg';
  const projInput = document.createElement('input');
  projInput.type = 'file';
  projInput.accept = '.json';
  toolbar.append(dxfInput, projInput);

  // — обработчики —
  grid.addEventListener('click', () => store.patchSettings({ showGrid: !store.settings.showGrid }));
  zones.addEventListener('click', () => store.patchSettings({ showZones: !store.settings.showZones }));
  snap.addEventListener('click', () => store.patchSettings({ snap: !store.settings.snap }));
  step05.addEventListener('click', () => store.patchSettings({ gridStep: 0.5 }));
  step1.addEventListener('click', () => store.patchSettings({ gridStep: 1 }));

  importBtn.addEventListener('click', () => dxfInput.click());
  dxfInput.addEventListener('change', async () => {
    const file = dxfInput.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    // бинарный DWG начинается с сигнатуры «AC10..»
    const sig = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (sig[0] === 0x41 && sig[1] === 0x43 && sig[2] === 0x31 && sig[3] === 0x30) {
      showToast('Это файл DWG. Сохраните контур в формате DXF (в КОМПАС или AutoCAD: «Сохранить как», тип DXF).', 'error');
    } else {
      openImportDialog(decodeDxf(buf), store, scene);
    }
    dxfInput.value = '';
  });

  save.addEventListener('click', () => saveDraft(store));
  open.addEventListener('click', () => projInput.click());
  projInput.addEventListener('change', async () => {
    const file = projInput.files?.[0];
    if (!file) return;
    try {
      store.load(await file.text());
      scene.drawPlot();
      scene.fit();
      showToast('Проект загружен', 'success');
    } catch {
      showToast('Файл проекта повреждён', 'error');
    }
    projInput.value = '';
  });
  clear.addEventListener('click', () => {
    if (store.instances.length) {
      store.clearAll();
      showToast('Площадка очищена · Ctrl+Z чтобы вернуть');
    }
  });

  const applyUndoRedo = (fn: () => void): void => {
    fn();
    scene.drawPlot();
  };
  undoBtn.addEventListener('click', () => applyUndoRedo(() => store.undo()));
  redoBtn.addEventListener('click', () => applyUndoRedo(() => store.redo()));

  projectBtn.addEventListener('click', () => openProjectDialog(store));
  removeContour.addEventListener('click', () => {
    if (store.plot) {
      store.setPlot(null);
      scene.drawPlot();
    }
  });
  png.addEventListener('click', () => {
    exportPng(scene, store).catch(() => showToast('Не удалось сохранить PNG', 'error'));
  });
  pdf.addEventListener('click', () => {
    exportPdf(scene, store).catch(() => showToast('Не удалось сохранить PDF', 'error'));
  });
  dxf.addEventListener('click', () => exportDxf(store));

  // синхронизация состояния кнопок-переключателей
  const toggle = (btn: HTMLButtonElement, on: boolean): void => {
    btn.classList.toggle('btn--active', on);
    btn.setAttribute('aria-pressed', String(on));
  };
  const refresh = (): void => {
    toggle(grid, store.settings.showGrid);
    toggle(zones, store.settings.showZones);
    toggle(snap, store.settings.snap);
    step05.classList.toggle('seg__opt--on', store.settings.gridStep === 0.5);
    step05.setAttribute('aria-pressed', String(store.settings.gridStep === 0.5));
    step1.classList.toggle('seg__opt--on', store.settings.gridStep === 1);
    step1.setAttribute('aria-pressed', String(store.settings.gridStep === 1));
    removeContour.disabled = !store.plot;
    undoBtn.disabled = !store.canUndo();
    redoBtn.disabled = !store.canRedo();
  };
  refresh();
  return refresh;
}

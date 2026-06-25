// Предпросмотр импорта контура: выбор единиц чертежа и нужного замкнутого контура.
// автор: pavlenkotm

import type { Store } from '../state';
import type { Scene } from '../render/scene';
import { parseContourCandidates, finalizeContour } from '../render/contour';
import { bboxOf } from '../geometry/types';
import { showToast } from './toast';

const UNIT_OPTIONS: { label: string; scale: number; short: string }[] = [
  { label: 'Миллиметры', scale: 1, short: 'мм' },
  { label: 'Метры', scale: 1000, short: 'м' },
];

function defaultScale(insUnits: number): number {
  return insUnits === 6 ? 1000 : 1; // метры или (по умолчанию) миллиметры
}

export function openImportDialog(text: string, store: Store, scene: Scene): void {
  if (document.querySelector('.modal-overlay')) return;
  const preview = parseContourCandidates(text);
  if (!preview.candidates.length) {
    showToast('В DXF не найдено замкнутого контура. Постройте площадку замкнутой полилинией или сплайном.', 'error');
    return;
  }
  const candidates = preview.candidates.slice(0, 8);
  const maxRaw = Math.max(
    ...candidates.map((c) => {
      const b = bboxOf(c.outline);
      return Math.max(b.maxX - b.minX, b.maxY - b.minY);
    }),
  );
  let scale = defaultScale(preview.insUnits);
  // $INSUNITS у КОМПАС-экспорта часто врёт (объявлены метры, а чертёж в мм):
  // если при выбранной единице сторона площадки получается больше 1000 м — это мм
  if ((maxRaw * scale) / 1000 > 1000) scale = 1;
  let chosen = 0;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Импорт контура');

  const title = document.createElement('div');
  title.className = 'modal__title';
  title.textContent = 'Импорт контура площадки';

  const unitLabel = document.createElement('label');
  unitLabel.className = 'field__label';
  unitLabel.textContent = 'В каких единицах нарисован чертёж';
  const unitSelect = document.createElement('select');
  unitSelect.className = 'modal__input';
  for (const u of UNIT_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = String(u.scale);
    opt.textContent = u.label;
    if (u.scale === scale) opt.selected = true;
    unitSelect.appendChild(opt);
  }

  const listLabel = document.createElement('label');
  listLabel.className = 'field__label';
  listLabel.textContent = 'Контур площадки';
  const list = document.createElement('div');
  list.className = 'import-list';

  const labelEls: HTMLSpanElement[] = [];
  candidates.forEach((_, i) => {
    const row = document.createElement('label');
    row.className = 'import-row';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'contour';
    radio.checked = i === 0;
    radio.addEventListener('change', () => {
      chosen = i;
    });
    const span = document.createElement('span');
    labelEls.push(span);
    row.append(radio, span);
    list.appendChild(row);
  });

  const warn = document.createElement('div');
  warn.className = 'import-warning';
  warn.style.display = 'none';

  const refreshLabels = (): void => {
    const short = UNIT_OPTIONS.find((u) => u.scale === scale)?.short ?? 'ед';
    let maxSideM = 0;
    candidates.forEach((c, i) => {
      const box = bboxOf(c.outline);
      const rawW = box.maxX - box.minX; // габарит в единицах файла = выбранная единица
      const rawH = box.maxY - box.minY;
      const w = (rawW * scale) / 1000; // итог в метрах (рабочая единица плана)
      const h = (rawH * scale) / 1000;
      const area = (c.area * scale * scale) / 1e6;
      maxSideM = Math.max(maxSideM, w, h);
      labelEls[i].textContent =
        `Контур ${i + 1}: ${w.toFixed(1)} × ${h.toFixed(1)} м · ${area.toFixed(1)} м² ` +
        `(в файле ${rawW.toFixed(1)} × ${rawH.toFixed(1)} ${short})`;
    });
    // неправдоподобный размер — почти всегда не та единица (чертёж в мм)
    if (maxSideM > 1000) {
      warn.textContent = `Похоже, выбраны не те единицы: площадка получается ${maxSideM.toFixed(0)} м. Обычно чертёж рисуют в миллиметрах.`;
      warn.style.display = '';
    } else {
      warn.style.display = 'none';
    }
  };
  refreshLabels();

  unitSelect.addEventListener('change', () => {
    scale = parseFloat(unitSelect.value) || 1;
    refreshLabels();
  });

  const actions = document.createElement('div');
  actions.className = 'modal__actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = 'Отмена';
  const ok = document.createElement('button');
  ok.className = 'btn btn--primary';
  ok.type = 'button';
  ok.textContent = 'Загрузить';
  actions.append(cancel, ok);

  modal.append(title, unitLabel, unitSelect, warn, listLabel, list, actions);
  overlay.appendChild(modal);

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const apply = (): void => {
    const outline = finalizeContour(candidates[chosen].outline, scale);
    store.setPlot({ outline });
    scene.drawPlot();
    scene.fit();
    showToast('Контур площадки загружен', 'success');
    close();
  };
  const onKey = (e: KeyboardEvent): void => {
    // см. projectDialog: гасим всплытие, чтобы Escape не снял выделение за диалогом
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };

  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  cancel.addEventListener('click', close);
  ok.addEventListener('click', apply);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

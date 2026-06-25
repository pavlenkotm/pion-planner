// Предпросмотр импорта контура: выбор единиц чертежа и нужного замкнутого контура.
// автор: pavlenkotm

import type { Store } from '../state';
import type { Scene } from '../render/scene';
import { parseContourCandidates, finalizeContour } from '../render/contour';
import { bboxOf } from '../geometry/types';
import { showToast } from './toast';

const UNIT_OPTIONS: { label: string; scale: number }[] = [
  { label: 'Миллиметры', scale: 1 },
  { label: 'Сантиметры', scale: 10 },
  { label: 'Метры', scale: 1000 },
  { label: 'Дюймы', scale: 25.4 },
  { label: 'Футы', scale: 304.8 },
];

function defaultScale(insUnits: number): number {
  if (insUnits === 6) return 1000;
  if (insUnits === 5) return 10;
  if (insUnits === 1) return 25.4;
  if (insUnits === 2) return 304.8;
  return 1;
}

export function openImportDialog(text: string, store: Store, scene: Scene): void {
  if (document.querySelector('.modal-overlay')) return;
  const preview = parseContourCandidates(text);
  if (!preview.candidates.length) {
    showToast('В DXF не найдено замкнутого контура. Постройте площадку замкнутой полилинией или сплайном.', 'error');
    return;
  }
  const candidates = preview.candidates.slice(0, 8);
  let scale = defaultScale(preview.insUnits);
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
  unitLabel.textContent = 'Единицы чертежа';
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

  const refreshLabels = (): void => {
    candidates.forEach((c, i) => {
      const box = bboxOf(c.outline);
      const w = ((box.maxX - box.minX) * scale) / 1000;
      const h = ((box.maxY - box.minY) * scale) / 1000;
      const area = (c.area * scale * scale) / 1e6;
      labelEls[i].textContent = `Контур ${i + 1}: ${w.toFixed(1)} × ${h.toFixed(1)} м · ${area.toFixed(1)} м²`;
    });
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

  modal.append(title, unitLabel, unitSelect, listLabel, list, actions);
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
    if (e.key === 'Escape') close();
  };

  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  cancel.addEventListener('click', close);
  ok.addEventListener('click', apply);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

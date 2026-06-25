// Планировщик расстановки игрового оборудования ООО ПИОН.
// Точка входа: собирает интерфейс и связывает модель, сцену и панели.
// автор: pavlenkotm

import './style.css';
import { Store } from './state';
import { loadDefs } from './model/loadDefs';
import { Scene } from './render/scene';
import { buildCatalog } from './ui/catalog';
import { buildToolbar } from './ui/toolbar';
import { PropertiesPanel } from './ui/properties';
import { openProjectDialog } from './ui/projectDialog';
import { ICONS } from './ui/icons';
import { hasConflict, type Evaluation } from './model/rules';
import { computeStats } from './model/stats';
import { bboxOf } from './geometry/types';

const AUTOSAVE_KEY = 'pion-planner-autosave';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="app-grid">
    <header class="brand">
      <div class="brand__mark">П</div>
      <div>
        <div class="brand__name">ПИОН</div>
        <div class="brand__sub">Планировщик площадки</div>
      </div>
    </header>
    <div class="toolbar" id="toolbar"></div>
    <aside class="sidebar">
      <div id="summary"></div>
      <div id="catalog"></div>
    </aside>
    <section class="canvas-wrap" id="canvas-wrap">
      <div id="stage"></div>
      <div class="canvas-hint" id="hint">
        <h2>Площадка пуста</h2>
        <p>Добавьте оборудование из каталога слева или загрузите контур площадки из DXF.</p>
      </div>
      <div class="scale-bar" id="scale-bar"></div>
      <div class="view-controls" id="view-controls"></div>
      <div class="status" id="status" role="status" aria-live="polite"><span class="status__dot"></span><span id="status-text"></span></div>
    </section>
    <aside class="props" id="props"></aside>
  </div>
`;

const store = new Store();
store.setDefs(loadDefs());

const stageEl = document.querySelector<HTMLDivElement>('#stage')!;
const scene = new Scene(stageEl, store);

const propsPanel = new PropertiesPanel(document.querySelector('#props')!, store);
buildCatalog(document.querySelector('#catalog')!, store, scene);
const refreshToolbar = buildToolbar({ toolbar: document.querySelector('#toolbar')!, store, scene });

// контролы вида (зум/вписать)
const vc = document.querySelector<HTMLDivElement>('#view-controls')!;
const mkVc = (icon: string, title: string, fn: () => void): void => {
  const b = document.createElement('button');
  b.className = 'btn btn--icon';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = icon;
  b.addEventListener('click', fn);
  vc.appendChild(b);
};
mkVc(ICONS.plus, 'Приблизить', () => scene.zoomBy(1.2));
mkVc(ICONS.minus, 'Отдалить', () => scene.zoomBy(1 / 1.2));
mkVc(ICONS.fit, 'Вписать в экран', () => scene.fit());

const hintEl = document.querySelector<HTMLDivElement>('#hint')!;
const statusEl = document.querySelector<HTMLDivElement>('#status')!;
const statusText = document.querySelector<HTMLSpanElement>('#status-text')!;
const scaleBar = document.querySelector<HTMLDivElement>('#scale-bar')!;

function updateStatus(evaluation: Evaluation): void {
  let bad = 0;
  for (const st of evaluation.values()) if (hasConflict(st)) bad += 1;
  if (store.instances.length === 0) {
    statusEl.className = 'status';
    return;
  }
  if (bad > 0) {
    statusEl.className = 'status status--show status--bad';
    statusText.textContent = `Объектов с нарушениями: ${bad}`;
  } else {
    statusEl.className = 'status status--show';
    statusText.textContent = 'Все правила соблюдены';
  }
}

function updateScaleBar(): void {
  const s = scene.getScale(); // пикселей на мм
  const candidates = [0.5, 1, 2, 5, 10, 20, 50, 100, 200];
  let bestM = candidates[0];
  let bestDiff = Infinity;
  for (const m of candidates) {
    const diff = Math.abs(m * 1000 * s - 90);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestM = m;
    }
  }
  const px = bestM * 1000 * s;
  const label = bestM < 1 ? bestM.toString().replace('.', ',') : String(bestM);
  scaleBar.innerHTML = `<span>${label} м</span><span class="scale-bar__line" style="width:${px.toFixed(0)}px"></span>`;
}

// единая точка обновления подсветки/статуса (вызывается и при перетаскивании)
scene.onConflicts = (evaluation) => {
  updateStatus(evaluation);
  propsPanel.render(evaluation);
};
// масштабная линейка пересчитывается при любом изменении вида (zoom/pan/fit)
scene.onViewChange = updateScaleBar;

const summaryEl = document.querySelector<HTMLDivElement>('#summary')!;
function renderSummary(): void {
  const stats = computeStats(store.instances, store.defsById, store.plot);
  summaryEl.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'summary';

  const name = document.createElement('div');
  name.className = 'summary__name';
  name.style.cursor = 'pointer';
  name.title = 'Изменить проект';
  if (store.project.name) {
    name.textContent = store.project.name;
  } else {
    name.classList.add('summary__name--empty');
    name.textContent = 'Без названия — задать проект';
  }
  name.addEventListener('click', () => openProjectDialog(store));
  card.appendChild(name);

  if (store.project.object) {
    const obj = document.createElement('div');
    obj.className = 'summary__object';
    obj.textContent = store.project.object;
    card.appendChild(obj);
  }

  const statsEl = document.createElement('div');
  statsEl.className = 'summary__stats';
  const row = (label: string, value: string): void => {
    const r = document.createElement('div');
    r.className = 'summary__row';
    const l = document.createElement('span');
    l.textContent = label;
    const v = document.createElement('b');
    v.textContent = value;
    r.append(l, v);
    statsEl.appendChild(r);
  };
  if (store.plot) {
    const box = bboxOf(store.plot.outline);
    row('Габарит площадки', `${((box.maxX - box.minX) / 1000).toFixed(1)} × ${((box.maxY - box.minY) / 1000).toFixed(1)} м`);
    row('Площадь площадки', `${stats.plotM2.toFixed(1)} м²`);
  }
  row('Покрытие (зоны)', `${stats.coverM2.toFixed(1)} м²`);
  row('Изделий', String(stats.count));
  card.appendChild(statsEl);

  // поворот контура площадки
  if (store.plot) {
    const rotLabel = document.createElement('div');
    rotLabel.className = 'summary__row';
    const rl = document.createElement('span');
    rl.textContent = 'Поворот контура';
    const rv = document.createElement('b');
    rv.textContent = `${Math.round(store.plot.rotation)}°`;
    rotLabel.append(rl, rv);
    statsEl.appendChild(rotLabel);

    const rot = document.createElement('div');
    rot.className = 'rotate-quick';
    rot.style.gridTemplateColumns = 'repeat(4, 1fr)';
    for (const [label, delta] of [['-90°', -90], ['-15°', -15], ['+15°', 15], ['+90°', 90]] as [string, number][]) {
      const b = document.createElement('button');
      b.className = 'btn';
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => {
        store.rotatePlot(delta);
        scene.drawPlot();
      });
      rot.appendChild(b);
    }
    card.appendChild(rot);
  }

  summaryEl.appendChild(card);
}

function render(): void {
  scene.sync();
  refreshToolbar();
  renderSummary();
  hintEl.style.display = store.instances.length === 0 && !store.plot ? 'block' : 'none';
  updateScaleBar();
  try {
    localStorage.setItem(AUTOSAVE_KEY, store.serialize());
  } catch {
    /* приватный режим — пропускаем */
  }
}

store.subscribe(render);

// перетаскивание карточки на холст
const wrap = document.querySelector<HTMLDivElement>('#canvas-wrap')!;
wrap.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
});
wrap.addEventListener('drop', (e) => {
  e.preventDefault();
  const id = e.dataTransfer?.getData('text/equipment-id');
  if (!id) return;
  const rect = wrap.getBoundingClientRect();
  scene.placeAtScreen(id, e.clientX - rect.left, e.clientY - rect.top);
});

// горячие клавиши
function rotateSelected(delta: number): void {
  const uid = store.selectedUid;
  const inst = uid ? store.get(uid) : null;
  if (!uid || !inst) return;
  let v = (inst.rotation + delta) % 360;
  if (v < 0) v += 360;
  store.update(uid, { rotation: v });
  scene.flashAngle(uid);
}

window.addEventListener('keydown', (e) => {
  const tag = (document.activeElement?.tagName ?? '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  // отмена/повтор (раскладко-независимо по e.code)
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
    scene.drawPlot();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
    e.preventDefault();
    store.redo();
    scene.drawPlot();
    return;
  }
  if (e.key === 'Escape') store.select(null);
  if ((e.key === 'Delete' || e.key === 'Backspace') && store.selectedUid) {
    e.preventDefault();
    store.remove(store.selectedUid);
  }
  // поворот выбранного: [ и ] на 15°, с Shift — точный шаг 1°
  if (store.selectedUid && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
    e.preventDefault();
    const step = e.shiftKey ? 1 : 15;
    rotateSelected(e.code === 'BracketLeft' ? -step : step);
  }
});

// восстановление автосохранения
try {
  const saved = localStorage.getItem(AUTOSAVE_KEY);
  if (saved) {
    store.load(saved);
    scene.drawPlot();
  }
} catch {
  /* нет доступа к localStorage */
}

render();
scene.drawPlot();
if (store.instances.length || store.plot) scene.fit();

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__pion = { store, scene };
}

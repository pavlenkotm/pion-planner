// Панель свойств выбранного оборудования.
// автор: pavlenkotm

import type { Store } from '../state';
import type { Evaluation } from '../model/rules';
import { ICONS } from './icons';
import { ZONE_TITLES } from '../model/layers';

export class PropertiesPanel {
  private lastUid: string | null | undefined = undefined;
  private rot?: HTMLInputElement;
  private rotRange?: HTMLInputElement;
  private posX?: HTMLInputElement;
  private posY?: HTMLInputElement;
  private conflictBox?: HTMLDivElement;

  constructor(private el: HTMLElement, private store: Store) {}

  render(evaluation?: Evaluation): void {
    const uid = this.store.selectedUid;
    if (uid !== this.lastUid) {
      this.build();
      this.lastUid = uid;
    }
    this.syncValues();
    this.renderConflicts(evaluation);
  }

  private build(): void {
    const uid = this.store.selectedUid;
    this.el.innerHTML = '';
    this.rot = this.rotRange = this.posX = this.posY = undefined;
    this.conflictBox = undefined;

    if (!uid) {
      this.el.innerHTML =
        '<div class="panel-title">Свойства</div>' +
        '<p class="props__empty">Выберите оборудование на площадке, чтобы изменить положение и поворот, либо добавьте модель из каталога.</p>';
      return;
    }
    const inst = this.store.get(uid);
    const def = inst && this.store.defsById.get(inst.defId);
    if (!inst || !def) return;

    // имя/артикул/категория берутся из имён DXF-файлов — вставляем как текст,
    // а не через innerHTML, чтобы исключить инъекцию разметки
    const head = document.createElement('div');
    head.className = 'props__head';
    const mkDiv = (cls: string, text: string): HTMLElement => {
      const el = document.createElement('div');
      el.className = cls;
      el.textContent = text;
      return el;
    };
    head.appendChild(mkDiv('panel-title', 'Свойства'));
    head.appendChild(mkDiv('props__name', def.name));
    head.appendChild(
      mkDiv(
        'props__article',
        `Артикул ${def.article} · ${(def.size.w / 1000).toFixed(2)}×${(def.size.h / 1000).toFixed(2)} м`,
      ),
    );
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = def.category;
    head.appendChild(tag);
    this.el.appendChild(head);

    // поворот
    const rotField = document.createElement('div');
    rotField.className = 'field';
    rotField.innerHTML = '<label class="field__label" for="p-rot">Поворот</label>';
    const rotRow = document.createElement('div');
    rotRow.className = 'field__row';
    const suffix = document.createElement('div');
    suffix.className = 'suffix';
    suffix.style.width = '92px';
    suffix.setAttribute('data-suffix', '°');
    this.rot = document.createElement('input');
    this.rot.type = 'number';
    this.rot.id = 'p-rot';
    this.rot.step = '1';
    this.rot.setAttribute('aria-label', 'Поворот, градусы');
    suffix.appendChild(this.rot);
    this.rotRange = document.createElement('input');
    this.rotRange.type = 'range';
    this.rotRange.min = '0';
    this.rotRange.max = '360';
    this.rotRange.step = '1';
    this.rotRange.setAttribute('aria-label', 'Поворот ползунком, градусы');
    rotRow.append(suffix, this.rotRange);
    rotField.appendChild(rotRow);
    this.el.appendChild(rotField);

    // кнопки быстрого поворота
    const quick = document.createElement('div');
    quick.className = 'rotate-quick';
    const rotateBy = (delta: number): void => {
      const cur = this.store.get(uid)?.rotation ?? 0;
      let v = (cur + delta) % 360;
      if (v < 0) v += 360;
      this.store.update(uid, { rotation: v });
    };
    const quickBtns: [string, () => void][] = [
      ['-90°', () => rotateBy(-90)],
      ['-15°', () => rotateBy(-15)],
      ['0°', () => this.store.update(uid, { rotation: 0 })],
      ['+15°', () => rotateBy(15)],
      ['+90°', () => rotateBy(90)],
    ];
    for (const [label, fn] of quickBtns) {
      const b = document.createElement('button');
      b.className = 'btn';
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', fn);
      quick.appendChild(b);
    }
    this.el.appendChild(quick);

    // позиция
    const posField = document.createElement('div');
    posField.className = 'field';
    posField.innerHTML = '<label class="field__label">Положение центра</label>';
    const posRow = document.createElement('div');
    posRow.className = 'field__row';
    const wrapX = document.createElement('div');
    wrapX.className = 'suffix';
    wrapX.setAttribute('data-suffix', 'X, м');
    this.posX = document.createElement('input');
    this.posX.type = 'number';
    this.posX.step = '0.1';
    this.posX.setAttribute('aria-label', 'Координата X, метры');
    wrapX.appendChild(this.posX);
    const wrapY = document.createElement('div');
    wrapY.className = 'suffix';
    wrapY.setAttribute('data-suffix', 'Y, м');
    this.posY = document.createElement('input');
    this.posY.type = 'number';
    this.posY.step = '0.1';
    this.posY.setAttribute('aria-label', 'Координата Y, метры');
    wrapY.appendChild(this.posY);
    posRow.append(wrapX, wrapY);
    posField.appendChild(posRow);
    this.el.appendChild(posField);

    // действия
    const actions = document.createElement('div');
    actions.className = 'props__actions';
    const clone = document.createElement('button');
    clone.className = 'btn';
    clone.type = 'button';
    clone.innerHTML = `${ICONS.clone}<span>Копия</span>`;
    const del = document.createElement('button');
    del.className = 'btn btn--danger';
    del.type = 'button';
    del.innerHTML = `${ICONS.trash}<span>Удалить</span>`;
    actions.append(clone, del);
    this.el.appendChild(actions);

    this.conflictBox = document.createElement('div');
    this.el.appendChild(this.conflictBox);

    // события
    const applyRot = (val: number): void => {
      let v = val % 360;
      if (v < 0) v += 360;
      this.store.update(uid, { rotation: v });
    };
    this.rot.addEventListener('change', () => applyRot(parseFloat(this.rot!.value) || 0));
    this.rotRange.addEventListener('input', () => applyRot(parseFloat(this.rotRange!.value) || 0));
    this.posX.addEventListener('change', () =>
      this.store.update(uid, { x: Math.round((parseFloat(this.posX!.value) || 0) * 1000) }),
    );
    this.posY.addEventListener('change', () =>
      this.store.update(uid, { y: -Math.round((parseFloat(this.posY!.value) || 0) * 1000) }),
    );
    clone.addEventListener('click', () => this.store.clone(uid));
    del.addEventListener('click', () => this.store.remove(uid));
  }

  private syncValues(): void {
    const uid = this.store.selectedUid;
    const inst = uid ? this.store.get(uid) : null;
    if (!inst) return;
    const active = document.activeElement;
    if (this.rot && this.rot !== active) this.rot.value = String(Math.round(inst.rotation));
    if (this.rotRange && this.rotRange !== active) this.rotRange.value = String(Math.round(inst.rotation) % 360);
    if (this.posX && this.posX !== active) this.posX.value = (inst.x / 1000).toFixed(1);
    if (this.posY && this.posY !== active) this.posY.value = (-inst.y / 1000).toFixed(1);
  }

  private renderConflicts(evaluation?: Evaluation): void {
    if (!this.conflictBox) return;
    const uid = this.store.selectedUid;
    const st = uid && evaluation ? evaluation.get(uid) : undefined;
    if (!st) {
      this.conflictBox.className = '';
      this.conflictBox.innerHTML = '';
      return;
    }
    const msgs: string[] = [];
    if (st.bodyConflict) msgs.push('Конструкция пересекается с другим оборудованием.');
    if (st.bodyInZone) msgs.push('Конструкция стоит в зоне падения другого оборудования.');
    if (st.outside) msgs.push('Оборудование или зона падения выходит за контур площадки.');
    for (const kind of st.zoneConflicts) {
      msgs.push(`${ZONE_TITLES[kind]} пересекает зону падения другого оборудования.`);
    }
    if (!msgs.length) {
      this.conflictBox.className = '';
      this.conflictBox.innerHTML = '';
      return;
    }
    this.conflictBox.className = 'conflict-list';
    this.conflictBox.innerHTML =
      '<div class="conflict-list__title">Нарушения правил</div>' +
      msgs.map((m) => `<div class="conflict-item">${m}</div>`).join('');
  }
}

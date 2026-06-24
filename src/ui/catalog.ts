// Каталог оборудования (левая панель). Карточки сгруппированы по категориям.
// Клик добавляет модель в центр, перетаскивание — в точку на холсте.
// автор: pavlenkotm

import type { Store } from '../state';
import type { Scene } from '../render/scene';
import type { EquipmentDef } from '../model/types';
import { renderThumbnail } from '../render/equipmentNode';

export function buildCatalog(el: HTMLElement, store: Store, scene: Scene): void {
  el.innerHTML = '<div class="panel-title">Каталог оборудования</div>';

  const groups = new Map<string, EquipmentDef[]>();
  for (const def of store.defs) {
    if (!groups.has(def.category)) groups.set(def.category, []);
    groups.get(def.category)!.push(def);
  }

  for (const [category, defs] of groups) {
    const head = document.createElement('div');
    head.className = 'cat-group__name';
    head.textContent = category;
    el.appendChild(head);

    for (const def of defs) {
      const card = document.createElement('button');
      card.className = 'cat-card';
      card.type = 'button';
      card.setAttribute('draggable', 'true');
      card.setAttribute('aria-label', `Добавить: ${def.name}`);

      const thumb = document.createElement('span');
      thumb.className = 'cat-card__thumb';
      const img = document.createElement('img');
      img.src = renderThumbnail(def);
      img.alt = def.name;
      img.width = 52;
      img.height = 52;
      thumb.appendChild(img);

      const info = document.createElement('span');
      const name = document.createElement('span');
      name.className = 'cat-card__name';
      name.textContent = def.name;
      const meta = document.createElement('span');
      meta.className = 'cat-card__meta';
      meta.textContent = `${def.article} · ${(def.size.w / 1000).toFixed(1)}×${(def.size.h / 1000).toFixed(1)} м`;
      info.appendChild(name);
      info.appendChild(meta);

      card.appendChild(thumb);
      card.appendChild(info);

      card.addEventListener('click', () => scene.placeAtCenter(def.id));
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/equipment-id', def.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
      });

      el.appendChild(card);
    }
  }
}

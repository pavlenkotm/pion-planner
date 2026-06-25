// Модальное окно проекта: название площадки и объект.
// автор: pavlenkotm

import type { Store } from '../state';

export function openProjectDialog(store: Store): void {
  if (document.querySelector('.modal-overlay')) return; // не открываем повторно
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Проект');

  const field = (labelText: string, value: string, placeholder: string): [HTMLLabelElement, HTMLInputElement] => {
    const label = document.createElement('label');
    label.className = 'field__label';
    label.textContent = labelText;
    const input = document.createElement('input');
    input.className = 'modal__input';
    input.type = 'text';
    input.value = value;
    input.placeholder = placeholder;
    return [label, input];
  };

  const title = document.createElement('div');
  title.className = 'modal__title';
  title.textContent = 'Проект';

  const [lName, name] = field('Название площадки', store.project.name, 'Например: Двор на ул. Ленина');
  const [lObject, object] = field('Объект (адрес, заказчик)', store.project.object, 'Адрес или заказчик');

  const actions = document.createElement('div');
  actions.className = 'modal__actions';
  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = 'Отмена';
  const ok = document.createElement('button');
  ok.className = 'btn btn--primary';
  ok.type = 'button';
  ok.textContent = 'Сохранить';
  actions.append(cancel, ok);

  modal.append(title, lName, name, lObject, object, actions);
  overlay.appendChild(modal);

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const save = (): void => {
    store.setProject({ name: name.value.trim(), object: object.value.trim() });
    close();
  };
  const onKey = (e: KeyboardEvent): void => {
    // гасим всплытие, иначе после удаления оверлея событие дойдёт до window
    // и глобальный обработчик снимет выделение «за» закрытым диалогом
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter') { e.stopPropagation(); save(); }
  };

  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  cancel.addEventListener('click', close);
  ok.addEventListener('click', save);
  document.addEventListener('keydown', onKey);

  document.body.appendChild(overlay);
  name.focus();
  name.select();
}

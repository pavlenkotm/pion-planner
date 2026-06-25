// Модель данных планировщика: справочник оборудования и размещённые экземпляры.
// автор: pavlenkotm

import type { Point } from '../geometry/types';

// Тип слоя. Тело (body) — сама конструкция; fz-* — пространства падения (ПП).
export type LayerKind =
  | 'body'
  | 'fz-swing' // ПП качелей
  | 'fz-carousel' // ПП карусели
  | 'fz-slide' // ПП горки
  | 'fz-sandbox' // ПП песочницы
  | 'fz-other' // ПП other
  | 'fz-union'; // ПП общее (только отрисовка)

export interface DefPath {
  kind: LayerKind;
  layer: string;
  points: Point[];
  closed: boolean;
}

// Кольца — реальная форма региона (внешний контур и, при наличии, дыры).
export interface DefZone {
  kind: LayerKind;
  rings: Point[][];
}

// Зона для отрисовки. У горки это «ПП общее» (одно пятно), но в коллизиях
// она «покрывает» строгое «ПП горки» и свободное «ПП other» по отдельности.
export interface DisplayZone {
  kind: LayerKind;
  covers: LayerKind[];
  rings: Point[][];
}

// Запись справочника. Вся геометрия в мм, отцентрирована по центру тела.
export interface EquipmentDef {
  id: string;
  article: string;
  name: string;
  category: string;
  size: { w: number; h: number };
  render: DefPath[];
  body: Point[][];
  zones: DefZone[];
  displayZones: DisplayZone[];
}

// Размещённый на площадке экземпляр.
export interface Instance {
  uid: string;
  defId: string;
  x: number;
  y: number;
  rotation: number;
}

// Контур площадки, загруженный из DXF (мм). outline уже повёрнут и
// отцентрирован; rotation хранится для отображения текущего угла.
export interface Plot {
  outline: Point[];
  rotation: number;
}

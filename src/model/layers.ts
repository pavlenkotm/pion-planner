// Классификация слоёв DXF по их названию.
// Всё, что начинается с «ПП», — пространство падения; остальное — тело.
// автор: pavlenkotm

import type { LayerKind } from './types';

export function classifyLayer(name: string): LayerKind {
  const s = name.trim().toLowerCase();
  const isFallZone = s.startsWith('пп') || s.startsWith('pp');
  if (!isFallZone) return 'body';
  if (s.includes('качел')) return 'fz-swing';
  if (s.includes('карусел')) return 'fz-carousel';
  if (s.includes('горк')) return 'fz-slide';
  if (s.includes('песочниц')) return 'fz-sandbox';
  if (s.includes('общ')) return 'fz-union';
  return 'fz-other';
}

// Пространства падения, которые НЕЛЬЗЯ пересекать ни с каким другим ПП.
const STRICT: ReadonlySet<LayerKind> = new Set<LayerKind>(['fz-swing', 'fz-carousel', 'fz-slide']);

export function isStrictZone(kind: LayerKind): boolean {
  return STRICT.has(kind);
}

// «ПП общее» нужно только для отрисовки и не участвует в проверке пересечений.
export function isCollisionZone(kind: LayerKind): boolean {
  return kind !== 'body' && kind !== 'fz-union';
}

export const ZONE_TITLES: Record<LayerKind, string> = {
  body: 'Конструкция',
  'fz-swing': 'ПП качелей',
  'fz-carousel': 'ПП карусели',
  'fz-slide': 'ПП горки',
  'fz-sandbox': 'ПП песочницы',
  'fz-other': 'ПП прочее',
  'fz-union': 'ПП общее',
};

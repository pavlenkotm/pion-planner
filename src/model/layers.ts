// Классификация слоёв DXF по их названию.
// В исходных DXF слои зон падения начинаются с «ПП»; остальное — тело.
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

// Зоны падения, которые НЕЛЬЗЯ пересекать ни с какой другой зоной падения.
const STRICT: ReadonlySet<LayerKind> = new Set<LayerKind>(['fz-swing', 'fz-carousel', 'fz-slide']);

export function isStrictZone(kind: LayerKind): boolean {
  return STRICT.has(kind);
}

// «ЗП общая» нужна только для отрисовки и не участвует в проверке пересечений.
export function isCollisionZone(kind: LayerKind): boolean {
  return kind !== 'body' && kind !== 'fz-union';
}

export const ZONE_TITLES: Record<LayerKind, string> = {
  body: 'Конструкция',
  'fz-swing': 'ЗП качелей',
  'fz-carousel': 'ЗП карусели',
  'fz-slide': 'ЗП горки',
  'fz-sandbox': 'ЗП песочницы',
  'fz-other': 'ЗП прочее',
  'fz-union': 'ЗП общая',
};

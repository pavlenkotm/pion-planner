// Палитра холста. Соответствует CSS-токенам интерфейса.
// автор: pavlenkotm

export const COLORS = {
  equipment: '#e2562b',
  equipmentConflict: '#e4493b',
  selection: '#f97316',

  zoneFill: 'rgba(99, 162, 207, 0.14)',
  zoneStroke: '#6ba4cf',
  zoneDot: '#9cc9e0',

  conflictFill: 'rgba(228, 73, 59, 0.14)',
  conflictStroke: '#e4493b',
  conflictDot: '#e79a92',

  plotStroke: '#334155',
  plotFill: 'rgba(51, 65, 85, 0.03)',

  grid: '#e9eef3',
  gridMajor: '#dbe3ec',
  gridText: '#94a3b8',
} as const;

// размеры в пикселях экрана (нормализуются на масштаб сцены)
export const STROKE = {
  equipment: 1.2,
  zone: 1.4,
  plot: 2,
};

// Минимальный парсер DXF (ASCII). Поддерживает примитивы, которые встречаются
// в чертежах оборудования и в пользовательских контурах площадок:
// LINE, CIRCLE, ARC, ELLIPSE, SPLINE, LWPOLYLINE, POLYLINE/VERTEX.
// Работает одинаково в Node (препроцессинг) и в браузере (загрузка контура).
// автор: pavlenkotm

export interface PolyVertex {
  x: number;
  y: number;
  bulge: number;
}

export type DxfEntity =
  | { type: 'LINE'; layer: string; x1: number; y1: number; x2: number; y2: number }
  | { type: 'CIRCLE'; layer: string; cx: number; cy: number; r: number }
  | { type: 'ARC'; layer: string; cx: number; cy: number; r: number; start: number; end: number }
  | {
      type: 'ELLIPSE';
      layer: string;
      cx: number;
      cy: number;
      mx: number;
      my: number;
      ratio: number;
      start: number;
      end: number;
    }
  | { type: 'POLYLINE'; layer: string; verts: PolyVertex[]; closed: boolean }
  | {
      type: 'SPLINE';
      layer: string;
      degree: number;
      knots: number[];
      ctrl: { x: number; y: number }[];
      closed: boolean;
    };

interface Pair {
  code: number;
  value: string;
}

function tokenize(text: string): Pair[] {
  const lines = text.split(/\r\n|\r|\n/);
  const pairs: Pair[] = [];
  let i = 0;
  while (i + 1 < lines.length) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) {
      // строка кода нечитаема — сдвигаемся на одну и восстанавливаем чётность пар
      i += 1;
      continue;
    }
    pairs.push({ code, value: lines[i + 1] });
    i += 2;
  }
  return pairs;
}

const num = (s: string): number => {
  const v = parseFloat(s.trim());
  return Number.isFinite(v) ? v : 0;
};

export function parseDxf(text: string): DxfEntity[] {
  const pairs = tokenize(text);
  const entities: DxfEntity[] = [];

  // ограничиваемся секцией ENTITIES; контуры и оборудование лежат именно там
  let section = '';
  let i = 0;
  const n = pairs.length;

  // активная POLYLINE, которую дополняют последующие VERTEX
  let activePoly: { layer: string; verts: PolyVertex[]; closed: boolean } | null = null;

  const flushPoly = () => {
    if (activePoly && activePoly.verts.length >= 2) {
      entities.push({ type: 'POLYLINE', ...activePoly });
    }
    activePoly = null;
  };

  while (i < n) {
    const p = pairs[i];
    if (p.code === 0 && p.value.trim() === 'SECTION') {
      const name = pairs[i + 1];
      section = name && name.code === 2 ? name.value.trim() : '';
      i += 2;
      continue;
    }
    if (p.code === 0 && p.value.trim() === 'ENDSEC') {
      flushPoly();
      section = '';
      i += 1;
      continue;
    }
    if (section !== 'ENTITIES' || p.code !== 0) {
      i += 1;
      continue;
    }

    const type = p.value.trim();
    // считываем группы кодов до следующего кода 0
    const body: Pair[] = [];
    let j = i + 1;
    while (j < n && pairs[j].code !== 0) {
      body.push(pairs[j]);
      j += 1;
    }

    if (type === 'VERTEX' && activePoly) {
      const v: PolyVertex = { x: 0, y: 0, bulge: 0 };
      for (const g of body) {
        if (g.code === 10) v.x = num(g.value);
        else if (g.code === 20) v.y = num(g.value);
        else if (g.code === 42) v.bulge = num(g.value);
      }
      activePoly.verts.push(v);
    } else if (type === 'SEQEND') {
      flushPoly();
    } else {
      flushPoly();
      const ent = buildEntity(type, body);
      if (ent) {
        if (ent === 'POLYLINE_START') {
          activePoly = readPolylineHeader(body);
        } else {
          entities.push(ent);
        }
      }
    }
    i = j;
  }
  flushPoly();
  return entities;
}

function layerOf(body: Pair[]): string {
  const g = body.find((b) => b.code === 8);
  return g ? g.value.trim() : '0';
}

function readPolylineHeader(body: Pair[]): { layer: string; verts: PolyVertex[]; closed: boolean } {
  const flags = body.find((b) => b.code === 70);
  const closed = flags ? (parseInt(flags.value.trim(), 10) & 1) === 1 : false;
  return { layer: layerOf(body), verts: [], closed };
}

function buildEntity(type: string, body: Pair[]): DxfEntity | 'POLYLINE_START' | null {
  const layer = layerOf(body);
  const first = (code: number): number | undefined => {
    const g = body.find((b) => b.code === code);
    return g ? num(g.value) : undefined;
  };

  switch (type) {
    case 'LINE':
      return {
        type: 'LINE',
        layer,
        x1: first(10) ?? 0,
        y1: first(20) ?? 0,
        x2: first(11) ?? 0,
        y2: first(21) ?? 0,
      };
    case 'CIRCLE':
      return { type: 'CIRCLE', layer, cx: first(10) ?? 0, cy: first(20) ?? 0, r: first(40) ?? 0 };
    case 'ARC':
      return {
        type: 'ARC',
        layer,
        cx: first(10) ?? 0,
        cy: first(20) ?? 0,
        r: first(40) ?? 0,
        start: first(50) ?? 0,
        end: first(51) ?? 360,
      };
    case 'ELLIPSE':
      return {
        type: 'ELLIPSE',
        layer,
        cx: first(10) ?? 0,
        cy: first(20) ?? 0,
        mx: first(11) ?? 0,
        my: first(21) ?? 0,
        ratio: first(40) ?? 1,
        start: first(41) ?? 0,
        end: first(42) ?? Math.PI * 2,
      };
    case 'LWPOLYLINE': {
      const flags = first(70) ?? 0;
      const verts: PolyVertex[] = [];
      for (const g of body) {
        if (g.code === 10) verts.push({ x: num(g.value), y: 0, bulge: 0 });
        else if (g.code === 20 && verts.length) verts[verts.length - 1].y = num(g.value);
        else if (g.code === 42 && verts.length) verts[verts.length - 1].bulge = num(g.value);
      }
      return { type: 'POLYLINE', layer, verts, closed: (flags & 1) === 1 };
    }
    case 'POLYLINE':
      return 'POLYLINE_START';
    case 'SPLINE': {
      const degree = first(71) ?? 3;
      const flags = first(70) ?? 0;
      const knots: number[] = [];
      const ctrl: { x: number; y: number }[] = [];
      let pendingX: number | null = null;
      for (const g of body) {
        if (g.code === 40) knots.push(num(g.value));
        else if (g.code === 10) pendingX = num(g.value);
        else if (g.code === 20 && pendingX !== null) {
          ctrl.push({ x: pendingX, y: num(g.value) });
          pendingX = null;
        }
      }
      return { type: 'SPLINE', layer, degree, knots, ctrl, closed: (flags & 1) === 1 };
    }
    default:
      return null;
  }
}

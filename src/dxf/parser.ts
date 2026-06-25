// Парсер DXF (ASCII). Поддерживает примитивы из чертежей оборудования и
// пользовательских контуров: LINE, CIRCLE, ARC, ELLIPSE, SPLINE, LWPOLYLINE,
// POLYLINE/VERTEX, а также подстановку блоков (BLOCKS/INSERT).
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
      fit: { x: number; y: number }[];
      closed: boolean;
    };

interface Pair {
  code: number;
  value: string;
}

interface Block {
  bx: number;
  by: number;
  entities: DxfEntity[];
}

// Декодирование байтов DXF. Файл может быть в UTF-8 или Windows-1251 (AutoCAD).
// Сначала пробуем UTF-8; если встречаются недопустимые последовательности
// (символ замены), переключаемся на cp1251.
export function decodeDxf(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (!utf8.includes('�')) return utf8;
  try {
    return new TextDecoder('windows-1251').decode(bytes);
  } catch {
    return utf8;
  }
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
  const sections = splitSections(pairs);
  const blocks = parseBlocks(sections.get('BLOCKS') ?? []);
  return parseEntityList(sections.get('ENTITIES') ?? [], blocks);
}

function splitSections(pairs: Pair[]): Map<string, Pair[]> {
  const out = new Map<string, Pair[]>();
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].code === 0 && pairs[i].value.trim() === 'SECTION') {
      const name = pairs[i + 1] && pairs[i + 1].code === 2 ? pairs[i + 1].value.trim() : '';
      const body: Pair[] = [];
      i += 2;
      while (i < pairs.length && !(pairs[i].code === 0 && pairs[i].value.trim() === 'ENDSEC')) {
        body.push(pairs[i]);
        i += 1;
      }
      out.set(name, body);
    }
    i += 1;
  }
  return out;
}

function parseBlocks(pairs: Pair[]): Map<string, Block> {
  const blocks = new Map<string, Block>();
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].code === 0 && pairs[i].value.trim() === 'BLOCK') {
      const header: Pair[] = [];
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        header.push(pairs[j]);
        j += 1;
      }
      const name = header.find((p) => p.code === 2)?.value.trim() ?? '';
      const bx = num(header.find((p) => p.code === 10)?.value ?? '0');
      const by = num(header.find((p) => p.code === 20)?.value ?? '0');
      // тело блока — до ENDBLK
      const body: Pair[] = [];
      while (j < pairs.length && !(pairs[j].code === 0 && pairs[j].value.trim() === 'ENDBLK')) {
        body.push(pairs[j]);
        j += 1;
      }
      // блоки без вложенных INSERT (передаём null)
      blocks.set(name, { bx, by, entities: parseEntityList(body, null) });
      i = j;
    }
    i += 1;
  }
  return blocks;
}

function parseEntityList(pairs: Pair[], blocks: Map<string, Block> | null): DxfEntity[] {
  const entities: DxfEntity[] = [];
  let activePoly: { layer: string; verts: PolyVertex[]; closed: boolean } | null = null;

  const flushPoly = () => {
    if (activePoly && activePoly.verts.length >= 2) entities.push({ type: 'POLYLINE', ...activePoly });
    activePoly = null;
  };

  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].code !== 0) {
      i += 1;
      continue;
    }
    const type = pairs[i].value.trim();
    const body: Pair[] = [];
    let j = i + 1;
    while (j < pairs.length && pairs[j].code !== 0) {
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
    } else if (type === 'INSERT' && blocks) {
      flushPoly();
      instantiateInsert(body, blocks, entities);
    } else {
      flushPoly();
      const ent = buildEntity(type, body);
      if (ent === 'POLYLINE_START') activePoly = readPolylineHeader(body);
      else if (ent) entities.push(ent);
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
      return { type: 'LINE', layer, x1: first(10) ?? 0, y1: first(20) ?? 0, x2: first(11) ?? 0, y2: first(21) ?? 0 };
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
      const fit: { x: number; y: number }[] = [];
      let cx: number | null = null;
      let fx: number | null = null;
      for (const g of body) {
        if (g.code === 40) knots.push(num(g.value));
        else if (g.code === 10) cx = num(g.value);
        else if (g.code === 20 && cx !== null) {
          ctrl.push({ x: cx, y: num(g.value) });
          cx = null;
        } else if (g.code === 11) fx = num(g.value);
        else if (g.code === 21 && fx !== null) {
          fit.push({ x: fx, y: num(g.value) });
          fx = null;
        }
      }
      return { type: 'SPLINE', layer, degree, knots, ctrl, fit, closed: (flags & 1) === 1 };
    }
    default:
      return null;
  }
}

// ── подстановка блоков (INSERT) ──────────────────────────────────
interface InsertCtx {
  ox: number;
  oy: number;
  sx: number;
  sy: number;
  rot: number; // радианы
  bx: number;
  by: number;
}

function instantiateInsert(body: Pair[], blocks: Map<string, Block>, out: DxfEntity[]): void {
  const get = (code: number, def: number): number => {
    const g = body.find((b) => b.code === code);
    return g ? num(g.value) : def;
  };
  const name = body.find((b) => b.code === 2)?.value.trim() ?? '';
  const block = blocks.get(name);
  if (!block) return;
  const ox = get(10, 0);
  const oy = get(20, 0);
  const rot = (get(50, 0) * Math.PI) / 180;
  const base = {
    sx: get(41, 1),
    sy: get(42, 1),
    rot,
    bx: block.bx,
    by: block.by,
  };
  // массив вставок (group codes 70/71 — столбцы/строки, 44/45 — шаг)
  const cols = Math.max(1, Math.round(get(70, 1)));
  const rows = Math.max(1, Math.round(get(71, 1)));
  const colSp = get(44, 0);
  const rowSp = get(45, 0);
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const offX = col * colSp;
      const offY = row * rowSp;
      const ctx: InsertCtx = {
        ...base,
        ox: ox + offX * cos - offY * sin,
        oy: oy + offX * sin + offY * cos,
      };
      for (const ent of block.entities) out.push(transformEntity(ent, ctx));
    }
  }
}

// точка блока -> мировые координаты
function tp(x: number, y: number, c: InsertCtx): { x: number; y: number } {
  const lx = (x - c.bx) * c.sx;
  const ly = (y - c.by) * c.sy;
  const cos = Math.cos(c.rot);
  const sin = Math.sin(c.rot);
  return { x: c.ox + lx * cos - ly * sin, y: c.oy + lx * sin + ly * cos };
}

function transformEntity(e: DxfEntity, c: InsertCtx): DxfEntity {
  const scale = (Math.abs(c.sx) + Math.abs(c.sy)) / 2;
  switch (e.type) {
    case 'LINE': {
      const a = tp(e.x1, e.y1, c);
      const b = tp(e.x2, e.y2, c);
      return { type: 'LINE', layer: e.layer, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case 'CIRCLE': {
      const p = tp(e.cx, e.cy, c);
      if (Math.abs(Math.abs(c.sx) - Math.abs(c.sy)) < 1e-9) {
        return { type: 'CIRCLE', layer: e.layer, cx: p.x, cy: p.y, r: e.r * scale };
      }
      // неравномерный масштаб блока: окружность становится эллипсом
      const cos = Math.cos(c.rot);
      const sin = Math.sin(c.rot);
      const ax = Math.abs(e.r * c.sx);
      const ay = Math.abs(e.r * c.sy);
      const major = Math.max(ax, ay);
      const minor = Math.min(ax, ay);
      const alongX = ax >= ay; // большая ось вдоль локального X блока?
      const mx = alongX ? major * cos : -major * sin;
      const my = alongX ? major * sin : major * cos;
      return { type: 'ELLIPSE', layer: e.layer, cx: p.x, cy: p.y, mx, my, ratio: minor / (major || 1), start: 0, end: Math.PI * 2 };
    }
    case 'ARC': {
      const p = tp(e.cx, e.cy, c);
      const cos = Math.cos(c.rot);
      const sin = Math.sin(c.rot);
      // угол радиус-вектора после масштабирования по осям блока и поворота —
      // корректно для равномерного и зеркального масштаба; неравномерный остаётся
      // приближением круговой дугой со средним радиусом
      const mapAngle = (deg: number): number => {
        const a = (deg * Math.PI) / 180;
        const ux = Math.cos(a) * c.sx;
        const uy = Math.sin(a) * c.sy;
        return (Math.atan2(ux * sin + uy * cos, ux * cos - uy * sin) * 180) / Math.PI;
      };
      let start = mapAngle(e.start);
      let end = mapAngle(e.end);
      // зеркальный масштаб разворачивает обход (DXF-дуга всегда CCW от start к end)
      if (c.sx * c.sy < 0) {
        const t = start;
        start = end;
        end = t;
      }
      return { type: 'ARC', layer: e.layer, cx: p.x, cy: p.y, r: e.r * scale, start, end };
    }
    case 'ELLIPSE': {
      const p = tp(e.cx, e.cy, c);
      // большая ось — вектор: масштабируем и поворачиваем без сдвига и базы
      const vx = e.mx * c.sx;
      const vy = e.my * c.sy;
      const cos = Math.cos(c.rot);
      const sin = Math.sin(c.rot);
      return {
        type: 'ELLIPSE',
        layer: e.layer,
        cx: p.x,
        cy: p.y,
        mx: vx * cos - vy * sin,
        my: vx * sin + vy * cos,
        ratio: e.ratio,
        start: e.start,
        end: e.end,
      };
    }
    case 'POLYLINE': {
      // зеркальный масштаб меняет направление дуги — знак bulge инвертируется
      const flip = c.sx * c.sy < 0;
      return {
        type: 'POLYLINE',
        layer: e.layer,
        closed: e.closed,
        verts: e.verts.map((v) => ({ ...tp(v.x, v.y, c), bulge: flip ? -v.bulge : v.bulge })),
      };
    }
    case 'SPLINE':
      return {
        type: 'SPLINE',
        layer: e.layer,
        degree: e.degree,
        knots: e.knots,
        closed: e.closed,
        ctrl: e.ctrl.map((p) => tp(p.x, p.y, c)),
        fit: e.fit.map((p) => tp(p.x, p.y, c)),
      };
  }
}

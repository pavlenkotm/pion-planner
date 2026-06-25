// Сцена планировщика на Konva: отрисовка, навигация, перетаскивание, поворот,
// привязка к сетке и подсветка нарушений правил.
// автор: pavlenkotm

import Konva from 'konva';
import type { Store } from '../state';
import type { Instance } from '../model/types';
import type { Point } from '../geometry/types';
import { evaluate, placeRegions, type Evaluation } from '../model/rules';
import { transformAll } from '../geometry/polygon';
import { buildInstanceGroup, styleInstance } from './equipmentNode';
import { COLORS } from './theme';

const MIN_SCALE = 0.004;
const MAX_SCALE = 0.5;

export class Scene {
  private stage: Konva.Stage;
  private gridLayer: Konva.Layer;
  private plotLayer: Konva.Layer;
  private contentLayer: Konva.Layer;
  private uiLayer: Konva.Layer;
  private gridShape: Konva.Shape;
  private transformer: Konva.Transformer;
  private nodes = new Map<string, Konva.Group>();
  private draggingUid: string | null = null;
  private transformingUid: string | null = null;
  private angleBadge!: HTMLDivElement;
  private flashTimer: number | null = null;
  private resizeObs: ResizeObserver | null = null;
  private panning = false;
  private panLast = { x: 0, y: 0 };

  onConflicts: (evaluation: Evaluation) => void = () => {};
  onViewChange: () => void = () => {};

  private onWindowMouseMove = (ev: MouseEvent): void => {
    if (!this.panning) return;
    // средняя кнопка отпущена вне окна — mouseup не пришёл; сбрасываем панораму,
    // иначе вид «прилипает» к курсору (бит 4 = средняя кнопка)
    if ((ev.buttons & 4) === 0) {
      this.panning = false;
      return;
    }
    const dx = ev.clientX - this.panLast.x;
    const dy = ev.clientY - this.panLast.y;
    this.panLast = { x: ev.clientX, y: ev.clientY };
    this.stage.position({ x: this.stage.x() + dx, y: this.stage.y() + dy });
    this.refreshStatic();
  };

  private onWindowMouseUp = (ev: MouseEvent): void => {
    if (ev.button === 1) this.panning = false;
  };

  constructor(private container: HTMLDivElement, private store: Store) {
    this.stage = new Konva.Stage({
      container,
      width: container.clientWidth || 800,
      height: container.clientHeight || 600,
      scale: { x: 0.05, y: 0.05 },
    });

    this.gridLayer = new Konva.Layer({ listening: false });
    this.plotLayer = new Konva.Layer({ listening: false });
    this.contentLayer = new Konva.Layer();
    this.uiLayer = new Konva.Layer();
    this.stage.add(this.gridLayer, this.plotLayer, this.contentLayer, this.uiLayer);

    this.gridShape = new Konva.Shape({ sceneFunc: (ctx) => this.drawGrid(ctx as unknown as CanvasRenderingContext2D) });
    this.gridLayer.add(this.gridShape);

    this.transformer = new Konva.Transformer({
      resizeEnabled: false,
      rotateEnabled: true,
      rotationSnaps: [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240, 255, 270, 285, 300, 315, 330, 345],
      rotationSnapTolerance: 4,
      rotateAnchorOffset: 26,
      anchorStroke: COLORS.selection,
      anchorFill: '#fff',
      anchorSize: 10,
      anchorCornerRadius: 5,
      borderStroke: COLORS.selection,
      borderDash: [4, 4],
    });
    this.uiLayer.add(this.transformer);

    // бейдж текущего угла поверх холста
    this.angleBadge = document.createElement('div');
    this.angleBadge.className = 'angle-badge';
    (container.parentElement ?? container).appendChild(this.angleBadge);

    this.bindEvents();
    this.observeResize();
    this.centerOn(0, 0);
  }

  // ── бейдж угла ───────────────────────────────────────────────
  worldToScreen(wx: number, wy: number): Point {
    const s = this.stage.scaleX();
    return { x: wx * s + this.stage.x(), y: wy * s + this.stage.y() };
  }

  private showAngle(node: Konva.Group): void {
    const sp = this.worldToScreen(node.x(), node.y());
    let deg = Math.round(node.rotation()) % 360;
    if (deg < 0) deg += 360;
    this.angleBadge.textContent = `${deg}°`;
    this.angleBadge.style.left = `${sp.x}px`;
    this.angleBadge.style.top = `${sp.y - 44}px`;
    this.angleBadge.classList.add('angle-badge--show');
  }

  private hideAngle(): void {
    this.angleBadge.classList.remove('angle-badge--show');
  }

  // кратко показать угол (для поворота кнопками/клавишами)
  flashAngle(uid: string): void {
    const node = this.nodes.get(uid);
    if (!node) return;
    this.showAngle(node);
    if (this.flashTimer !== null) clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.hideAngle(), 900);
  }

  // ── навигация ────────────────────────────────────────────────
  private bindEvents(): void {
    this.stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const factor = e.evt.deltaY > 0 ? 1 / 1.12 : 1.12;
      const pointer = this.stage.getPointerPosition();
      this.zoomBy(factor, pointer ?? undefined);
    });

    // панорамирование средней кнопкой мыши
    this.stage.on('mousedown', (e) => {
      if (e.evt.button === 1) {
        e.evt.preventDefault();
        this.panning = true;
        this.panLast = { x: e.evt.clientX, y: e.evt.clientY };
      }
    });
    window.addEventListener('mousemove', this.onWindowMouseMove);
    window.addEventListener('mouseup', this.onWindowMouseUp);

    // выделение / снятие выделения
    this.stage.on('click tap', (e) => {
      if (e.target === this.stage) {
        this.store.select(null);
        return;
      }
      const group = e.target.findAncestor('.equipment', true) as Konva.Group | null;
      if (group) this.store.select(group.getAttr('uid'));
    });

    // удаление правой кнопкой
    this.stage.on('contextmenu', (e) => {
      e.evt.preventDefault();
      const group = e.target.findAncestor('.equipment', true) as Konva.Group | null;
      if (group) this.store.remove(group.getAttr('uid'));
    });

    this.transformer.on('transformstart', () => {
      const node = this.transformer.nodes()[0] as Konva.Group | undefined;
      this.transformingUid = node ? node.getAttr('uid') : null;
      if (node) this.showAngle(node);
    });
    this.transformer.on('transform', () => {
      const node = this.transformer.nodes()[0] as Konva.Group | undefined;
      if (node) this.showAngle(node);
      this.evaluateAndStyle(true);
    });
    this.transformer.on('transformend', () => {
      const node = this.transformer.nodes()[0] as Konva.Group | undefined;
      this.transformingUid = null;
      this.hideAngle();
      if (!node) return;
      let rot = node.rotation() % 360;
      if (rot < 0) rot += 360;
      this.store.update(node.getAttr('uid'), { x: node.x(), y: node.y(), rotation: rot });
    });
  }

  private observeResize(): void {
    this.resizeObs = new ResizeObserver(() => {
      this.stage.width(this.container.clientWidth);
      this.stage.height(this.container.clientHeight);
      this.refreshStatic();
    });
    this.resizeObs.observe(this.container);
  }

  // Снятие глобальных слушателей и узлов — для пересоздания сцены (HMR).
  destroy(): void {
    if (this.flashTimer !== null) clearTimeout(this.flashTimer);
    this.resizeObs?.disconnect();
    window.removeEventListener('mousemove', this.onWindowMouseMove);
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    this.angleBadge.remove();
    this.stage.destroy();
  }

  zoomBy(factor: number, center?: { x: number; y: number }): void {
    const oldScale = this.stage.scaleX();
    const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, oldScale * factor));
    const c = center ?? { x: this.stage.width() / 2, y: this.stage.height() / 2 };
    const worldX = (c.x - this.stage.x()) / oldScale;
    const worldY = (c.y - this.stage.y()) / oldScale;
    this.stage.scale({ x: newScale, y: newScale });
    this.stage.position({ x: c.x - worldX * newScale, y: c.y - worldY * newScale });
    this.refreshStatic();
  }

  private centerOn(wx: number, wy: number): void {
    const s = this.stage.scaleX();
    this.stage.position({ x: this.stage.width() / 2 - wx * s, y: this.stage.height() / 2 - wy * s });
    this.refreshStatic();
  }

  fit(): void {
    const box = this.contentBBox();
    if (!box) {
      this.stage.scale({ x: 0.05, y: 0.05 });
      this.centerOn(0, 0);
      return;
    }
    const pad = 0.12;
    const w = box.maxX - box.minX || 1000;
    const h = box.maxY - box.minY || 1000;
    const s = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, Math.min((this.stage.width() * (1 - pad)) / w, (this.stage.height() * (1 - pad)) / h)),
    );
    this.stage.scale({ x: s, y: s });
    this.centerOn((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
  }

  private contentBBox(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    let any = false;
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const grow = (p: Point) => {
      any = true;
      b.minX = Math.min(b.minX, p.x);
      b.minY = Math.min(b.minY, p.y);
      b.maxX = Math.max(b.maxX, p.x);
      b.maxY = Math.max(b.maxY, p.y);
    };
    if (this.store.plot) this.store.plot.outline.forEach(grow);
    for (const inst of this.store.instances) {
      const def = this.store.defsById.get(inst.defId);
      if (!def) continue;
      // точный габарит по телу и видимым зонам падения (с учётом поворота)
      const placed = placeRegions(inst, def);
      for (const ring of placed.body) ring.forEach(grow);
      // зоны учитываем в габарите только когда они показаны — иначе fit() и
      // экспорт резервируют поля под скрытую геометрию
      if (this.store.settings.showZones) {
        for (const dz of def.displayZones) {
          for (const ring of dz.rings) transformAll(ring, inst.rotation, inst.x, inst.y).forEach(grow);
        }
      }
    }
    return any ? b : null;
  }

  screenToWorld(sx: number, sy: number): Point {
    const s = this.stage.scaleX();
    return { x: (sx - this.stage.x()) / s, y: (sy - this.stage.y()) / s };
  }

  // ── сетка ────────────────────────────────────────────────────
  private refreshStatic(): void {
    this.gridLayer.visible(this.store.settings.showGrid);
    this.gridLayer.batchDraw();
    this.plotLayer.batchDraw();
    this.onViewChange();
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    if (!this.store.settings.showGrid) return;
    const s = this.stage.scaleX();
    const stepMM = this.store.settings.gridStep * 1000;
    const left = (0 - this.stage.x()) / s;
    const top = (0 - this.stage.y()) / s;
    const right = (this.stage.width() - this.stage.x()) / s;
    const bottom = (this.stage.height() - this.stage.y()) / s;

    const startX = Math.floor(left / stepMM) * stepMM;
    const startY = Math.floor(top / stepMM) * stepMM;
    ctx.lineWidth = 1 / s;
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    for (let x = startX; x <= right; x += stepMM) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = startY; y <= bottom; y += stepMM) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();

    // ось через начало координат
    ctx.lineWidth = 1.4 / s;
    ctx.strokeStyle = COLORS.gridMajor;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.lineTo(0, bottom);
    ctx.moveTo(left, 0);
    ctx.lineTo(right, 0);
    ctx.stroke();
  }

  getScale(): number {
    return this.stage.scaleX();
  }

  // ── контур площадки ──────────────────────────────────────────
  // Живой предпросмотр поворота контура без записи в стор: вращаем сам слой
  // вокруг начала координат и сдвигаем так, чтобы центр габарита оставался на
  // месте — это совпадает с тем, что потом делает store.rotatePlot (без «прыжка»).
  previewPlotRotation(deltaDeg: number): void {
    const plot = this.store.plot;
    if (!plot || plot.outline.length < 3) return;
    const a = (deltaDeg * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of plot.outline) {
      const x = p.x * cos - p.y * sin;
      const y = p.x * sin + p.y * cos;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    this.plotLayer.rotation(deltaDeg);
    this.plotLayer.position({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
    this.plotLayer.batchDraw();
  }

  drawPlot(): void {
    // сбрасываем возможный трансформ предпросмотра перед обычной отрисовкой
    this.plotLayer.rotation(0);
    this.plotLayer.position({ x: 0, y: 0 });
    this.plotLayer.destroyChildren();
    const plot = this.store.plot;
    if (plot && plot.outline.length >= 3) {
      const pts: number[] = [];
      for (const p of plot.outline) pts.push(p.x, p.y);
      const line = new Konva.Line({
        points: pts,
        closed: true,
        stroke: COLORS.plotStroke,
        strokeWidth: 2,
        strokeScaleEnabled: false,
        fill: COLORS.plotFill,
        dash: [],
      });
      this.plotLayer.add(line);
    }
    this.plotLayer.batchDraw();
  }

  // ── размещение оборудования ──────────────────────────────────
  placeAtScreen(defId: string, sx: number, sy: number): void {
    const w = this.screenToWorld(sx, sy);
    this.store.add(defId, Math.round(w.x), Math.round(w.y));
  }

  placeAtCenter(defId: string): void {
    this.placeAtScreen(defId, this.stage.width() / 2, this.stage.height() / 2);
  }

  // ── синхронизация со стейтом ─────────────────────────────────
  sync(): void {
    const present = new Set(this.store.instances.map((i) => i.uid));
    for (const [uid, node] of this.nodes) {
      if (!present.has(uid)) {
        node.destroy();
        this.nodes.delete(uid);
      }
    }
    for (const inst of this.store.instances) {
      let node = this.nodes.get(inst.uid);
      if (!node) {
        const def = this.store.defsById.get(inst.defId);
        if (!def) continue;
        node = buildInstanceGroup(def, inst.uid);
        this.attachDrag(node);
        this.contentLayer.add(node);
        this.nodes.set(inst.uid, node);
      }
      if (this.draggingUid !== inst.uid && this.transformingUid !== inst.uid) {
        node.position({ x: inst.x, y: inst.y });
        node.rotation(inst.rotation);
      }
      const zones = node.findOne<Konva.Group>('.zones');
      if (zones) zones.visible(this.store.settings.showZones);
    }
    this.updateTransformer();
    this.evaluateAndStyle(false);
    this.refreshStatic();
    this.contentLayer.batchDraw();
  }

  private attachDrag(node: Konva.Group): void {
    node.on('dragstart', () => {
      this.draggingUid = node.getAttr('uid');
      this.store.select(node.getAttr('uid'));
    });
    node.on('dragmove', () => {
      this.evaluateAndStyle(true);
    });
    node.on('dragend', () => {
      const uid = node.getAttr('uid');
      let x = Math.round(node.x());
      let y = Math.round(node.y());
      if (this.store.settings.snap) {
        const step = this.store.settings.gridStep * 1000;
        x = Math.round(x / step) * step;
        y = Math.round(y / step) * step;
      }
      node.position({ x, y });
      this.draggingUid = null;
      this.store.update(uid, { x, y });
    });
  }

  private updateTransformer(): void {
    const uid = this.store.selectedUid;
    const node = uid ? this.nodes.get(uid) : null;
    this.transformer.nodes(node ? [node] : []);
    this.uiLayer.batchDraw();
  }

  // вычисление коллизий по текущим позициям и стилизация
  private evaluateAndStyle(live: boolean): void {
    const instances: Instance[] = this.store.instances.map((inst) => {
      const node = this.nodes.get(inst.uid);
      if (live && node) {
        return { ...inst, x: node.x(), y: node.y(), rotation: node.rotation() };
      }
      return inst;
    });
    const evaluation = evaluate(instances, this.store.defsById, this.store.plot);
    for (const [uid, node] of this.nodes) {
      styleInstance(node, evaluation.get(uid));
    }
    this.contentLayer.batchDraw();
    this.onConflicts(evaluation);
  }

  getStage(): Konva.Stage {
    return this.stage;
  }

  // снимок всего содержимого площадки в фиксированном масштабе (не зависит от
  // текущего zoom/pan): временно вписываем контент в сцену, делаем снимок,
  // восстанавливаем вид. Сетка перерисовывается под кадр и покрывает весь план.
  // mmPerPx — миллиметров на пиксель снимка (для масштабной линейки).
  capture(): { url: string; width: number; height: number; mmPerPx: number } {
    const box = this.contentBBox();
    const trVisible = this.transformer.visible();
    this.transformer.visible(false);

    if (!box) {
      this.uiLayer.batchDraw();
      const w = this.stage.width();
      const h = this.stage.height();
      const url = this.stage.toDataURL({ x: 0, y: 0, width: w, height: h, pixelRatio: 2 });
      this.transformer.visible(trVisible);
      this.uiLayer.batchDraw();
      return { url, width: w, height: h, mmPerPx: 1 / (this.stage.scaleX() * 2) };
    }

    const saved = { scale: this.stage.scaleX(), x: this.stage.x(), y: this.stage.y(), w: this.stage.width(), h: this.stage.height() };
    const worldW = box.maxX - box.minX || 1000;
    const worldH = box.maxY - box.minY || 1000;
    const pad = 0.06;
    const exportScale = 2200 / Math.max(worldW, worldH); // px на мм
    const W = Math.ceil(worldW * exportScale * (1 + pad * 2));
    const H = Math.ceil(worldH * exportScale * (1 + pad * 2));

    this.stage.size({ width: W, height: H });
    this.stage.scale({ x: exportScale, y: exportScale });
    this.stage.position({
      x: W / 2 - ((box.minX + box.maxX) / 2) * exportScale,
      y: H / 2 - ((box.minY + box.maxY) / 2) * exportScale,
    });
    this.gridLayer.visible(this.store.settings.showGrid);
    this.gridLayer.draw();
    this.plotLayer.draw();
    this.contentLayer.draw();

    const url = this.stage.toDataURL({ x: 0, y: 0, width: W, height: H, pixelRatio: 1 });

    this.stage.size({ width: saved.w, height: saved.h });
    this.stage.scale({ x: saved.scale, y: saved.scale });
    this.stage.position({ x: saved.x, y: saved.y });
    this.transformer.visible(trVisible);
    this.refreshStatic();
    this.contentLayer.batchDraw();
    this.uiLayer.batchDraw();

    return { url, width: W, height: H, mmPerPx: 1 / exportScale };
  }
}

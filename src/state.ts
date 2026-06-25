// Состояние приложения и подписка на изменения.
// автор: pavlenkotm

import type { EquipmentDef, Instance, Plot } from './model/types';
import type { Point } from './geometry/types';

export interface Settings {
  showGrid: boolean;
  gridStep: number; // метры
  showZones: boolean;
  snap: boolean;
}

export interface Project {
  name: string;
  object: string;
}

interface Snapshot {
  instances: Instance[];
  plot: Plot | null;
  project: Project;
  seq: number;
}

type Listener = () => void;

export class Store {
  defs: EquipmentDef[] = [];
  defsById = new Map<string, EquipmentDef>();
  instances: Instance[] = [];
  selectedUid: string | null = null;
  plot: Plot | null = null;
  project: Project = { name: '', object: '' };
  settings: Settings = { showGrid: true, gridStep: 1, showZones: true, snap: false };

  private seq = 0;
  private listeners = new Set<Listener>();

  // история для отмены/повтора
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private lastKey: string | null = null;
  private lastTime = 0;

  private snapshot(): Snapshot {
    return {
      instances: this.instances.map((i) => ({ ...i })),
      plot: this.plot ? { outline: this.plot.outline.map((p) => ({ ...p })), rotation: this.plot.rotation } : null,
      project: { ...this.project },
      seq: this.seq,
    };
  }

  // зафиксировать состояние ДО изменения; key позволяет склеивать
  // непрерывные правки (например, ползунок поворота) в один шаг отмены
  private record(key: string | null = null): void {
    const now = Date.now();
    if (key && key === this.lastKey && now - this.lastTime < 700) {
      this.lastTime = now;
      this.redoStack = [];
      return;
    }
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.lastKey = key;
    this.lastTime = now;
  }

  private apply(s: Snapshot): void {
    this.instances = s.instances.map((i) => ({ ...i }));
    this.plot = s.plot ? { outline: s.plot.outline.map((p) => ({ ...p })), rotation: s.plot.rotation } : null;
    this.project = { ...s.project };
    this.seq = s.seq;
    this.selectedUid = null;
    this.lastKey = null;
    this.emit();
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.snapshot());
    this.apply(prev);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snapshot());
    this.apply(next);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  setDefs(defs: EquipmentDef[]): void {
    this.defs = defs;
    this.defsById = new Map(defs.map((d) => [d.id, d]));
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  private uid(): string {
    this.seq += 1;
    return `i${this.seq}`;
  }

  add(defId: string, x: number, y: number, rotation = 0): Instance | null {
    if (!this.defsById.has(defId)) return null;
    this.record();
    const inst: Instance = { uid: this.uid(), defId, x, y, rotation };
    this.instances.push(inst);
    this.selectedUid = inst.uid;
    this.emit();
    return inst;
  }

  get(uid: string): Instance | undefined {
    return this.instances.find((i) => i.uid === uid);
  }

  update(uid: string, patch: Partial<Pick<Instance, 'x' | 'y' | 'rotation'>>): void {
    const inst = this.get(uid);
    if (!inst) return;
    this.record(`update:${uid}`);
    Object.assign(inst, patch);
    this.emit();
  }

  remove(uid: string): void {
    this.record();
    this.instances = this.instances.filter((i) => i.uid !== uid);
    if (this.selectedUid === uid) this.selectedUid = null;
    this.emit();
  }

  clone(uid: string): Instance | null {
    const src = this.get(uid);
    if (!src) return null;
    this.record();
    const def = this.defsById.get(src.defId);
    const dx = def ? def.size.w * 0.4 + 400 : 600;
    const inst: Instance = {
      uid: this.uid(),
      defId: src.defId,
      x: src.x + dx,
      y: src.y + dx * 0.3,
      rotation: src.rotation,
    };
    this.instances.push(inst);
    this.selectedUid = inst.uid;
    this.emit();
    return inst;
  }

  select(uid: string | null): void {
    if (this.selectedUid === uid) return;
    this.selectedUid = uid;
    this.emit();
  }

  setPlot(plot: { outline: Point[]; rotation?: number } | null): void {
    this.record();
    this.plot = plot ? { outline: plot.outline, rotation: plot.rotation ?? 0 } : null;
    this.emit();
  }

  rotatePlot(delta: number): void {
    if (!this.plot) return;
    this.record('rotatePlot');
    const a = (delta * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rotated = this.plot.outline.map((p) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of rotated) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let rot = (this.plot.rotation + delta) % 360;
    if (rot < 0) rot += 360;
    this.plot = {
      outline: rotated.map((p) => ({ x: Math.round(p.x - cx), y: Math.round(p.y - cy) })),
      rotation: rot,
    };
    this.emit();
  }

  setProject(patch: Partial<Project>): void {
    this.record('setProject');
    Object.assign(this.project, patch);
    this.emit();
  }

  patchSettings(patch: Partial<Settings>): void {
    Object.assign(this.settings, patch);
    this.emit();
  }

  clearAll(): void {
    this.record();
    this.instances = [];
    this.selectedUid = null;
    this.emit();
  }

  serialize(): string {
    return JSON.stringify({
      version: 1,
      project: this.project,
      plot: this.plot,
      settings: this.settings,
      instances: this.instances.map(({ defId, x, y, rotation }) => ({ defId, x, y, rotation })),
    });
  }

  load(json: string): void {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object') throw new Error('Неверный формат проекта');
    this.instances = [];
    this.selectedUid = null;
    this.seq = 0;
    // история относится к прежней сцене — после загрузки она недействительна
    this.undoStack = [];
    this.redoStack = [];
    this.lastKey = null;
    this.lastTime = 0;

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const validPoint = (p: unknown): p is { x: number; y: number } =>
      !!p && fin((p as { x: unknown }).x) && fin((p as { y: unknown }).y);

    this.project = { name: '', object: '' };
    if (data.project && typeof data.project === 'object') {
      if (typeof data.project.name === 'string') this.project.name = data.project.name;
      if (typeof data.project.object === 'string') this.project.object = data.project.object;
    }

    this.plot = null;
    const outline = data?.plot?.outline;
    if (Array.isArray(outline) && outline.length >= 3 && outline.every(validPoint)) {
      const rot = fin(data.plot.rotation) ? data.plot.rotation : 0;
      this.plot = { outline: outline.map((p: { x: number; y: number }) => ({ x: p.x, y: p.y })), rotation: rot };
    }

    this.settings = { showGrid: true, gridStep: 1, showZones: true, snap: false };
    if (data.settings && typeof data.settings === 'object') {
      const s = data.settings;
      if (typeof s.showGrid === 'boolean') this.settings.showGrid = s.showGrid;
      if (typeof s.showZones === 'boolean') this.settings.showZones = s.showZones;
      if (typeof s.snap === 'boolean') this.settings.snap = s.snap;
      if (s.gridStep === 0.5 || s.gridStep === 1) this.settings.gridStep = s.gridStep;
    }

    for (const raw of Array.isArray(data.instances) ? data.instances : []) {
      if (raw && this.defsById.has(raw.defId) && fin(raw.x) && fin(raw.y)) {
        this.instances.push({
          uid: this.uid(),
          defId: raw.defId,
          x: raw.x,
          y: raw.y,
          rotation: fin(raw.rotation) ? raw.rotation : 0,
        });
      }
    }
    this.emit();
  }
}

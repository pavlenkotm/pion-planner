// Состояние приложения и подписка на изменения.
// автор: pavlenkotm

import type { EquipmentDef, Instance, Plot } from './model/types';

export interface Settings {
  showGrid: boolean;
  gridStep: number; // метры
  showZones: boolean;
  snap: boolean;
}

type Listener = () => void;

export class Store {
  defs: EquipmentDef[] = [];
  defsById = new Map<string, EquipmentDef>();
  instances: Instance[] = [];
  selectedUid: string | null = null;
  plot: Plot | null = null;
  settings: Settings = { showGrid: true, gridStep: 1, showZones: true, snap: false };

  private seq = 0;
  private listeners = new Set<Listener>();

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
    Object.assign(inst, patch);
    this.emit();
  }

  remove(uid: string): void {
    this.instances = this.instances.filter((i) => i.uid !== uid);
    if (this.selectedUid === uid) this.selectedUid = null;
    this.emit();
  }

  clone(uid: string): Instance | null {
    const src = this.get(uid);
    if (!src) return null;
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

  setPlot(plot: Plot | null): void {
    this.plot = plot;
    this.emit();
  }

  patchSettings(patch: Partial<Settings>): void {
    Object.assign(this.settings, patch);
    this.emit();
  }

  clearAll(): void {
    this.instances = [];
    this.selectedUid = null;
    this.emit();
  }

  serialize(): string {
    return JSON.stringify({
      version: 1,
      plot: this.plot,
      settings: this.settings,
      instances: this.instances.map(({ defId, x, y, rotation }) => ({ defId, x, y, rotation })),
    });
  }

  load(json: string): void {
    const data = JSON.parse(json);
    this.instances = [];
    this.selectedUid = null;
    this.seq = 0;
    if (data.plot) this.plot = data.plot;
    if (data.settings) Object.assign(this.settings, data.settings);
    for (const raw of data.instances ?? []) {
      if (this.defsById.has(raw.defId)) {
        this.instances.push({
          uid: this.uid(),
          defId: raw.defId,
          x: raw.x,
          y: raw.y,
          rotation: raw.rotation ?? 0,
        });
      }
    }
    this.emit();
  }
}

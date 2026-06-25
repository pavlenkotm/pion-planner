// Ненавязчивые уведомления вместо системных alert().
// автор: pavlenkotm

export type ToastKind = 'info' | 'error' | 'success';

let container: HTMLDivElement | null = null;

export function showToast(message: string, kind: ToastKind = 'info'): void {
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const t = document.createElement('div');
  t.className = `toast toast--${kind}`;
  t.setAttribute('role', 'status');
  t.textContent = message;
  container.appendChild(t);
  requestAnimationFrame(() => t.classList.add('toast--show'));
  window.setTimeout(() => {
    t.classList.remove('toast--show');
    window.setTimeout(() => t.remove(), 250);
  }, 3800);
}


export interface DragShellOpts {
  onStart?: () => void;
  onFrame: (dx: number, dy: number, ev: PointerEvent) => void;
  onEnd: () => void;
}

export function startPointerDrag(e: React.PointerEvent, opts: DragShellOpts): void {
  e.preventDefault();
  e.stopPropagation();
  try {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  } catch {
  }
  opts.onStart?.();
  const sx = e.clientX;
  const sy = e.clientY;
  let raf = 0;
  let last: PointerEvent | null = null;
  const flush = () => {
    raf = 0;
    if (last) opts.onFrame(last.clientX - sx, last.clientY - sy, last);
  };
  const mv = (ev: PointerEvent) => {
    if (ev.buttons === 0) {
      up();
      return;
    }
    last = ev;
    if (!raf) raf = requestAnimationFrame(flush);
  };
  const up = () => {
    if (raf) cancelAnimationFrame(raf);
    flush();
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    opts.onEnd();
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

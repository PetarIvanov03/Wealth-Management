/** One finger (or the mouse) that moves something. Listens natively, because React cannot say `passive: false`. */
export interface DragHandlers {
  /** A finger came down. */
  begin?: () => void;
  /** After the first few pixels: is this movement ours? If not, the browser scrolls as usual. */
  claim: (dx: number, dy: number, target: Element, x0: number) => boolean;
  move: (dx: number, dy: number) => void;
  /** Speed in px per ms. A gesture the system took over ends as `cancelled`. */
  end: (dx: number, dy: number, vx: number, vy: number, cancelled: boolean) => void;
}

const SLOP = 4;

export function listenDrag(el: HTMLElement, h: DragHandlers, mouse: (target: Element) => boolean): () => void {
  let from: { x: number; y: number; target: Element } | null = null;
  let mine = false;
  let at: { x: number; y: number; t: number }[] = [];

  const start = (x: number, y: number, t: number, target: Element) => {
    from = { x, y, target };
    mine = false;
    at = [{ x, y, t }];
    h.begin?.();
  };
  const move = (x: number, y: number, e: Event) => {
    if (!from) return;
    if (!mine) {
      const dx = x - from.x;
      const dy = y - from.y;
      if (Math.hypot(dx, dy) < SLOP) return;
      if (!e.cancelable || !h.claim(dx, dy, from.target, from.x)) {
        from = null;
        return;
      }
      mine = true;
      // From here, so that nothing jumps by the first pixels.
      from = { ...from, x, y };
    }
    e.preventDefault();
    at.push({ x, y, t: e.timeStamp });
    while (at.length > 2 && e.timeStamp - at[0]!.t > 90) at.shift();
    h.move(x - from.x, y - from.y);
  };
  const end = (t: number, cancelled: boolean) => {
    if (from && mine) {
      const a = at[0]!;
      const b = at.at(-1)!;
      // A finger that stopped before it was lifted has no speed.
      const dt = t - b.t > 80 ? Infinity : Math.max(1, b.t - a.t);
      h.end(b.x - from.x, b.y - from.y, (b.x - a.x) / dt, (b.y - a.y) / dt, cancelled);
    }
    from = null;
    mine = false;
  };

  const touchStart = (e: TouchEvent) => {
    if (e.touches.length > 1) return end(e.timeStamp, true);
    const p = e.touches[0]!;
    start(p.clientX, p.clientY, e.timeStamp, e.target as Element);
  };
  const touchMove = (e: TouchEvent) => move(e.touches[0]!.clientX, e.touches[0]!.clientY, e);
  const touchEnd = (e: TouchEvent) => end(e.timeStamp, false);
  const touchCancel = (e: TouchEvent) => end(e.timeStamp, true);

  const mouseMove = (e: MouseEvent) => move(e.clientX, e.clientY, e);
  const mouseUp = (e: MouseEvent) => {
    window.removeEventListener('mousemove', mouseMove);
    window.removeEventListener('mouseup', mouseUp);
    if (mine) {
      // Letting go is not a click on what is under the mouse.
      const stop = (c: Event) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener('click', stop, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 60);
    }
    end(e.timeStamp, false);
  };
  const mouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || !mouse(e.target as Element)) return;
    start(e.clientX, e.clientY, e.timeStamp, e.target as Element);
    window.addEventListener('mousemove', mouseMove);
    window.addEventListener('mouseup', mouseUp);
  };
  const dragStart = (e: Event) => from && e.preventDefault();

  el.addEventListener('touchstart', touchStart, { passive: true });
  el.addEventListener('touchmove', touchMove, { passive: false });
  el.addEventListener('touchend', touchEnd);
  el.addEventListener('touchcancel', touchCancel);
  el.addEventListener('mousedown', mouseDown);
  el.addEventListener('dragstart', dragStart);
  return () => {
    el.removeEventListener('touchstart', touchStart);
    el.removeEventListener('touchmove', touchMove);
    el.removeEventListener('touchend', touchEnd);
    el.removeEventListener('touchcancel', touchCancel);
    el.removeEventListener('mousedown', mouseDown);
    el.removeEventListener('dragstart', dragStart);
    window.removeEventListener('mousemove', mouseMove);
    window.removeEventListener('mouseup', mouseUp);
  };
}

/** Past the end it follows more and more slowly, up to `max`. */
export const rubber = (d: number, max = 56) => Math.sign(d) * max * (1 - 1 / (Math.abs(d) / (max * 2.2) + 1));

/** Does the finger let go far enough, or fast enough, to go on? `d` and `v` are positive in the direction of going on. */
export const goesOn = (d: number, v: number, size: number, share: number) => d > 0 && v > -0.15 && (d > size * share || (v > 0.35 && d > 12));

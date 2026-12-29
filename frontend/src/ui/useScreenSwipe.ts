import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';
import { goesOn, listenDrag, rubber } from './drag';
import { useReducedMotion } from './useReducedMotion';

export interface Neighbour {
  screen: string;
  to: string;
  /** 1: it stands on the right, -1: on the left. */
  dir: 1 | -1;
  /** Its place in the tab bar. */
  slot: number;
  /** Whether it begins with a big value, for the field behind it. */
  value: boolean;
  /** Where it will be scrolled to. */
  scroll: number;
}

/** The edges of the screen belong to the phone: there a swipe means "back". */
const EDGE = 22;
const SHARE = 0.33;

/** Can something between the finger and the screen use the sideways movement itself? */
function usesSideways(target: Element, root: Element): boolean {
  if (target.closest('.area-chart, input, textarea, select, [role=slider]')) return true;
  for (let e: Element | null = target; e && e !== root; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

/**
 * Pulling the screens left and right. The next screen is mounted beside this one when the pull begins and follows the finger;
 * the address changes only once it has arrived, and the arrived screen stays the same element. All movement is written straight
 * to the elements, React draws only at the start and at the end.
 */
export function useScreenSwipe(options: {
  enabled: boolean;
  screen: string;
  side: Neighbour | null;
  setSide: (n: Neighbour | null) => void;
  slot: number;
  value: boolean;
  neighbour: (dir: 1 | -1) => Neighbour | null;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const side = useRef<HTMLElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const opts = useRef(options);
  useLayoutEffect(() => {
    opts.current = options;
  });
  const navigate = useNavigate();
  const go = useRef(navigate);
  useLayoutEffect(() => {
    go.current = navigate;
  });
  const reduced = useReducedMotion();
  const settling = useRef<{ timer: number; done: () => void } | null>(null);
  /** The address is changing: nothing may move until the new screen is drawn. */
  const leaving = useRef(false);

  const put = useCallback((x: number, n: Neighbour | null, ms: number) => {
    const root = shell.current!;
    const o = opts.current;
    const w = root.clientWidth;
    const t = ms ? `${ms}ms cubic-bezier(0.25, 0.8, 0.3, 1)` : '0s';
    const part = n ? Math.min(1, Math.abs(x) / w) : 0;
    root.dataset.swiping = '';
    root.style.setProperty('--swipe-t', t);
    const value = o.value ? 1 : 0;
    const v = n ? value + ((n.value ? 1 : 0) - value) * part : value;
    root.style.setProperty('--swipe-value', String(v));
    // The lower layer goes last, otherwise the page would shine through both halfway.
    root.style.setProperty('--swipe-plain', String(1 - v ** 4));
    for (const [el, at] of [[main.current, x], [side.current, n ? x + n.dir * w : 0]] as const) {
      if (!el) continue;
      el.style.transition = `transform ${t}`;
      el.style.transform = `translate3d(${at}px, 0, 0)`;
    }
    if (line.current) {
      line.current.style.transition = `transform ${t}`;
      line.current.style.transform = `translateX(${(o.slot + (n ? (n.slot - o.slot) * part : 0)) * 100}%)`;
    }
  }, []);

  const clear = useCallback(() => {
    if (settling.current) window.clearTimeout(settling.current.timer);
    settling.current = null;
    leaving.current = false;
    const root = shell.current;
    if (root) {
      delete root.dataset.swiping;
      root.style.removeProperty('--swipe-t');
      root.style.removeProperty('--swipe-value');
      root.style.removeProperty('--swipe-plain');
    }
    for (const el of [main.current, side.current, line.current]) {
      if (!el) continue;
      el.style.transition = '';
      el.style.transform = '';
    }
    opts.current.setSide(null);
  }, []);

  // Whatever changed the screen, a finished swipe, a tab or the back button, it ends the movement in the same picture.
  useLayoutEffect(clear, [options.screen, options.enabled, clear]);

  useEffect(() => {
    const root = shell.current;
    if (!options.enabled || !root) return;
    let n: Neighbour | null = null;
    const show = (dir: 1 | -1) => {
      n = opts.current.neighbour(dir);
      flushSync(() => opts.current.setSide(n));
      if (n && side.current) side.current.style.top = `${main.current!.offsetTop + window.scrollY - n.scroll}px`;
    };
    let dir: 1 | -1 = 1;
    return listenDrag(
      root,
      {
        // A new finger does not wait for the last movement to end.
        begin: () => settling.current?.done(),
        claim: (dx, dy, target, x0) => {
          // Under a short screen there is only the field; that counts as the screen too.
          if (leaving.current || target.closest('.topbar, .tabbar, .demo-banner')) return false;
          if (Math.abs(dx) < Math.abs(dy) * 1.2 || x0 < EDGE || x0 > window.innerWidth - EDGE) return false;
          if (usesSideways(target, root)) return false;
          dir = dx < 0 ? 1 : -1;
          show(dir);
          return true;
        },
        move: (dx) => {
          const now = dx < 0 ? 1 : -1;
          if (dx && now !== dir) {
            dir = now;
            show(dir);
          }
          put(n ? dx : rubber(dx), n, 0);
        },
        end: (dx, _, vx, __, cancelled) => {
          const w = root.clientWidth;
          const on = !cancelled && n != null && goesOn(-dx * dir, -vx * dir, w, SHARE);
          const left = on ? w - Math.abs(dx) : Math.abs(dx);
          const ms = reduced ? 0 : Math.round(190 + 170 * Math.min(1, left / w));
          put(on ? -dir * w : 0, n, ms);
          const to = n?.to;
          const done = () => {
            if (settling.current) window.clearTimeout(settling.current.timer);
            settling.current = null;
            if (on) {
              leaving.current = true;
              void go.current(to!);
            } else {
              clear();
            }
          };
          settling.current = { timer: window.setTimeout(done, ms + 20), done };
        },
      },
      // With a mouse the screens change from the menu, so that text can still be selected.
      () => false,
    );
  }, [options.enabled, reduced, put, clear]);

  return { shell, main, side, line };
}

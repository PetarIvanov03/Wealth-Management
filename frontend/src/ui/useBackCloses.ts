import { useEffect, useRef } from 'react';

// Whatever opens over the screen is one more step in the history of the browser, with the same address: Back closes the top
// one first and only then goes one screen back. The router keeps its own state in history.state, so that is carried over.
const STEP = 'wmLayer';

const layers: { close: () => void }[] = []; // what is open now, the top one last
let leaving: number | undefined; // a history.go() is on its way, and its popstate is ours
let queued = false;

const depth = (): number => {
  const n: unknown = (window.history.state as Record<string, unknown> | null)?.[STEP];
  return typeof n === 'number' ? n : 0;
};

/** Brings the history to what is open. Going back is asynchronous, so nothing is added before it has arrived. */
function sync() {
  if (leaving !== undefined) return;
  const extra = depth() - layers.length;
  if (extra > 0) {
    leaving = window.setTimeout(arrived, 600); // in case the browser has no such step
    window.history.go(-extra);
    return;
  }
  for (let d = depth() + 1; d <= layers.length; d++) window.history.pushState({ ...(window.history.state as object | null), [STEP]: d }, '');
}

function arrived() {
  window.clearTimeout(leaving);
  leaving = undefined;
  sync();
}

/** After the current event: closing one sheet and opening another, or closing and going to another screen, is one change. */
function syncSoon() {
  if (queued) return;
  queued = true;
  window.setTimeout(() => {
    queued = false;
    sync();
  });
}

function onPopState() {
  if (leaving !== undefined) return arrived();
  for (const layer of layers.slice(depth()).reverse()) layer.close();
  // Also when it lands on a step whose sheet is gone (left behind by a change of screen, or by Forward): that one is skipped.
  syncSoon();
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onPopState);
  // Reloaded with an open sheet: the sheet is gone, so its step goes too.
  if (depth() > 0) syncSoon();
}

/** Puts one more layer on top. What it returns takes the layer away again, however it was closed. */
export function openLayer(close: () => void): () => void {
  const layer = { close };
  layers.push(layer);
  syncSoon();
  return () => {
    const at = layers.indexOf(layer);
    if (at < 0) return;
    layers.splice(at, 1);
    syncSoon();
  };
}

/** For whatever opens over the screen. `open` goes false as soon as it starts to close. */
export function useBackCloses(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => (open ? openLayer(() => latest.current()) : undefined), [open]);
}

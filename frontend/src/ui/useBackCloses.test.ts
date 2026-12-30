import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The history of a browser: going back arrives later and tells it with a popstate. */
class FakeHistory {
  entries: { state: unknown; url: string }[] = [{ state: null, url: '/' }];
  at = 0;
  onPop = () => {};
  get state() {
    return this.entries[this.at]!.state;
  }
  get url() {
    return this.entries[this.at]!.url;
  }
  pushState(state: unknown, _title: string, url = this.url) {
    this.entries = [...this.entries.slice(0, this.at + 1), { state, url }];
    this.at++;
  }
  go(delta: number) {
    setTimeout(() => {
      if (!this.entries[this.at + delta]) return;
      this.at += delta;
      this.onPop();
    }, 10);
  }
}

let history: FakeHistory;
let openLayer: (close: () => void) => () => void;
const settle = () => vi.advanceTimersByTime(1000);
const back = () => (history.go(-1), settle());

/** A sheet as Overlay does it: closing it takes its layer away. */
function sheet() {
  const s = { open: true, close: () => {} };
  const remove = openLayer(() => s.close());
  s.close = () => {
    s.open = false;
    remove();
  };
  return s;
}

async function start() {
  vi.resetModules();
  vi.stubGlobal('window', { history, setTimeout, clearTimeout, addEventListener: (_: string, f: () => void) => (history.onPop = f) });
  ({ openLayer } = await import('./useBackCloses'));
}

beforeEach(async () => {
  vi.useFakeTimers();
  history = new FakeHistory();
  history.pushState({ key: 'router' }, '', '/assets');
  await start();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Back closes what is open', () => {
  it('closes the sheet first and leaves the screen after that', () => {
    const s = sheet();
    settle();
    expect(history.url).toBe('/assets');
    expect(history.state).toMatchObject({ key: 'router' });
    back();
    expect(s.open).toBe(false);
    expect(history.url).toBe('/assets');
    back();
    expect(history.url).toBe('/');
  });

  it('leaves nothing behind when the sheet is closed with its button', () => {
    const s = sheet();
    settle();
    s.close();
    settle();
    back();
    expect(history.url).toBe('/');
  });

  it('goes from one sheet straight to another', () => {
    const a = sheet();
    settle();
    a.close();
    const b = sheet();
    settle();
    back();
    expect(b.open).toBe(false);
    expect(history.url).toBe('/assets');
  });

  it('closes a question over a sheet before the sheet', () => {
    const a = sheet();
    settle();
    const b = sheet();
    settle();
    back();
    expect([a.open, b.open]).toEqual([true, false]);
    back();
    expect(a.open).toBe(false);
    back();
    expect(history.url).toBe('/');
  });

  it('opens a sheet while the step of the last one is still being taken back', () => {
    const a = sheet();
    settle();
    a.close();
    vi.advanceTimersByTime(3); // history.go() is called and has not arrived
    const b = sheet();
    settle();
    back();
    expect(b.open).toBe(false);
    expect(history.url).toBe('/assets');
  });

  it('skips the step of a sheet that closed because another screen opened', () => {
    const s = sheet();
    settle();
    s.close();
    history.pushState({ key: 'next' }, '', '/assets/1');
    settle();
    expect(history.url).toBe('/assets/1');
    back();
    expect(history.url).toBe('/assets');
    back();
    expect(history.url).toBe('/');
  });

  it('takes away the step of a sheet that was open at a reload', async () => {
    sheet();
    settle();
    await start();
    settle();
    back();
    expect(history.url).toBe('/');
  });
});

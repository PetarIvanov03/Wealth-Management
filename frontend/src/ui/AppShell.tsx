import { ChartLine, ChevronLeft, Eye, EyeOff, LayoutDashboard, Lock, LogOut, Plus, Settings, Shield, Wallet, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, type Location } from 'react-router';
import { Button } from './components';
import { usePreferences } from './preferences';
import { useScreenSwipe, type Neighbour } from './useScreenSwipe';
import { DESKTOP_QUERY, SPLIT_QUERY, useMediaQuery } from './useMediaQuery';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export interface ShellUser {
  username: string;
  role: 'user' | 'admin';
}

/**
 * The field of colour behind everything (ui-design.md §3). One layer is for screens that begin with a big value, the
 * other for those that do not; they cross-fade.
 */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <span className="backdrop__plain" />
      <span className="backdrop__value" />
    </div>
  );
}

/** The screens, drawn for any address: while a finger pulls, the next one stands beside this one. */
export type AppShellChildren = ReactNode | ((location: Location) => ReactNode);

/**
 * App shell (ui-design.md §3). Computer: side menu with "Add entry" and a title row.
 * Phone: top bar (title, privacy, Lock) and a tab bar with the plus in the middle. Tablet: the same tabs stand in the top bar.
 * `basePath` is "" for the real app and "/demo" for the demo.
 */
export function AppShell({
  basePath,
  user,
  demo,
  onLock,
  onLogout,
  onAdd,
  children,
}: {
  basePath: string;
  user?: ShellUser | null;
  demo?: boolean;
  onLock?: () => void;
  onLogout?: () => void;
  onAdd?: () => void;
  children: AppShellChildren;
}) {
  const { privacy, togglePrivacy } = usePreferences();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const split = useMediaQuery(SPLIT_QUERY);
  const location = useLocation();
  const path = location.pathname.slice(basePath.length).replace(/\/+$/, '') || '/';
  const p = (to: string) => `${basePath}${to}` || '/';

  const inAssets = /^\/(assets|groups)(\/|$)/.test(path);
  const detail = /^\/(assets|groups)\/./.test(path);
  // On a wide screen an asset opens beside the list, so choosing one is not a new screen.
  const screen = split && inAssets ? '/assets' : path;
  // Back from an asset the list stands where it was left; every other screen starts at its top.
  const places = useRef(new Map<string, number>());
  const before = useRef(screen);
  const placeOf = (to: string, from: string) => (from.startsWith(`${to}/`) || (to === '/assets' && from.startsWith('/groups/')) ? (places.current.get(to) ?? 0) : 0);
  useLayoutEffect(() => {
    window.scrollTo(0, placeOf(screen, before.current));
    before.current = screen;
    const onScroll = () => places.current.set(screen, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [screen]);
  // Safari shows :active only when somebody listens for touches.
  useEffect(() => document.addEventListener('touchstart', () => {}, { passive: true }), []);

  const items: NavItem[] = [
    { to: p('/'), label: 'Overview', icon: LayoutDashboard },
    { to: p('/assets'), label: 'Assets', icon: Wallet },
    { to: p('/history'), label: 'History', icon: ChartLine },
    { to: p('/settings'), label: 'Settings', icon: Settings },
  ];
  const admin = user?.role === 'admin' && !demo;
  const menu = admin ? [...items, { to: '/admin', label: 'Admin', icon: Shield }] : items;
  const active = path === '/' ? 0 : inAssets ? 1 : path.startsWith('/history') ? 2 : /^\/(settings|import|admin)/.test(path) ? 3 : -1;
  const menuActive = admin && path.startsWith('/admin') ? 4 : active;

  // A new screen comes from the side you go to.
  const place = active * 10 + (screen === path && (detail || /^\/(import|admin)/.test(path)) ? 1 : 0);
  const last = useRef({ screen, place, from: 1, still: false });
  // The screen the finger is pulling in. Once it has arrived it is `screen` itself, with the same key, so it is never drawn twice.
  const [side, setSide] = useState<Neighbour | null>(null);
  if (last.current.screen !== screen) last.current = { screen, place, from: place < last.current.place ? -1 : 1, still: side?.screen === screen };

  const back = !split && detail ? { to: p('/assets'), label: 'Assets' } : path.startsWith('/import') || (!desktop && path.startsWith('/admin')) ? { to: p('/settings'), label: 'Settings' } : null;
  const valueOn = (at: string) => at === '/' || at.startsWith('/history') || (!split && /^\/(assets|groups)\/./.test(at));
  const startsWithValue = valueOn(path);
  const slot = (i: number) => (i > 1 ? i + 1 : i);

  const tabs = ['/', '/assets', '/history', '/settings'];
  const swipe = useScreenSwipe({
    enabled: !desktop && typeof children === 'function',
    screen,
    side,
    setSide,
    slot: slot(active),
    value: startsWithValue,
    neighbour: (dir) => {
      const at = tabs.indexOf(path);
      const to = back ? (dir < 0 ? back.to.slice(basePath.length) : undefined) : at < 0 ? undefined : tabs[at + dir];
      return to == null ? null : { screen: to, to: p(to), dir, slot: slot(tabs.indexOf(to)), value: valueOn(to), scroll: placeOf(to, screen) };
    },
  });
  const panes = side && side.screen !== screen ? [{ screen, side: false }, { screen: side.screen, side: true }] : [{ screen, side: false }];
  const PrivacyIcon = privacy ? EyeOff : Eye;

  const tab = (item: NavItem) => (
    <Link key={item.to} to={item.to} className="tab" aria-current={items[active] === item ? 'page' : undefined}>
      <item.icon size={21} strokeWidth={1.9} aria-hidden="true" />
      {item.label}
    </Link>
  );

  return (
    <div ref={swipe.shell} className={`shell${demo ? ' shell--demo' : ''}`} data-value={startsWithValue}>
      <Backdrop />
      {demo && (
        <div className="demo-banner" role="status">
          Demo — data is made up and not saved
        </div>
      )}

      <aside className="sidebar" aria-label="Main">
        <div className="sidebar__brand">
          <Logo />
          <span>Wealth Management</span>
        </div>
        {onAdd && (
          <Button variant="primary" className="sidebar__add" icon={Plus} onClick={onAdd}>
            Add entry
          </Button>
        )}
        <nav className="sidebar__nav">
          {menu.map((item, i) => (
            <Link key={item.to} to={item.to} className="nav-item" aria-current={i === menuActive ? 'page' : undefined}>
              <item.icon size={19} strokeWidth={1.9} aria-hidden="true" />
              {item.label}
            </Link>
          ))}
        </nav>
        {(user || onLogout) && (
          <div className="sidebar__footer">
            {user && (
              <span className="sidebar__user">
                {user.username}
                {user.role === 'admin' && <small> · admin</small>}
              </span>
            )}
            {onLogout && (
              <button type="button" className="nav-item" onClick={onLogout}>
                <LogOut size={19} strokeWidth={1.9} aria-hidden="true" />
                Log out
              </button>
            )}
          </div>
        )}
      </aside>

      <header className="topbar">
        <h1 className="topbar__title">
          {back ? (
            <Link to={back.to} className="topbar__back">
              <ChevronLeft size={22} strokeWidth={1.9} aria-hidden="true" />
              {back.label}
            </Link>
          ) : (
            <span className="topbar__name" key={menuActive}>{menu[menuActive]?.label ?? 'Wealth Management'}</span>
          )}
          <span id="topbar-value" />
        </h1>
        <button type="button" className="icon-button" aria-label={privacy ? 'Show amounts' : 'Hide amounts'} aria-pressed={privacy} onClick={togglePrivacy}>
          <PrivacyIcon size={21} strokeWidth={1.9} aria-hidden="true" />
        </button>
        {onLock && (
          <button type="button" className="icon-button" aria-label="Lock" onClick={onLock}>
            <Lock size={21} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </header>

      {panes.map((pane) => (
        <main
          key={pane.screen}
          id={pane.side ? undefined : 'main'}
          ref={pane.side ? swipe.side : swipe.main}
          className={`content${pane.side ? ' content--side' : ''}${pane.side || last.current.still ? ' content--still' : ''}`}
          inert={pane.side}
          style={{ '--from': `${last.current.from * 16}px` } as React.CSSProperties}
        >
          {typeof children === 'function' ? children(pane.side ? { ...location, pathname: side!.to, search: '', hash: '' } : location) : children}
        </main>
      ))}

      <nav className="tabbar" aria-label="Main">
        {active >= 0 && <span ref={swipe.line} className="tabbar__line" aria-hidden="true" style={{ '--tab-index': slot(active) } as React.CSSProperties} />}
        {items.slice(0, 2).map(tab)}
        <button type="button" className="plus" aria-label="Add entry" onClick={onAdd} disabled={!onAdd}>
          <span>
            <Plus size={26} strokeWidth={2} aria-hidden="true" />
          </span>
        </button>
        {items.slice(2).map(tab)}
      </nav>
    </div>
  );
}

/** The drawing of the app icon (public/favicon.svg), in the chosen colour or white on the field. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true" className="logo">
      <circle className="logo__coin" cx="26" cy="39" r="20" />
      <rect x="10" y="76" width="32" height="42" rx="9" opacity="0.5" />
      <rect x="48" y="50" width="32" height="68" rx="9" opacity="0.75" />
      <rect x="86" y="12" width="32" height="106" rx="9" />
    </svg>
  );
}

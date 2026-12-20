import {
  ChartLine,
  Eye,
  EyeOff,
  LayoutDashboard,
  Lock,
  LogOut,
  Plus,
  Settings,
  Shield,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Button } from './components';
import { usePreferences } from './preferences';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

export interface ShellUser {
  username: string;
  role: 'user' | 'admin';
}

/**
 * App shell (ui-design.md §3.2). Desktop: sidebar with nav, user, Lock and Log out.
 * Mobile: top bar (title, privacy, Lock), bottom tabs and a floating "+".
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
  children: ReactNode;
}) {
  const { privacy, togglePrivacy } = usePreferences();
  const location = useLocation();
  // A new page starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const p = (path: string) => `${basePath}${path}` || '/';

  const items: NavItem[] = [
    { to: p('/'), label: 'Overview', icon: LayoutDashboard, end: true },
    { to: p('/assets'), label: 'Assets', icon: Wallet },
    { to: p('/history'), label: 'History', icon: ChartLine },
    { to: p('/settings'), label: 'Settings', icon: Settings },
  ];
  const sidebarItems = user?.role === 'admin' && !demo ? [...items, { to: '/admin', label: 'Admin', icon: Shield }] : items;

  const isActive = (item: NavItem) => {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    const to = item.to.replace(/\/+$/, '') || '/';
    if (item.end) return path === to;
    return path === to || path.startsWith(`${to}/`) || (item.label === 'Assets' && path.startsWith(p('/groups')));
  };
  const activeIndex = items.findIndex(isActive);
  const sidebarIndex = sidebarItems.findIndex(isActive);
  const title = sidebarItems[sidebarIndex]?.label ?? 'Wealth Management';
  const PrivacyIcon = privacy ? EyeOff : Eye;

  return (
    <div className={`shell${demo ? ' shell--demo' : ''}`}>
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
        <nav className="sidebar__nav" style={{ '--nav-index': sidebarIndex } as React.CSSProperties}>
          {sidebarIndex >= 0 && <span className="sidebar__indicator" aria-hidden="true" />}
          {sidebarItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={() => `nav-item${isActive(item) ? ' nav-item--active' : ''}`} aria-current={isActive(item) ? 'page' : undefined}>
              <item.icon size={20} strokeWidth={1.75} aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__footer">
          <Button variant="ghost" icon={PrivacyIcon} onClick={togglePrivacy} aria-pressed={privacy}>
            {privacy ? 'Show amounts' : 'Hide amounts'}
          </Button>
          {onAdd && (
            <Button variant="primary" icon={Plus} onClick={onAdd}>
              Add entry
            </Button>
          )}
          {user && (
            <div className="sidebar__user">
              <span className="avatar" aria-hidden="true">
                {user.username.slice(0, 1).toUpperCase()}
              </span>
              <span className="sidebar__username">{user.username}</span>
              <span className="chip">{user.role}</span>
            </div>
          )}
          {onLock && (
            <Button variant="ghost" icon={Lock} onClick={onLock}>
              Lock
            </Button>
          )}
          {onLogout && (
            <Button variant="ghost" icon={LogOut} onClick={onLogout}>
              Log out
            </Button>
          )}
        </div>
      </aside>

      <header className="topbar">
        <h1 className="topbar__title">{title}</h1>
        <div className="topbar__actions">
          <Button variant="ghost" iconOnly icon={PrivacyIcon} aria-label={privacy ? 'Show amounts' : 'Hide amounts'} aria-pressed={privacy} onClick={togglePrivacy} />
          {onLock && <Button variant="ghost" iconOnly icon={Lock} aria-label="Lock" onClick={onLock} />}
        </div>
      </header>

      <main className="content" id="main" key={location.pathname}>
        {children}
      </main>

      {onAdd && (
        <button type="button" className="fab" aria-label="Add entry" onClick={onAdd}>
          <Plus size={24} strokeWidth={2} aria-hidden="true" />
        </button>
      )}

      <nav className="tabbar" aria-label="Main" style={{ '--tab-index': activeIndex, '--tab-count': items.length } as React.CSSProperties}>
        {activeIndex >= 0 && <span className="tabbar__indicator" aria-hidden="true" />}
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={() => `tab${isActive(item) ? ' tab--active' : ''}`} aria-current={isActive(item) ? 'page' : undefined}>
            <item.icon size={22} strokeWidth={1.75} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo">
      <rect width="32" height="32" rx="8" fill="var(--surface-2)" />
      <path d="M8 22V12l4 6 4-8 4 8 4-6v10" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

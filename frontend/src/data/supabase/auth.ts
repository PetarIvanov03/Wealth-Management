import type { Session, SupabaseClient } from '@supabase/supabase-js';

// Usernames only: the UI asks for a username, mapped to <username>@wm.local for
// Supabase Auth. No e-mail is ever sent.

export const LOGIN_DOMAIN = 'wm.local';
const USERNAME = /^[a-z0-9._-]{1,64}$/;

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function usernameError(username: string): string | null {
  if (!username) return 'Enter your username';
  if (!USERNAME.test(username)) return 'Use lowercase letters, digits, ".", "_" or "-"';
  return null;
}

export function usernameToEmail(username: string): string {
  return `${normalizeUsername(username)}@${LOGIN_DOMAIN}`;
}

export function emailToUsername(email: string | undefined): string {
  return (email ?? '').replace(new RegExp(`@${LOGIN_DOMAIN.replace('.', '\\.')}$`), '');
}

export type Role = 'admin' | 'user';

export interface SessionInfo {
  userId: string;
  username: string;
  role: Role;
  mustChangePassword: boolean;
}

/** Role and must_change_password live in app_metadata (not editable by users). */
export function sessionInfo(session: Session | null): SessionInfo | null {
  if (!session) return null;
  const meta = (session.user.app_metadata ?? {}) as Record<string, unknown>;
  return {
    userId: session.user.id,
    username: emailToUsername(session.user.email),
    role: meta.role === 'admin' ? 'admin' : 'user',
    mustChangePassword: meta.must_change_password === true,
  };
}

/** Maps Supabase Auth errors to the messages in design.md §3.1. */
export function loginErrorMessage(error: { message?: string; code?: string; status?: number }): string {
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (text.includes('banned')) return 'Account deactivated — contact the admin';
  if (text.includes('invalid') || error.status === 400) return 'Wrong username or password';
  if (text.includes('fetch') || text.includes('network')) return 'Cannot reach the server. Check your connection.';
  return error.message || 'Sign-in failed';
}

export async function signIn(db: SupabaseClient, username: string, password: string): Promise<string | null> {
  const { error } = await db.auth.signInWithPassword({ email: usernameToEmail(username), password });
  return error ? loginErrorMessage(error) : null;
}

/**
 * Changes the own login password. After a temporary password, the admin
 * function clears must_change_password (only the service key can change
 * app_metadata), then the session is refreshed so the JWT has the new claims.
 */
export async function changeOwnPassword(db: SupabaseClient, newPassword: string, clearFlag: boolean): Promise<string | null> {
  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) return error.message;
  if (clearFlag) {
    const { error: fnError } = await db.functions.invoke('admin', { body: { action: 'password-changed' } });
    if (fnError) return 'Password changed, but the server could not confirm it. Try again.';
    await db.auth.refreshSession();
  }
  return null;
}

export const MIN_LOGIN_PASSWORD_LENGTH = 10;

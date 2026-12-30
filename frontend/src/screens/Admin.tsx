import { Download, KeyRound, Plus, RefreshCw, UserCheck, UserX } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSession } from '../app/session';
import { normalizeUsername, usernameError } from '../data/supabase/auth';
import { Button, Callout, Card, Chip, focusFirstError, Input, SegmentedControl, Select, Table } from '../ui/components';
import { formatDate, formatTime } from '../ui/format';
import { ConfirmDialog, Overlay } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { CopyBlock } from './access/AccessScreens';

interface AdminUser {
  id: string;
  username: string;
  role: 'admin' | 'user';
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

interface AuditRow {
  id: number;
  user_id: string;
  table_name: string;
  row_id: string;
  action: string;
  changed_at: string;
}

type Tab = 'users' | 'audit' | 'backup';

/** Admin area (ui-design.md §4.9): users, audit log (metadata only), full encrypted backup. */
export function Admin() {
  const [tab, setTab] = useState<Tab>('users');
  return (
    <div className="page admin">
      <section className="card">
        <div className="tabs-row">
          <SegmentedControl
            label="Admin section"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'users', label: 'Users' },
              { value: 'audit', label: 'Audit log' },
              { value: 'backup', label: 'Backup' },
            ]}
          />
        </div>
        <p className="note">The admin manages accounts but can never read anyone&apos;s data: every payload is encrypted with the user&apos;s own key.</p>
      </section>
      {tab === 'users' && <Users />}
      {tab === 'audit' && <AuditLog />}
      {tab === 'backup' && <FullBackup />}
    </div>
  );
}

function useAdmin() {
  const { db } = useSession();
  return useCallback(
    async <T,>(body: Record<string, unknown>): Promise<T> => {
      const { data, error } = await db.functions.invoke<T>('admin', { body });
      if (error) {
        const detail = (await (error as { context?: Response }).context?.json?.().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error ?? error.message);
      }
      return data as T;
    },
    [db],
  );
}

function Users() {
  const call = useAdmin();
  const toast = useToast();
  const { info } = useSession();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [create, setCreate] = useState<{ username: string; role: 'user' | 'admin'; error?: string } | null>(null);
  const [secret, setSecret] = useState<{ username: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<{ user: AdminUser; action: 'deactivate' | 'activate' | 'reset' } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setUsers((await call<{ users: AdminUser[] }>({ action: 'list-users' })).users);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [call]);
  useEffect(() => {
    void load();
  }, [load]);

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!create) return;
    const username = normalizeUsername(create.username);
    const err = usernameError(username);
    if (err) return setCreate({ ...create, error: err }), focusFirstError();
    setBusy(true);
    try {
      const r = await call<{ user: AdminUser; temporaryPassword: string }>({ action: 'create-user', username, role: create.role });
      setCreate(null);
      setSecret({ username, password: r.temporaryPassword });
      await load();
    } catch (e2) {
      setCreate({ ...create, error: e2 instanceof Error ? e2.message : String(e2) });
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const { user, action } = confirm;
    setConfirm(null);
    try {
      if (action === 'reset') {
        const r = await call<{ temporaryPassword: string }>({ action: 'reset-password', userId: user.id });
        setSecret({ username: user.username, password: r.temporaryPassword });
      } else {
        await call({ action: 'set-active', userId: user.id, active: action === 'activate' });
        toast.show({ message: action === 'activate' ? `${user.username} can sign in again` : `${user.username} is deactivated`, tone: 'success' });
      }
      await load();
    } catch (e) {
      toast.show({ message: e instanceof Error ? e.message : String(e), tone: 'danger' });
    }
  };

  return (
    <Card
      title="Users"
      action={
        <div className="row">
          <Button compact variant="ghost" iconOnly icon={RefreshCw} aria-label="Reload users" onClick={() => void load()} />
          <Button compact variant="primary" icon={Plus} onClick={() => setCreate({ username: '', role: 'user' })}>
            Create user
          </Button>
        </div>
      }
    >
      {error && <Callout tone="danger">{error}</Callout>}
      {users && (
        <Table
          caption="Users"
          rowKey={(u) => u.id}
          rows={users}
          columns={[
            { key: 'name', header: 'Username', render: (u) => <strong>{u.username}</strong> },
            { key: 'role', header: 'Role', render: (u) => <Chip tone={u.role === 'admin' ? 'accent' : undefined}>{u.role}</Chip> },
            {
              key: 'status',
              header: 'Status',
              render: (u) => (u.active ? u.mustChangePassword ? <Chip tone="warning">Temporary password</Chip> : <Chip>Active</Chip> : <Chip tone="negative">Deactivated</Chip>),
            },
            { key: 'created', header: 'Created', desktopOnly: true, render: (u) => formatDate(u.createdAt) },
            { key: 'last', header: 'Last sign-in', render: (u) => (u.lastSignInAt ? `${formatDate(u.lastSignInAt)} ${formatTime(u.lastSignInAt)}` : '—') },
            {
              key: 'actions',
              header: '',
              align: 'right',
              render: (u) => (
                <span className="row">
                  <Button compact variant="ghost" icon={KeyRound} onClick={() => setConfirm({ user: u, action: 'reset' })}>
                    Reset password
                  </Button>
                  {u.id !== info?.userId &&
                    (u.active ? (
                      <Button compact variant="ghost" icon={UserX} onClick={() => setConfirm({ user: u, action: 'deactivate' })}>
                        Deactivate
                      </Button>
                    ) : (
                      <Button compact variant="ghost" icon={UserCheck} onClick={() => setConfirm({ user: u, action: 'activate' })}>
                        Activate
                      </Button>
                    ))}
                </span>
              ),
            },
          ]}
        />
      )}

      <Overlay open={create != null} onClose={() => setCreate(null)} title="Create user" variant="dialog">
        {create && (
          <form className="form-grid" onSubmit={(e) => void submitCreate(e)} noValidate>
            <Input label="Username" value={create.username} onChange={(e) => setCreate({ ...create, username: e.target.value, error: undefined })} error={create.error} autoCapitalize="none" spellCheck={false} hint="Lowercase letters, digits, . _ -" />
            <Select label="Role" value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value as 'user' | 'admin' })}>
              <option value="user">user</option>
              <option value="admin">admin</option>
            </Select>
            <p className="form-grid__wide muted">A temporary password is generated and shown once. The user must change it at the first sign-in, then sets their own encryption passphrase.</p>
            <div className="form-grid__wide row">
              <Button type="submit" variant="primary" loading={busy}>
                Create
              </Button>
            </div>
          </form>
        )}
      </Overlay>

      <Overlay open={secret != null} onClose={() => setSecret(null)} title={`Temporary password for ${secret?.username ?? ''}`} variant="dialog">
        {secret && (
          <div className="access__form">
            <p>Give it to the user over a safe channel. It is shown only once; they must change it at sign-in.</p>
            <CopyBlock text={secret.password} filename={`temporary-password-${secret.username}.txt`} label={`Temporary password for ${secret.username}`} />
            <Button variant="primary" onClick={() => setSecret(null)}>
              Done
            </Button>
          </div>
        )}
      </Overlay>

      <ConfirmDialog
        open={confirm != null}
        title={
          confirm?.action === 'reset'
            ? `Reset the login password of ${confirm.user.username}?`
            : confirm?.action === 'deactivate'
              ? `Deactivate ${confirm?.user.username}?`
              : `Activate ${confirm?.user.username}?`
        }
        confirmLabel={confirm?.action === 'reset' ? 'Reset password' : confirm?.action === 'deactivate' ? 'Deactivate' : 'Activate'}
        danger={confirm?.action !== 'activate'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirm()}
      >
        <p className="muted">
          {confirm?.action === 'reset'
            ? 'They get a temporary password and must change it. Their encryption passphrase and data are not affected; you cannot reset the passphrase.'
            : confirm?.action === 'deactivate'
              ? 'They can no longer sign in. Their data is kept.'
              : 'They can sign in again.'}
        </p>
      </ConfirmDialog>
    </Card>
  );
}

function AuditLog() {
  const { db } = useSession();
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [table, setTable] = useState('');
  const [action, setAction] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<Map<string, string>>(new Map());
  const call = useAdmin();

  useEffect(() => {
    void call<{ users: AdminUser[] }>({ action: 'list-users' })
      .then((r) => setUsers(new Map(r.users.map((u) => [u.id, u.username]))))
      .catch(() => undefined);
  }, [call]);

  useEffect(() => {
    let q = db.from('audit_log').select('id, user_id, table_name, row_id, action, changed_at').order('changed_at', { ascending: false }).limit(200);
    if (table) q = q.eq('table_name', table);
    if (action) q = q.eq('action', action);
    void q.then(({ data, error: e }) => {
      if (e) setError(e.message);
      else setRows(data as AuditRow[]);
    });
  }, [db, table, action]);

  return (
    <Card title="Audit log">
      <p className="muted">Metadata only: who changed which row and when. Contents stay encrypted. Latest 200 changes.</p>
      <div className="form-grid">
        <Select label="Table" value={table} onChange={(e) => setTable(e.target.value)}>
          <option value="">All</option>
          {['assets', 'entries', 'groups', 'group_members', 'accounts', 'instruments', 'asset_types'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
        <Select label="Action" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All</option>
          {['insert', 'update', 'soft_delete'].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </Select>
      </div>
      {error && <Callout tone="danger">{error}</Callout>}
      {rows && (
        <Table
          caption="Audit log"
          rowKey={(r) => String(r.id)}
          rows={rows}
          columns={[
            { key: 'time', header: 'Time', render: (r) => `${formatDate(r.changed_at)} ${formatTime(r.changed_at)}` },
            { key: 'user', header: 'User', render: (r) => users.get(r.user_id) ?? r.user_id.slice(0, 8) },
            { key: 'table', header: 'Table', render: (r) => r.table_name },
            { key: 'action', header: 'Action', render: (r) => <Chip tone={r.action === 'soft_delete' ? 'negative' : undefined}>{r.action}</Chip> },
            { key: 'row', header: 'Row', desktopOnly: true, render: (r) => <code>{r.row_id.slice(0, 8)}</code> },
          ]}
        />
      )}
    </Card>
  );
}

function FullBackup() {
  const call = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const data = await call<unknown>({ action: 'full-backup' });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `wealth-management-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.show({ message: e instanceof Error ? e.message : String(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Full backup">
      <p>All users&apos; rows exactly as stored, their wrapped keys and the audit log. Restorable, but not readable: every payload is ciphertext.</p>
      <Button variant="primary" icon={Download} loading={busy} onClick={() => void download()}>
        Download full encrypted backup
      </Button>
    </Card>
  );
}

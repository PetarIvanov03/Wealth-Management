import { ChevronRight, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useLock, useSession } from '../app/session';
import { changePassphrase, checkPassphrase, newRecoveryCode, WeakPassphraseError, WrongPassphraseError } from '../crypto/crypto';
import { useDataSource } from '../data/DataSourceContext';
import { exportPlain } from '../data/exportFormat';
import { exportEncryptedBackup } from '../data/supabase/backup';
import { updateUserKeys } from '../data/supabase/keys';
import type { Account } from '../data/types';
import { CURRENCIES, parseNumber } from '../domain/forms';
import { Appearance } from '../ui/Appearance';
import { Button, Callout, Card, focusFirstError, Fold, Input, Select } from '../ui/components';
import { formatDateLong, formatMoney } from '../ui/format';
import { ConfirmDialog, Overlay } from '../ui/Overlay';
import { ReportLink, Version } from '../ui/ReportLink';
import { useToast } from '../ui/Toast';
import { ChangePasswordForm, CopyBlock, StrengthMeter } from './access/AccessScreens';

function downloadJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const today = () => new Date().toISOString().slice(0, 10);

/** A row that opens a dialog, or something under it. */
function Row({ onClick, open, children }: { onClick: () => void; open?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="line line--link" aria-expanded={open} onClick={onClick}>
      <span className="line__main line__name--plain">{children}</span>
      <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className={`chevron${open ? ' chevron--open' : ''}`} />
    </button>
  );
}

/** Settings for the real app (ui-design.md §4.6). */
export function Settings() {
  const { info } = useSession();
  return (
    <div className="page settings">
      <Security />
      <DataSettings />
      <Appearance />
      <Card title="About" flush>
        {info?.role === 'admin' && (
          <Link to="/admin" className="line line--link">
            <span className="line__main line__name--plain">Admin: users, audit log, full backup</span>
            <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="chevron" />
          </Link>
        )}
        <div className="card__body">
          <p>Your data is encrypted in this browser; the server only stores ciphertext.</p>
          <p className="muted">
            Signed in as <strong>{info?.username}</strong> ({info?.role}). <Link to="/demo">Open the demo</Link>
          </p>
          <ReportLink />
          <Version />
        </div>
      </Card>
    </div>
  );
}

/** Rows that open in place: backup, import, manual prices, accounts. */
function DataSettings() {
  const [open, setOpen] = useState<string | null>(null);
  const part = (id: string, label: string, content: ReactNode) => (
    <>
      <Row open={open === id} onClick={() => setOpen(open === id ? null : id)}>
        {label}
      </Row>
      <Fold open={open === id}>
        <div className="card__body">{content}</div>
      </Fold>
    </>
  );
  return (
    <Card title="Data" flush>
      {part('backup', 'Backup and export', <Backup />)}
      <Link to="/import" className="line line--link">
        <span className="line__main line__name--plain">Import</span>
        <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="chevron" />
      </Link>
      {part('prices', 'Manual prices', <ManualPrices />)}
      {part('accounts', 'Accounts', <Accounts />)}
    </Card>
  );
}

function Security() {
  const { db, info } = useSession();
  const { keys, setKeys } = useLock();
  const toast = useToast();
  const [open, setOpen] = useState<'passphrase' | 'recovery' | 'login' | null>(null);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);

  const close = () => {
    setOpen(null);
    setCur('');
    setNext('');
    setAgain('');
    setErrors({});
    setCode(null);
  };

  const submitPassphrase = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!cur) errs.cur = 'Required';
    const c = checkPassphrase(next);
    if (!c.ok) errs.next = c.message ?? 'Too short';
    if (again !== next) errs.again = 'The passphrases do not match';
    setErrors(errs);
    if (Object.keys(errs).length) focusFirstError();
    if (Object.keys(errs).length || !keys || !info) return;
    setBusy(true);
    try {
      const k = await changePassphrase(keys, cur, next);
      await updateUserKeys(db, info.userId, k);
      setKeys(k);
      toast.show({ message: 'Passphrase changed', tone: 'success' });
      close();
    } catch (err) {
      setErrors(err instanceof WrongPassphraseError ? { cur: 'Wrong passphrase' } : err instanceof WeakPassphraseError ? { next: err.message } : { form: String(err) });
      focusFirstError();
    } finally {
      setBusy(false);
    }
  };

  const submitRecovery = async (e: FormEvent) => {
    e.preventDefault();
    if (!keys || !info || !cur) {
      setErrors({ cur: 'Required' });
      return focusFirstError();
    }
    setBusy(true);
    try {
      const r = await newRecoveryCode(keys, cur);
      await updateUserKeys(db, info.userId, r.keys);
      setKeys(r.keys);
      setCode(r.recoveryCode);
      setCur('');
    } catch (err) {
      setErrors(err instanceof WrongPassphraseError ? { cur: 'Wrong passphrase' } : { form: String(err) });
      focusFirstError();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Security" flush>
      <Row onClick={() => setOpen('passphrase')}>Change passphrase</Row>
      <Row onClick={() => setOpen('recovery')}>New recovery code</Row>
      <Row onClick={() => setOpen('login')}>Change login password</Row>
      <p className="note">The passphrase unlocks your data and only you know it. The login password only signs you in; the admin can reset it, but not the passphrase.</p>

      <Overlay open={open === 'passphrase'} onClose={close} title="Change passphrase" variant="dialog">
        <form className="access__form" onSubmit={(e) => void submitPassphrase(e)} noValidate>
          <Input label="Current passphrase" type="password" value={cur} onChange={(e) => setCur(e.target.value)} error={errors.cur} autoComplete="current-password" />
          <Input label="New passphrase" type="password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} autoComplete="new-password" />
          <StrengthMeter value={next} />
          <Input label="New passphrase again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} error={errors.again} autoComplete="new-password" />
          {errors.form && <Callout tone="danger">{errors.form}</Callout>}
          <p className="muted">Only the wrapped key changes; your data stays as it is. Your recovery code keeps working.</p>
          <Button type="submit" variant="primary" loading={busy}>
            Change passphrase
          </Button>
        </form>
      </Overlay>

      <Overlay open={open === 'recovery'} onClose={close} title="New recovery code" variant="dialog">
        {code ? (
          <div className="access__form">
            <p>Your new recovery code. It is shown only once. The old code no longer works.</p>
            <CopyBlock text={code} filename="wealth-management-recovery-code.txt" label="Wealth Management recovery code" />
            <Button variant="primary" onClick={close}>
              I stored it
            </Button>
          </div>
        ) : (
          <form className="access__form" onSubmit={(e) => void submitRecovery(e)} noValidate>
            <Input label="Passphrase" type="password" value={cur} onChange={(e) => setCur(e.target.value)} error={errors.cur} autoComplete="current-password" />
            {errors.form && <Callout tone="danger">{errors.form}</Callout>}
            <Button type="submit" variant="primary" loading={busy}>
              Create a new recovery code
            </Button>
          </form>
        )}
      </Overlay>

      <Overlay open={open === 'login'} onClose={close} title="Change login password" variant="dialog">
        <ChangePasswordForm
          forced={false}
          onDone={() => {
            toast.show({ message: 'Login password changed', tone: 'success' });
            close();
          }}
        />
      </Overlay>
    </Card>
  );
}

function Backup() {
  const { db } = useSession();
  const ds = useDataSource();
  const toast = useToast();
  const [confirmPlain, setConfirmPlain] = useState(false);
  const encrypted = async () => {
    try {
      downloadJson(await exportEncryptedBackup(db), `wealth-management-backup-${today()}.json`);
    } catch (e) {
      toast.show({ message: `Backup failed: ${e instanceof Error ? e.message : String(e)}`, tone: 'danger' });
    }
  };
  const plain = async () => {
    setConfirmPlain(false);
    downloadJson(await exportPlain(ds), `wealth-management-export-${today()}.json`);
  };
  return (
    <>
      <div className="row">
        <Button icon={Download} onClick={() => void encrypted()}>
          Encrypted backup
        </Button>
        <Button icon={Download} onClick={() => setConfirmPlain(true)}>
          Plain export
        </Button>
      </div>
      <p className="muted">
        The encrypted backup holds your rows exactly as stored, plus your wrapped keys. It is useless without your passphrase or recovery code, and it can be restored into a new, empty account from the setup screen. The plain export is readable JSON in the Import format.
      </p>
      <ConfirmDialog open={confirmPlain} title="Download a readable export?" confirmLabel="Download" danger onCancel={() => setConfirmPlain(false)} onConfirm={() => void plain()}>
        <p className="muted">The file contains your names, quantities and amounts in plain text. Anyone with the file can read it. Store it safely.</p>
      </ConfirmDialog>
    </>
  );
}

function ManualPrices() {
  const ds = useDataSource();
  const { data, reload } = usePortfolio();
  const toast = useToast();
  const [prices, setPrices] = useState<{ apiSymbol: string; price: number; currency: string; updatedAt: string }[] | null>(null);
  const [form, setForm] = useState<{ apiSymbol: string; price: string; currency: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setPrices(await ds.manualPrices.list()), [ds]);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const p = parseNumber(form.price);
    if (!form.apiSymbol.trim() || p == null || Number.isNaN(p) || p <= 0) return setError('Enter a symbol and a price above 0'), focusFirstError();
    await ds.manualPrices.upsert({ apiSymbol: form.apiSymbol.trim().toUpperCase(), price: p, currency: form.currency });
    setForm(null);
    setError(null);
    await load();
    await reload();
    toast.show({ message: 'Manual price saved', tone: 'success' });
  };
  return (
    <>
      <p className="muted">Used only when no price source has a price for the symbol.</p>
      <ul className="simple-list">
        {(prices ?? []).map((m) => (
          <li key={m.apiSymbol}>
            <code>{m.apiSymbol}</code>
            <span className="num">{formatMoney(m.price, m.currency)}</span>
            <span className="muted">{formatDateLong(m.updatedAt.slice(0, 10))}</span>
            <Button compact iconOnly variant="ghost" icon={Pencil} aria-label={`Edit ${m.apiSymbol}`} onClick={() => setForm({ apiSymbol: m.apiSymbol, price: String(m.price), currency: m.currency })} />
            <Button
              compact
              iconOnly
              variant="ghost"
              icon={Trash2}
              aria-label={`Remove ${m.apiSymbol}`}
              onClick={async () => {
                await ds.manualPrices.remove(m.apiSymbol);
                await load();
                await reload();
              }}
            />
          </li>
        ))}
        {prices?.length === 0 && <li className="muted">No manual prices.</li>}
      </ul>
      <Button icon={Plus} onClick={() => setForm({ apiSymbol: '', price: '', currency: 'EUR' })}>
        Add a price
      </Button>
      <Overlay open={form != null} onClose={() => setForm(null)} title="Manual price" variant="dialog">
        {form && (
          <form className="form-grid" onSubmit={(e) => void save(e)} noValidate>
            <Select label="Symbol" value={form.apiSymbol} onChange={(e) => setForm({ ...form, apiSymbol: e.target.value })}>
              <option value="">Choose…</option>
              {(data?.instruments ?? []).map((i) => (
                <option key={i.id} value={i.apiSymbol}>
                  {i.apiSymbol}
                </option>
              ))}
            </Select>
            <Select label="Currency" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Input label="Price" numeric value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} error={error ?? undefined} inputMode="decimal" />
            <div className="form-grid__wide row">
              <Button type="submit" variant="primary">
                Save
              </Button>
            </div>
          </form>
        )}
      </Overlay>
    </>
  );
}

const ACCOUNT_KINDS = ['broker', 'dealer', 'bank', 'physical', 'other'];

function Accounts() {
  const ds = useDataSource();
  const { data, reload } = usePortfolio();
  const toast = useToast();
  const [edit, setEdit] = useState<{ id?: string; name: string; kind: string } | null>(null);
  const [del, setDel] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    if (!edit.name.trim()) return setError('Required'), focusFirstError();
    const value = { name: edit.name.trim(), kind: edit.kind };
    if (edit.id) await ds.accounts.update(edit.id, value);
    else await ds.accounts.create(value);
    setEdit(null);
    setError(null);
    await reload();
  };
  return (
    <>
      <p className="muted">Where your assets are held. Account names are stored in plain text, so use a generic name if you prefer.</p>
      <ul className="simple-list">
        {(data?.accounts ?? []).map((a) => (
          <li key={a.id}>
            <span>{a.name}</span>
            <span className="chip">{a.kind}</span>
            <span />
            <Button compact iconOnly variant="ghost" icon={Pencil} aria-label={`Rename ${a.name}`} onClick={() => setEdit({ id: a.id, name: a.name, kind: a.kind })} />
            <Button compact iconOnly variant="ghost" icon={Trash2} aria-label={`Delete ${a.name}`} onClick={() => setDel(a)} />
          </li>
        ))}
      </ul>
      <Button icon={Plus} onClick={() => setEdit({ name: '', kind: 'broker' })}>
        Add an account
      </Button>
      <Overlay open={edit != null} onClose={() => setEdit(null)} title={edit?.id ? 'Rename account' : 'New account'} variant="dialog">
        {edit && (
          <form className="form-grid" onSubmit={(e) => void save(e)} noValidate>
            <Input label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} error={error ?? undefined} />
            <Select label="Kind" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>
              {ACCOUNT_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </Select>
            <div className="form-grid__wide row">
              <Button type="submit" variant="primary">
                Save
              </Button>
            </div>
          </form>
        )}
      </Overlay>
      <ConfirmDialog
        open={del != null}
        title={`Delete the account "${del?.name}"?`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDel(null)}
        onConfirm={async () => {
          const a = del!;
          setDel(null);
          try {
            await ds.accounts.softDelete(a.id);
            await reload();
            toast.show({ message: 'Account deleted', tone: 'success' });
          } catch (e) {
            toast.show({ message: e instanceof Error ? e.message : String(e), tone: 'danger' });
          }
        }}
      >
        <p className="muted">Assets in this account keep their data and show without an account.</p>
      </ConfirmDialog>
    </>
  );
}

import { Check, Copy, Download, Eye, EyeOff, FileJson, Printer, Upload, Sparkles } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLock, useSession } from '../../app/session';
import {
  checkPassphrase,
  MIN_PASSPHRASE_LENGTH,
  recoverWithCode,
  setupKeys,
  unlockWithPassphrase,
  WeakPassphraseError,
  WrongPassphraseError,
  WrongRecoveryCodeError,
} from '../../crypto/crypto';
import { changeOwnPassword, MIN_LOGIN_PASSWORD_LENGTH, normalizeUsername, signIn, usernameError } from '../../data/supabase/auth';
import { isEncryptedBackup, restoreEncryptedBackup } from '../../data/supabase/backup';
import { createUserKeys, updateUserKeys } from '../../data/supabase/keys';
import { Backdrop, Logo } from '../../ui/AppShell';
import { Button, Callout, Checkbox, focusFirstError, Input } from '../../ui/components';
import { focusesFields } from '../../ui/useMediaQuery';

// Access screens (ui-design.md §4.1): the name on the field of colour, the form in one panel. No app shell.

export function AccessLayout({ title, subtitle, busy, children }: { title?: ReactNode; subtitle?: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <div className="access-page" data-value="true">
      <Backdrop />
      <main className="access" aria-busy={busy}>
        <div className="access__brand">
          <Logo size={36} />
          <span>Wealth Management</span>
        </div>
        <section className="card">
          <div className="card__body access__panel" key={typeof title === 'string' ? title : undefined}>
            {title && <h1 className="access__title">{title}</h1>}
            {subtitle && <p className="muted">{subtitle}</p>}
            {children}
          </div>
        </section>
      </main>
    </div>
  );
}

function PasswordInput(props: { label: string; value: string; onChange: (v: string) => void; error?: string; autoFocus?: boolean; autoComplete?: string; hint?: ReactNode; shake?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className={`password-field${props.shake ? ' shake' : ''}`}>
      <Input
        label={props.label}
        type={show ? 'text' : 'password'}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        error={props.error}
        hint={props.hint}
        autoFocus={props.autoFocus && focusesFields()}
        autoComplete={props.autoComplete}
        spellCheck={false}
      />
      <button type="button" className="password-field__toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide' : 'Show'}>
        {show ? <EyeOff size={18} strokeWidth={1.9} /> : <Eye size={18} strokeWidth={1.9} />}
      </button>
    </div>
  );
}

const STRENGTH_LABELS = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'];

export function StrengthMeter({ value }: { value: string }) {
  const c = checkPassphrase(value);
  return (
    <div className="strength" aria-live="polite">
      <div className={`strength__bars strength--${value ? c.score : 'empty'}`}>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= c.score && value ? 'on' : ''} />
        ))}
      </div>
      <span className="strength__label">{value ? (c.message ?? STRENGTH_LABELS[c.score]) : `At least ${MIN_PASSPHRASE_LENGTH} characters. 4–5 random words work well.`}</span>
    </div>
  );
}

/** Monospace block with Copy / Download / Print (recovery code, temporary password). */
export function CopyBlock({ text, filename, label }: { text: string; filename: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${label}\n\n${text}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="copy-block print-area">
      <div className="label print-only">{label}</div>
      <code className="copy-block__text">{text}</code>
      <div className="row no-print">
        <Button compact icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button compact icon={Download} onClick={download}>
          Download
        </Button>
        <Button compact icon={Printer} onClick={() => window.print()}>
          Print
        </Button>
      </div>
    </div>
  );
}

// ----- Login -----

export function Login() {
  const { db } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const u = normalizeUsername(username);
    const uErr = usernameError(u);
    if (uErr || !password) {
      setError(uErr ?? 'Enter your password');
      return;
    }
    setBusy(true);
    setError(await signIn(db, u, password));
    setBusy(false);
  };
  return (
    <AccessLayout title="Sign in">
      <form className="access__form" onSubmit={(e) => void submit(e)} noValidate>
        <Input label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus={focusesFields()} />
        <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        {error && <Callout tone="danger">{error}</Callout>}
        <Button type="submit" variant="primary" loading={busy}>
          Sign in
        </Button>
      </form>
      <p className="access__foot">
        <Link to="/demo">Try the demo</Link>
      </p>
    </AccessLayout>
  );
}

// ----- Change login password (forced after a temporary one, or from Settings) -----

export function ChangePasswordForm({ forced, onDone }: { forced: boolean; onDone?: () => void }) {
  const { db, info } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!current) errs.current = 'Required';
    if (next.length < MIN_LOGIN_PASSWORD_LENGTH) errs.next = `Use at least ${MIN_LOGIN_PASSWORD_LENGTH} characters`;
    else if (next === current) errs.next = 'Choose a new password';
    if (again !== next) errs.again = 'The passwords do not match';
    setErrors(errs);
    if (Object.keys(errs).length) focusFirstError();
    if (Object.keys(errs).length || !info) return;
    setBusy(true);
    // Confirm the current password before changing it.
    const wrong = await signIn(db, info.username, current);
    if (wrong) {
      setErrors({ current: wrong });
      focusFirstError();
      setBusy(false);
      return;
    }
    const err = await changeOwnPassword(db, next, forced);
    setBusy(false);
    if (err) setErrors({ form: err });
    else onDone?.();
  };
  return (
    <form className="access__form" onSubmit={(e) => void submit(e)} noValidate>
      <PasswordInput label={forced ? 'Temporary password' : 'Current password'} value={current} onChange={setCurrent} error={errors.current} autoComplete="current-password" autoFocus={forced} />
      <PasswordInput label="New password" value={next} onChange={setNext} error={errors.next} autoComplete="new-password" />
      <PasswordInput label="New password again" value={again} onChange={setAgain} error={errors.again} autoComplete="new-password" />
      {errors.form && <Callout tone="danger">{errors.form}</Callout>}
      <Button type="submit" variant="primary" loading={busy}>
        Change password
      </Button>
    </form>
  );
}

export function ChangePassword() {
  const { signOut } = useSession();
  return (
    <AccessLayout title="Choose a new password" subtitle="You signed in with a temporary password. Choose your own login password to continue.">
      <ChangePasswordForm forced />
      <p className="access__foot">
        <button type="button" className="link-button" onClick={() => void signOut()}>
          Log out
        </button>
      </p>
    </AccessLayout>
  );
}

// ----- Setup (first run) -----

type SetupStep = 'passphrase' | 'recovery' | 'data' | 'restore';

export function Setup() {
  const { db, info, signOut } = useSession();
  const { setKeys, unlock } = useLock();
  const navigate = useNavigate();
  const [step, setStep] = useState<SetupStep>('passphrase');
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [saved, setSaved] = useState(false);
  const [stored, setStored] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ dek: CryptoKey; code: string; keys: Parameters<typeof setKeys>[0] } | null>(null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const c = checkPassphrase(pass);
    if (!c.ok) errs.pass = c.message ?? 'Too short';
    if (again !== pass) errs.again = 'The passphrases do not match';
    if (!saved) errs.saved = 'Confirm that you saved it';
    setErrors(errs);
    if (Object.keys(errs).length) focusFirstError();
    if (Object.keys(errs).length || !info) return;
    setBusy(true);
    try {
      const r = await setupKeys(pass);
      await createUserKeys(db, info.userId, r.keys);
      setResult({ dek: r.dek, code: r.recoveryCode, keys: r.keys });
      setPass('');
      setAgain('');
      setStep('recovery');
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const finish = (to: string) => {
    if (!result) return;
    setKeys(result.keys);
    unlock(result.dek);
    navigate(to);
  };

  const steps = ['Passphrase', 'Recovery code', 'Data'];
  const index = step === 'passphrase' || step === 'restore' ? 0 : step === 'recovery' ? 1 : 2;

  return (
    <AccessLayout title={step === 'restore' ? 'Restore a backup' : 'Secure your data'} subtitle={step === 'passphrase' ? 'Your data is encrypted in this browser with a passphrase only you know. Nobody else can read it, not even the admin.' : undefined}>
      {step !== 'restore' && (
        <ol className="steps" aria-label="Setup steps">
          {steps.map((s, i) => (
            <li key={s} className={i === index ? 'steps__item steps__item--active' : i < index ? 'steps__item steps__item--done' : 'steps__item'} aria-current={i === index ? 'step' : undefined}>
              <span>{i + 1}</span> {s}
            </li>
          ))}
        </ol>
      )}
      {step === 'passphrase' && (
        <form className="access__form" onSubmit={(e) => void create(e)} noValidate>
          <PasswordInput label="Encryption passphrase" value={pass} onChange={setPass} error={errors.pass} autoComplete="new-password" autoFocus />
          <StrengthMeter value={pass} />
          <PasswordInput label="Passphrase again" value={again} onChange={setAgain} error={errors.again} autoComplete="new-password" />
          <Checkbox checked={saved} onChange={setSaved} label="I saved it somewhere safe (e.g. a password manager)" />
          {errors.saved && <p className="field__error">{errors.saved}</p>}
          <Callout tone="warning">If you forget the passphrase and lose the recovery code, your data is gone. The admin cannot reset it.</Callout>
          {errors.form && <Callout tone="danger">{errors.form}</Callout>}
          <Button type="submit" variant="primary" loading={busy}>
            {busy ? 'Securing your data…' : 'Continue'}
          </Button>
          {busy && <div className="indeterminate" role="progressbar" aria-label="Securing your data" />}
          <p className="access__foot">
            <button type="button" className="link-button" onClick={() => setStep('restore')}>
              Restore an encrypted backup instead
            </button>
            <button type="button" className="link-button" onClick={() => void signOut()}>
              Log out
            </button>
          </p>
        </form>
      )}
      {step === 'recovery' && result && (
        <div className="access__form">
          <p>This is your recovery code. It is shown only once. It is the only way back if you forget the passphrase.</p>
          <CopyBlock text={result.code} filename="wealth-management-recovery-code.txt" label="Wealth Management recovery code" />
          <Checkbox checked={stored} onChange={setStored} label="I stored the recovery code" />
          <Button variant="primary" disabled={!stored} onClick={() => setStep('data')}>
            Continue
          </Button>
        </div>
      )}
      {step === 'data' && (
        <div className="choice-cards">
          <button type="button" className="type-card" onClick={() => finish('/import')}>
            <FileJson size={24} strokeWidth={1.9} aria-hidden="true" />
            <span className="type-card__name">Import from JSON</span>
            <span className="type-card__desc">Load your accounts, assets and entries from a file in the Import format.</span>
          </button>
          <button type="button" className="type-card" onClick={() => finish('/')}>
            <Sparkles size={24} strokeWidth={1.9} aria-hidden="true" />
            <span className="type-card__name">Start empty</span>
            <span className="type-card__desc">Add assets and entries by hand.</span>
          </button>
        </div>
      )}
      {step === 'restore' && <RestoreBackup onBack={() => setStep('passphrase')} />}
    </AccessLayout>
  );
}

function RestoreBackup({ onBack }: { onBack: () => void }) {
  const { db, info } = useSession();
  const { reloadKeys } = useLock();
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const onFile = async (file: File | undefined) => {
    if (!file || !info) return;
    setError(null);
    try {
      const json: unknown = JSON.parse(await file.text());
      if (!isEncryptedBackup(json)) throw new Error('This is not an encrypted backup file.');
      await restoreEncryptedBackup(db, info.userId, json, (d, t) => setProgress(`${d} / ${t} rows`));
      await reloadKeys();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setProgress(null);
    }
  };
  return (
    <div className="access__form">
      <p>Choose an encrypted backup file. After the restore, unlock with the passphrase that was in use when the backup was made.</p>
      <label className="btn btn--secondary file-button">
        <Upload size={18} strokeWidth={1.9} aria-hidden="true" /> Choose backup file
        <input type="file" accept="application/json,.json" onChange={(e) => void onFile(e.target.files?.[0])} />
      </label>
      {progress && <p className="muted">Restoring… {progress}</p>}
      {error && <Callout tone="danger">{error}</Callout>}
      <Button variant="ghost" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

// ----- Unlock -----

export function Unlock() {
  const { info, signOut } = useSession();
  const { keys, unlock } = useLock();
  const [pass, setPass] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!keys || !pass) return;
    setBusy(true);
    setError(null);
    try {
      const dek = await unlockWithPassphrase(keys, pass);
      setPass('');
      unlock(dek);
    } catch (err) {
      setError(err instanceof WrongPassphraseError ? 'Wrong passphrase' : err instanceof Error ? err.message : String(err));
      setShake((s) => s + 1);
      focusFirstError();
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccessLayout title={`Welcome back, ${info?.username ?? ''}`} subtitle="Enter your passphrase to unlock your data.">
      <form className="access__form" onSubmit={(e) => void submit(e)} noValidate>
        <div key={shake} className={shake ? 'shake' : undefined}>
          <PasswordInput label="Passphrase" value={pass} onChange={setPass} error={error ?? undefined} autoComplete="current-password" autoFocus />
        </div>
        <Button type="submit" variant="primary" loading={busy}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </Button>
      </form>
      <p className="access__foot">
        <Link to="/recover">Forgot passphrase? Use recovery code</Link>
        <button type="button" className="link-button" onClick={() => void signOut()}>
          Log out
        </button>
      </p>
    </AccessLayout>
  );
}

// ----- Recover -----

export function Recover() {
  const { db, info } = useSession();
  const { keys, setKeys, unlock } = useLock();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!code.trim()) errs.code = 'Enter the recovery code';
    const c = checkPassphrase(pass);
    if (!c.ok) errs.pass = c.message ?? 'Too short';
    if (again !== pass) errs.again = 'The passphrases do not match';
    setErrors(errs);
    if (Object.keys(errs).length) focusFirstError();
    if (Object.keys(errs).length || !keys || !info) return;
    setBusy(true);
    try {
      const r = await recoverWithCode(keys, code, pass);
      await updateUserKeys(db, info.userId, r.keys);
      setKeys(r.keys);
      unlock(r.dek);
      navigate('/settings');
    } catch (err) {
      if (err instanceof WrongRecoveryCodeError) setErrors({ code: 'Wrong recovery code' });
      else if (err instanceof WeakPassphraseError) setErrors({ pass: err.message });
      else setErrors({ form: err instanceof Error ? err.message : String(err) });
      focusFirstError();
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccessLayout title="Use your recovery code" subtitle="Enter the recovery code you saved at setup, then choose a new passphrase. Your data stays as it is.">
      <form className="access__form" onSubmit={(e) => void submit(e)} noValidate>
        <Input label="Recovery code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} error={errors.code} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX" className="mono-input" autoComplete="off" spellCheck={false} autoFocus={focusesFields()} />
        <PasswordInput label="New passphrase" value={pass} onChange={setPass} error={errors.pass} autoComplete="new-password" />
        <StrengthMeter value={pass} />
        <PasswordInput label="New passphrase again" value={again} onChange={setAgain} error={errors.again} autoComplete="new-password" />
        {errors.form && <Callout tone="danger">{errors.form}</Callout>}
        <Button type="submit" variant="primary" loading={busy}>
          Recover
        </Button>
      </form>
      <p className="access__foot">
        <Link to="/">Back to unlock</Link>
      </p>
    </AccessLayout>
  );
}

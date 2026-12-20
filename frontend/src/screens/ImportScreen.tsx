import { FileJson, Upload } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import { importIntoDataSource } from '../data/importer';
import { parseImportFile, type ImportFile, type ImportIssue } from '../data/importFormat';
import { checkImportAgainstRules } from '../domain/importRules';
import { parseRules, type AssetTypeRules } from '../domain/rules';
import { Button, Callout, Card, Checkbox, StatTile } from '../ui/components';
import { ConfirmDialog } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { useSurface } from './shared';

/**
 * Import (ui-design.md §4.8): paste or pick JSON → validation report → confirm.
 * Validated against the type rules, then encrypted and written through the
 * data source exactly like manual entry. Only into an empty account, or with
 * an explicit "append" confirmation. No merging.
 */
export function ImportScreen() {
  const ds = useDataSource();
  const { data, reload } = usePortfolio();
  const { base } = useSurface();
  const toast = useToast();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ImportFile | null>(null);
  const [issues, setIssues] = useState<ImportIssue[]>([]);
  const [append, setAppend] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const hasData = (data?.assets.length ?? 0) + (data?.accounts.length ?? 0) + (data?.instruments.length ?? 0) > 0;

  const validate = (raw: string) => {
    setParsed(null);
    setIssues([]);
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      setIssues([{ path: '', message: `Not valid JSON: ${e instanceof Error ? e.message : String(e)}` }]);
      return;
    }
    const res = parseImportFile(json);
    if (!res.ok) {
      setIssues(res.issues);
      return;
    }
    const rulesByCode = new Map<string, AssetTypeRules>();
    for (const t of data?.assetTypes ?? []) {
      try {
        rulesByCode.set(t.code, parseRules(t.rules, t.code));
      } catch {
        /* reported by the portfolio */
      }
    }
    const ruleIssues = checkImportAgainstRules(res.data, rulesByCode);
    setIssues(ruleIssues);
    if (ruleIssues.length === 0) setParsed(res.data);
  };

  const run = async () => {
    if (!parsed) return;
    setConfirm(false);
    setProgress({ done: 0, total: 1 });
    try {
      const r = await importIntoDataSource(ds, parsed, (done, total) => setProgress({ done, total }));
      await reload();
      toast.show({ message: `Imported ${r.counts.assets} assets and ${r.counts.entries} entries`, tone: 'success' });
      navigate(base || '/');
    } catch (e) {
      toast.show({ message: `Import stopped: ${e instanceof Error ? e.message : String(e)}`, tone: 'danger', durationMs: 0 });
      await reload();
    } finally {
      setProgress(null);
    }
  };

  const counts = parsed && [
    ['Accounts', parsed.accounts.length],
    ['Instruments', parsed.instruments.length],
    ['Assets', parsed.assets.length],
    ['Entries', parsed.entries.length],
    ['Groups', parsed.groups.length],
  ] as const;

  return (
    <div className="page import">
      <h1 className="page-title">Import</h1>
      <Card title="1 · JSON">
        <p className="muted">
          A file in the Import format (<code>wealth-management-import</code>, version 1). Values are plain here and encrypted before they are saved.
        </p>
        <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "format": "wealth-management-import", "version": 1, … }' aria-label="Import JSON" spellCheck={false} />
        <div className="row">
          <label className="btn btn--secondary btn--compact file-button">
            <Upload size={18} strokeWidth={1.75} aria-hidden="true" /> Choose file
            <input
              type="file"
              accept="application/json,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const t = await f.text();
                setText(t);
                validate(t);
              }}
            />
          </label>
          <Button compact variant="primary" icon={FileJson} disabled={!text.trim()} onClick={() => validate(text)}>
            Check
          </Button>
        </div>
      </Card>

      {(parsed || issues.length > 0) && (
        <Card title="2 · Validation">
          {counts && (
            <div className="method-panel">
              {counts.map(([label, n]) => (
                <StatTile key={label} label={label} value={n} format={(v) => String(Math.round(v))} sensitive={false} />
              ))}
            </div>
          )}
          {issues.length > 0 && (
            <>
              <Callout tone="danger" title={`${issues.length} problem${issues.length === 1 ? '' : 's'}`}>
                Fix these in the file and check again. Nothing was saved.
              </Callout>
              <ul className="issues">
                {issues.slice(0, 100).map((i, k) => (
                  <li key={k}>
                    <code>{i.path || '(file)'}</code> {i.message}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {parsed && (
        <Card title="3 · Confirm">
          {hasData ? (
            <>
              <Callout tone="warning" title="Your account already has data">
                Importing adds everything in the file next to it. Nothing is merged, so importing the same file twice duplicates it.
              </Callout>
              <Checkbox checked={append} onChange={setAppend} label="Append to my existing data" />
            </>
          ) : (
            <p>Your account is empty. Everything in the file will be added.</p>
          )}
          <div className="row">
            <Button variant={hasData ? 'danger' : 'primary'} disabled={(hasData && !append) || progress != null} loading={progress != null} onClick={() => (hasData ? setConfirm(true) : void run())}>
              {hasData ? 'Append to existing data' : 'Import into empty account'}
            </Button>
          </div>
          {progress && (
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="progress__bar" style={{ transform: `scaleX(${progress.total ? progress.done / progress.total : 0})` }} />
              <span className="muted">
                Encrypting and saving… {progress.done} / {progress.total}
              </span>
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog open={confirm} title="Append this file to your existing data?" confirmLabel="Append" danger onCancel={() => setConfirm(false)} onConfirm={() => void run()}>
        <p className="muted">Nothing is merged. If this file was imported before, its assets and entries will exist twice.</p>
      </ConfirmDialog>
    </div>
  );
}

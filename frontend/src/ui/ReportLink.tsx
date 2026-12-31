declare const __VERSION__: string;

/** The last line of the settings. */
export function Version() {
  return <p className="muted">Version {__VERSION__}</p>;
}

/**
 * Opens the page where people report a problem in any of the apps (repo `portfolio`). The page shows everything it gets
 * from the address: only the app and its version. No user, no amounts.
 */
export function ReportLink() {
  const page = navigator.language.startsWith('bg') ? 'report/' : 'report/en/';
  const query = new URLSearchParams({ app: 'wealth', v: __VERSION__ });
  return (
    <a className="report-link" href={`https://petarivanov03.github.io/portfolio/${page}?${query}`} target="_blank" rel="noopener">
      Report a problem
    </a>
  );
}

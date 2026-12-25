declare const __BUILD__: string;

/**
 * Opens the page where people report a problem in any of the apps (repo `portfolio`). The page shows everything it gets
 * from the address: only the app and the build. No user, no amounts.
 */
export function ReportLink() {
  const page = navigator.language.startsWith('bg') ? 'report/' : 'report/en/';
  const query = new URLSearchParams({ app: 'wealth', v: __BUILD__ });
  return (
    <a className="report-link" href={`https://petarivanov03.github.io/portfolio/${page}?${query}`} target="_blank" rel="noopener">
      Report a problem
    </a>
  );
}

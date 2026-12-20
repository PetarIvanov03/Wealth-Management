import type { ImportFile, ImportIssue } from '../data/importFormat';
import { validateAssetFields } from './forms';
import type { AssetTypeRules } from './rules';

/**
 * Checks a structurally valid Import file against the asset type rules: known
 * type codes, required asset fields, instruments where needed and allowed entry
 * types per asset. Returns issues with JSON paths (empty = ok).
 */
export function checkImportAgainstRules(data: ImportFile, rulesByCode: ReadonlyMap<string, AssetTypeRules>): ImportIssue[] {
  const issues: ImportIssue[] = [];
  const typeOfAsset = new Map<string, string>();
  data.assets.forEach((a, i) => {
    typeOfAsset.set(a.key, a.type);
    const rules = rulesByCode.get(a.type);
    if (!rules) {
      issues.push({ path: `assets[${i}].type`, message: `Unknown asset type "${a.type}"` });
      return;
    }
    const values = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v == null ? '' : String(v)]));
    const res = validateAssetFields(rules, values);
    if (!res.ok) for (const [f, m] of Object.entries(res.errors)) issues.push({ path: `assets[${i}].${f}`, message: m });
    if (rules.needsInstrument && !a.instrument) issues.push({ path: `assets[${i}].instrument`, message: `A ${a.type} asset needs an instrument` });
  });
  data.entries.forEach((e, i) => {
    const code = typeOfAsset.get(e.asset);
    const rules = code ? rulesByCode.get(code) : undefined;
    if (rules && !rules.entryTypes[e.type]) issues.push({ path: `entries[${i}].type`, message: `"${e.type}" is not allowed for a ${code} asset` });
  });
  return issues;
}

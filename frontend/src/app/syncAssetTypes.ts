import type { DataSource } from '../data/DataSource';
import { ASSET_TYPE_DEFINITIONS } from '../domain/assetTypeDefinitions';

/** JSON with object keys sorted at every level (jsonb does not keep key order). */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Asset types come from code: upsert by code, but only when something changed (keeps the audit log quiet). */
export async function syncAssetTypes(ds: DataSource): Promise<boolean> {
  const existing = new Map((await ds.assetTypes.list()).map((t) => [t.code, t]));
  const changed = ASSET_TYPE_DEFINITIONS.filter((d) => {
    const e = existing.get(d.code);
    return !e || e.name !== d.name || e.sortOrder !== d.sortOrder || stableStringify(e.rules) !== stableStringify(d.rules);
  });
  if (changed.length === 0) return false;
  await ds.assetTypes.upsertByCode(changed);
  return true;
}

import type { DataSource } from '../data/DataSource';
import { ASSET_TYPE_DEFINITIONS } from '../domain/assetTypeDefinitions';

/** Asset types come from code: upsert by code, but only when something changed (keeps the audit log quiet). */
export async function syncAssetTypes(ds: DataSource): Promise<boolean> {
  const existing = new Map((await ds.assetTypes.list()).map((t) => [t.code, t]));
  const changed = ASSET_TYPE_DEFINITIONS.filter((d) => {
    const e = existing.get(d.code);
    return !e || e.name !== d.name || e.sortOrder !== d.sortOrder || JSON.stringify(e.rules) !== JSON.stringify(d.rules);
  });
  if (changed.length === 0) return false;
  await ds.assetTypes.upsertByCode(changed);
  return true;
}

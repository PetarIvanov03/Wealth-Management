import demoJson from '../../../../sample-data/demo.json';
import { ASSET_TYPE_DEFINITIONS } from '../../domain/assetTypeDefinitions';
import { DemoDataSource } from './DemoDataSource';

/** The demo: sample-data/demo.json loaded into memory. A fresh copy on every call. */
export function loadDemo(): Promise<DemoDataSource> {
  return DemoDataSource.fromImport(demoJson, ASSET_TYPE_DEFINITIONS);
}

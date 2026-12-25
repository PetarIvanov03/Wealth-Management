import demoJson from '../../../../sample-data/demo.json';
import { ASSET_TYPE_DEFINITIONS } from '../../domain/assetTypeDefinitions';
import type { IsoDate } from '../types';
import { DemoDataSource } from './DemoDataSource';

const monthNumber = (d: IsoDate) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;

/** Moves every entry by the same number of whole months, so that the last one is in the month of `today`. */
function endingIn(today: IsoDate): typeof demoJson {
  const last = demoJson.entries.map((e) => e.date).sort().at(-1)!;
  const months = monthNumber(today) - monthNumber(last);
  const move = (d: IsoDate) => {
    const n = monthNumber(d) + months;
    const moved = `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-${d.slice(8)}`;
    return moved > today ? today : moved;
  };
  return { ...demoJson, entries: demoJson.entries.map((e) => ({ ...e, date: move(e.date) })) } as typeof demoJson;
}

/**
 * The demo: sample-data/demo.json loaded into memory. A fresh copy on every call.
 * With `today` the dates move with the calendar, so the demo never looks abandoned.
 */
export function loadDemo(today?: IsoDate): Promise<DemoDataSource> {
  return DemoDataSource.fromImport(today ? endingIn(today) : demoJson, ASSET_TYPE_DEFINITIONS);
}

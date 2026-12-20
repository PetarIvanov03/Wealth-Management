import type { Asset, AssetPayload, Entry, EntryPayloadMap, EntryType, Instrument } from '../data/types';

// Small builders for unit tests (made-up data only).

let seq = 0;
const id = (p: string) => `${p}-${++seq}`;

export function asset(payload: Partial<AssetPayload> = {}, extra: Partial<Asset> = {}): Asset {
  return {
    id: id('asset'),
    assetTypeId: 'type',
    accountId: null,
    instrumentId: null,
    isArchived: false,
    sortOrder: 0,
    payload: { name: 'Test asset', ...payload },
    ...extra,
  };
}

export function instrument(apiSymbol: string, currency = 'EUR'): Instrument {
  return { id: id('ins'), symbol: apiSymbol.split('.')[0]!, exchange: null, apiSymbol, isin: null, name: apiSymbol, currency, priceSource: 'eodhd' };
}

export function entry<K extends EntryType>(assetId: string, entryType: K, entryDate: string, payload: Partial<EntryPayloadMap[K]>): Entry {
  return { id: id('entry'), assetId, entryType, entryDate, payload: { note: '', ...payload } } as unknown as Entry;
}

export function buy(assetId: string, date: string, quantity: number, totalEur: number, unitPrice = totalEur / quantity, priceCurrency = 'EUR'): Entry {
  return entry(assetId, 'buy', date, { quantity, totalEur, unitPrice, priceCurrency, fxRateToEur: 1, feesEur: 0 });
}

export function sell(assetId: string, date: string, quantity: number, totalEur: number): Entry {
  return entry(assetId, 'sell', date, { quantity, totalEur, unitPrice: totalEur / quantity, priceCurrency: 'EUR', fxRateToEur: 1, feesEur: 0 });
}

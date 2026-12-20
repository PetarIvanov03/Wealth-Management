import { createContext, useContext, type ReactNode } from 'react';
import type { DataSource } from './DataSource';

const DataSourceContext = createContext<DataSource | null>(null);

export function DataSourceProvider({ value, children }: { value: DataSource; children: ReactNode }) {
  return <DataSourceContext.Provider value={value}>{children}</DataSourceContext.Provider>;
}

/** The data source of the current surface (demo or real). */
export function useDataSource(): DataSource {
  const ds = useContext(DataSourceContext);
  if (!ds) throw new Error('useDataSource must be used inside a DataSourceProvider');
  return ds;
}

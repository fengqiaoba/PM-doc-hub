import React, { createContext, useContext } from 'react';

export interface TopnavDocHeader {
  backHref: string;
  backLabel?: string;
  title: string;
  meta?: string;
  hasToc?: boolean;
  rightSlot?: React.ReactNode;
}

interface TopnavHeaderContextValue {
  setDocHeader: (config: TopnavDocHeader | null) => void;
}

export const TopnavHeaderContext = createContext<TopnavHeaderContextValue>({
  setDocHeader: () => undefined,
});

export function useTopnavHeader() {
  return useContext(TopnavHeaderContext);
}

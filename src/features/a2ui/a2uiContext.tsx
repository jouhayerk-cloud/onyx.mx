import React, { createContext, useContext } from 'react';
import type { OnyxA2uiAction } from './types';

export interface OnyxA2uiActionContextValue {
    dispatchAction: (action: OnyxA2uiAction) => void;
    role: string;
}

const noop = () => {};

export const OnyxA2uiActionContext = createContext<OnyxA2uiActionContextValue>({
    dispatchAction: noop,
    role: 'Client',
});

export function useOnyxA2uiActions(): OnyxA2uiActionContextValue {
    return useContext(OnyxA2uiActionContext);
}

export const OnyxA2uiActionProvider: React.FC<{
    value: OnyxA2uiActionContextValue;
    children: React.ReactNode;
}> = ({ value, children }) => (
    <OnyxA2uiActionContext.Provider value={value}>
        {children}
    </OnyxA2uiActionContext.Provider>
);

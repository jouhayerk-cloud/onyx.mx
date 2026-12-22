import { useEffect } from 'react';
import { getDefaultStore, useAtomValue } from 'jotai';
import { userAtom } from '../../lib/atoms';
import {
  enableWebMcpOriginTrial,
  isWebMcpSupported,
  registerWebMcpTools,
} from '../../lib/webmcp';
import { createAppTools } from './appTools';

let originTrialEnabled = false;

export function useWebMcpTools(): void {
  const user = useAtomValue(userAtom);

  useEffect(() => {
    if (!user?.id) return;

    if (!originTrialEnabled) {
      const token =
        typeof import.meta.env.VITE_WEBMCP_ORIGIN_TRIAL === 'string'
          ? import.meta.env.VITE_WEBMCP_ORIGIN_TRIAL
          : undefined;
      enableWebMcpOriginTrial(token);
      originTrialEnabled = true;
    }

    if (!isWebMcpSupported()) return;

    const cleanup = registerWebMcpTools(createAppTools(getDefaultStore()));
    return () => {
      cleanup();
    };
  }, [user?.id]);
}

/**
 * Background link to the OnyxChan robot for the island toasts. Runs on browsers where the person pressed Connect in the
 * OnyxChan Live panel, until they press Disconnect. Asks for no telemetry (?t=0), pauses while the tab is hidden, and
 * hands over to the panel's own link while that one is open, so a browser uses one connection.
 */
import { useEffect } from 'react';
import { atom, useAtomValue } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { userAtom } from '../../../lib/atoms';
import { blockedByMixedContent, onyxChanUrls, robotHello, savedRobotAddress } from './useOnyxChanLive';
import { robotLinkClosed, robotMessage } from './robotToasts';

export const robotAutoConnectAtom = atomWithStorage<boolean>('onyxchan.live.auto', false, undefined, { getOnInit: true });
export const robotPanelLinkAtom = atom(false);

const PING_MS = 25000;

export function useRobotLink() {
  const user = useAtomValue(userAtom);
  const signedIn = !!user?.id;
  const email = user?.email;
  const auto = useAtomValue(robotAutoConnectAtom);
  const panelLink = useAtomValue(robotPanelLinkAtom);

  useEffect(() => {
    if (!signedIn || !auto || panelLink) return;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = 2000, openedAt = 0, waitingPong = false;

    const drop = () => {
      clearTimeout(retry);
      if (!ws) return;
      ws.onclose = ws.onmessage = ws.onopen = null;
      ws.close();
      ws = null;
      robotLinkClosed();
    };
    const again = () => {
      drop();
      if (document.hidden) return;
      if (openedAt && Date.now() - openedAt > 30000) wait = 2000; // it was a good link: retry soon
      openedAt = 0;
      retry = setTimeout(open, wait);
      wait = Math.min(wait * 2, 60000);
    };
    const open = () => {
      const address = savedRobotAddress();
      const urls = onyxChanUrls(address);
      if (ws || document.hidden || !urls || blockedByMixedContent(address)) return;
      waitingPong = false;
      ws = new WebSocket(`${urls.ws}/ws?t=0`);
      ws.onopen = () => { openedAt = Date.now(); ws?.send(robotHello(email)); ws?.send('{"type":"weight"}'); };
      ws.onclose = again;
      ws.onmessage = ev => {
        waitingPong = false;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'user' && msg.linked === false) { drop(); return; } // another person's robot: tried again when the tab is shown
          robotMessage(msg);
        } catch (e) { console.warn('[robot link] bad message', e); }
      };
    };
    // A robot that loses power never closes the socket: two silent pings mean it is gone.
    const ping = setInterval(() => {
      if (ws?.readyState !== WebSocket.OPEN) return;
      if (waitingPong) { again(); return; }
      waitingPong = true;
      ws.send('{"type":"ping"}');
    }, PING_MS);
    const onVisible = () => {
      drop();
      wait = 2000;
      if (!document.hidden) open();
    };

    open();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(ping);
      drop();
    };
  }, [signedIn, email, auto, panelLink]);
}

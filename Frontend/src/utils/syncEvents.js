import { useEffect } from 'react';

const CHANNEL_NAME = 'upskillr_sync';

export function emitSyncEvent(eventName, detail = {}) {
  try {
    window.dispatchEvent(new CustomEvent(eventName, { detail }));
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ eventName, detail });
      ch.close();
    }
  } catch (e) {
    // Ignore BroadcastChannel errors in restricted environments
  }
}

export function useSyncEvent(eventName, handler) {
  useEffect(() => {
    const onWindowEvent = (e) => handler(e.detail);
    window.addEventListener(eventName, onWindowEvent);

    let ch = null;
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (e) => {
        if (e.data?.eventName === eventName) {
          handler(e.data.detail);
        }
      };
    }

    return () => {
      window.removeEventListener(eventName, onWindowEvent);
      if (ch) ch.close();
    };
  }, [eventName, handler]);
}

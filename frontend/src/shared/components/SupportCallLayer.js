import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import SupportCallCTA from './SupportCallCTA';
import { isPublicLiveChatRoute } from './liveChatPolicy.mjs';
import './LiveChatLauncher.css';

function useBrowserPathname() {
  const [pathname, setPathname] = useState(() => (typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const sync = () => setPathname(window.location.pathname + window.location.search);
    const pushState = window.history.pushState;
    const replaceState = window.history.replaceState;

    const patchedPushState = function patchedPushState(...args) {
      const result = pushState.apply(this, args);
      window.dispatchEvent(new Event('tfs-locationchange'));
      return result;
    };
    const patchedReplaceState = function patchedReplaceState(...args) {
      const result = replaceState.apply(this, args);
      window.dispatchEvent(new Event('tfs-locationchange'));
      return result;
    };

    window.history.pushState = patchedPushState;
    window.history.replaceState = patchedReplaceState;
    window.addEventListener('popstate', sync);
    window.addEventListener('tfs-locationchange', sync);

    return () => {
      if (window.history.pushState === patchedPushState) window.history.pushState = pushState;
      if (window.history.replaceState === patchedReplaceState) window.history.replaceState = replaceState;
      window.removeEventListener('popstate', sync);
      window.removeEventListener('tfs-locationchange', sync);
    };
  }, []);

  return pathname;
}

// The public site owns one persistent support bar, independent of scroll,
 // inline phone links, search results and checkout state.
export default function SupportCallLayer() {
  const location = useBrowserPathname();
  const pathname = location.split('?')[0];
  if (/^\/admin(?:\/|$)/i.test(pathname) || typeof document === 'undefined') return null;

  return createPortal(
    <>
    {isPublicLiveChatRoute(pathname, window.location.search) && <a className="ft-live-chat-launcher" href="https://tawk.to/chat/6b1e69d8a176bc43c45d082b/1k9ncqts4" target="_blank" rel="noopener noreferrer" aria-label="Open FareTransit live chat in a new tab"><i className="fas fa-comments" aria-hidden="true" /><span>Live Chat</span></a>}
    <SupportCallCTA
      theme="flights"
      mode="sticky"
      title="Prefer booking by phone?"
      subtitle="Talk to a travel specialist"
      className="support-call-sticky"
    />
    </>,
    document.body
  );
}

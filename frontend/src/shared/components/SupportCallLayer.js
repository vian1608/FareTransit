import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SupportCallCTA from './SupportCallCTA';
import { SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_HREF } from '../constants/supportContact';
import { analytics } from '../utils/analytics';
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

// One public support launcher; secure and unknown routes retain first-party phone support.
function UnifiedSupportWidget() {
  const [expanded, setExpanded] = useState(false);
  const wrapper = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!expanded) return undefined;
    const outside = event => { if (!wrapper.current?.contains(event.target)) setExpanded(false); };
    const escape = event => {
      if (event.key === 'Escape') { setExpanded(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [expanded]);
  const close = () => { setExpanded(false); trigger.current?.focus(); };
  return (
    <div className="ft-support-widget" ref={wrapper}>
      {expanded && <section className="ft-support-widget__panel" id="ft-support-options" aria-labelledby="ft-support-heading">
        <div className="ft-support-widget__header">
          <div><h2 id="ft-support-heading">How can we help?</h2><p>Connect with a travel specialist.</p></div>
          <button className="ft-support-widget__close" type="button" onClick={close} aria-label="Close support options"><i className="fas fa-times" aria-hidden="true" /></button>
        </div>
        <a className="ft-support-widget__option" href="https://tawk.to/chat/6b1e69d8a176bc43c45d082b/1k9ncqts4" target="_blank" rel="noopener noreferrer" onClick={close}>
          <span className="ft-support-widget__icon"><i className="fas fa-comments" aria-hidden="true" /></span>
          <span><strong>Live Chat</strong><small>Message our team · opens in new tab</small></span><i className="fas fa-chevron-right ft-support-widget__arrow" aria-hidden="true" />
        </a>
        <a className="ft-support-widget__option" href={SUPPORT_PHONE_HREF} onClick={() => { analytics.trackCallCtaClicked('flights_sticky'); close(); }}>
          <span className="ft-support-widget__icon"><i className="fas fa-phone-alt" aria-hidden="true" /></span>
          <span><strong>Call Us</strong><small>{SUPPORT_PHONE_DISPLAY}</small></span><i className="fas fa-chevron-right ft-support-widget__arrow" aria-hidden="true" />
        </a>
      </section>}
      <button ref={trigger} type="button" className="ft-support-widget__trigger" aria-expanded={expanded} aria-controls={expanded ? 'ft-support-options' : undefined} onClick={() => setExpanded(value => !value)}>
        <i className={expanded ? 'fas fa-times' : 'fas fa-headset'} aria-hidden="true" /><span>{expanded ? 'Close' : 'Need Help?'}</span>
      </button>
    </div>
  );
}

export default function SupportCallLayer() {
  const location = useBrowserPathname();
  const pathname = location.split('?')[0];
  if (/^\/admin(?:\/|$)/i.test(pathname) || typeof document === 'undefined') return null;
  const publicChat = isPublicLiveChatRoute(pathname, window.location.search);
  return createPortal(
    publicChat ? <UnifiedSupportWidget key={location} /> : <SupportCallCTA
      theme="flights"
      mode="sticky"
      title="Prefer booking by phone?"
      subtitle="Talk to a travel specialist"
      className="support-call-sticky"
    />,
    document.body
  );
}

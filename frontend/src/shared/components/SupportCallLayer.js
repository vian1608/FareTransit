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
  const [chatStarted, setChatStarted] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [showGreeting, setShowGreeting] = useState(() => {
    try { return sessionStorage.getItem('ft-support-greeting-seen') !== '1'; }
    catch { return true; }
  });
  const dismissGreeting = () => {
    setShowGreeting(false);
    try { sessionStorage.setItem('ft-support-greeting-seen', '1'); } catch { /* storage optional */ }
  };
  const toggleSupport = () => {
    dismissGreeting();
    setExpanded(value => !value);
  };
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
  const openChat = () => {
    dismissGreeting();
    setChatStarted(true);
    setChatVisible(true);
    setExpanded(true);
  };
  return (
    <div className="ft-support-widget" ref={wrapper}>
      {!expanded && showGreeting && <div className="ft-support-widget__greeting">
        <button type="button" className="ft-support-widget__greeting-action" onClick={toggleSupport}><span aria-hidden="true">👋</span> Hi! How can we help?</button>
        <button type="button" className="ft-support-widget__greeting-dismiss" onClick={dismissGreeting} aria-label="Dismiss welcome message"><i className="fas fa-times" aria-hidden="true" /></button>
      </div>}
      <section hidden={!expanded} className={`ft-support-widget__panel${chatVisible ? ' ft-support-widget__panel--chat' : ''}`} id="ft-support-options" aria-labelledby="ft-support-heading">
        <div className="ft-support-widget__header">
          {chatVisible && <button className="ft-support-widget__close" type="button" onClick={() => setChatVisible(false)} aria-label="Back to support options"><i className="fas fa-chevron-left" aria-hidden="true" /></button>}
          <div><h2 id="ft-support-heading">{chatVisible ? 'FareTransit Live Chat' : 'How can we help?'}</h2><p>{chatVisible ? 'Talk to our travel specialists' : 'Connect with a travel specialist.'}</p></div>
          <button className="ft-support-widget__close" type="button" onClick={close} aria-label="Minimize support window"><i className="fas fa-times" aria-hidden="true" /></button>
        </div>
        <div hidden={chatVisible}>
          <button className="ft-support-widget__option" type="button" onClick={openChat}>
            <span className="ft-support-widget__icon"><i className="fas fa-comments" aria-hidden="true" /></span>
            <span><strong>Live Chat</strong><small>Message our team</small></span><i className="fas fa-chevron-right ft-support-widget__arrow" aria-hidden="true" />
          </button>
          <a className="ft-support-widget__option" href={SUPPORT_PHONE_HREF} onClick={() => { analytics.trackCallCtaClicked('flights_sticky'); close(); }}>
            <span className="ft-support-widget__icon"><i className="fas fa-phone-alt" aria-hidden="true" /></span>
            <span><strong>Call Us</strong><small>{SUPPORT_PHONE_DISPLAY}</small></span><i className="fas fa-chevron-right ft-support-widget__arrow" aria-hidden="true" />
          </a>
        </div>
        {chatStarted && <div className="ft-support-widget__chat" hidden={!chatVisible}>
          <iframe className="ft-support-widget__frame" title="FareTransit live chat" src="https://tawk.to/chat/6b1e69d8a176bc43c45d082b/1k9ncqts4" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" />
          <div className="ft-support-widget__chat-footer">Need help connecting? <a href={SUPPORT_PHONE_HREF} onClick={() => analytics.trackCallCtaClicked('flights_sticky')}>Call us</a></div>
        </div>}
      </section>
      <button ref={trigger} type="button" className="ft-support-widget__trigger" aria-label={expanded ? 'Close support options' : 'Open customer support'} aria-expanded={expanded} aria-controls={expanded ? 'ft-support-options' : undefined} onClick={toggleSupport}>
        {expanded ? <i className="fas fa-times" aria-hidden="true" /> : <svg aria-hidden="true" viewBox="0 0 48 48" width="34" height="34"><path fill="currentColor" d="M24 5C12.4 5 4 13.2 4 24c0 6.8 3.7 12.7 9.5 16l-1.2 5.1 9.3-3.2c.8.1 1.6.1 2.4.1 11.6 0 20-8.2 20-18S35.6 5 24 5Z"/><path fill="#08a64d" d="M23 31h13c-1.4 3.2-3.6 4.7-6.5 4.7S24.4 34.2 23 31Z"/></svg>}
        {!expanded && showGreeting && <span className="ft-support-widget__greeting-badge" aria-label="One welcome message">1</span>}
      </button>
    </div>
  );
}

export default function SupportCallLayer() {
  const location = useBrowserPathname();
  const pathname = location.split('?')[0];
  if (/^\/admin(?:\/|$)/i.test(pathname) || typeof document === 'undefined') return null;
  // Phone-focused flight landing pages own their mobile call CTA.
  if (/^\/flights\/(?:delta|call-now)\/?$/.test(pathname)) return null;
  const publicChat = isPublicLiveChatRoute(pathname, window.location.search);
  return createPortal(
    publicChat ? <UnifiedSupportWidget /> : <SupportCallCTA
      theme="flights"
      mode="sticky"
      title="Prefer booking by phone?"
      subtitle="Talk to a travel specialist"
      className="support-call-sticky"
    />,
    document.body
  );
}


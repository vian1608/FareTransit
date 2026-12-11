import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import SupportCallCTA from './SupportCallCTA';

function useBrowserPathname() {
  const [pathname, setPathname] = useState(() => (typeof window === 'undefined' ? '/' : window.location.pathname));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const sync = () => setPathname(window.location.pathname);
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

function productThemeForPath(pathname = '/') {
  if (pathname.startsWith('/hotels')) return 'hotels';
  if (/^\/car-rentals?(?:\/|$)/.test(pathname)) return 'cars';
  return 'flights';
}

// Customer support is available on every public route, including newly added
// landing pages, account pages, legal information and standalone payments.
function isTravelJourneyPath(pathname = '/') {
  return !/^\/admin(?:\/|$)/i.test(pathname);
}

function isPrimaryLandingPath(pathname = '/') {
  return ['/', '/flights', '/hotels', '/car-rentals'].includes(pathname.replace(/\/$/, '') || '/');
}

function portalConfigForPath(pathname = '/') {
  if (pathname === '/' || pathname === '/flights') {
    return {
      selector: '#inquiry .flights-inquiry-card',
      theme: 'flights',
      mode: 'card',
      className: 'support-call-cta--flight-search-portal',
      primary: true,
    };
  }

  if (pathname === '/search') {
    return {
      selector: '.tfs-results-heading-row',
      theme: 'flights',
      mode: 'inline',
      className: 'support-call-cta--results-portal',
      title: 'Want help comparing these flights?',
      subtitle: 'A flight specialist can help by phone',
    };
  }

  if (pathname.startsWith('/return-flight')) {
    return {
      selector: '.tfs-results-heading-row',
      theme: 'flights',
      mode: 'inline',
      className: 'support-call-cta--results-portal',
      title: 'Want help choosing your return flight?',
      subtitle: 'A flight specialist can help by phone',
    };
  }

  if (pathname.startsWith('/booking')) {
    return {
      selector: '.booking-hero-premium__inner',
      theme: 'flights',
      mode: 'inline',
      className: 'support-call-cta--journey-portal',
      title: 'Need help completing this reservation?',
      subtitle: 'Talk to a flight specialist before you continue',
    };
  }

  if (pathname.startsWith('/payment/')) {
    return {
      selector: '.consulting-payment-header',
      theme: 'flights',
      mode: 'inline',
      className: 'support-call-cta--journey-portal',
      title: 'Questions before paying?',
      subtitle: 'Talk to a travel specialist',
    };
  }

  if (pathname === '/hotels/results') {
    return {
      selector: '.hotel-results-header',
      theme: 'hotels',
      mode: 'inline',
      className: 'support-call-cta--results-portal',
      title: 'Want help choosing a hotel?',
      subtitle: 'A hotel specialist can help by phone',
    };
  }

  if (pathname === '/car-rentals/results') {
    return {
      selector: '.car-controls-bar',
      theme: 'cars',
      mode: 'inline',
      className: 'support-call-cta--results-portal',
      title: 'Want help comparing these rentals?',
      subtitle: 'A rental specialist can help by phone',
    };
  }

  return null;
}

function usePortalTarget(selector, pathname) {
  const [target, setTarget] = useState(null);

  useEffect(() => {
    setTarget(null);
    if (!selector || typeof document === 'undefined') return undefined;

    let current = null;
    const locate = () => {
      const next = document.querySelector(selector);
      if (next !== current) {
        current = next;
        setTarget(next || null);
      }
    };

    locate();
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [selector, pathname]);

  return target;
}

function useSecurePaymentTheme(pathname) {
  const [theme, setTheme] = useState('flights');

  useEffect(() => {
    if (!pathname.startsWith('/secure-payment') || typeof document === 'undefined') {
      setTheme(productThemeForPath(pathname));
      return undefined;
    }

    const locate = () => {
      if (document.querySelector('.secure-payment-page--hotels')) setTheme('hotels');
      else if (document.querySelector('.secure-payment-page--cars')) setTheme('cars');
      else setTheme('flights');
    };

    locate();
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [pathname]);

  return theme;
}

function useStickySupportVisibility(pathname, enabled, portalTarget) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof window === 'undefined') {
      setVisible(false);
      return undefined;
    }

    let frame = null;
    const landingPath = isPrimaryLandingPath(pathname);

    const evaluate = () => {
      frame = null;
      const inlineNodes = Array.from(document.querySelectorAll('[data-support-call-inline="true"]'));
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
      const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;

      const isVisible = (node) => {
        if (!node || node.getClientRects().length === 0) return false;
        const style = window.getComputedStyle(node);
        if (style.visibility === 'hidden' || style.display === 'none') return false;
        const rect = node.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < viewportHeight && rect.right > 0 && rect.left < viewportWidth;
      };

      // The paid car landing already owns a fixed mobile call bar. Never
      // display two floating call buttons, but allow the shared desktop one.
      if (isVisible(document.querySelector('.car-call-sticky'))) {
        setVisible(false);
        return;
      }

      const anyInlineVisible = inlineNodes.some(isVisible);

      if (landingPath) {
        const primary = document.querySelector('[data-support-call-primary="true"]');
        if (!primary || primary.getClientRects().length === 0) {
          // Some public pages have no primary inline CTA at all.
          setVisible(!anyInlineVisible);
          return;
        }

        const primaryRect = primary.getBoundingClientRect();
        const headerAllowance = Math.min(88, Math.max(12, viewportHeight * 0.08));
        const primaryHasBeenPassed = primaryRect.bottom <= headerAllowance;
        // Also provide support above a below-the-fold primary call option.
        const primaryIsBelowViewport = primaryRect.top >= viewportHeight;
        setVisible((primaryHasBeenPassed || primaryIsBelowViewport || !isVisible(primary)) && !anyInlineVisible);
        return;
      }

      setVisible(!anyInlineVisible);
    };

    const scheduleEvaluate = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(evaluate);
    };

    scheduleEvaluate();
    window.addEventListener('scroll', scheduleEvaluate, { passive: true });
    window.addEventListener('resize', scheduleEvaluate, { passive: true });

    const observer = new MutationObserver(scheduleEvaluate);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', scheduleEvaluate);
      window.removeEventListener('resize', scheduleEvaluate);
    };
  }, [enabled, pathname, portalTarget]);

  return visible;
}

export default function SupportCallLayer() {
  const pathname = useBrowserPathname();
  const routeTheme = productThemeForPath(pathname);
  const securePaymentTheme = useSecurePaymentTheme(pathname);
  const theme = pathname.startsWith('/secure-payment') ? securePaymentTheme : routeTheme;
  const stickyEligible = isTravelJourneyPath(pathname);
  const portalConfig = useMemo(() => portalConfigForPath(pathname), [pathname]);
  const portalTarget = usePortalTarget(portalConfig?.selector, pathname);
  const showSticky = useStickySupportVisibility(pathname, stickyEligible, portalTarget);

  if (!stickyEligible && !portalTarget) return null;

  return (
    <>
      {portalTarget && portalConfig && createPortal(
        <SupportCallCTA
          theme={portalConfig.theme}
          mode={portalConfig.mode}
          title={portalConfig.title}
          subtitle={portalConfig.subtitle}
          className={portalConfig.className}
          primary={portalConfig.primary}
        />,
        portalTarget,
      )}

      {stickyEligible && showSticky && (
        <SupportCallCTA
          theme={theme}
          mode="sticky"
          title="Need help booking?"
          subtitle="Talk to a real travel specialist"
          className="support-call-sticky"
        />
      )}
    </>
  );
}

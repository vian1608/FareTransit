// Port of Travel Risk static/app.js momentumScroll().
// Keep the exact easing, wheel units, target accumulation and stopping threshold.
// Adapt only lifecycle, accessibility and native form/modal handling for React.
export function installMomentumScroll() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const EASE = 0.12;
  let target = 0, current = 0, written = 0, raf = 0, last = 0;
  const maxY = () => Math.max(0, (document.scrollingElement || document.documentElement).scrollHeight - window.innerHeight);
  const stop = () => {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  const blocked = () => reduced.matches
    || document.body.classList.contains('theme-admin')
    || document.documentElement.classList.contains('modal-open')
    || document.body.style.overflow === 'hidden'
    || document.querySelector('[role="dialog"][aria-modal="true"],dialog[open],.tfs-flight-search-overlay,.tfs-route-waiter');

  function frame(now) {
    // Something else moved the page: hand control back to native scrolling.
    if (blocked() || Math.abs(window.scrollY - written) > 2) { stop(); return; }
    target = Math.max(0, Math.min(maxY(), target));
    const steps = last ? Math.min(3, (now - last) / (1000 / 60)) : 1;
    last = now;
    current += (target - current) * (1 - Math.pow(1 - EASE, steps));
    if (Math.abs(target - current) < 0.5) current = target;
    // Explicit instant write avoids the site's separate CSS smooth-scroll
    // rule adding a second animation to every frame.
    window.scrollTo({ top: current, behavior: 'instant' });
    written = window.scrollY;
    if (current === target) { stop(); return; }
    raf = window.requestAnimationFrame(frame);
  }

  function scrollsInside(el, dy) {
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.matches('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="dialog"],[role="listbox"],[role="combobox"],iframe,.traveldate-popover,.passenger-popover,.autocomplete-suggestions-list,.custom-select-dropdown,.custom-select-menu,.nav--open')) return true;
      const style = window.getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(style.overflowY) || el.scrollHeight <= el.clientHeight) continue;
      if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
      if (/(contain|none)/.test(style.overscrollBehaviorY || '')) return true;
    }
    return false;
  }

  function wheel(e) {
    if (!e.cancelable || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.defaultPrevented ||
        !Number.isFinite(e.deltaY) || !e.deltaY || Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        blocked() || !(e.target instanceof Element) || scrollsInside(e.target, e.deltaY)) {
      stop();
      return;
    }
    e.preventDefault();
    if (!raf || Math.abs(window.scrollY - written) > 2) {
      stop();
      current = target = written = window.scrollY;
    }
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1;
    target = Math.max(0, Math.min(maxY(), target + e.deltaY * unit));
    if (!raf) raf = window.requestAnimationFrame(frame);
  }

  window.addEventListener('wheel', wheel, { passive: false });
  window.addEventListener('keydown', stop, { passive: true });
  window.addEventListener('pointerdown', stop, { passive: true });
  window.addEventListener('touchstart', stop, { passive: true });
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', stop);
  reduced.addEventListener?.('change', stop);
  return () => {
    stop();
    window.removeEventListener('wheel', wheel);
    window.removeEventListener('keydown', stop);
    window.removeEventListener('pointerdown', stop);
    window.removeEventListener('touchstart', stop);
    window.removeEventListener('blur', stop);
    document.removeEventListener('visibilitychange', stop);
    reduced.removeEventListener?.('change', stop);
  };
}

// Native document scrolling with a short, damped mouse-wheel tail.
// Do not synthesize trackpad or touch momentum, move nested scrollers, or
// interfere with zoom, keyboard navigation, form fields, or booking dialogs.
export function installMomentumScroll() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let target = 0;
  let lastY = 0;
  let lastTime = 0;
  let position = 0;
  const maxY = () => Math.max(0, (document.scrollingElement || document.documentElement).scrollHeight - window.innerHeight);
  const clamp = (value, max) => Math.min(max, Math.max(0, value));
  const stop = () => {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  };
  const blocked = () => reduced.matches
    || document.body.classList.contains('theme-admin')
    || document.body.classList.contains('page-transitioning')
    || document.body.style.overflow === 'hidden'
    || document.querySelector('[role="dialog"][aria-modal="true"],dialog[open],.nav--open,.tfs-flight-search-overlay,.tfs-route-waiter');
  const isLocalControl = (event) => {
    for (const node of event.composedPath()) {
      if (!(node instanceof Element)) continue;
      if (node === document.body || node === document.documentElement) break;
      if (node.matches('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="dialog"],[role="listbox"],[role="combobox"],iframe,.traveldate-popover,.passenger-popover,.autocomplete-suggestions-list,.custom-select-dropdown,.custom-select-menu')) return true;
      const style = window.getComputedStyle(node);
      if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return true;
      if (/(auto|scroll|overlay)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
    }
    return false;
  };
  const animate = (now) => {
    frame = 0;
    // Respect external scrollTo, scrollbar dragging, anchors and route resets.
    if (blocked() || Math.abs(window.scrollY - lastY) > 2) { stop(); return; }
    target = clamp(target, maxY());
    const dt = lastTime ? Math.min(40, Math.max(1, now - lastTime)) : 16.67;
    lastTime = now;
    position += (target - position) * (1 - Math.exp(-dt / 72));
    const done = Math.abs(target - position) < 0.8;
    if (done) position = target;
    window.scrollTo({ top: position, behavior: 'instant' });
    lastY = window.scrollY;
    if (!done) frame = window.requestAnimationFrame(animate);
    else lastTime = 0;
  };
  const wheel = (event) => {
    // Delta-mode lines, or conventional 100/120px wheel notches. Fractional,
    // small, horizontal and mixed-axis events are left to native trackpad physics.
    const magnitude = Math.abs(event.deltaY);
    const discrete = event.deltaMode === 1 ||
      (event.deltaMode === 0 && magnitude >= 100 &&
       (magnitude % 100 === 0 || magnitude % 120 === 0));
    if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.deltaX !== 0 || !discrete || blocked() || isLocalControl(event)) {
      stop();
      return;
    }
    const max = maxY();
    const current = window.scrollY;
    if (!max || (event.deltaY < 0 && current <= 0) || (event.deltaY > 0 && current >= max - 1)) {
      stop();
      return;
    }
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 24 : event.deltaY;
    if (!frame || Math.abs(current - lastY) > 2 || Math.sign(target - current) !== Math.sign(delta)) {
      stop();
      position = current;
      target = current;
      lastY = current;
    }
    // Cap queued travel so rapid wheel events never create a long scroll backlog.
    target = clamp(current + Math.max(-560, Math.min(560, target - current + delta)), max);
    if (!frame) frame = window.requestAnimationFrame(animate);
  };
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

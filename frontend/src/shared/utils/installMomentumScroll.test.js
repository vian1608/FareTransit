import { installMomentumScroll } from './installMomentumScroll';

describe('public wheel momentum', () => {
  let dispose;
  let y;
  let queue;
  let time;
  let nextId;
  let reduced;
  let originalY;
  let originalScrollHeight;
  let originalMatchMedia;
  beforeEach(() => {
    y = 0; queue = new Map(); time = 0; nextId = 0;
    reduced = { matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    originalY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    originalScrollHeight = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollHeight');
    originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => reduced);
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 5000 });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { queue.set(++nextId, fn); return nextId; });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => queue.delete(id));
    jest.spyOn(window, 'scrollTo').mockImplementation(({ top }) => { y = top; });
    dispose = installMomentumScroll();
  });
  afterEach(() => {
    dispose();
    jest.restoreAllMocks();
    if (originalY) Object.defineProperty(window, 'scrollY', originalY);
    else delete window.scrollY;
    if (originalScrollHeight) Object.defineProperty(document.documentElement, 'scrollHeight', originalScrollHeight);
    else delete document.documentElement.scrollHeight;
    window.matchMedia = originalMatchMedia;
    document.body.innerHTML = '';
  });
  function tick() {
    time += 16;
    const pending = [...queue.values()];
    queue.clear();
    pending.forEach(fn => fn(time));
  }
  function wheel(deltaY, options = {}, element = document.body) {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...options });
    element.dispatchEvent(event);
    return event;
  }
  test.each([53, 100, 120, 8.5])('eases arbitrary vertical wheel delta %s after input ends', delta => {
    expect(wheel(delta).defaultPrevented).toBe(true);
    tick();
    const first = y;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeCloseTo(delta * 0.12, 5);
    for (let i=0; i<15; i++) tick();
    expect(y).toBeGreaterThan(first);
    for (let i=0; i<100; i++) tick();
    expect(queue.size).toBe(0);
    expect(y).toBeCloseTo(delta, 5);
  });
  test('matches the reference 40px line wheel conversion', () => {
    expect(wheel(3, {deltaMode:1}).defaultPrevented).toBe(true);
    tick();
    expect(y).toBeCloseTo(120 * 0.12, 5);
    for (let i=0; i<100; i++) tick();
    expect(y).toBeCloseTo(120, 5);
  });
  test('preserves zoom, horizontal gestures, form fields and reduced motion', () => {
    expect(wheel(100, {ctrlKey:true}).defaultPrevented).toBe(false);
    expect(wheel(100, {deltaX:100}).defaultPrevented).toBe(false);
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(wheel(100, {}, input).defaultPrevented).toBe(false);
    reduced.matches = true;
    expect(wheel(100).defaultPrevented).toBe(false);
    expect(queue.size).toBe(0);
  });
  test('keyboard activity immediately cancels the tail', () => {
    wheel(53);
    tick();
    window.dispatchEvent(new KeyboardEvent('keydown', {key:'PageDown'}));
    expect(queue.size).toBe(0);
  });
});

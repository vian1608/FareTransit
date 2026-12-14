import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import './RouteSlider.css';
import { getRouteSnapPoints, nearestRouteSnap, nextRouteSnap } from '../utils/routeSliderNavigation';

const AUTO_INTERVAL_MS = 4500;

const RouteSlider = ({ routes, btnClassPrefix = 'flights', autoPlay = true, title = 'Popular Flight Options' }) => {
  const sliderRef = useRef(null);
  const [isPaused, setIsPaused] = useState(false);
  const [manualNavigation, setManualNavigation] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Track a requested destination independently of scroll events fired
  // during the browser's smooth animation. Rapid clicks advance predictably.
  const pendingLeft = useRef(null);
  const settleTimer = useRef(null);

  const readGeometry = useCallback(() => {
    const el = sliderRef.current;
    if (!el) return null;
    const cards = Array.from(el.querySelectorAll('.route-slider-card'));
    // offsetLeft is unaffected by the page's entrance animation or card hover.
    const offsets = cards.map(card => card.offsetLeft - (cards[0]?.offsetLeft || 0));
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    return { el, offsets, max, points: getRouteSnapPoints(offsets, max) };
  }, []);

  const clearPending = useCallback(() => {
    pendingLeft.current = null;
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
  }, []);

  const syncIndex = useCallback(() => {
    const geometry = readGeometry();
    if (!geometry) return;
    const point = nearestRouteSnap(geometry.points, geometry.el.scrollLeft);
    if (point) setActiveIndex(point.index);
  }, [readGeometry]);

  const scheduleSettle = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      clearPending();
      syncIndex();
    }, 180);
  }, [clearPending, syncIndex]);

  const moveTo = useCallback((geometry, point) => {
    if (!point || !geometry) return;
    const { el } = geometry;
    pendingLeft.current = point.left;
    setActiveIndex(point.index);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: point.left, behavior: reduce ? 'instant' : 'smooth' });
    scheduleSettle();
  }, [scheduleSettle]);

  const scrollToIndex = useCallback((index) => {
    const geometry = readGeometry();
    if (!geometry || !geometry.offsets.length) return;
    const length = geometry.offsets.length;
    const nextIndex = ((index % length) + length) % length;
    const left = Math.max(0, Math.min(geometry.max, geometry.offsets[nextIndex]));
    moveTo(geometry, nearestRouteSnap(geometry.points, left));
  }, [readGeometry, moveTo]);

  const scrollByCard = useCallback((direction) => {
    const geometry = readGeometry();
    if (!geometry || geometry.points.length < 2) return;
    const left = pendingLeft.current ?? geometry.el.scrollLeft;
    moveTo(geometry, nextRouteSnap(geometry.points, left, direction));
  }, [readGeometry, moveTo]);

  const handleScroll = useCallback(() => {
    if (pendingLeft.current !== null) {
      scheduleSettle();
    } else {
      syncIndex();
    }
  }, [scheduleSettle, syncIndex]);

  const onNativeInput = useCallback(() => {
    setManualNavigation(true);
    clearPending();
    syncIndex();
  }, [clearPending, syncIndex]);

  useEffect(() => {
    const el = sliderRef.current;
    if (!el) return undefined;
    const refresh = () => { clearPending(); syncIndex(); };
    refresh();
    window.addEventListener('resize', refresh);
    return () => {
      window.removeEventListener('resize', refresh);
      clearPending();
    };
  }, [routes.length, clearPending, syncIndex]);

  useEffect(() => {
    if (!autoPlay || isPaused || manualNavigation || routes.length < 2 ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => scrollByCard(1), AUTO_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoPlay, isPaused, manualNavigation, routes.length, scrollByCard]);

  return (
    <div
      className="route-slider-container"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <div className="route-slider-header">
        <h2 className={`${btnClassPrefix}-section__title route-slider-title`}>{title}</h2>
        <div className="route-slider-controls">
          <button type="button" className="slider-control-btn" onClick={() => { setManualNavigation(true); scrollByCard(-1); }} aria-label="Previous route">
            <i className="fas fa-chevron-left" aria-hidden="true" />
          </button>
          <button type="button" className="slider-control-btn" onClick={() => { setManualNavigation(true); scrollByCard(1); }} aria-label="Next route">
            <i className="fas fa-chevron-right" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="route-slider" ref={sliderRef} onScroll={handleScroll} onPointerDown={onNativeInput} onWheel={onNativeInput} onKeyDown={onNativeInput}>
        {routes.map((route) => (
          <article className="route-slider-card" key={route.path}>
            <div className="route-slider-img-container">
              <img
                src={route.image}
                alt=""
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = `${process.env.PUBLIC_URL || ''}/images/flight_route_1.png`;
                }}
              />
            </div>
            <div className="route-slider-content">
              <h3>{route.title}</h3>
              <p>{route.desc}</p>
              <Link to={route.path} className={`${btnClassPrefix}-btn ${btnClassPrefix}-btn--cta route-slider-cta`}>
                Check Flight Options
              </Link>
            </div>
          </article>
        ))}
      </div>

      {routes.length > 1 && (
        <div className="route-slider-mobile-nav" aria-label="Route navigation controls">
          <button type="button" className="route-slider-mobile-arrow" onClick={() => { setManualNavigation(true); scrollByCard(-1); }} aria-label="Previous route">
            <i className="fas fa-chevron-left" aria-hidden="true" />
          </button>
          <div className="route-slider-mobile-dots" role="tablist" aria-label="Routes">
            {routes.map((route, index) => (
              <button
                key={route.path}
                type="button"
                role="tab"
                aria-selected={index === activeIndex}
                aria-label={`Route ${index + 1}: ${route.title}`}
                className={`route-slider-mobile-dot ${index === activeIndex ? 'route-slider-mobile-dot--active' : ''}`}
                onClick={() => { setManualNavigation(true); scrollToIndex(index); }}
              />
            ))}
          </div>
          <button type="button" className="route-slider-mobile-arrow" onClick={() => { setManualNavigation(true); scrollByCard(1); }} aria-label="Next route">
            <i className="fas fa-chevron-right" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export default RouteSlider;

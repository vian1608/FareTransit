import React, { useEffect, useState, useRef } from 'react';

const ROTATE_MS = 5500;

export default function TravelHomeHeroCarousel({ slides, children }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hidden, setHidden] = useState(false);
  const touchStart = useRef(null);
  const count = slides.length;

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    const visibility = () => setHidden(document.hidden);
    update(); visibility();
    query.addEventListener('change', update);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      query.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  useEffect(() => {
    if (count < 2 || paused || hovered || focused || reducedMotion || hidden) return undefined;
    const timer = window.setTimeout(() => setActive(value => (value + 1) % count), ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [active, count, paused, hovered, focused, reducedMotion, hidden]);

  const move = direction => setActive(value => (value + direction + count) % count);
  const handleKeys = event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  };

  return (
    <section className="ft-visual-hero ft-home-carousel" aria-labelledby="travel-home-title" aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onTouchStart={event => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
      onTouchCancel={() => { touchStart.current = null; }}
      onTouchEnd={event => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const dx = event.changedTouches[0].clientX - start.x;
        const dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
      }}>
      <div className="ft-home-carousel__images" aria-hidden="true">
        {slides.map((slide, index) => (
          <picture key={slide.id} className={`ft-home-carousel__slide${active === index ? ' is-active' : ''}`}>
            {slide.mobileSrc && <source media="(max-width: 720px)" srcSet={slide.mobileSrc} />}
            <img src={slide.src} alt="" className="ft-visual-hero-photo"
              style={{ objectPosition: slide.position }} loading={index === 0 ? 'eager' : 'lazy'}
              fetchPriority={index === 0 ? 'high' : 'auto'} decoding={index === 0 ? 'auto' : 'async'} />
          </picture>
        ))}
      </div>
      {children}
      <div className="ft-home-carousel__controls" role="group" aria-label="Hero image controls" onKeyDown={handleKeys}>
        <button type="button" className="ft-home-carousel__arrow" onClick={() => move(-1)} aria-label="Previous image"><i className="fas fa-chevron-left" aria-hidden="true" /></button>
        <div className="ft-home-carousel__dots">
          {slides.map((slide, index) => (
            <button key={slide.id} type="button" className={`ft-home-carousel__dot${active === index ? ' is-active' : ''}`}
              aria-label={`Show image ${index + 1}: ${slide.label}`} aria-current={active === index ? 'true' : undefined}
              onClick={() => setActive(index)}><span /></button>
          ))}
        </div>
        <button type="button" className="ft-home-carousel__arrow" onClick={() => move(1)} aria-label="Next image"><i className="fas fa-chevron-right" aria-hidden="true" /></button>
        {!reducedMotion && <button type="button" className="ft-home-carousel__arrow" onClick={() => setPaused(value => !value)}
          aria-label={paused ? 'Play slideshow' : 'Pause slideshow'}><i className={paused ? 'fas fa-play' : 'fas fa-pause'} aria-hidden="true" /></button>}
      </div>
      <span className="ft-home-carousel__sr" aria-live={paused || focused ? 'polite' : 'off'}>{slides[active].label}, image {active + 1} of {count}</span>
    </section>
  );
}

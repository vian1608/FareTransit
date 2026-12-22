import React, { useState, useEffect, useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './Header.css';
import './HeaderLayoutOverrides.css';

function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [uiTheme, setUiTheme] = useState(() => {
    try { return window.localStorage.getItem('faretransit-ui-theme') === 'dark' ? 'dark' : 'light'; }
    catch (_) { return document.documentElement.dataset.ftTheme || 'light'; }
  });
  const changeUiTheme = (theme) => {
    document.documentElement.dataset.ftTheme = theme;
    setUiTheme(theme);
    try { window.localStorage.setItem('faretransit-ui-theme', theme); } catch (_) { /* private browsing */ }
  };
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const isDeltaLanding = /^\/flights\/delta\/?$/.test(location.pathname);
  // SPA transitions must not leak public theme rules into the admin UI.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (/^\/admin(?:\/|$)/.test(location.pathname)) {
      delete root.dataset.ftTheme;
      delete root.dataset.ftCorners;
    } else {
      root.dataset.ftTheme = uiTheme;
      root.dataset.ftCorners = 'travel-risk';
    }
  }, [location.pathname, uiTheme]);
  useEffect(() => {
    const syncTheme = (event) => {
      if (event.key === 'faretransit-ui-theme') setUiTheme(event.newValue === 'dark' ? 'dark' : 'light');
    };
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (menuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onScroll = () => setMenuOpen(false);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const closeMenu = () => setMenuOpen(false);

  const flightSupportPaths = new Set([
    '/travel-assistance',
    '/booking-for-parents',
    '/urgent-travel',
    '/senior-travel',
    '/senior-travel/flight-deals',
  ]);
  const isFlightsActive = isDeltaLanding || location.pathname === '/flights'
    || location.pathname === '/search' || location.pathname.startsWith('/flight-')
    || location.pathname.startsWith('/routes/flight-')
    || flightSupportPaths.has(location.pathname);
  const isHotelsActive = location.pathname.startsWith('/hotels');
  const isCarsActive = location.pathname === '/cars' || location.pathname.startsWith('/car-rentals') || location.pathname.startsWith('/car-rental/');
  const isContactActive = location.pathname === '/contact';
  const isAdminRoute = location.pathname.startsWith('/admin');

  const sectionTheme = isHotelsActive ? 'hotels' : isCarsActive ? 'cars' : 'flights';
  const logoIcon = isHotelsActive ? 'fa-hotel' : isCarsActive ? 'fa-car' : 'fa-plane-departure';
  const headerThemeClass = isHotelsActive ? 'header--hotels' : isCarsActive ? 'header--cars' : 'header--flights';

  return (
    <header
      className={`header ${headerThemeClass} ${isAdminRoute ? 'header--admin-route' : ''} ${isDeltaLanding ? 'header--delta-landing' : ''} ${scrolled ? 'header--scrolled' : ''}`}
    >
      <div className="container header-inner">
        <div className="logo">
          <i
            key={`${sectionTheme}-icon`}
            className={`fas logo-icon ${logoIcon}`}
            aria-hidden="true"
          />
          <Link to="/" className="logo-link" onClick={closeMenu}>
            <span className="logo-heading">FareTransit</span>
          </Link>
        </div>

        {!isAdminRoute && (
          <div className="ft-theme-switch" role="group" aria-label="Color theme">
            <button type="button" aria-label="Day mode" aria-pressed={uiTheme === 'light'} onClick={() => changeUiTheme('light')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><span>Day</span>
            </button>
            <button type="button" aria-label="Night mode" aria-pressed={uiTheme === 'dark'} onClick={() => changeUiTheme('dark')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.985 12.486A9 9 0 1 1 11.514 3.015a7 7 0 0 0 9.471 9.471Z"/></svg><span>Night</span>
            </button>
          </div>
        )}
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={menuOpen}
          aria-controls="site-nav"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <i className={menuOpen ? 'fas fa-times' : 'fas fa-bars'} aria-hidden="true" />
        </button>

        <nav
          id="site-nav"
          className={`nav ${menuOpen ? 'nav--open' : ''}`}
          onClick={(e) => {
            if (e.target.closest('a, [href], button')) {
              closeMenu();
            }
          }}
        >
          <div className="nav-main">
            <Link
              to="/flights"
              className={`header-nav-link ${isFlightsActive ? 'header-nav-link--active' : ''}`}
            >
              Flights
            </Link>
            <Link
              to="/hotels"
              className={`header-nav-link ${isHotelsActive ? 'header-nav-link--active' : ''}`}
            >
              Hotels
            </Link>
            <Link
              to={process.env.REACT_APP_KAYAK_SANDBOX === 'true' ? '/cars' : '/car-rentals'}
              className={`header-nav-link ${isCarsActive ? 'header-nav-link--active' : ''}`}
            >
              Car Rentals
            </Link>
            <Link
              to="/my-bookings"
              className={`header-nav-link ${location.pathname === '/my-bookings' ? 'header-nav-link--active' : ''}`}
            >
              My Bookings
            </Link>
            <Link
              to="/contact"
              className={`header-nav-link ${isContactActive ? 'header-nav-link--active' : ''}`}
            >
              Contact Us
            </Link>
          </div>
        </nav>

        {menuOpen && (
          <button
            type="button"
            className="nav-backdrop"
            aria-label="Close menu"
            onClick={closeMenu}
          />
        )}
      </div>
    </header>
  );
}

export default Header;

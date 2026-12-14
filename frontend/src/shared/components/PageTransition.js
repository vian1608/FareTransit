import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import FlightSearchProgressOverlay from './FlightSearchProgressOverlay';
import CustomerRouteLoadingOverlay from './CustomerRouteLoadingOverlay';
import CustomerBackButton from './CustomerBackButton';
import { installMomentumScroll } from '../utils/installMomentumScroll';
import '../styles/CustomerMotionEnhancements.css';
import '../styles/BookingFlowOverrides.css';

function PageTransition({ children }) {
  const location = useLocation();
  const pathname = location.pathname || '/';
  const isAdmin = pathname.startsWith('/admin');
  const isPaidCarCallLanding = pathname === '/car-rental/call-now';
  const isCars = pathname.startsWith('/car-rentals') || isPaidCarCallLanding;
  const isRail = pathname.startsWith('/amtrak') || pathname.startsWith('/train-');
  const theme = isAdmin ? 'admin' : (isCars ? 'cars' : (isRail ? 'rail' : 'flights'));

  // These routes already expose a more meaningful local navigation action, or
  // use the standard site header + breadcrumb pattern instead of a floating back control.
  const isInformationPage = [
    '/contact',
    '/terms',
    '/privacy-policy',
    '/privacy',
    '/privacypolicy',
    '/refund-policy',
    '/refund',
    '/refundpolicy',
  ].includes(pathname);

  const hasContextualBack =
    pathname.startsWith('/return-flight') ||
    pathname.startsWith('/booking-confirmed') ||
    pathname.startsWith('/confirmation/') ||
    isPaidCarCallLanding ||
    isInformationPage;

  useEffect(() => {
    document.body.classList.remove('theme-flights', 'theme-rail', 'theme-admin', 'theme-cars');
    document.body.classList.add(`theme-${theme}`);
  }, [theme]);

  useEffect(() => {
    // Stop any pending momentum on navigation, including query/hash changes.
    if (isAdmin) return undefined;
    return installMomentumScroll();
  }, [isAdmin, location.key]);

  return (
    <div className={`page-transition page-transition--${theme}`}>
      {!isAdmin && <FlightSearchProgressOverlay />}
      {!isAdmin && pathname !== '/search' && <CustomerRouteLoadingOverlay />}
      {!isAdmin && !hasContextualBack && <CustomerBackButton />}
      <div className={`tfs-route-stage${pathname === '/' ? ' tfs-route-stage--home' : /^\/flights\/?$/.test(pathname) ? ' tfs-route-stage--flight-home' : ''}`} key={location.key || `${pathname}${location.search}`}>
        {children}
      </div>
    </div>
  );
}

export default PageTransition;

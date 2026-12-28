import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_HREF } from '../../../shared/constants/supportContact';
import { analytics, trackEvent } from '../../../shared/utils/analytics';
import './FlightCallLandingPage.css';

const PAGE_ID = 'flight_call_landing';
const AIRLINES = Object.freeze({
  delta: 'Delta Air Lines',
  southwest: 'Southwest Airlines',
  united: 'United Airlines',
  american: 'American Airlines',
  jetblue: 'JetBlue',
  alaska: 'Alaska Airlines',
});

export function resolveFlightCallAirline(search = '') {
  const key = (new URLSearchParams(search).get('brand') || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(AIRLINES, key) ? key : '';
}

const BENEFITS = [
  ['fa-calendar-alt', 'Flexible travel dates', 'Compare available dates and schedules for your trip.'],
  ['fa-route', 'Domestic & international', 'Discuss nonstop, connecting, one-way and round-trip options.'],
  ['fa-users', 'Traveling together', 'Find options for solo travelers, couples and families.'],
  ['fa-suitcase', 'Clear booking details', 'Review baggage, fare rules and the total price before confirming.'],
];

const FAQS = [
  ['Can I book a new flight by phone?', 'Yes. Call FareTransit with your departure city, destination, dates, and number of travelers. A specialist can discuss current flight options and the reservation process.'],
  ['Can I request a particular airline?', 'Yes. Tell us which airline you prefer, including Delta or Southwest. Fares, routes, seats and booking options depend on current availability and airline rules.'],
  ['Are discounts guaranteed?', 'No. We can check available fares for your specific itinerary. Prices and any savings vary by route, date, fare conditions and availability. Review the total including applicable fees before you agree to book.'],
  ['Is FareTransit the airline?', 'No. FareTransit LLC is an independent travel agency, not an airline or its official customer service department. For existing reservations, contact your original booking provider or airline as appropriate.'],
];

function PhoneLink({ placement, className = '', label = 'Call to book your flight', brand }) {
  return (
    <a
      className={`ft-flight-call__phone ${className}`.trim()}
      href={SUPPORT_PHONE_HREF}
      data-support-phone-link="true"
      data-support-call-inline={placement === 'mobile_sticky' ? undefined : 'true'}
      data-support-call-primary={placement === 'hero' ? 'true' : undefined}
      data-call-placement={placement}
      onClick={() => trackEvent('flight_call_cta_clicked', {
        page: PAGE_ID,
        placement,
        brand: brand || 'generic',
      })}
    >
      <i className="fas fa-phone-alt" aria-hidden="true" />
      <span className="ft-flight-call__phone-copy">
        <strong>{label}</strong>
        <span data-support-phone-text="true">{SUPPORT_PHONE_DISPLAY}</span>
      </span>
    </a>
  );
}

export default function FlightCallLandingPage() {
  const location = useLocation();
  const brand = resolveFlightCallAirline(location.search);
  const selectedAirline = AIRLINES[brand];
  const lastView = useRef('');

  useEffect(() => {
    const view = brand || 'generic';
    if (lastView.current === view) return;
    lastView.current = view;
    analytics.trackSeoPageView(PAGE_ID);
    trackEvent('flight_call_landing_view', { page: PAGE_ID, brand: view });
  }, [brand]);

  useEffect(() => {
    document.body.classList.add('ft-flight-call-active');
    return () => document.body.classList.remove('ft-flight-call-active');
  }, []);

  return (
    <div className="ft-flight-call" data-paid-search-landing="flight" data-brand={brand || 'generic'}>
      <section className="ft-flight-call__hero" aria-labelledby="ft-flight-call-title">
        <div className="container ft-flight-call__hero-grid">
          <div className="ft-flight-call__intro">
            <p className="ft-flight-call__eyebrow"><i className="fas fa-headset" aria-hidden="true" /> Independent flight reservation assistance</p>
            <h1 id="ft-flight-call-title">{selectedAirline ? <>Book your next <span>{selectedAirline}</span> flight</> : <>Book your next <span>flight by phone</span></>}</h1>
            <p className="ft-flight-call__lead">Speak with a FareTransit travel specialist to compare available fares on {selectedAirline || 'Delta, Southwest and other airlines'} and plan your trip.</p>
            <PhoneLink placement="hero" brand={brand} />
            <p className="ft-flight-call__hint">Toll-free · New flight reservations</p>
            <p className="ft-flight-call__disclosure">FareTransit is an independent travel agency, not an airline or its official customer service department.</p>
            <Link className="ft-flight-call__online" to="/flights">Prefer to search online? Explore flights <i className="fas fa-arrow-right" aria-hidden="true" /></Link>
          </div>
          <div className="ft-flight-call__visual">
            <img src="/images/hero/flight-aircraft.jpg" alt="Passenger aircraft wing above the clouds" width="1600" height="1063" fetchPriority="high" />
          </div>
        </div>
      </section>

      <section className="container ft-flight-call__airlines" aria-labelledby="ft-flight-call-airlines">
        <div className="ft-flight-call__section-heading">
          <h2 id="ft-flight-call-airlines">Ask about fares on your preferred airline</h2>
          <p>Check available options on Delta, Southwest and other major airlines.</p>
        </div>
        <div className="ft-flight-call__airline-grid">
          {Object.entries(AIRLINES).map(([key, name]) => (
            <div key={key} className={`ft-flight-call__airline${key === 'delta' || key === 'southwest' ? ' ft-flight-call__airline--featured' : ''}`}>
              <i className="fas fa-plane" aria-hidden="true" />
              <strong>{name}</strong>
              {(key === 'delta' || key === 'southwest') && <span>Ask about available deals</span>}
            </div>
          ))}
        </div>
        <p className="ft-flight-call__fine">Airlines are listed for comparison only. FareTransit is not affiliated with or endorsed by the airlines shown. Fares and savings depend on current inventory, travel dates, itinerary and applicable fees.</p>
      </section>

      <section className="ft-flight-call__section" aria-labelledby="ft-flight-call-benefits">
        <div className="container">
          <div className="ft-flight-call__section-heading">
            <h2 id="ft-flight-call-benefits">A little help makes planning easier</h2>
            <p>Tell us what matters most about your upcoming trip.</p>
          </div>
          <div className="ft-flight-call__benefit-grid">
            {BENEFITS.map(([icon, title, description]) => (
              <article key={title} className="ft-flight-call__card">
                <i className={`fas ${icon}`} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
          <div className="ft-flight-call__callout">
            <div><h2>Ready to check your flight options?</h2><p>Have your travel dates, route and passenger count ready.</p></div>
            <PhoneLink placement="midpage" brand={brand} label="Speak with a travel specialist" />
          </div>
        </div>
      </section>

      <section className="container ft-flight-call__faq" aria-labelledby="ft-flight-call-faq-title">
        <div className="ft-flight-call__section-heading"><h2 id="ft-flight-call-faq-title">Frequently asked questions</h2></div>
        <div className="ft-flight-call__faq-list">
          {FAQS.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}<i className="fas fa-chevron-down" aria-hidden="true" /></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
        <p className="ft-flight-call__fine">Already booked through FareTransit? <Link to="/my-bookings">Find your booking</Link> or <Link to="/contact">contact our team</Link>.</p>
      </section>

      <section className="ft-flight-call__final" aria-labelledby="ft-flight-call-final-title">
        <div className="container">
          <h2 id="ft-flight-call-final-title">Your next flight starts with a conversation.</h2>
          <p>Review available fares, total charges and fare conditions with a travel specialist before confirming.</p>
          <PhoneLink placement="final" brand={brand} />
          <nav className="ft-flight-call__legal" aria-label="Reservation policies">
            <Link to="/terms">Terms &amp; Conditions</Link><Link to="/privacy-policy">Privacy Policy</Link><Link to="/refund-policy">Refund Policy</Link><Link to="/contact">Contact</Link>
          </nav>
        </div>
      </section>

      {typeof document !== 'undefined' && createPortal(
        <aside className="ft-flight-call__sticky" aria-label="Call FareTransit">
          <PhoneLink placement="mobile_sticky" brand={brand} label="Call now to book" />
        </aside>,
        document.body
      )}
    </div>
  );
}

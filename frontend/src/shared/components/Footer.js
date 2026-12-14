import React, { useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_HREF } from '../constants/supportContact';
import './Footer.css';
import './FooterLayoutOverrides.css';

function FooterSection({ title, children, className = '' }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <div className={`footer-section footer-section--collapsible ${className}${open ? ' footer-section--open' : ''}`}>
      <h2 className="footer-section__heading">
        <span className="footer-section__desktop-title">{title}</span>
        <button
          type="button"
          className="footer-section__toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={contentId}
        >
          <span>{title}</span>
          <i className={`fas fa-chevron-${open ? 'up' : 'down'}`} aria-hidden="true" />
        </button>
      </h2>
      <div className="footer-section__body" id={contentId}>{children}</div>
    </div>
  );
}

function Footer() {
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isHotelRoute = location.pathname.startsWith('/hotels');
  const isCarRoute = location.pathname.startsWith('/car-rentals') || location.pathname.startsWith('/car-rental');

  return (
    <footer className={`footer${isAdminRoute ? ' footer--admin' : ''}${isHotelRoute ? ' footer--hotels' : ''}${isCarRoute ? ' footer--cars' : ''}`}>
      <div className="container">
        <FooterSection title="Popular Travel" className="footer-popular">
          <div className="footer-popular__grid">
            <div className="footer-popular__group">
              <h3>Flights</h3>
              <ul>
                <li><Link to="/flight-nyc-to-mia">New York to Miami Flights</Link></li>
                <li><Link to="/flight-lax-to-jfk">Los Angeles to New York Flights</Link></li>
                <li><Link to="/routes/flight-nyc-to-lon">New York to London Flights</Link></li>
                <li><Link to="/routes/flight-lax-to-tokyo">Los Angeles to Tokyo Flights</Link></li>
              </ul>
            </div>
            <div className="footer-popular__group">
              <h3>Hotels & trains</h3>
              <ul>
                <li><Link to="/train-nyc-to-dc">New York to Washington Train</Link></li>
                <li><Link to="/train-boston-to-nyc">Boston to New York Train</Link></li>
                <li><Link to="/hotels/miami">Hotels in Miami</Link></li>
                <li><Link to="/hotels/new-york">Hotels in New York City</Link></li>
              </ul>
            </div>
            <div className="footer-popular__group">
              <h3>Car rentals</h3>
              <ul>
                <li><Link to="/car-rentals/miami">Car Rentals in Miami</Link></li>
                <li><Link to="/car-rental/airport/dfw">Car Rentals at DFW</Link></li>
                <li><Link to="/car-rental/airport/jfk">Car Rentals at JFK</Link></li>
                <li><Link to="/car-rental/airport/mco">Car Rentals at MCO</Link></li>
              </ul>
            </div>
          </div>
        </FooterSection>

        <div className="footer-content">
          <FooterSection title="Explore">
            <ul>
              <li><Link to="/flights">Flights</Link></li>
              <li><Link to="/hotels">Hotels</Link></li>
              <li><Link to="/car-rentals">Car Rentals</Link></li>
              <li><Link to="/car-rental/airport">Airport Car Rentals</Link></li>
              <li><Link to="/my-bookings">My Bookings</Link></li>
              <li><Link to="/contact">Contact Information</Link></li>
            </ul>
          </FooterSection>

          <FooterSection title="Travel Help">
            <ul>
              <li><Link to="/travel-assistance">Flight Booking Assistance</Link></li>
              <li><Link to="/booking-for-parents">Booking Flights for Parents</Link></li>
              <li><Link to="/urgent-travel">Urgent Travel Assistance</Link></li>
              <li><Link to="/senior-travel/flight-deals">Senior Flight Assistance</Link></li>
            </ul>
          </FooterSection>

          <FooterSection title="Legal">
            <ul>
              <li><Link to="/terms">Terms &amp; Conditions</Link></li>
              <li><Link to="/privacy-policy">Privacy Policy</Link></li>
              <li><Link to="/refund-policy">Refund Policy</Link></li>
            </ul>
          </FooterSection>

          <FooterSection title="Contact Us" className="footer-contact">
            <ul>
              <li><i className="fas fa-envelope" aria-hidden="true" /><a href="mailto:support@faretransit.com">support@faretransit.com</a></li>
              <li><i className="fas fa-phone-alt" aria-hidden="true" /><a href={SUPPORT_PHONE_HREF}>{SUPPORT_PHONE_DISPLAY}</a></li>
              <li><i className="fas fa-map-marker-alt" aria-hidden="true" /><address>1309 Coffeen Avenue<br />STE 1200, Sheridan, WY 82801</address></li>
            </ul>
          </FooterSection>
        </div>

        <div className="footer-section footer-brand">
          <h2>FareTransit LLC</h2>
          <p>Travel search and reservation assistance for flights, hotels and car rentals, with real human support.</p>
        </div>

        <div className="footer-bottom">
          <p>&copy; 2026 FareTransit LLC. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;

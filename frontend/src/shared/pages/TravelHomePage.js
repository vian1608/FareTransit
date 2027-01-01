import React from 'react';
import { Link } from 'react-router-dom';
import { SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_HREF } from '../constants/supportContact';
import { travelImages } from '../data/travelImages';
import { flightFamousRoutes } from '../data/famousRoutes';
import TravelImage from '../components/TravelImage';
import HeroSlider from '../components/HeroSlider';
import { flightHeroSlides } from '../data/heroSlides';
import './TravelHomePage.css';

const SERVICES = [
  { key: 'flights', icon: 'fas fa-plane-departure', title: 'Flights',
    text: 'Compare routes, schedules, baggage and cabin choices with reservation assistance.',
    to: '/flights', cta: 'Explore Flights' },
  { key: 'hotels', icon: 'fas fa-hotel', title: 'Hotels',
    text: 'Search by destination and dates, then submit a trackable request for your chosen stay.',
    to: '/hotels', cta: 'Search Hotels' },
  { key: 'cars', icon: 'fas fa-car', title: 'Car Rentals',
    text: 'Get help comparing airport and city pickups, vehicle categories and rental details.',
    to: '/car-rentals', cta: 'Explore Car Rentals' },
];

const POPULAR_LINKS = [
  { to: '/flight-nyc-to-mia', label: 'New York to Miami flights' },
  { to: '/flight-lax-to-jfk', label: 'Los Angeles to New York flights' },
  { to: '/hotels/miami', label: 'Hotels in Miami' },
  { to: '/hotels/new-york', label: 'Hotels in New York City' },
  { to: '/car-rentals/miami', label: 'Car rentals in Miami' },
  { to: '/car-rentals/jfk', label: 'Car rentals at JFK' },
];

export default function TravelHomePage() {
  return (
    <div className="travel-home-page ft-visual-home">
      <HeroSlider slides={flightHeroSlides} variant="flights" showControls>
          <div className="hero-slider__content ft-home-shared-content">
            <p className="hero-slider__eyebrow">Flights · Hotels · Car Rentals</p>
            <h1 id="travel-home-title" className="hero-slider__title">Travel Booking Assistance for Flights, Hotels &amp; Car Rentals</h1>
            <p className="hero-slider__lead">FareTransit is an independent travel agency. Compare flight, hotel and car rental options and get real human reservation assistance.</p>
            <div className="ft-visual-actions">
              <Link className="ft-visual-button" to="/flights">Start with Flights <span aria-hidden="true">→</span></Link>
              <a className="ft-visual-button ft-visual-button--glass" href={SUPPORT_PHONE_HREF}>Call {SUPPORT_PHONE_DISPLAY}</a>
            </div>
          </div>
      </HeroSlider>
      <div className="ft-visual-wrap">
        <nav className="ft-visual-service-nav" aria-label="Choose a travel service">
          {SERVICES.map(service => <Link key={service.key} to={service.to}>
            <i className={service.icon} aria-hidden="true" /><span>{service.title}</span><span className="ft-visual-arrow" aria-hidden="true">→</span>
          </Link>)}
        </nav>
        <section className="ft-visual-section" aria-labelledby="travel-services-title">
          <p className="ft-visual-kicker">Plan the full trip</p>
          <h2 id="travel-services-title">Everything you need for your journey</h2>
          <div className="ft-visual-service-grid">
            {SERVICES.map(service => <article className="ft-visual-card" key={service.key}>
              <Link className="ft-visual-media-link" to={service.to} aria-label={service.cta}>
                <TravelImage src={travelImages[service.key].card} fallback={travelImages[service.key].fallback} className="ft-visual-card-photo" />
              </Link>
              <div className="ft-visual-card-body">
                <h3><i className={service.icon} aria-hidden="true" /> {service.title}</h3>
                <p>{service.text}</p>
                <Link className="ft-visual-link" to={service.to}>{service.cta} <span aria-hidden="true">→</span></Link>
              </div>
            </article>)}
          </div>
        </section>
        <section className="ft-visual-section" aria-labelledby="travel-destinations-title">
          <p className="ft-visual-kicker">Explore the world</p>
          <h2 id="travel-destinations-title">Popular international flight routes</h2>
          <div className="ft-visual-destinations">
            {flightFamousRoutes.slice(0, 6).map(route => <Link className="ft-visual-destination" to={route.path} key={route.path}>
              <TravelImage src={route.image} fallback={travelImages.flights.fallback} />
              <span className="ft-visual-destination-label">{route.title}<span aria-hidden="true"> →</span></span>
            </Link>)}
          </div>
        </section>
        <section className="ft-visual-section" aria-labelledby="travel-process-title">
          <p className="ft-visual-kicker">Clear reservation support</p>
          <h2 id="travel-process-title">How FareTransit helps</h2>
          <p>Also known as Fare Transit, we provide independent travel reservation assistance. <Link className="ft-visual-link" to="/about">About FareTransit</Link></p>
          <div className="ft-visual-process">
            <article><span>1</span><h3>Tell us the trip</h3><p>Start with your route or destination, dates, traveler count and the service you need.</p></article>
            <article><span>2</span><h3>Review practical options</h3><p>Compare schedules, stay locations, cancellation terms or vehicle and pickup details.</p></article>
            <article><span>3</span><h3>Request reservation help</h3><p>Submit your preferred option or speak with our team so your request can be handled and tracked.</p></article>
          </div>
        </section>
        <section className="ft-visual-section" aria-labelledby="travel-popular-title">
          <p className="ft-visual-kicker">Useful planning pages</p>
          <h2 id="travel-popular-title">Popular routes and destinations</h2>
          <div className="ft-visual-popular">
            {POPULAR_LINKS.map(item => <Link key={item.to} to={item.to}>{item.label}<span aria-hidden="true">→</span></Link>)}
          </div>
        </section>
        <section className="ft-visual-support" aria-labelledby="travel-support-title">
          <div className="ft-visual-support-image"><TravelImage src={travelImages.home.support} /></div>
          <div><p className="ft-visual-kicker">Need a person?</p><h2 id="travel-support-title">Talk with FareTransit travel support</h2>
            <p>If your itinerary is complicated or you want help with the next step, call our reservation team.</p></div>
          <a className="ft-visual-button" href={SUPPORT_PHONE_HREF}>Call {SUPPORT_PHONE_DISPLAY}</a>
        </section>
      </div>
    </div>
  );
}

import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Link, useParams } from 'react-router-dom';
import Header from '../shared/components/Header';
import Footer from '../shared/components/Footer';
import PageTransition from '../shared/components/PageTransition';
import ScrollToTop from '../shared/components/ScrollToTop';
import SeoRouteGuard from '../shared/components/SeoRouteGuard';
import TravelHomePage from '../shared/pages/TravelHomePage';
import Home from '../features/flights/pages/Home';
import DeltaBookingLandingPage from '../features/flights/pages/DeltaBookingLandingPage';
import FlightCallLandingPage from '../features/flights/pages/FlightCallLandingPage';
import SearchResults from '../features/flights/pages/SearchResultsPage';
import SignIn from '../features/customers/pages/SignInPage';
import SignUp from '../features/customers/pages/SignUpPage';
import AdminLogin from '../features/admin/pages/AdminLoginPage';
import AdminDashboard from '../features/admin/pages/AdminDashboardPage';
import AdminCreateBookingPage from '../features/admin/pages/AdminCreateBookingPage';
import AdminVouchersPage from '../features/admin/pages/AdminVouchersPage';
import AdminCarRentalOrdersPage from '../features/admin/pages/AdminCarRentalOrdersPage';
import AdminVoucherShortcut from '../features/admin/components/AdminVoucherShortcut';
import OneWayConfirmation from '../features/bookings/pages/OneWayConfirmationPage';
import RoundTripConfirmation from '../features/bookings/pages/RoundTripConfirmationPage';
import ReservationDetailsPage from '../features/bookings/pages/ReservationDetailsPage';
import TermsAndConditions from '../shared/pages/TermsAndConditionsPage';
import ContactInfo from '../shared/pages/ContactInfoPage';
import NotFoundPage from '../shared/pages/NotFoundPage';
import './App.css';
import PrivacyPolicy from '../shared/pages/PrivacyPolicyPage';
import RefundPolicy from '../shared/pages/RefundPolicyPage';
import TrainRoute from '../features/flights/pages/TrainRoutePage';
import FlightRoute from '../features/flights/pages/FlightRoutePage';
import AirlineActionPage from '../features/flights/pages/AirlineActionPage';
import RouteDispatcher from '../features/flights/pages/RouteDispatcher';
import MyBookings from '../features/bookings/pages/MyBookingsPage';
import PassengerAuthorization from '../features/authorizations/pages/PassengerAuthorizationPage';
import TravelAssistance from '../features/flights/pages/TravelAssistancePage';
import BookingForParents from '../features/flights/pages/BookingForParentsPage';
import UrgentTravel from '../features/flights/pages/UrgentTravelPage';
import AppErrorBoundary from '../shared/components/AppErrorBoundary';
import { Analytics } from '@vercel/analytics/react';
import SeniorTravelSearchPage from '../features/flights/pages/SeniorTravelSearchPage';
import {
  BookingBootstrap,
  BookingConfirmationRoute,
  LegacyPaymentSuccessRoute,
  ReturnFlightBootstrap,
  TokenizedBookingPage,
  TokenizedReturnFlightPage,
} from '../features/journey/TokenizedJourneyRoutes';
import { PaymentBootstrap, TokenizedPaymentPage } from '../features/journey/TokenizedPaymentRoutes';

import CarRentalsHomePage from '../features/cars/pages/CarRentalsHomePage';
import CarRentalCallLandingPage from '../features/cars/pages/CarRentalCallLandingPage';
import CarRentalLocationPage from '../features/cars/pages/CarRentalLocationPage';
import CarRentalAirportPage, { CarRentalAirportHubPage } from '../features/cars/pages/CarRentalAirportPage';
import CarSearchUrlGuard from '../features/cars/pages/CarSearchUrlGuard';
import CarRentalCheckoutPage from '../features/cars/pages/CarRentalCheckoutPage';
import CarRentalConfirmationPage from '../features/cars/pages/CarRentalConfirmationPage';
import HotelSearchPage from '../features/hotels/pages/HotelSearchPage';
import HotelDestinationPage from '../features/hotels/pages/HotelDestinationPage';

import editorialPages from '../shared/data/seoPages.json';
const SeoContentPage = lazy(() => import('../shared/pages/SeoContentPage'));

function LegacyAirlineRedirect() {
  const { airlineSlug } = useParams();
  return <Navigate to={`/book/${airlineSlug}`} replace />;
}

function BookingConfirmationCompatibilityRoute() {
  const { confirmationCode } = useParams();
  const code = String(confirmationCode || '');
  if (code.startsWith('r_')) return <BookingConfirmationRoute />;

  const readToken = typeof window !== 'undefined'
    ? sessionStorage.getItem(`reservationReadToken:${code}`)
    : null;
  if (readToken?.startsWith('r_')) {
    return <Navigate to={`/booking-confirmed/${encodeURIComponent(readToken)}`} replace />;
  }

  return <Navigate to={`/reservation/${encodeURIComponent(code)}`} replace />;
}

function AdminDashboardWithVoucherShortcut() {
  return (
    <>
      <AdminDashboard />
      <AdminVoucherShortcut />
    </>
  );
}

function App() {
  return (
    <Router>
      <ScrollToTop />
      <Analytics />
      <div className="App">
        <Header />
        <main className="main">
          <AppErrorBoundary>
            <PageTransition>
              <Routes>
                <Route path="/" element={<TravelHomePage />} />
                <Route path="/flights" element={<Home />} />
                <Route path="/flights/delta" element={<DeltaBookingLandingPage />} />
                <Route path="/flights/call-now" element={<FlightCallLandingPage />} />

                {/* Hotel search is URL-authoritative; all booking requests return through CRM. */}
                <Route path="/hotels" element={<HotelSearchPage />} />
                <Route path="/hotels/results" element={<HotelSearchPage />} />
                <Route path="/hotels/:destinationSlug" element={<HotelDestinationPage />} />

                {/* Car Rentals: Enterprise inventory, FareTransit checkout, and paid-search call traffic. */}
                <Route path="/car-rentals" element={<CarRentalsHomePage />} />
                <Route path="/car-rental/call-now" element={<CarRentalCallLandingPage />} />
                <Route path="/car-rental/airport" element={<CarRentalAirportHubPage />} />
                <Route path="/car-rental/airport/:airportCode" element={<CarRentalAirportPage />} />
                <Route path="/car-rentals/search" element={<CarSearchUrlGuard />} />
                <Route path="/car-rentals/results" element={<CarSearchUrlGuard />} />
                <Route path="/car-rentals/checkout/:quoteToken" element={<CarRentalCheckoutPage />} />
                <Route path="/car-rentals/confirmation/:publicToken" element={<CarRentalConfirmationPage />} />
                <Route path="/car-rentals/:locationSlug" element={<CarRentalLocationPage />} />

                {/* Legacy Amtrak Route Redirect */}
                <Route path="/amtrak" element={<Navigate to="/amtrak-assistance" replace />} />
                <Route path="/amtrak-assistance" element={
                  <section className="container" style={{ paddingBlock: '3rem', maxWidth: 760 }}>
                    <h1>Train travel assistance</h1>
                    <p>Choose your route to request help from FareTransit, an independent travel agency.</p>
                    <nav aria-label="Train routes" style={{ display: 'grid', gap: 16, marginBlock: 24 }}>
                      <Link to="/train-nyc-to-dc">New York City to Washington, D.C.</Link>
                      <Link to="/train-dc-to-nyc">Washington, D.C. to New York City</Link>
                      <Link to="/train-philly-to-nyc">Philadelphia to New York City</Link>
                      <Link to="/train-boston-to-nyc">Boston to New York City</Link>
                    </nav>
                    <Link to="/contact">Contact us about another route</Link>
                  </section>
                } />

                {/* Admin Routes */}
                <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
                <Route path="/admin/login" element={<AdminLogin />} />
                <Route path="/admin/dashboard" element={<AdminDashboardWithVoucherShortcut />} />
                <Route path="/admin/vouchers" element={<AdminVouchersPage />} />
                <Route path="/admin/car-orders" element={<AdminCarRentalOrdersPage />} />
                <Route path="/admin/bookings/new" element={<AdminCreateBookingPage />} />
                <Route path="/admin/bookings/:code" element={<AdminDashboard />} />

                {/* Train Routes */}
                <Route path="/train-nyc-to-dc" element={
                  <TrainRoute
                    title="Train from NYC to Washington, D.C."
                    metaTitle="Train from NYC to DC | Book Tickets & Schedules | FareTransit"
                    metaDescription="Need a train from NYC to Washington DC? Get optimized schedules, seat selections, and seamless ticketing assistance on the Northeast Corridor."
                    keywords="train from nyc to dc, train new york washington, new york to washington dc train, train to new york"
                    originCity="New York City"
                    destinationCity="Washington, D.C."
                    originCode="NYC"
                    destinationCode="DC"
                  />
                } />
                <Route path="/train-dc-to-nyc" element={
                  <TrainRoute
                    title="Train from D.C. to New York City"
                    metaTitle="Train from DC to NYC | Schedules & Easy Booking | FareTransit"
                    metaDescription="Find the fastest train routes from Washington DC to New York City. Plan your Northeast Corridor travel with zero hassle or booking stress."
                    keywords="train from dc to nyc, train to new york from dc, new york to dc train, boston to nyc train"
                    originCity="Washington, D.C."
                    destinationCity="New York City"
                    originCode="DC"
                    destinationCode="NYC"
                  />
                } />
                <Route path="/train-philly-to-nyc" element={
                  <TrainRoute
                    title="Train from Philadelphia to NYC"
                    metaTitle="Train from Philly to NYC | Fast Passenger Routing | FareTransit"
                    metaDescription="Coordination and support for train travel from Philadelphia to NYC. Book your Amtrak or regional commuter seats instantly."
                    keywords="train from philly to nyc, train from nyc to philadelphia, buy train tickets, amtrak tickets"
                    originCity="Philadelphia"
                    destinationCity="New York City"
                    originCode="PHL"
                    destinationCode="NYC"
                  />
                } />
                <Route path="/train-boston-to-nyc" element={
                  <TrainRoute
                    title="Train from Boston to NYC"
                    metaTitle="Train from Boston to NYC | Premium Tickets | FareTransit"
                    metaDescription="Expert logistics for Northeast Corridor rail from Boston to New York City."
                    keywords="boston to nyc train, train to new york from boston, amtrak boston to nyc"
                    originCity="Boston"
                    destinationCity="New York City"
                    originCode="BOS"
                    destinationCode="NYC"
                  />
                } />

                {/* Flight Routes */}
                <Route path="/flight-nyc-to-mia" element={
                  <FlightRoute
                    title="Flights from New York to Miami (MIA)"
                    metaTitle="Flights from New York to Miami | FareTransit"
                    metaDescription="Review flight options from New York to Miami and request FareTransit assistance with schedules, connections, cabin choices and reservation details."
                    originCity="New York City"
                    destinationCity="Miami"
                    originCode="NYC"
                    destinationCode="MIA"
                  />
                } />
                <Route path="/flight-lax-to-jfk" element={
                  <FlightRoute
                    title="Flights from Los Angeles (LAX) to New York (JFK)"
                    metaTitle="Flights from Los Angeles to New York | FareTransit"
                    metaDescription="Review flight options from Los Angeles to New York JFK and request FareTransit assistance with schedules, cabins, baggage and reservation details."
                    originCity="Los Angeles"
                    destinationCity="New York"
                    originCode="LAX"
                    destinationCode="JFK"
                  />
                } />

                {/* Dynamic & Landing Routes */}
                <Route path="/routes/:slug" element={<RouteDispatcher />} />
                <Route path="/book/:airline" element={<AirlineActionPage action="book" />} />
                <Route path="/changes/:airline" element={<AirlineActionPage action="changes" />} />
                <Route path="/cancellation/:airline" element={<AirlineActionPage action="cancellation" />} />
                <Route path="/airlines/:airlineSlug" element={<LegacyAirlineRedirect />} />

                {/* Flight search remains readable/shareable by query string. */}
                <Route path="/search" element={<SearchResults />} />

                {/* Consulting payment uses an opaque p_ session URL. */}
                <Route path="/payment" element={<PaymentBootstrap />} />
                <Route path="/payment/:paymentToken" element={<TokenizedPaymentPage />} />
                <Route path="/pay" element={<Navigate to="/payment" replace />} />

                {/* Durable flight journey URLs. Legacy simple paths bootstrap tokens. */}
                <Route path="/return-flight" element={<ReturnFlightBootstrap />} />
                <Route path="/return-flight/:quoteToken" element={<TokenizedReturnFlightPage />} />
                <Route path="/booking" element={<BookingBootstrap />} />
                <Route path="/booking/:checkoutToken" element={<TokenizedBookingPage />} />

                <Route path="/authorize/:token" element={<PassengerAuthorization />} />
                <Route path="/confirmation/success" element={<LegacyPaymentSuccessRoute />} />
                <Route path="/booking-confirmed/:confirmationCode" element={<BookingConfirmationCompatibilityRoute />} />
                <Route path="/booking-confirmed" element={<LegacyPaymentSuccessRoute />} />

                <Route path="/my-bookings" element={<MyBookings />} />
                <Route path="/reservation/:reference" element={<ReservationDetailsPage />} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/signup" element={<SignUp />} />
                <Route path="/confirmation/one-way" element={<OneWayConfirmation />} />
                <Route path="/confirmation/round-trip" element={<RoundTripConfirmation />} />
                <Route path="/terms" element={<TermsAndConditions />} />
                <Route path="/contact" element={<ContactInfo />} />
                <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                <Route path="/refund-policy" element={<RefundPolicy />} />

                {/* Dedicated Landing Pages */}
                <Route path="/travel-assistance" element={<TravelAssistance />} />
                <Route path="/booking-for-parents" element={<BookingForParents />} />
                <Route path="/urgent-travel" element={<UrgentTravel />} />

                {/* Senior Travel Landing — Google Ads campaign page */}
                <Route path="/senior-travel/flight-deals" element={<SeniorTravelSearchPage />} />
                <Route path="/senior-travel" element={<SeniorTravelSearchPage />} />
                <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
                <Route path="/privacypolicy" element={<Navigate to="/privacy-policy" replace />} />
                <Route path="/refund" element={<Navigate to="/refund-policy" replace />} />
                <Route path="/refundpolicy" element={<Navigate to="/refund-policy" replace />} />

                {editorialPages.map(({ path }) => <Route key={path} path={path} element={<Suspense fallback={<div style={{ minHeight: 320 }} aria-hidden="true" />}><SeoContentPage /></Suspense>} />)}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </PageTransition>
            <SeoRouteGuard />
          </AppErrorBoundary>
        </main>
        <Footer />
      </div>
    </Router>
  );
}

export default App;


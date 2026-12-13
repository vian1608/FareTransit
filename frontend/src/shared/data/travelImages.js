// Promotional imagery only; never substitute it for live hotel or vehicle results.
const local = (file) => (process.env.PUBLIC_URL || '') + '/images/' + file;

export const travelImages = {
  home: { hero: local('hero/home-hero.webp'), support: local('hero/flight-travelers.jpg') },
  flights: {
    hero: local('hero/home-hero.webp'), card: local('services/service-flights.webp'),
    fallback: local('hero/flight-aircraft.jpg'),
  },
  hotels: {
    hero: local('hero/hotels-hero.webp'), card: local('services/service-hotels.webp'),
    fallback: local('services/service-hotels.webp'),
    slides: [local('hero/hotels-hero.webp'), local('services/service-hotels.webp'), local('hero/hotels-hero.webp'), local('services/service-hotels.webp')],
  },
  cars: {
    hero: local('hero/cars-hero.webp'), mobileHero: local('hero/cars-hero-mobile.webp'),
    card: local('services/service-cars.webp'), fallback: local('hero/car-rental-road.svg'),
  },
};

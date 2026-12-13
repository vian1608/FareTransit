// Shared promotional imagery; never use these for live property/vehicle results.
const local = (file) => (process.env.PUBLIC_URL || '') + '/images/' + file;
const remote = (id, width = 1800, quality = 80) =>
  'https://images.unsplash.com/' + id + '?auto=format&fit=crop&w=' + width + '&q=' + quality;

export const travelImages = {
  home: { hero: local('hero/flight-aircraft.jpg'), support: local('hero/flight-travelers.jpg') },
  flights: {
    hero: local('hero/flight-aircraft.jpg'),
    card: local('hero/flight-aircraft.jpg'),
    fallback: local('hero/flight-aircraft.jpg'),
  },
  hotels: {
    hero: remote('photo-1566073771259-6a8506099945'),
    card: remote('photo-1571003123894-1f0594d2b5d9', 800),
    fallback: local('paris_cdg.png'),
    slides: [
      remote('photo-1566073771259-6a8506099945'),
      remote('photo-1542314831-068cd1dbfeeb'),
      remote('photo-1551882547-ff40c63fe5fa'),
      remote('photo-1571003123894-1f0594d2b5d9'),
    ],
  },
  cars: {
    hero: remote('photo-1549399542-7e3f8b79c341', 1800, 88),
    mobileHero: remote('photo-1549399542-7e3f8b79c341', 1200, 82),
    card: remote('photo-1549399542-7e3f8b79c341', 800),
    fallback: local('hero/car-rental-road.svg'),
  },
};

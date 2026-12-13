// Deliberately allow only public marketing routes. Never forward route/query/customer information to chat.
export function isPublicLiveChatRoute(pathname, search = '') {
  if (search) return false;
  const path = String(pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (['/','/flights','/hotels','/car-rentals','/car-rental/call-now','/car-rental/airport','/contact','/travel-assistance','/booking-for-parents','/urgent-travel','/senior-travel','/senior-travel/flight-deals','/terms','/privacy-policy','/refund-policy'].includes(path)) return true;
  if (/^\/(routes|airlines|book|changes|cancellation)\/[a-z0-9-]+$/.test(path)) return true;
  if (/^\/flight-[a-z0-9-]+$/.test(path) || /^\/car-rental\/airport\/[a-z]{3}$/.test(path)) return true;
  if (/^\/hotels\/[a-z0-9-]+$/.test(path)) return path !== '/hotels/results';
  if (/^\/car-rentals\/[a-z0-9-]+$/.test(path)) return !['/car-rentals/search','/car-rentals/results','/car-rentals/checkout','/car-rentals/confirmation'].includes(path);
  return false;
}

const fs = require('fs');
const path = require('path');
const airportRows = require('../src/shared/data/carRentalAirports.json');

const BUILD_DIR = path.resolve(__dirname, '..', 'build');
const INDEX_FILE = path.join(BUILD_DIR, 'index.html');
const ORIGIN = 'https://www.faretransit.com';
const SUPPORT_PHONE_DISPLAY = '+1 (800) 952-3332';
const SUPPORT_PHONE_HREF = 'tel:+18009523332';

const airportPages = airportRows.map((airport) => ({
  path: `/car-rental/airport/${airport.code}`,
  title: airport.title,
  description: airport.description,
  h1: `Car Rental at ${airport.airportName} (${airport.airportCode})`,
  lead: airport.intro,
  airportCode: airport.airportCode,
}));

const editorialMetadata = require('../src/shared/data/seoPages.json');
const editorialContent = require('../src/shared/data/seoContent.json');
const editorialPages = editorialMetadata.map(meta => ({ ...meta, h1: editorialContent[meta.path].heroTitle, lead: editorialContent[meta.path].heroText, editorial: editorialContent[meta.path] }));

const pages = [
  {
    path: '/',
    title: 'FareTransit (Fare Transit) | Flights, Hotels & Car Rental Assistance',
    description: 'Plan flights, hotels and car rentals with FareTransit (Fare Transit), an independent travel agency offering personalized reservation assistance.',
    h1: 'Travel Booking Assistance for Flights, Hotels & Car Rentals',
    lead: 'FareTransit is an independent travel agency. Compare flight, hotel and car rental options and get real human reservation assistance.',
  },
  {
    path: '/flights',
    title: 'Flight Booking & Reservation Assistance | FareTransit',
    description: 'Compare flight options, routes, connections and travel times, with FareTransit specialists available to help with reservations, changes and cancellations.',
    h1: 'Flight Booking Assistance With Real Human Support',
    lead: 'Compare flight schedules, connections, cabin choices and reservation details before you continue.',
  },
  {
    path: '/flights/call-now',
    title: 'Book Flights by Phone | FareTransit',
    description: 'Call FareTransit, an independent travel agency, to compare available new flight reservations and fares on Delta, Southwest and other airlines.',
    h1: 'Book your next flight by phone',
    lead: 'Speak with a FareTransit travel specialist to compare available fares on Delta, Southwest and other airlines and plan your trip.',
    indexable: false,
    flightCallLanding: true,
  },
  {
    path: '/flights/delta',
    title: 'Delta Flight Booking Assistance | Fare Transit',
    description: 'Explore available Delta flight options with Fare Transit. Contact our independent travel reservation team to discuss new flight bookings and fares.',
    h1: 'Looking to Book a Delta Flight?',
    lead: "Explore available Delta flight options and fares with Fare Transit's independent reservation assistance. Speak with our team about your next trip.",
    deltaCallLanding: true,
  },
  {
    path: '/hotels',
    title: 'Hotel Booking & Reservation Assistance | FareTransit',
    description: 'Search hotels and resorts by destination, dates and guests, then request reservation assistance from FareTransit for the stay that fits your trip.',
    h1: 'Find Hotels and Get Reservation Assistance',
    lead: 'Search stays by destination and dates, compare practical details, and submit the property you want for a trackable request.',
  },
  {
    path: '/car-rentals',
    title: 'Car Rental Booking Assistance | FareTransit',
    description: 'Explore airport and city car rental options, vehicle categories and major rental brands with personal reservation assistance from FareTransit.',
    h1: 'Find the Right Rental Car for Your Trip',
    lead: 'Review pickup options, vehicle categories and trip needs, then contact FareTransit for rental booking assistance.',
  },
  {
    path: '/car-rental/call-now',
    title: 'Car Rental Booking Assistance by Phone | FareTransit',
    description: 'Need a rental car in the USA? Call FareTransit for independent reservation assistance and to compare available rental rates, vehicle options and pickup locations.',
    h1: 'Need a Rental Car in the USA?',
    lead: 'Call FareTransit to compare available rental rates, vehicle options and pickup locations before you book.',
    indexable: false,
    paidCallLanding: true,
  },
  {
    path: '/car-rental/airport',
    title: 'Airport Car Rental Options Across the U.S. | FareTransit',
    description: 'Compare airport car rental planning guides for major U.S. airports, including vehicle categories, one-way rentals, weekly rentals and booking assistance.',
    h1: 'Airport Car Rental Options Across Major U.S. Airports',
    lead: 'Start with your arrival airport and compare practical pickup, vehicle, one-way and weekly rental considerations before you book.',
  },
  ...airportPages,
  ...editorialPages,
];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replaceOrInsertMeta(html, attribute, key, value) {
  const safe = escapeHtml(value);
  const re = new RegExp(`<meta[^>]*${attribute}=["']${key}["'][^>]*>`, 'i');
  const tag = `<meta ${attribute}="${key}" content="${safe}" />`;
  return re.test(html) ? html.replace(re, () => tag) : html.replace('</head>', () => `  ${tag}\n</head>`);
}

function setCanonical(html, canonicalUrl) {
  const canonicalRe = /<link[^>]*rel=["']canonical["'][^>]*>/ig;
  const withoutExisting = html.replace(canonicalRe, '');
  return withoutExisting.replace('</head>', `  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />\n</head>`);
}

function setRootShell(html, page) {
  const rootRe = /<div id=["']root["']><\/div>/i;
  if (!rootRe.test(html)) {
    throw new Error('Could not find the CRA root element while generating prerender output.');
  }

  if (page.editorial) {
    const c = page.editorial;
    const links = items => (items || []).map(link => `<a href="${escapeHtml(link.to)}">${escapeHtml(link.label)}</a>`).join(' ');
    const sections = c.sections.map(section => `<section><h2>${escapeHtml(section.heading)}</h2>${(section.paragraphs || []).map(p => `<p>${escapeHtml(p)}</p>`).join('')}${section.bullets?.length ? `<ul>${section.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}${links(section.links)}</section>`).join('');
    const cta = c.cta ? `<section><h2>${escapeHtml(c.cta.title)}</h2><p>${escapeHtml(c.cta.text)}</p>${links([c.cta])}</section>` : '';
    const shell = `<div id="root"><main data-seo-editorial-prerender="true" style="max-width:1000px;margin:auto;padding:3rem 6%;font-family:system-ui,sans-serif;line-height:1.7"><a href="/">FareTransit</a><h1>${escapeHtml(page.h1)}</h1><p>${escapeHtml(page.lead)}</p>${sections}<nav aria-label="Related travel information">${links(c.relatedLinks)}</nav>${cta}<p><a href="/editorial-policy">Editorial policy</a></p></main></div>`;
    return html.replace(rootRe, () => shell);
  }

  if (page.flightCallLanding) {
    const shell = `<div id="root"><main data-flight-call-prerender="true" style="min-height:100vh;background:#f3f4f6;color:#111418;font-family:system-ui,sans-serif"><header style="padding:18px max(5%,16px);border-bottom:1px solid #e2e5ea"><a href="/" style="font-size:21px;font-weight:750;color:#111418;text-decoration:none">FareTransit</a></header><section style="max-width:1100px;margin:auto;padding:32px max(5%,16px) 44px"><p style="color:#2563eb;font-size:14px;font-weight:700">Independent flight reservation assistance</p><h1 style="max-width:740px;font-size:clamp(2rem,6vw,4.15rem);line-height:1.12;margin:16px 0">${escapeHtml(page.h1)}</h1><p style="max-width:580px;color:#464d5a;font-size:1.08rem;line-height:1.6">${escapeHtml(page.lead)}</p><a href="${SUPPORT_PHONE_HREF}" style="display:inline-flex;box-sizing:border-box;flex-direction:column;gap:4px;max-width:100%;padding:16px 24px;border-radius:12px;background:linear-gradient(135deg,#2563eb,#0e7f8f);color:#fff;font-weight:750;text-decoration:none">Call to book your flight <span data-support-phone-text="true" style="font-size:1.45rem">${SUPPORT_PHONE_DISPLAY}</span></a><p style="font-size:14px;color:#464d5a">Toll-free · New flight reservations</p><p style="max-width:550px;color:#464d5a;font-size:14px">FareTransit is an independent travel agency, not an airline or its official customer service department.</p><p><a href="/flights">Prefer to search online? Explore flights</a></p><h2>Ask about fares on your preferred airline</h2><p>Check available options on Delta, Southwest, United, American, JetBlue and Alaska. Fares and savings vary by route, dates, availability and applicable fees.</p><nav style="display:flex;flex-wrap:wrap;gap:16px"><a href="/contact">Contact</a><a href="/terms">Terms and Conditions</a><a href="/privacy-policy">Privacy Policy</a><a href="/refund-policy">Refund Policy</a></nav></section></main></div>`;
    return html.replace(rootRe, shell);
  }

  if (page.deltaCallLanding) {
    // Render meaningful, transparent call-landing content for non-JS crawlers and
    // users before CRA mounts. The React route owns the hydrated experience.
    const shell = `<div id="root"><main data-delta-landing-prerender="true" style="min-height:100vh;background:#0a2038;color:#fff;font-family:Inter,Arial,sans-serif"><header style="padding:20px max(5%,16px);border-bottom:1px solid #2c4861"><a href="/" style="font-size:21px;font-weight:800;text-decoration:none;color:#fff">Fare Transit</a></header><section style="max-width:1100px;margin:auto;padding:64px max(5%,16px) 52px"><p style="font-size:12px;letter-spacing:.1em;color:#a1ddfa;font-weight:800">INDEPENDENT FLIGHT BOOKING ASSISTANCE</p><h1 style="max-width:850px;font-size:clamp(2.5rem,6vw,4.7rem);line-height:1.08;margin:17px 0;color:#fff">${escapeHtml(page.h1)}</h1><p style="max-width:750px;font-size:1.1rem;line-height:1.7;color:#d7e7f5">${escapeHtml(page.lead)}</p><a href="${SUPPORT_PHONE_HREF}" style="display:inline-block;max-width:100%;box-sizing:border-box;margin-top:20px;padding:19px 26px;border-radius:11px;background:#85d4fb;color:#07243b;text-decoration:none;font-weight:800">Call to Check Flight Options · ${SUPPORT_PHONE_DISPLAY}</a><p style="max-width:780px;margin-top:27px;padding:15px;border:1px solid #6b93ae;border-radius:9px;font-size:14px;line-height:1.6">Fare Transit is an independent travel reservation service and is not affiliated with or endorsed by Delta Air Lines. The listed number is Fare Transit, not Delta customer service.</p></section><section style="background:#f1f7fb;padding:35px max(5%,16px);color:#163451"><div style="max-width:1000px;margin:auto"><h2>New reservations and available flight options</h2><p>Ask about domestic and international Delta itineraries, one-way or round-trip travel, and possible connecting flights. Schedules, pricing and airline availability vary.</p><h2>How booking assistance works</h2><p>Call with your travel details, discuss available flight choices and booking conditions, and review total charges and any applicable service fees before confirming.</p><p>Existing reservations, baggage, refunds and flight-status requests belong with <a href="https://www.delta.com/us/en/need-help/overview">Delta Air Lines' official Help Center</a>.</p><nav style="display:flex;flex-wrap:wrap;gap:18px"><a href="/contact">Contact</a><a href="/terms">Terms</a><a href="/privacy-policy">Privacy</a><a href="/refund-policy">Refunds</a></nav></div></section></main></div>`;
    return html.replace(rootRe, shell);
  }

  if (page.paidCallLanding) {
    const shell = `<div id="root"><main data-paid-call-prerender="true" style="min-height:100vh;background:linear-gradient(135deg,#fff 0%,#fff6f8 65%,#fbe7ed 100%);color:#1f1720;font-family:Inter,Arial,sans-serif"><header style="background:#fff;border-bottom:1px solid #eadde2"><div style="max-width:1120px;margin:0 auto;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:16px"><strong style="font-size:20px">FareTransit</strong><a href="${SUPPORT_PHONE_HREF}" style="color:#8b1538;font-weight:800;text-decoration:none">${SUPPORT_PHONE_DISPLAY}</a></div></header><section style="max-width:1120px;margin:0 auto;padding:54px 20px 64px"><p style="font-weight:800;text-transform:uppercase;letter-spacing:.13em;color:#8b1538;font-size:12px;margin:0 0 12px">Car Rental Booking Assistance</p><h1 style="max-width:780px;font-size:clamp(2.4rem,7vw,4.1rem);line-height:1.02;letter-spacing:-.045em;margin:0">${escapeHtml(page.h1)}</h1><p style="max-width:720px;font-size:1.12rem;line-height:1.65;color:#655c62;margin:20px 0 0">${escapeHtml(page.lead)}</p><p style="max-width:720px;margin:18px 0 0;padding:11px 13px;border:1px solid #edd6a2;background:#fff9e9;border-radius:10px;color:#6d5012"><strong>Need a car today?</strong> Call to check current availability.</p><a href="${SUPPORT_PHONE_HREF}" style="display:flex;align-items:center;justify-content:center;max-width:490px;min-height:76px;margin-top:24px;padding:14px 20px;border-radius:16px;background:#8b1538;color:#fff;text-decoration:none;font-size:1.2rem;font-weight:800">Call ${SUPPORT_PHONE_DISPLAY}</a><p style="font-size:13px;color:#655c62;margin:10px 0 0">Call Now to Check Rental Options</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 18px;max-width:780px;margin-top:26px;color:#41383e;font-weight:650"><span>✓ Airport &amp; city rentals</span><span>✓ One-way &amp; weekly rentals</span><span>✓ Economy, SUV &amp; premium options</span><span>✓ Human booking assistance</span></div><p style="max-width:720px;color:#746a70;font-size:12px;line-height:1.55;margin-top:24px">FareTransit is an independent travel reservation assistance service.</p></section></main></div>`;
    return html.replace(rootRe, shell);
  }

  const airportNav = page.airportCode
    ? `<a href="/car-rental/airport">Airport Car Rentals</a>`
    : '';
  const shell = `<div id="root"><main data-seo-prerender="true" style="min-height:60vh;padding:5rem 8%;background:#f8fafc;color:#0f172a;font-family:Inter,Arial,sans-serif"><p style="font-weight:800;text-transform:uppercase;letter-spacing:.12em;color:#8b1538">FareTransit</p><h1 style="max-width:900px;font-size:clamp(2.2rem,5vw,4.2rem);line-height:1.05;margin:.5rem 0 1rem">${escapeHtml(page.h1)}</h1><p style="max-width:860px;font-size:1.1rem;line-height:1.7;color:#475569">${escapeHtml(page.lead)}</p><nav aria-label="Travel services" style="display:flex;gap:1rem;flex-wrap:wrap;margin-top:1.5rem"><a href="/flights">Flights</a><a href="/hotels">Hotels</a><a href="/car-rentals">Car Rentals</a>${page.path === '/' ? '<a href="/about">About FareTransit</a><a href="/contact">Contact</a>' : ''}${airportNav}</nav></main></div>`;
  return html.replace(rootRe, shell);
}

// Use the same breadcrumb hierarchy as SeoRouteGuard for editorial routes.
function editorialStructuredData(page, canonicalUrl) {
  const parentPath = page.path.slice(0, page.path.lastIndexOf('/'));
  const parentPage = editorialMetadata.find(item => item.path === parentPath);
  const parentName = parentPath === '/flights' ? 'Flights' : parentPage?.pageName;
  const items = [{ name: 'Home', item: ORIGIN + '/' }];
  if (parentName) items.push({ name: parentName, item: ORIGIN + parentPath });
  items.push({ name: page.pageName, item: canonicalUrl });
  return [
    {
      '@context': 'https://schema.org',
      '@type': page.type === 'Article' ? 'WebPage' : (page.type || 'WebPage'),
      '@id': canonicalUrl + '#webpage',
      url: canonicalUrl,
      name: page.pageName,
      description: page.description,
      isPartOf: { '@id': ORIGIN + '/#website' },
      about: { '@id': ORIGIN + '/#organization' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })),
    },
  ];
}

function addEditorialStructuredData(html, page, canonicalUrl) {
  // Mark these scripts as Helmet-managed so SPA navigation replaces rather than
  // retaining the previous page's metadata. Escape '<' to prevent script termination.
  const scripts = editorialStructuredData(page, canonicalUrl)
    .map(data => '<script type="application/ld+json" data-rh="true" data-seo-editorial-schema="true">' +
      JSON.stringify(data).replace(/</g, '\\u003c') + '</script>').join('\n');
  return html.replace('</head>', () => scripts + '\n</head>');
}

function verifyEditorialOutput(html, page, canonicalUrl) {
  const assert = require('node:assert/strict');
  assert.equal((html.match(/<link[^>]*rel=["']canonical["'][^>]*>/gi) || []).length, 1, page.path + ': canonical count');
  const canonical = html.match(/<link[^>]*rel=["']canonical["'][^>]*>/i)?.[0] || '';
  assert.ok(canonical.includes('href="' + canonicalUrl + '"') && canonical.includes('data-rh="true"'), page.path + ': canonical URL or ownership');
  for (const name of ['robots', 'googlebot']) {
    const tags = [...html.matchAll(new RegExp('<meta[^>]*name=["\\\']' + name + '["\\\'][^>]*>', 'gi'))].map(match => match[0]);
    assert.equal(tags.length, 1, page.path + ': ' + name + ' count');
    assert.ok(tags[0].includes('content="index, follow,') && tags[0].includes('data-rh="true"'), page.path + ': ' + name + ' directives or ownership');
  }
  assert.ok(html.includes('<h1>' + escapeHtml(page.h1) + '</h1>'), page.path + ': missing heading');
  assert.ok(html.includes('data-seo-editorial-prerender="true"'), page.path + ': missing prerender');
  const schemas = [...html.matchAll(/<script[^>]*data-seo-editorial-schema="true"[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.deepEqual(schemas, editorialStructuredData(page, canonicalUrl), page.path + ': structured data');
}

function renderPage(template, page) {
  const canonicalUrl = page.path === '/' ? `${ORIGIN}/` : `${ORIGIN}${page.path}`;
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(page.title)}</title>`);
  html = replaceOrInsertMeta(html, 'name', 'description', page.description);
  html = replaceOrInsertMeta(html, 'property', 'og:title', page.title);
  html = replaceOrInsertMeta(html, 'property', 'og:description', page.description);
  html = replaceOrInsertMeta(html, 'property', 'og:url', canonicalUrl);
  html = replaceOrInsertMeta(html, 'name', 'twitter:title', page.title);
  html = replaceOrInsertMeta(html, 'name', 'twitter:description', page.description);
  html = replaceOrInsertMeta(
    html,
    'name',
    'robots',
    page.indexable === false
      ? 'noindex, follow, noarchive'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  html = replaceOrInsertMeta(
    html,
    'name',
    'googlebot',
    page.indexable === false
      ? 'noindex, follow, noarchive'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  html = setCanonical(html, canonicalUrl);
  html = setRootShell(html, page);
  {
    // CRA's template is not server-rendered by Helmet. Mark the route-specific
    // tags as managed so navigation to another route cannot keep stale canonicals
    // or duplicate index/noindex directives.
    html = html.replace(/<meta\b[^>]*>/gi, tag => {
      if (!/(?:name=["'](?:description|robots|googlebot|twitter:title|twitter:description|twitter:card|twitter:image)["']|property=["']og:(?:title|description|url|type|image)["'])/i.test(tag)) return tag;
      return /\bdata-rh=/.test(tag) ? tag : tag.replace(/<meta/i, '<meta data-rh="true"');
    });
    html = html.replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, tag =>
      /\bdata-rh=/.test(tag) ? tag : tag.replace(/<link/i, '<link data-rh="true"'));
    if (page.editorial) {
      html = addEditorialStructuredData(html, page, canonicalUrl);
      verifyEditorialOutput(html, page, canonicalUrl);
    }
  }
  return html;
}

if (!fs.existsSync(INDEX_FILE)) {
  console.error('SEO prerender failed: build/index.html was not found.');
  process.exit(1);
}

const template = fs.readFileSync(INDEX_FILE, 'utf8');

for (const page of pages) {
  const html = renderPage(template, page);
  if (page.path === '/') {
    fs.writeFileSync(INDEX_FILE, html);
    continue;
  }

  const outputDir = path.join(BUILD_DIR, page.path.replace(/^\//, ''));
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'index.html'), html);
}

console.log(`Prerender complete for ${pages.length} SEO and paid landing routes.`);


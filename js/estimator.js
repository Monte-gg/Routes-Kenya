// Routes Kenya — Layer 2 Free Kenya-Wide Point A -> Point B Fare Estimator
// Uses free OpenStreetMap Nominatim geocoding + free OSRM driving distance routing
// with localStorage caching and Haversine × 1.28 offline/fallback protection.

const GEOCODE_CACHE_KEY = 'rk_geocode_cache_v1';
let lastNominatimCall = 0;

// Built-in offline fallback coordinates for major Kenyan towns/estates
// (Only used if Nominatim is unreachable or user is offline)
const KENYA_FALLBACK_PLACES = {
  nairobi: { name: 'Nairobi CBD', lat: -1.2864, lng: 36.8172 },
  'nairobi cbd': { name: 'Nairobi CBD', lat: -1.2864, lng: 36.8172 },
  cbd: { name: 'Nairobi CBD', lat: -1.2864, lng: 36.8172 },
  ruiru: { name: 'Ruiru', lat: -1.1486, lng: 36.9606 },
  thika: { name: 'Thika', lat: -1.0332, lng: 37.0693 },
  juja: { name: 'Juja', lat: -1.1026, lng: 37.0144 },
  nakuru: { name: 'Nakuru', lat: -0.3031, lng: 36.0800 },
  naivasha: { name: 'Naivasha', lat: -0.7172, lng: 36.4310 },
  mombasa: { name: 'Mombasa', lat: -4.0435, lng: 39.6682 },
  kisumu: { name: 'Kisumu', lat: -0.0917, lng: 34.7680 },
  eldoret: { name: 'Eldoret', lat: 0.5143, lng: 35.2698 },
  rongai: { name: 'Ongata Rongai', lat: -1.3939, lng: 36.7443 },
  'ongata rongai': { name: 'Ongata Rongai', lat: -1.3939, lng: 36.7443 },
  ngong: { name: 'Ngong', lat: -1.3618, lng: 36.6566 },
  kitengela: { name: 'Kitengela', lat: -1.4746, lng: 36.9600 },
  syokimau: { name: 'Syokimau', lat: -1.3688, lng: 36.9293 },
  machakos: { name: 'Machakos', lat: -1.5177, lng: 37.2634 },
  kiambu: { name: 'Kiambu', lat: -1.1714, lng: 36.8356 },
  limuru: { name: 'Limuru', lat: -1.1069, lng: 36.6426 },
  nyeri: { name: 'Nyeri', lat: -0.4167, lng: 36.9500 },
  karen: { name: 'Karen', lat: -1.3197, lng: 36.7061 },
  kasarani: { name: 'Kasarani', lat: -1.2210, lng: 36.8965 },
  roysambu: { name: 'Roysambu', lat: -1.2185, lng: 36.8869 },
  githurai: { name: 'Githurai 45', lat: -1.2044, lng: 36.9168 },
  embakasi: { name: 'Embakasi', lat: -1.3228, lng: 36.9154 },
  utawala: { name: 'Utawala', lat: -1.2814, lng: 36.9675 },
  donholm: { name: 'Donholm', lat: -1.2966, lng: 36.8864 },
  buruburu: { name: 'Buruburu', lat: -1.2841, lng: 36.8794 },
  kilimani: { name: 'Kilimani', lat: -1.2921, lng: 36.7878 },
  lavington: { name: 'Lavington', lat: -1.2797, lng: 36.7662 },
  mlolongo: { name: 'Mlolongo', lat: -1.3905, lng: 36.9426 },
  'athi river': { name: 'Athi River', lat: -1.4563, lng: 36.9783 },
  kikuyu: { name: 'Kikuyu Town', lat: -1.2464, lng: 36.6632 },
  westlands: { name: 'Westlands', lat: -1.2647, lng: 36.8019 },
  kangemi: { name: 'Kangemi', lat: -1.2633, lng: 36.7486 },
  uthiru: { name: 'Uthiru', lat: -1.2564, lng: 36.7212 },
  rungiri: { name: 'Rungiri', lat: -1.2495, lng: 36.6878 },
  gitaru: { name: 'Gitaru', lat: -1.2512, lng: 36.7008 },
};

function readGeocodeCache() {
  try {
    return JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeGeocodeCache(cache) {
  try {
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeQuery(str) {
  return String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanDisplayName(rawName, fallbackQuery) {
  if (!rawName) return fallbackQuery;
  const parts = rawName.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}, ${parts[1]}`;
  }
  return parts[0] || fallbackQuery;
}

/**
 * Geocode a Kenyan place via free Nominatim API with localStorage cache
 * and 1 req/sec polite throttling.
 */
export async function geocodeKenyaPlace(query) {
  const key = normalizeQuery(query);
  if (!key || key.length < 2) return null;

  const cache = readGeocodeCache();
  if (cache[key]) {
    return cache[key];
  }

  // Respect Nominatim's 1 req/sec guideline
  const elapsed = Date.now() - lastNominatimCall;
  if (lastNominatimCall > 0 && elapsed < 1050) {
    await sleep(1050 - elapsed);
  }

  try {
    lastNominatimCall = Date.now();
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=ke&limit=1&q=${encodeURIComponent(query)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const hit = data[0];
        const place = {
          name: cleanDisplayName(hit.display_name, query.trim()),
          shortName: (hit.display_name || query).split(',')[0].trim(),
          lat: parseFloat(hit.lat),
          lng: parseFloat(hit.lon),
          source: 'nominatim',
        };
        cache[key] = place;
        writeGeocodeCache(cache);
        return place;
      }
      // Nominatim returned empty results — check if it's a known Kenyan town alias
      if (KENYA_FALLBACK_PLACES[key]) {
        const fb = KENYA_FALLBACK_PLACES[key];
        return { ...fb, shortName: fb.name, source: 'fallback' };
      }
      return null;
    }
  } catch {
    // Offline or network blocked -> use offline Kenyan place dictionary if available
  }

  if (KENYA_FALLBACK_PLACES[key]) {
    const fb = KENYA_FALLBACK_PLACES[key];
    return { ...fb, shortName: fb.name, source: 'fallback' };
  }
  return null;
}

/**
 * Haversine straight-line distance in kilometers.
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Query free OSRM driving route for real road distance, duration, and Leaflet polyline.
 * Falls back to Haversine × 1.28 road factor if OSRM is unreachable.
 */
export async function fetchRoadRoute(pointA, pointB) {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${pointA.lng},${pointA.lat};${pointB.lng},${pointB.lat}?overview=simplified&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const best = data.routes[0];
        const km = Math.max(0.5, best.distance / 1000);
        const durationMins = Math.max(5, Math.round(best.duration / 60));
        const polyline = Array.isArray(best.geometry?.coordinates)
          ? best.geometry.coordinates.map(([lng, lat]) => [lat, lng])
          : [
              [pointA.lat, pointA.lng],
              [pointB.lat, pointB.lng],
            ];
        return { km, durationMins, polyline, routingSource: 'osrm' };
      }
    }
  } catch {
    // Fall back to Haversine × 1.28
  }

  const straightKm = haversineKm(pointA.lat, pointA.lng, pointB.lat, pointB.lng);
  const km = Math.max(1, straightKm * 1.28);
  const avgSpeedKmh = km > 80 ? 60 : km > 25 ? 45 : 28;
  const durationMins = Math.max(8, Math.round((km / avgSpeedKmh) * 60));
  return {
    km,
    durationMins,
    polyline: [
      [pointA.lat, pointA.lng],
      [pointB.lat, pointB.lng],
    ],
    routingSource: 'haversine',
  };
}

/**
 * Kenyan Matatu Distance Fare Formula (exact bands from spec, rounded to nearest KES 10).
 */
export function calculateKenyaDistanceFares(km) {
  let offPeakRaw;
  let peakMult;
  let rainMult;
  let bandLabel;

  if (km <= 5) {
    offPeakRaw = Math.max(30, 20 + km * 6);
    peakMult = 1.3;
    rainMult = 1.5;
    bandLabel = 'Short urban hop';
  } else if (km <= 25) {
    offPeakRaw = 40 + km * 3.8;
    peakMult = 1.35;
    rainMult = 1.55;
    bandLabel = 'Metro / estate';
  } else if (km <= 80) {
    offPeakRaw = 70 + km * 2.8;
    peakMult = 1.25;
    rainMult = 1.4;
    bandLabel = 'Peri-urban';
  } else {
    offPeakRaw = 120 + km * 2.4;
    peakMult = 1.15;
    rainMult = 1.25;
    bandLabel = 'Inter-town';
  }

  const round10 = (v) => Math.max(20, Math.round(v / 10) * 10);

  return {
    fares: {
      offPeak: round10(offPeakRaw),
      peak: round10(offPeakRaw * peakMult),
      rain: round10(offPeakRaw * rainMult),
    },
    bandLabel,
  };
}

/**
 * Kenyan Boda Boda (Motorcycle) Distance Fare Formula (rounded to nearest KES 10).
 */
export function calculateBodaBodaFares(km) {
  let offPeakRaw;
  let peakMult = 1.2;
  let rainMult = 1.45;
  let bandLabel;

  if (km <= 2) {
    offPeakRaw = 50;
    bandLabel = 'Short Boda hop';
  } else if (km <= 15) {
    offPeakRaw = 40 + km * 28;
    bandLabel = 'Urban Boda Boda';
  } else {
    offPeakRaw = 80 + km * 22;
    rainMult = 1.4;
    bandLabel = 'Peri-urban Boda Boda';
  }

  const round10 = (v) => Math.max(50, Math.round(v / 10) * 10);

  return {
    fares: {
      offPeak: round10(offPeakRaw),
      peak: round10(offPeakRaw * peakMult),
      rain: round10(offPeakRaw * rainMult),
    },
    bandLabel,
  };
}

/**
 * Build a Boda Boda (Motorcycle) option card for any origin -> destination pair.
 * For long inter-county journeys (> 60 km), provides a First-Mile Stage Connector Boda option.
 */
export function buildBodaBodaOption(pointA, pointB, kmOverride = null, polylineOverride = null) {
  const straightKm = haversineKm(pointA.lat, pointA.lng, pointB.lat, pointB.lng);
  const rawKm = kmOverride != null ? kmOverride : Math.max(0.8, straightKm * 1.24);
  const isLongConnector = rawKm > 60;
  const effectiveKm = isLongConnector ? 3.0 : rawKm;
  const roundedKm = effectiveKm < 10 ? Number(effectiveKm.toFixed(1)) : Math.round(effectiveKm);

  const { fares, bandLabel } = calculateBodaBodaFares(effectiveKm);
  // Boda bodas weave through urban traffic ~35% faster than matatus
  const durationMins = Math.max(4, Math.round((effectiveKm / 30) * 60));

  const fromName = pointA.name || pointA.shortName || 'Origin';
  const toName = isLongConnector ? `${fromName} Bus Park` : (pointB.name || pointB.shortName || 'Destination');

  const id = `boda-${normalizeQuery(fromName).replace(/[^a-z0-9]+/g, '-')}-to-${normalizeQuery(toName).replace(/[^a-z0-9]+/g, '-')}`;

  const conditionFares = {};
  ['offPeak', 'peak', 'rain'].forEach((cond) => {
    conditionFares[cond] = {
      fare: fares[cond],
      isVerified: false,
      freshnessLabel: isLongConnector
        ? `Stage Boda · ~${roundedKm} km`
        : `Boda Est. · ~${roundedKm} km`,
      latestTimestamp: null,
      reportCount: 0,
      trafficTag: null,
    };
  });

  return {
    id,
    routeId: id,
    vehicleType: 'boda',
    isBoda: true,
    isEstimate: true,
    isCommunityVerified: false,
    isTransfer: false,
    direction: 'inbound',
    routeNumber: 'BODA',
    sacco: isLongConnector ? 'Boda Boda (Stage Connector)' : 'Boda Boda (Motorcycle)',
    fromName,
    toName: isLongConnector ? `${pointB.name || pointB.shortName} (via Bus Park)` : toName,
    fromStageId: pointA.id || null,
    toStageId: pointB.id || null,
    fromCoords: { lat: pointA.lat, lng: pointA.lng },
    toCoords: { lat: pointB.lat, lng: pointB.lng },
    distanceKm: roundedKm,
    durationMins,
    bandLabel,
    routingSource: 'boda',
    polyline:
      !isLongConnector && Array.isArray(polylineOverride) && polylineOverride.length >= 2
        ? polylineOverride
        : [
            [pointA.lat, pointA.lng],
            [pointB.lat, pointB.lng],
          ],
    fares,
    conditionFares,
    boardingLandmark: isLongConnector
      ? `Nearest Boda Boda shade at ${fromName} to connect quickly to the main inter-county bus park (~3 km).`
      : `Nearest Boda Boda shade at ${fromName} · Direct door-to-door motorcycle ride (~${durationMins} min, beats traffic). Always wear a helmet.`,
    firstMatatu: '24/7 (Day & Night)',
    lastMatatu: '24/7 (Higher at night)',
    reliabilityTag: isLongConnector
      ? `First-mile to stage · ~${durationMins} min`
      : `Fastest · ~${durationMins} min`,
    stops: [
      { id: 'boda-pickup', name: `${fromName} (Boda Shade)`, role: 'pickup', lat: pointA.lat, lng: pointA.lng },
      { id: 'boda-dropoff', name: pointB.name || pointB.shortName, role: 'dropoff', lat: pointB.lat, lng: pointB.lng },
    ],
  };
}

/**
 * End-to-end Layer 2 estimation pipeline for any two Kenyan locations.
 * Accepts optional pre-resolved pointA/pointB (e.g., if one end is a seeded stage).
 */
export async function estimateKenyaWideTrip(fromQuery, toQuery, seededFrom = null, seededTo = null) {
  const pointA = seededFrom
    ? { name: seededFrom.name, shortName: seededFrom.name, lat: seededFrom.lat, lng: seededFrom.lng, source: 'seeded' }
    : await geocodeKenyaPlace(fromQuery);

  if (!pointA) return null;

  const pointB = seededTo
    ? { name: seededTo.name, shortName: seededTo.name, lat: seededTo.lat, lng: seededTo.lng, source: 'seeded' }
    : await geocodeKenyaPlace(toQuery);

  if (!pointB) return null;

  const road = await fetchRoadRoute(pointA, pointB);
  const { fares, bandLabel } = calculateKenyaDistanceFares(road.km);
  const roundedKm = road.km < 10 ? Number(road.km.toFixed(1)) : Math.round(road.km);

  const pairId = `est-${normalizeQuery(pointA.shortName).replace(/[^a-z0-9]+/g, '-')}-to-${normalizeQuery(pointB.shortName).replace(/[^a-z0-9]+/g, '-')}`;

  return {
    id: pairId,
    isEstimate: true,
    isCommunityVerified: false,
    isTransfer: false,
    routeNumber: 'EST',
    sacco: 'Kenya-Wide Estimate',
    fromName: pointA.shortName || fromQuery.trim(),
    toName: pointB.shortName || toQuery.trim(),
    fromDisplay: pointA.name,
    toDisplay: pointB.name,
    fromCoords: { lat: pointA.lat, lng: pointA.lng },
    toCoords: { lat: pointB.lat, lng: pointB.lng },
    distanceKm: roundedKm,
    durationMins: road.durationMins,
    bandLabel,
    routingSource: road.routingSource,
    polyline: road.polyline,
    fares,
    boardingLandmark: `Main matatu stage at ${pointA.shortName || fromQuery.trim()} heading toward ${pointB.shortName || toQuery.trim()}`,
    firstMatatu: '05:30 AM (est.)',
    lastMatatu: '09:30 PM (est.)',
    reliabilityTag: `${bandLabel} · ~${road.durationMins} min`,
    stops: [
      {
        id: 'est-origin',
        name: pointA.shortName || fromQuery.trim(),
        role: 'pickup',
        lat: pointA.lat,
        lng: pointA.lng,
      },
      {
        id: 'est-dest',
        name: pointB.shortName || toQuery.trim(),
        role: 'dropoff',
        lat: pointB.lat,
        lng: pointB.lng,
      },
    ],
  };
}

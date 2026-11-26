// Routes Kenya — Data Layer, Bidirectional Router, 3-Layer Fare Engine & localStorage State
// All data access is isolated here so Supabase can be plugged in later without rewriting UI.

import { STAGES, ROUTES, SEED_NOTIFICATIONS, KENYA_COUNTIES, ALL_KENYA_SACCOS } from '../data/corridor-data.js';
import { estimateKenyaWideTrip, buildBodaBodaOption } from './estimator.js';

const KEYS = {
  THEME: 'rk_theme',
  SETTINGS: 'rk_settings',
  PROFILE: 'rk_profile',
  SAVED: 'rk_saved_routes',
  RECENTS: 'rk_recent_searches',
  REPORTS: 'rk_fare_reports',
  RATE_LIMITS: 'rk_rate_limits',
  COMMUNITY_ROUTES: 'rk_community_routes',
  SUGGESTIONS: 'rk_suggestions',
  FLAGS: 'rk_flags',
  NOTIFICATIONS: 'rk_notifications',
  VEHICLE_PINS: 'rk_vehicle_pins',
  MARKET_FARES: 'rk_market_fares',
};

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const RATE_LIMIT_MS = 5 * 60 * 1000; // 5 minutes per route per device

const DEFAULT_SETTINGS = {
  theme: 'light', // 'light' | 'dark' | 'system'
  defaultCondition: 'offPeak', // 'offPeak' | 'peak' | 'rain'
  defaultSort: 'cheapest', // 'cheapest' | 'direct'
  currency: 'KES',
  fareAlerts: true,
  rainAlerts: true,
};

const DEFAULT_PROFILE = {
  name: 'Commuter',
  homeStageId: 'kikuyu-town',
  workStageId: 'cbd-odeon',
  activity: [],
};

const DEFAULT_MARKET_FARES = {
  mode: 'normal', // 'hike' | 'normal' | 'fall'
  percent: 0,     // e.g. +20, 0, -15
  reason: 'Standard current fares',
  updatedAt: Date.now(),
};

export function getMarketFareState() {
  const stored = readJSON(KEYS.MARKET_FARES, DEFAULT_MARKET_FARES);
  return { ...DEFAULT_MARKET_FARES, ...stored };
}

export function setMarketFareState({ mode = 'normal', percent = 0, reason = '' }) {
  const clamped = Math.max(-50, Math.min(100, Math.round(Number(percent) || 0)));
  const resolvedMode = clamped > 0 ? 'hike' : clamped < 0 ? 'fall' : 'normal';
  const next = {
    mode: resolvedMode,
    percent: clamped,
    reason:
      reason.trim() ||
      (resolvedMode === 'hike'
        ? `Market fare hike (+${clamped}%)`
        : resolvedMode === 'fall'
        ? `Market fare drop (${clamped}%)`
        : 'Standard current fares'),
    updatedAt: Date.now(),
  };
  writeJSON(KEYS.MARKET_FARES, next);

  const settings = getSettings();
  if (settings.fareAlerts) {
    addNotification({
      category: 'fares',
      title:
        resolvedMode === 'hike'
          ? `Fare hike active (+${clamped}%)`
          : resolvedMode === 'fall'
          ? `Fare drop active (${clamped}%)`
          : 'Fares returned to normal',
      body: `All platform matatu, bus, and boda boda fares have been updated to follow current rates (${next.reason}).`,
      routeRef: null,
    });
  }
  logActivity(
    resolvedMode === 'hike'
      ? `Platform fares adjusted: Hike +${clamped}%`
      : resolvedMode === 'fall'
      ? `Platform fares adjusted: Drop ${clamped}%`
      : 'Platform fares reset to Normal (0%)'
  );
  return next;
}

export function applyMarketAdjustment(baseFare, minFare = 20) {
  const market = getMarketFareState();
  if (!market.percent) return baseFare;
  const adjusted = baseFare * (1 + market.percent / 100);
  return Math.max(minFare, Math.round(adjusted / 10) * 10);
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return typeof fallback === 'function' ? fallback() : structuredClone(fallback);
    return JSON.parse(raw);
  } catch {
    return typeof fallback === 'function' ? fallback() : structuredClone(fallback);
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or restricted
  }
}

export function getStages() {
  return STAGES;
}

export function getStageById(id) {
  return STAGES.find((s) => s.id === id) || null;
}

export function getCounties() {
  return KENYA_COUNTIES;
}

export function getSaccos() {
  return [...new Set([...ALL_KENYA_SACCOS, ...ROUTES.map((r) => r.sacco)])].sort();
}

export function formatConditionLabel(condition) {
  if (condition === 'peak') return 'Peak';
  if (condition === 'rain') return 'Rain / Night';
  return 'Off-Peak';
}

export function formatTimeAgo(timestamp) {
  const diffMs = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// ---------------------------------------------------------------------------
// Stage Resolution (Autocomplete + Fuzzy Match)
// ---------------------------------------------------------------------------
export function resolveStage(input) {
  const q = String(input || '').trim().toLowerCase();
  if (!q) return null;

  // Exact id or exact name
  let found = STAGES.find(
    (s) => s.id === q || s.name.toLowerCase() === q
  );
  if (found) return found;

  // Exact alias
  found = STAGES.find((s) =>
    (s.aliases || []).some((a) => a.toLowerCase() === q)
  );
  if (found) return found;

  // Starts-with or contains match (only for queries >= 3 chars to avoid false hits)
  if (q.length >= 3) {
    found = STAGES.find(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.aliases || []).some((a) => a.toLowerCase().includes(q))
    );
    if (found) return found;
  }
  return null;
}

export function filterStages(query, countyFilter = 'all') {
  const q = String(query || '').trim().toLowerCase();
  let pool = STAGES;
  if (countyFilter && countyFilter !== 'all') {
    pool = pool.filter((s) => (s.county || '').toLowerCase() === countyFilter.toLowerCase());
  }
  if (!q) return pool;
  return pool.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      (s.county || '').toLowerCase().includes(q) ||
      s.corridor.toLowerCase().includes(q) ||
      (s.aliases || []).some((a) => a.toLowerCase().includes(q))
  );
}

// ---------------------------------------------------------------------------
// Median Fare Engine (Layer 1)
// ---------------------------------------------------------------------------
function getUserReportsMap() {
  return readJSON(KEYS.REPORTS, {});
}

export function getReportsForRoute(routeId) {
  const seeded = ROUTES.find((r) => r.id === routeId)?.fareReports || [];
  const local = getUserReportsMap()[routeId] || [];
  return [...local, ...seeded].sort((a, b) => b.timestamp - a.timestamp);
}

function computeMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function getLiveFareForRoute(route, condition) {
  const cutoff = Date.now() - SIX_HOURS_MS;
  const baseFare = route.fares[condition] ?? route.fares.offPeak;
  const market = getMarketFareState();
  const marketAdjustedBase = applyMarketAdjustment(baseFare);

  const allReports = getReportsForRoute(route.id).filter(
    (rep) => rep.condition === condition && rep.timestamp >= cutoff
  );

  // Separate commuter-submitted reports made AFTER the latest market adjustment
  const userLocalReports = (getUserReportsMap()[route.id] || []).filter(
    (rep) => rep.condition === condition && rep.timestamp >= cutoff
  );

  // If a commuter reported a newer fare after the last market change, follow the latest 3 reports closely
  const recentWindow =
    userLocalReports.length > 0 && userLocalReports[0].timestamp >= (market.updatedAt || 0)
      ? userLocalReports.slice(0, 3)
      : allReports.slice(0, 5);

  if (recentWindow.length > 0 && (userLocalReports.length > 0 || market.percent === 0)) {
    const rawMedian = computeMedian(recentWindow.map((r) => Number(r.amount)));
    // If no user report came after a market change, adjust seeded report median by market %
    const effectiveFare =
      userLocalReports.length > 0 && userLocalReports[0].timestamp >= (market.updatedAt || 0)
        ? rawMedian
        : applyMarketAdjustment(rawMedian);
    const newest = recentWindow[0];
    const delta = effectiveFare - baseFare;
    const trend = delta > 0 ? 'hike' : delta < 0 ? 'fall' : 'steady';

    return {
      fare: effectiveFare,
      baselineFare: baseFare,
      delta,
      trend,
      isVerified: true,
      freshnessLabel: `Verified ${formatTimeAgo(newest.timestamp)}`,
      latestTimestamp: newest.timestamp,
      reportCount: recentWindow.length,
      trafficTag: newest.trafficTag || null,
    };
  }

  const delta = marketAdjustedBase - baseFare;
  const trend = delta > 0 ? 'hike' : delta < 0 ? 'fall' : 'steady';

  return {
    fare: marketAdjustedBase,
    baselineFare: baseFare,
    delta,
    trend,
    isVerified: market.percent !== 0,
    freshnessLabel:
      market.percent > 0
        ? `Live Hike (+${market.percent}%)`
        : market.percent < 0
        ? `Live Drop (${market.percent}%)`
        : 'Baseline',
    latestTimestamp: market.percent !== 0 ? market.updatedAt : null,
    reportCount: 0,
    trafficTag: null,
  };
}

export function getAllConditionFaresForRoute(route) {
  return {
    offPeak: getLiveFareForRoute(route, 'offPeak'),
    peak: getLiveFareForRoute(route, 'peak'),
    rain: getLiveFareForRoute(route, 'rain'),
  };
}

// ---------------------------------------------------------------------------
// Community Upgraded Routes (Layer 3)
// ---------------------------------------------------------------------------
function normalizePairKey(fromName, toName) {
  const a = String(fromName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const b = String(toName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${a}__${b}`;
}

export function getCommunityRoutes() {
  return readJSON(KEYS.COMMUNITY_ROUTES, {});
}

function findCommunityRoute(fromText, toText) {
  const map = getCommunityRoutes();
  const forwardKey = normalizePairKey(fromText, toText);
  if (map[forwardKey]) {
    return { record: map[forwardKey], reversed: false };
  }
  const reverseKey = normalizePairKey(toText, fromText);
  if (map[reverseKey]) {
    return { record: map[reverseKey], reversed: true };
  }
  return null;
}

function buildCommunityResultCard(record, reversed) {
  const fromName = reversed ? record.toName : record.fromName;
  const toName = reversed ? record.fromName : record.toName;
  const fromCoords = reversed ? record.toCoords : record.fromCoords;
  const toCoords = reversed ? record.fromCoords : record.toCoords;
  const polyline = reversed && Array.isArray(record.polyline)
    ? [...record.polyline].reverse()
    : record.polyline;

  const conditionFares = getAllConditionFaresForRoute({
    id: record.id,
    fares: record.fares,
  });

  // Ensure freshness reflects Community Verified
  ['offPeak', 'peak', 'rain'].forEach((cond) => {
    if (!conditionFares[cond].isVerified && record.updatedAt) {
      conditionFares[cond].isVerified = true;
      conditionFares[cond].freshnessLabel = `Community Verified · ${formatTimeAgo(record.updatedAt)}`;
    }
  });

  return {
    id: record.id,
    routeId: record.id,
    isEstimate: false,
    isCommunityVerified: true,
    isTransfer: false,
    direction: reversed ? 'outbound' : 'inbound',
    routeNumber: record.routeNumber || 'VER',
    sacco: record.sacco || 'Community Verified',
    fromName,
    toName,
    fromStageId: null,
    toStageId: null,
    fromCoords,
    toCoords,
    distanceKm: record.distanceKm,
    durationMins: record.durationMins,
    polyline,
    boardingLandmark: reversed
      ? `Main matatu stage at ${fromName} heading to ${toName}`
      : record.boardingLandmark || `Main matatu stage at ${fromName} heading to ${toName}`,
    firstMatatu: record.firstMatatu || '05:30 AM',
    lastMatatu: record.lastMatatu || '09:30 PM',
    reliabilityTag: `Community Verified · ~${record.distanceKm} km`,
    conditionFares,
    stops: [
      { id: 'comm-origin', name: fromName, role: 'pickup', lat: fromCoords.lat, lng: fromCoords.lng },
      { id: 'comm-dest', name: toName, role: 'dropoff', lat: toCoords.lat, lng: toCoords.lng },
    ],
  };
}

// ---------------------------------------------------------------------------
// Bidirectional Direct + 1-Transfer Matcher (Layer 1)
// ---------------------------------------------------------------------------
function buildDirectRouteCard(route, fromStage, toStage) {
  const fromIdx = route.stopIds.indexOf(fromStage.id);
  const toIdx = route.stopIds.indexOf(toStage.id);
  const isInbound = fromIdx < toIdx;
  const slicedIds = isInbound
    ? route.stopIds.slice(fromIdx, toIdx + 1)
    : route.stopIds.slice(toIdx, fromIdx + 1).reverse();

  const stops = slicedIds
    .map((sid, idx) => {
      const st = getStageById(sid);
      if (!st) return null;
      return {
        id: st.id,
        name: st.name,
        lat: st.lat,
        lng: st.lng,
        role: idx === 0 ? 'pickup' : idx === slicedIds.length - 1 ? 'dropoff' : 'stop',
      };
    })
    .filter(Boolean);

  const boardingLandmark = isInbound
    ? fromStage.landmarkInbound
    : fromStage.landmarkOutbound;

  const conditionFares = getAllConditionFaresForRoute(route);

  return {
    id: `${route.id}__${fromStage.id}__${toStage.id}`,
    routeId: route.id,
    isEstimate: false,
    isCommunityVerified: false,
    isTransfer: false,
    direction: isInbound ? 'inbound' : 'outbound',
    routeNumber: route.routeNumber,
    sacco: route.sacco,
    fromStageId: fromStage.id,
    toStageId: toStage.id,
    fromName: fromStage.name,
    toName: toStage.name,
    boardingLandmark,
    firstMatatu: route.firstMatatu,
    lastMatatu: route.lastMatatu,
    reliabilityTag: route.reliabilityTag,
    conditionFares,
    stops,
    polyline: stops.map((s) => [s.lat, s.lng]),
  };
}

function buildTransferRouteCard(leg1Route, leg2Route, fromStage, transferStage, toStage) {
  const leg1 = buildDirectRouteCard(leg1Route, fromStage, transferStage);
  const leg2 = buildDirectRouteCard(leg2Route, transferStage, toStage);

  const conditionFares = {};
  ['offPeak', 'peak', 'rain'].forEach((cond) => {
    const f1 = leg1.conditionFares[cond];
    const f2 = leg2.conditionFares[cond];
    const verified = f1.isVerified || f2.isVerified;
    const newestTs = Math.max(f1.latestTimestamp || 0, f2.latestTimestamp || 0) || null;
    const combinedFare = f1.fare + f2.fare;
    const combinedBase = (f1.baselineFare || f1.fare) + (f2.baselineFare || f2.fare);
    const delta = combinedFare - combinedBase;
    conditionFares[cond] = {
      fare: combinedFare,
      baselineFare: combinedBase,
      delta,
      trend: delta > 0 ? 'hike' : delta < 0 ? 'fall' : 'steady',
      isVerified: verified,
      freshnessLabel: verified && newestTs ? `Verified ${formatTimeAgo(newestTs)}` : 'Baseline',
      latestTimestamp: newestTs,
      reportCount: f1.reportCount + f2.reportCount,
      trafficTag: f1.trafficTag || f2.trafficTag || null,
    };
  });

  const combinedStops = [
    ...leg1.stops.slice(0, -1),
    {
      id: transferStage.id,
      name: `${transferStage.name} (Transfer)`,
      lat: transferStage.lat,
      lng: transferStage.lng,
      role: 'transfer',
    },
    ...leg2.stops.slice(1),
  ];

  return {
    id: `xfer__${leg1Route.id}__${leg2Route.id}__${fromStage.id}__${toStage.id}`,
    routeId: leg1Route.id,
    isEstimate: false,
    isCommunityVerified: false,
    isTransfer: true,
    transferStageName: transferStage.name,
    direction: leg1.direction,
    routeNumber: `${leg1Route.routeNumber} → ${leg2Route.routeNumber}`,
    sacco: `${leg1Route.sacco} + ${leg2Route.sacco}`,
    fromStageId: fromStage.id,
    toStageId: toStage.id,
    fromName: fromStage.name,
    toName: toStage.name,
    boardingLandmark: `${leg1.boardingLandmark} · Transfer at ${transferStage.name} to Route ${leg2Route.routeNumber} (${leg2Route.sacco})`,
    firstMatatu: leg1Route.firstMatatu,
    lastMatatu: leg2Route.lastMatatu,
    reliabilityTag: `1 Transfer · via ${transferStage.name}`,
    conditionFares,
    stops: combinedStops,
    polyline: combinedStops.map((s) => [s.lat, s.lng]),
    legs: [leg1, leg2],
  };
}

/**
 * Main 3-Layer Search Pipeline:
 * 1. Layer 1: Bidirectional seeded corridor routes (+ 1-transfer if < 2 direct matches)
 * 2. Layer 3: Community-verified upgraded routes in localStorage
 * 3. Layer 2: Free Kenya-Wide Point A -> Point B distance estimator (Nominatim + OSRM)
 */
function applyMarketToEstimateCard(card) {
  const minFare = card.isBoda ? 50 : 20;
  ['offPeak', 'peak', 'rain'].forEach((cond) => {
    const cf = card.conditionFares[cond];
    if (!cf) return;
    const base = cf.baselineFare ?? cf.fare;
    const adjusted = applyMarketAdjustment(base, minFare);
    const delta = adjusted - base;
    cf.baselineFare = base;
    cf.fare = adjusted;
    cf.delta = delta;
    cf.trend = delta > 0 ? 'hike' : delta < 0 ? 'fall' : 'steady';
  });
  return card;
}

export async function searchRoutes(fromInput, toInput) {
  const fromText = String(fromInput || '').trim();
  const toText = String(toInput || '').trim();
  if (!fromText || !toText) {
    return { results: [], layer: 'empty', fromText, toText };
  }

  const fromStage = resolveStage(fromText);
  const toStage = resolveStage(toText);

  // Layer 1: Both ends are known seeded stages and different
  if (fromStage && toStage && fromStage.id !== toStage.id) {
    const directMatches = [];
    for (const route of ROUTES) {
      if (route.stopIds.includes(fromStage.id) && route.stopIds.includes(toStage.id)) {
        directMatches.push(buildDirectRouteCard(route, fromStage, toStage));
      }
    }

    const transferMatches = [];
    if (directMatches.length < 2) {
      const fromRoutes = ROUTES.filter((r) => r.stopIds.includes(fromStage.id));
      const toRoutes = ROUTES.filter((r) => r.stopIds.includes(toStage.id));
      const seenPairs = new Set();

      for (const r1 of fromRoutes) {
        for (const r2 of toRoutes) {
          if (r1.id === r2.id) continue;
          const shared = r1.stopIds.filter(
            (sid) => sid !== fromStage.id && sid !== toStage.id && r2.stopIds.includes(sid)
          );
          if (shared.length > 0) {
            // Prefer Westlands or ABC Place or Kangemi as clean interchanges
            const preferredOrder = ['westlands', 'abc-place', 'kangemi', 'cbd-odeon', 'uthiru'];
            const bestInterchangeId =
              preferredOrder.find((id) => shared.includes(id)) || shared[0];
            const key = `${r1.routeNumber}-${r2.routeNumber}-${bestInterchangeId}`;
            if (!seenPairs.has(key)) {
              seenPairs.add(key);
              const transferStage = getStageById(bestInterchangeId);
              if (transferStage) {
                transferMatches.push(
                  buildTransferRouteCard(r1, r2, fromStage, transferStage, toStage)
                );
              }
            }
          }
          if (transferMatches.length >= 3) break;
        }
        if (transferMatches.length >= 3) break;
      }
    }

    if (directMatches.length > 0 || transferMatches.length > 0) {
      const bodaCard = applyMarketToEstimateCard(buildBodaBodaOption(fromStage, toStage));
      addRecentSearch({
        fromText: fromStage.name,
        toText: toStage.name,
        fromStageId: fromStage.id,
        toStageId: toStage.id,
      });
      return {
        results: [...directMatches, ...transferMatches, bodaCard],
        layer: 'verified',
        fromText: fromStage.name,
        toText: toStage.name,
      };
    }
  }

  // Layer 3: Check if commuters already upgraded this Point A -> Point B pair
  const commMatch = findCommunityRoute(fromText, toText);
  if (commMatch) {
    const card = buildCommunityResultCard(commMatch.record, commMatch.reversed);
    const bodaCard = applyMarketToEstimateCard(
      buildBodaBodaOption(
        { name: card.fromName, ...card.fromCoords },
        { name: card.toName, ...card.toCoords },
        card.distanceKm,
        card.polyline
      )
    );
    addRecentSearch({
      fromText: card.fromName,
      toText: card.toName,
      fromStageId: null,
      toStageId: null,
    });
    return {
      results: [card, bodaCard],
      layer: 'community',
      fromText: card.fromName,
      toText: card.toName,
    };
  }

  // Layer 2: Free Kenya-Wide Point A -> Point B Distance Fare Estimator
  const estimate = await estimateKenyaWideTrip(fromText, toText, fromStage, toStage);
  if (estimate) {
    const conditionFares = {};
    ['offPeak', 'peak', 'rain'].forEach((cond) => {
      const base = estimate.fares[cond];
      const adjusted = applyMarketAdjustment(base, 20);
      const delta = adjusted - base;
      conditionFares[cond] = {
        fare: adjusted,
        baselineFare: base,
        delta,
        trend: delta > 0 ? 'hike' : delta < 0 ? 'fall' : 'steady',
        isVerified: false,
        freshnessLabel: `Estimated · ~${estimate.distanceKm} km`,
        latestTimestamp: null,
        reportCount: 0,
        trafficTag: null,
      };
    });

    const card = {
      ...estimate,
      vehicleType: 'matatu',
      routeId: estimate.id,
      conditionFares,
    };

    const bodaCard = applyMarketToEstimateCard(
      buildBodaBodaOption(
        { name: card.fromName, ...card.fromCoords },
        { name: card.toName, ...card.toCoords },
        card.distanceKm,
        card.polyline
      )
    );

    addRecentSearch({
      fromText: card.fromName,
      toText: card.toName,
      fromStageId: fromStage ? fromStage.id : null,
      toStageId: toStage ? toStage.id : null,
    });

    return {
      results: [card, bodaCard],
      layer: 'estimated',
      fromText: card.fromName,
      toText: card.toName,
    };
  }

  return { results: [], layer: 'empty', fromText, toText };
}

/**
 * Rebuild a live route card by routeId + stageIds (used by notification tap-to-open
 * and after submitting a fare update).
 */
export function getRouteCardByRef(routeId, fromStageId, toStageId) {
  const route = ROUTES.find((r) => r.id === routeId);
  const fromStage = getStageById(fromStageId);
  const toStage = getStageById(toStageId);
  if (route && fromStage && toStage && route.stopIds.includes(fromStage.id) && route.stopIds.includes(toStage.id)) {
    return buildDirectRouteCard(route, fromStage, toStage);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fare Reporting, Confirmation, Rate Limiting & Layer 3 Upgrade
// ---------------------------------------------------------------------------
export function submitFareReport(routeCard, amountInput, condition, trafficTag = 'Smooth') {
  const amount = Math.round(Number(amountInput));
  if (!Number.isFinite(amount) || amount < 10 || amount > 2500) {
    return {
      ok: false,
      error: 'Please enter a valid Kenyan fare between KES 10 and KES 2,500.',
    };
  }

  const routeKey = routeCard.routeId || routeCard.id;
  const rateLimits = readJSON(KEYS.RATE_LIMITS, {});
  const lastTs = rateLimits[routeKey] || 0;
  const remainingMs = RATE_LIMIT_MS - (Date.now() - lastTs);

  if (remainingMs > 0) {
    const minsLeft = Math.ceil(remainingMs / 60000);
    return {
      ok: false,
      rateLimited: true,
      error: `Rate limit: you already reported this route recently. Try again in ${minsLeft} min.`,
    };
  }

  const report = {
    amount,
    condition,
    trafficTag: trafficTag || 'Smooth',
    timestamp: Date.now(),
  };

  // Save report
  const reportsMap = getUserReportsMap();
  if (!reportsMap[routeKey]) reportsMap[routeKey] = [];
  reportsMap[routeKey].unshift(report);
  writeJSON(KEYS.REPORTS, reportsMap);

  // Record device rate-limit timestamp
  rateLimits[routeKey] = Date.now();
  writeJSON(KEYS.RATE_LIMITS, rateLimits);

  // If this was a Layer 2 Estimated route, upgrade it to Layer 3 Community Verified!
  let upgraded = false;
  let updatedCard = routeCard;

  if (routeCard.isEstimate || routeCard.isCommunityVerified) {
    const commMap = getCommunityRoutes();
    const pairKey = normalizePairKey(routeCard.fromName, routeCard.toName);
    const existing = commMap[pairKey];

    // Estimate sibling conditions proportionally around the real reported fare
    const baseFares = existing?.fares || {
      offPeak: routeCard.conditionFares?.offPeak?.fare || amount,
      peak: routeCard.conditionFares?.peak?.fare || Math.round((amount * 1.25) / 10) * 10,
      rain: routeCard.conditionFares?.rain?.fare || Math.round((amount * 1.4) / 10) * 10,
    };
    baseFares[condition] = amount;

    const record = {
      id: routeKey,
      routeNumber: existing?.routeNumber || 'VER',
      sacco: existing?.sacco || 'Community Verified',
      fromName: routeCard.fromName,
      toName: routeCard.toName,
      fromCoords: routeCard.fromCoords || { lat: routeCard.stops[0].lat, lng: routeCard.stops[0].lng },
      toCoords: routeCard.toCoords || { lat: routeCard.stops[routeCard.stops.length - 1].lat, lng: routeCard.stops[routeCard.stops.length - 1].lng },
      distanceKm: routeCard.distanceKm || 10,
      durationMins: routeCard.durationMins || 25,
      polyline: routeCard.polyline,
      boardingLandmark: routeCard.boardingLandmark,
      firstMatatu: '05:30 AM',
      lastMatatu: '09:30 PM',
      fares: baseFares,
      updatedAt: Date.now(),
    };

    commMap[pairKey] = record;
    writeJSON(KEYS.COMMUNITY_ROUTES, commMap);
    upgraded = routeCard.isEstimate;
    updatedCard = buildCommunityResultCard(record, false);
  } else {
    // Refresh seeded route card
    const seededRoute = ROUTES.find((r) => r.id === routeKey);
    if (seededRoute && routeCard.fromStageId && routeCard.toStageId) {
      const refreshed = getRouteCardByRef(routeKey, routeCard.fromStageId, routeCard.toStageId);
      if (refreshed) updatedCard = refreshed;
    }
  }

  const live = updatedCard.conditionFares[condition];
  const medianFare = live ? live.fare : amount;

  logActivity(
    upgraded
      ? `Upgraded ${routeCard.fromName} → ${routeCard.toName} to Community Verified (KES ${medianFare})`
      : `Reported KES ${amount} on Route ${routeCard.routeNumber} (${formatConditionLabel(condition)})`
  );

  // Create notification if fareAlerts or rainAlerts enabled
  const settings = getSettings();
  if (condition === 'rain' && settings.rainAlerts) {
    addNotification({
      category: 'rain',
      title: `Rain fare updated · Route ${updatedCard.routeNumber}`,
      body: `Live median is now KES ${medianFare} (${updatedCard.fromName} → ${updatedCard.toName}).`,
      routeRef: updatedCard.fromStageId && updatedCard.toStageId
        ? { routeId: updatedCard.routeId, fromStageId: updatedCard.fromStageId, toStageId: updatedCard.toStageId }
        : null,
    });
  } else if (settings.fareAlerts) {
    addNotification({
      category: 'fares',
      title: upgraded
        ? `Route upgraded: ${updatedCard.fromName} → ${updatedCard.toName}`
        : `Fare updated · Route ${updatedCard.routeNumber} (${updatedCard.sacco})`,
      body: `Recalculated ${formatConditionLabel(condition)} median: KES ${medianFare}.`,
      routeRef: updatedCard.fromStageId && updatedCard.toStageId
        ? { routeId: updatedCard.routeId, fromStageId: updatedCard.fromStageId, toStageId: updatedCard.toStageId }
        : null,
    });
  }

  return {
    ok: true,
    median: medianFare,
    upgraded,
    updatedCard,
  };
}

export function confirmCurrentFare(routeCard, condition) {
  const currentFare = routeCard.conditionFares[condition]?.fare;
  if (!currentFare) return { ok: false, error: 'Unable to confirm fare.' };
  return submitFareReport(routeCard, currentFare, condition, 'Smooth');
}

// ---------------------------------------------------------------------------
// Saved Commutes (Full Route Snapshots)
// ---------------------------------------------------------------------------
export function getSavedRoutes() {
  return readJSON(KEYS.SAVED, []);
}

export function isRouteSaved(routeCardId) {
  return getSavedRoutes().some((item) => item.id === routeCardId);
}

export function toggleSaveRoute(routeCard) {
  const list = getSavedRoutes();
  const idx = list.findIndex((item) => item.id === routeCard.id);
  if (idx >= 0) {
    list.splice(idx, 1);
    writeJSON(KEYS.SAVED, list);
    return { saved: false, count: list.length };
  }

  const snapshot = {
    ...structuredClone(routeCard),
    savedAt: Date.now(),
  };
  list.unshift(snapshot);
  writeJSON(KEYS.SAVED, list);

  logActivity(`Saved ${routeCard.fromName} → ${routeCard.toName} (${routeCard.routeNumber})`);
  const settings = getSettings();
  if (settings.fareAlerts) {
    addNotification({
      category: 'saved',
      title: `Saved commute · ${routeCard.fromName} → ${routeCard.toName}`,
      body: `Route ${routeCard.routeNumber} (${routeCard.sacco}) is now available offline in Saved.`,
      routeRef: routeCard.fromStageId && routeCard.toStageId
        ? { routeId: routeCard.routeId, fromStageId: routeCard.fromStageId, toStageId: routeCard.toStageId }
        : null,
    });
  }

  return { saved: true, count: list.length };
}

export function removeSavedRoute(routeCardId) {
  const list = getSavedRoutes().filter((item) => item.id !== routeCardId);
  writeJSON(KEYS.SAVED, list);
  return list;
}

// ---------------------------------------------------------------------------
// Recent Searches (max 4)
// ---------------------------------------------------------------------------
export function getRecentSearches() {
  return readJSON(KEYS.RECENTS, []);
}

export function addRecentSearch(entry) {
  const list = getRecentSearches().filter(
    (item) =>
      !(
        item.fromText.toLowerCase() === entry.fromText.toLowerCase() &&
        item.toText.toLowerCase() === entry.toText.toLowerCase()
      )
  );
  list.unshift({ ...entry, timestamp: Date.now() });
  writeJSON(KEYS.RECENTS, list.slice(0, 4));
}

export function clearRecentSearches() {
  writeJSON(KEYS.RECENTS, []);
}

// ---------------------------------------------------------------------------
// Suggestions & Outdated Flags
// ---------------------------------------------------------------------------
export function getSuggestions() {
  return readJSON(KEYS.SUGGESTIONS, []);
}

export function addSuggestion({ from, to, vehicleType = 'matatu', routeSacco, normalFare, landmark }) {
  const list = getSuggestions();
  const item = {
    id: `sug-${Date.now()}`,
    from: from.trim(),
    to: to.trim(),
    vehicleType,
    routeSacco: routeSacco.trim(),
    normalFare: Number(normalFare) || 0,
    landmark: landmark.trim(),
    status: 'Pending review',
    timestamp: Date.now(),
  };
  list.unshift(item);
  writeJSON(KEYS.SUGGESTIONS, list);

  logActivity(`Suggested route: ${item.from} → ${item.to} (${item.routeSacco})`);
  addNotification({
    category: 'system',
    title: 'Route suggestion received',
    body: `${item.from} → ${item.to} (${item.routeSacco || 'Matatu'}) added to your pending queue.`,
    routeRef: null,
  });
  return item;
}

export function addOutdatedFlag({ routeCard, reason, note }) {
  const flags = readJSON(KEYS.FLAGS, []);
  flags.unshift({
    id: `flag-${Date.now()}`,
    routeId: routeCard.routeId || routeCard.id,
    routeLabel: `${routeCard.routeNumber} ${routeCard.sacco} (${routeCard.fromName} → ${routeCard.toName})`,
    reason,
    note: String(note || '').trim(),
    timestamp: Date.now(),
  });
  writeJSON(KEYS.FLAGS, flags);
  logActivity(`Flagged outdated info on Route ${routeCard.routeNumber}`);
}

// ---------------------------------------------------------------------------
// Profile, Settings, Theme & Notifications
// ---------------------------------------------------------------------------
export function getSettings() {
  const stored = readJSON(KEYS.SETTINGS, DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  writeJSON(KEYS.SETTINGS, next);
  if (patch.theme) {
    localStorage.setItem(KEYS.THEME, patch.theme);
  }
  return next;
}

export function getProfile() {
  const stored = readJSON(KEYS.PROFILE, DEFAULT_PROFILE);
  return { ...DEFAULT_PROFILE, ...stored };
}

export function saveProfile(patch) {
  const next = { ...getProfile(), ...patch };
  writeJSON(KEYS.PROFILE, next);
  return next;
}

export function logActivity(text) {
  const profile = getProfile();
  const activity = Array.isArray(profile.activity) ? profile.activity : [];
  activity.unshift({ text, timestamp: Date.now() });
  saveProfile({ activity: activity.slice(0, 12) });
}

export function getProfileStats() {
  const savedCount = getSavedRoutes().length;
  const reportsMap = getUserReportsMap();
  const reportCount = Object.values(reportsMap).reduce((sum, arr) => sum + arr.length, 0);
  const suggestionCount = getSuggestions().length;
  return { savedCount, reportCount, suggestionCount };
}

export function getNotifications() {
  const raw = localStorage.getItem(KEYS.NOTIFICATIONS);
  if (!raw) {
    writeJSON(KEYS.NOTIFICATIONS, SEED_NOTIFICATIONS);
    return structuredClone(SEED_NOTIFICATIONS);
  }
  return readJSON(KEYS.NOTIFICATIONS, []);
}

export function getUnreadNotificationCount() {
  return getNotifications().filter((n) => !n.read).length;
}

export function addNotification({ category = 'system', title, body, routeRef = null }) {
  const list = getNotifications();
  const item = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category,
    title,
    body,
    timestamp: Date.now(),
    read: false,
    routeRef,
  };
  list.unshift(item);
  writeJSON(KEYS.NOTIFICATIONS, list.slice(0, 40));
  return item;
}

export function markNotificationRead(id) {
  const list = getNotifications().map((n) => (n.id === id ? { ...n, read: true } : n));
  writeJSON(KEYS.NOTIFICATIONS, list);
  return list;
}

export function markAllNotificationsRead() {
  const list = getNotifications().map((n) => ({ ...n, read: true }));
  writeJSON(KEYS.NOTIFICATIONS, list);
  return list;
}

export function dismissNotification(id) {
  const list = getNotifications().filter((n) => n.id !== id);
  writeJSON(KEYS.NOTIFICATIONS, list);
  return list;
}

export function clearAllNotifications() {
  writeJSON(KEYS.NOTIFICATIONS, []);
  return [];
}

// ---------------------------------------------------------------------------
// Data Tools (Export / Clear All)
// ---------------------------------------------------------------------------
export function exportUserDataJSON() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Routes Kenya',
    profile: getProfile(),
    settings: getSettings(),
    savedRoutes: getSavedRoutes(),
    recentSearches: getRecentSearches(),
    fareReports: getUserReportsMap(),
    communityRoutes: getCommunityRoutes(),
    suggestions: getSuggestions(),
    notifications: getNotifications(),
  };
  return JSON.stringify(payload, null, 2);
}

export function clearAllUserData() {
  Object.values(KEYS).forEach((k) => {
    if (k !== KEYS.THEME) localStorage.removeItem(k);
  });
}

// ---------------------------------------------------------------------------
// Pin Route — Live Vehicle Location Pins (Matatu / Bus / Boda Boda)
// ---------------------------------------------------------------------------
function getSeedVehiclePins() {
  const now = Date.now();
  const minsAgo = (m) => now - m * 60 * 1000;
  return [
    {
      id: 'pin-seed-1',
      vehicleType: 'matatu',
      routeLabel: '105 Super Metro',
      sacco: 'Super Metro',
      stageName: 'Rungiri',
      direction: 'Toward CBD – Odeon',
      status: 'Boarding at stage',
      lat: -1.2495,
      lng: 36.6878,
      confirmations: 4,
      timestamp: minsAgo(3),
    },
    {
      id: 'pin-seed-2',
      vehicleType: 'matatu',
      routeLabel: '105 Latema Travellers',
      sacco: 'Latema Travellers',
      stageName: 'Kangemi',
      direction: 'Toward CBD – Odeon',
      status: 'Moving smoothly',
      lat: -1.2633,
      lng: 36.7486,
      confirmations: 2,
      timestamp: minsAgo(6),
    },
    {
      id: 'pin-seed-3',
      vehicleType: 'boda',
      routeLabel: 'Boda Boda Shade',
      sacco: 'Boda Boda (Motorcycle)',
      stageName: 'Westlands (Sarit / Stage)',
      direction: 'Available (Local & CBD)',
      status: 'Boarding at stage',
      lat: -1.2647,
      lng: 36.8019,
      confirmations: 5,
      timestamp: minsAgo(2),
    },
    {
      id: 'pin-seed-4',
      vehicleType: 'matatu',
      routeLabel: '237 Super Metro',
      sacco: 'Super Metro',
      stageName: 'Ruiru',
      direction: 'Toward Thika Town',
      status: 'In traffic',
      lat: -1.1486,
      lng: 36.9606,
      confirmations: 3,
      timestamp: minsAgo(9),
    },
    {
      id: 'pin-seed-5',
      vehicleType: 'matatu',
      routeLabel: '111 Super Metro',
      sacco: 'Super Metro',
      stageName: 'Karen',
      direction: 'Toward Ngong Town',
      status: 'Moving smoothly',
      lat: -1.3197,
      lng: 36.7061,
      confirmations: 2,
      timestamp: minsAgo(11),
    },
    {
      id: 'pin-seed-6',
      vehicleType: 'boda',
      routeLabel: 'Boda Boda Shade',
      sacco: 'Boda Boda (Motorcycle)',
      stageName: 'Kikuyu Town',
      direction: 'Available (Rungiri / Gitaru)',
      status: 'Boarding at stage',
      lat: -1.2464,
      lng: 36.6632,
      confirmations: 3,
      timestamp: minsAgo(5),
    },
  ];
}

export function getVehiclePins() {
  const raw = localStorage.getItem(KEYS.VEHICLE_PINS);
  if (!raw) {
    const seeds = getSeedVehiclePins();
    writeJSON(KEYS.VEHICLE_PINS, seeds);
    return seeds;
  }
  return readJSON(KEYS.VEHICLE_PINS, []);
}

export function addVehiclePin({
  vehicleType = 'matatu',
  routeLabel,
  sacco,
  stageName,
  direction,
  status = 'Boarding at stage',
  lat,
  lng,
}) {
  const list = getVehiclePins();
  const pin = {
    id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    vehicleType,
    routeLabel: String(routeLabel || sacco || (vehicleType === 'boda' ? 'Boda Boda' : 'Matatu')).trim(),
    sacco: String(sacco || (vehicleType === 'boda' ? 'Boda Boda (Motorcycle)' : 'Matatu')).trim(),
    stageName: String(stageName || 'Pinned Location').trim(),
    direction: String(direction || 'Active on route').trim(),
    status,
    lat: Number(lat),
    lng: Number(lng),
    confirmations: 1,
    timestamp: Date.now(),
  };
  list.unshift(pin);
  writeJSON(KEYS.VEHICLE_PINS, list.slice(0, 60));
  logActivity(`Pinned ${pin.vehicleType === 'boda' ? 'Boda Boda' : pin.routeLabel} at ${pin.stageName}`);
  return pin;
}

export function confirmVehiclePin(pinId) {
  const list = getVehiclePins().map((p) =>
    p.id === pinId
      ? { ...p, confirmations: (p.confirmations || 1) + 1, timestamp: Date.now() }
      : p
  );
  writeJSON(KEYS.VEHICLE_PINS, list);
  return list.find((p) => p.id === pinId) || null;
}

export function removeVehiclePin(pinId) {
  const list = getVehiclePins().filter((p) => p.id !== pinId);
  writeJSON(KEYS.VEHICLE_PINS, list);
  return list;
}

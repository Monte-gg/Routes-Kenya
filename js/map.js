// Routes Kenya — Leaflet + OpenStreetMap Stage Pin & Route Line Controller

let mapInstance = null;
let layerGroup = null;

function makePinIcon(role) {
  const colors = {
    pickup: '#F26522',
    transfer: '#2148A6',
    dropoff: '#111111',
    stop: '#6B7280',
  };
  const size = role === 'stop' ? 11 : 16;
  const bg = colors[role] || '#F26522';
  const border = role === 'dropoff' ? '#FFD400' : '#FFFFFF';

  return window.L.divIcon({
    className: 'rk-map-pin-wrapper',
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${bg};border:2.5px solid ${border};box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function destroyRouteMap() {
  if (mapInstance) {
    try {
      mapInstance.remove();
    } catch {
      // ignore
    }
    mapInstance = null;
    layerGroup = null;
  }
}

export function renderRouteMap(containerId, routeCard) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (typeof window.L === 'undefined') {
    container.innerHTML =
      '<div class="map-fallback">Map unavailable offline. Stage landmarks and stops are still listed above.</div>';
    return;
  }

  destroyRouteMap();

  const stops = Array.isArray(routeCard.stops) ? routeCard.stops : [];
  const defaultCenter = stops.length
    ? [stops[0].lat, stops[0].lng]
    : [-1.2647, 36.8019];

  mapInstance = window.L.map(container, {
    zoomControl: true,
    attributionControl: true,
    scrollWheelZoom: false,
  }).setView(defaultCenter, 13);

  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(mapInstance);

  layerGroup = window.L.layerGroup().addTo(mapInstance);

  // Draw route line (OSRM GeoJSON road polyline for estimates, or stage polyline for corridor routes)
  const lineCoords =
    Array.isArray(routeCard.polyline) && routeCard.polyline.length >= 2
      ? routeCard.polyline
      : stops.map((s) => [s.lat, s.lng]);

  let boundsLayer = null;

  if (lineCoords.length >= 2) {
    boundsLayer = window.L.polyline(lineCoords, {
      color: routeCard.isEstimate ? '#2148A6' : '#F26522',
      weight: 4,
      opacity: 0.9,
      dashArray: routeCard.isEstimate ? '8 6' : null,
    }).addTo(layerGroup);
  }

  // Pin boarding, transfer, and destination stages (plus subtle intermediate stops)
  const pinPoints = [];
  stops.forEach((st) => {
    if (typeof st.lat !== 'number' || typeof st.lng !== 'number') return;
    pinPoints.push([st.lat, st.lng]);
    const roleLabel =
      st.role === 'pickup'
        ? 'Board here'
        : st.role === 'transfer'
        ? 'Transfer stage'
        : st.role === 'dropoff'
        ? 'Drop-off'
        : 'Stage';

    window.L.marker([st.lat, st.lng], { icon: makePinIcon(st.role) })
      .bindPopup(`<strong>${st.name}</strong><br><small>${roleLabel}</small>`)
      .addTo(layerGroup);
  });

  // Fit bounds cleanly
  if (boundsLayer) {
    mapInstance.fitBounds(boundsLayer.getBounds(), { padding: [26, 26], maxZoom: 14 });
  } else if (pinPoints.length >= 2) {
    mapInstance.fitBounds(window.L.latLngBounds(pinPoints), { padding: [26, 26], maxZoom: 14 });
  }

  // Always call invalidateSize() after screen becomes visible so tiles never clip
  requestAnimationFrame(() => {
    if (mapInstance) mapInstance.invalidateSize();
  });
  setTimeout(() => {
    if (mapInstance) {
      mapInstance.invalidateSize();
      if (boundsLayer) {
        mapInstance.fitBounds(boundsLayer.getBounds(), { padding: [26, 26], maxZoom: 14 });
      }
    }
  }, 220);
}

// ---------------------------------------------------------------------------
// Pin Route — Interactive Vehicle Finder Map
// ---------------------------------------------------------------------------
let pinMapInstance = null;
let pinLayerGroup = null;
let draftMarker = null;
const pinMarkersById = new Map();

function makeVehicleMarkerIcon(vehicleType) {
  const isBoda = vehicleType === 'boda';
  const bg = isBoda ? '#FFD400' : '#F26522';
  const fg = isBoda ? '#111111' : '#FFFFFF';
  const label = isBoda ? 'B' : 'M';

  return window.L.divIcon({
    className: 'rk-vehicle-pin-wrapper',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:${bg};color:${fg};border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.35);font-size:13px;font-weight:800;font-family:sans-serif;">${label}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  });
}

function makeDraftMarkerIcon() {
  return window.L.divIcon({
    className: 'rk-draft-pin-wrapper',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:#2148A6;color:#FFFFFF;border:3px solid #FFD400;box-shadow:0 3px 10px rgba(0,0,0,0.4);font-size:12px;font-weight:800;font-family:sans-serif;">+</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function destroyPinRouteMap() {
  if (pinMapInstance) {
    try {
      pinMapInstance.remove();
    } catch {
      // ignore
    }
    pinMapInstance = null;
    pinLayerGroup = null;
    draftMarker = null;
    pinMarkersById.clear();
  }
}

export function setDraftVehiclePin(lat, lng) {
  if (!pinMapInstance || typeof window.L === 'undefined') return;
  if (draftMarker) {
    draftMarker.setLatLng([lat, lng]);
  } else {
    draftMarker = window.L.marker([lat, lng], { icon: makeDraftMarkerIcon() })
      .bindPopup('<strong>New Pin Location</strong><br><small>Fill the form below and tap Pin Vehicle</small>')
      .addTo(pinMapInstance);
  }
  pinMapInstance.panTo([lat, lng], { animate: true });
}

export function focusVehiclePin(pinId) {
  const marker = pinMarkersById.get(pinId);
  if (marker && pinMapInstance) {
    const ll = marker.getLatLng();
    pinMapInstance.setView(ll, 15, { animate: true });
    marker.openPopup();
  }
}

export function renderPinRouteMap(containerId, pins, onMapClick) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (typeof window.L === 'undefined') {
    container.innerHTML =
      '<div class="map-fallback">Map unavailable offline. Live vehicle pins are still listed below.</div>';
    return;
  }

  if (!pinMapInstance) {
    pinMapInstance = window.L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
    }).setView([-1.2647, 36.78], 11);

    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(pinMapInstance);

    pinLayerGroup = window.L.layerGroup().addTo(pinMapInstance);

    pinMapInstance.on('click', (e) => {
      const { lat, lng } = e.latlng;
      setDraftVehiclePin(lat, lng);
      if (typeof onMapClick === 'function') {
        onMapClick({ lat, lng });
      }
    });
  }

  pinLayerGroup.clearLayers();
  pinMarkersById.clear();

  const points = [];
  (pins || []).forEach((pin) => {
    if (typeof pin.lat !== 'number' || typeof pin.lng !== 'number') return;
    points.push([pin.lat, pin.lng]);
    const marker = window.L.marker([pin.lat, pin.lng], {
      icon: makeVehicleMarkerIcon(pin.vehicleType),
    })
      .bindPopup(
        `<strong>${pin.routeLabel}</strong><br>` +
          `<span>${pin.stageName}</span><br>` +
          `<small>${pin.direction} · <em>${pin.status}</em></small>`
      )
      .addTo(pinLayerGroup);
    pinMarkersById.set(pin.id, marker);
  });

  if (points.length >= 2) {
    pinMapInstance.fitBounds(window.L.latLngBounds(points), { padding: [28, 28], maxZoom: 14 });
  } else if (points.length === 1) {
    pinMapInstance.setView(points[0], 14);
  }

  requestAnimationFrame(() => {
    if (pinMapInstance) pinMapInstance.invalidateSize();
  });
  setTimeout(() => {
    if (pinMapInstance) pinMapInstance.invalidateSize();
  }, 220);
}

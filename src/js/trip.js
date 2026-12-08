import { STATUS_CONFIG, addBaseMap, escapeHtml, formatDate, formatLocation, formatTimeLeft, initNav, roomUrl, statusBadgeHtml } from './data.js';

function getStatusClass(status) {
  return STATUS_CONFIG[status]?.markerClass || 'trip-route-marker-completed';
}

// Rooms at one company share its coordinates (two at Escape World, three at Cabinet Mysteriis), so
// their markers sat on top of each other. Stops at one place become one marker, numbered with
// every stop it holds ("2-3", or "5, 7" when the trip went back), whose popup lists each room.
function groupStopsByPlace(stops) {
  const places = new Map();
  stops.forEach((stop) => {
    const key = `${stop.location.lat},${stop.location.lng}`;
    if (!places.has(key)) places.set(key, { lat: stop.location.lat, lng: stop.location.lng, stops: [] });
    places.get(key).stops.push(stop);
  });
  return [...places.values()];
}

function placeLabel(stops) {
  const numbers = stops.map((stop) => stop.sequence);
  const consecutive = numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1);
  if (numbers.length > 1 && consecutive) return `${numbers[0]}–${numbers[numbers.length - 1]}`;
  return numbers.join(', ');
}

function stopHtml(stop) {
  const detailUrl = roomUrl(stop);
  const meta = [
    stop.date ? escapeHtml(formatDate(stop.date)) : '',
    stop.timeLeft != null ? escapeHtml(formatTimeLeft(stop.timeLeft)) : ''
  ].filter(Boolean).join(' &middot; ');

  return `
    <li class="trip-popup-stop">
      <div class="trip-popup-stop-top">
        <span class="trip-popup-stop-number">Stop ${stop.sequence}</span>
        ${statusBadgeHtml(stop.status)}
      </div>
      <h3><a href="${detailUrl}" class="popup-link popup-link-detail">${escapeHtml(stop.game)}</a></h3>
      <div class="trip-popup-stop-company">${escapeHtml(stop.company?.name || 'Unknown Company')}</div>
      ${meta ? `<div class="trip-popup-stop-meta">${meta}</div>` : ''}
    </li>
  `;
}

function buildPopup(place) {
  const locationText = escapeHtml(formatLocation(place.stops[0].location));
  return `
    <div class="trip-popup">
      ${locationText ? `<div class="trip-popup-place">${locationText}</div>` : ''}
      <ol class="trip-popup-stops">${place.stops.map(stopHtml).join('')}</ol>
    </div>
  `;
}

function createPlaceIcon(place) {
  const statuses = new Set(place.stops.map((stop) => stop.status));
  const statusClass = statuses.size === 1 ? getStatusClass(place.stops[0].status) : 'trip-route-marker-mixed';
  const label = placeLabel(place.stops);
  const width = Math.max(34, 16 + label.length * 9);
  return L.divIcon({
    html: `<div class="trip-route-marker ${statusClass}"><span>${label}</span></div>`,
    className: 'trip-route-marker-wrapper',
    iconSize: [width, 34],
    iconAnchor: [width / 2, 17],
    popupAnchor: [0, -14]
  });
}

function initTripMap() {
  const dataEl = document.getElementById('trip-map-data');
  const mapEl = document.getElementById('trip-map');
  if (!dataEl || !mapEl) return;

  const rawStops = JSON.parse(dataEl.textContent);
  if (!rawStops.length) return;

  const places = groupStopsByPlace(rawStops);
  const map = L.map('trip-map', {
    zoomControl: true,
    attributionControl: true
  });

  addBaseMap(map);

  places.forEach((place) => {
    L.marker([place.lat, place.lng], { icon: createPlaceIcon(place) })
      .addTo(map)
      .bindPopup(buildPopup(place), { className: 'trip-room-popup', maxWidth: 320, maxHeight: 240 });
  });

  const markerPoints = places.map((place) => [place.lat, place.lng]);
  if (markerPoints.length === 1) {
    map.setView(markerPoints[0], 12);
  } else {
    map.fitBounds(L.latLngBounds(markerPoints), { padding: [36, 36] });
  }

  // Leaflet computes some dimensions before the page has fully settled.
  setTimeout(() => map.invalidateSize(), 0);
}

initNav();
initTripMap();

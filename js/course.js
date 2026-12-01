import { el } from './ui.js';

const HAZARD = { 'wrong-hand': 'Wrong hand only, +1 each slip', silent: 'Silent hole, +1 a word' };
const hasPin = h => !h.hidden && h.lat != null && h.lng != null;

// Walking directions in Google Maps or Apple Maps, straight to the pub.
export function directions(h) {
  const box = el('div', 'row');
  const g = el('a', 'btn ghost', 'Google Maps');
  g.href = 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + h.lat + ',' + h.lng;
  const a = el('a', 'btn ghost', 'Apple Maps');
  a.href = 'https://maps.apple.com/?dirflg=w&daddr=' + h.lat + ',' + h.lng + '&q=' + encodeURIComponent(h.name);
  [g, a].forEach(x => { x.target = '_blank'; x.rel = 'noopener'; });
  box.append(el('span', 'sub', 'Walk there'), g, a);
  return box;
}

function popup(h) {
  const p = el('div');
  p.append(el('strong', null, h.hole + '. ' + h.name));
  if (h.drink) p.append(el('div', null, h.drink));
  if (h.hazard && HAZARD[h.hazard]) p.append(el('div', 'flag', HAZARD[h.hazard]));
  p.append(directions(h));
  return p;
}

function drawMap(mapEl, s) {
  const pinned = s.holes.filter(hasPin);
  const areas = s.holes.filter(h => h.hidden && h.area);
  if (!window.L || (!pinned.length && !areas.length)) {
    mapEl.textContent = 'Map loads once the pubs have their locations.';
    return;
  }
  const map = L.map(mapEl, { scrollWheelZoom: false });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const ahead = s.holes.filter(h => h.hidden && h.name && h.lat != null && h.lng != null);
  // Leaflet needs a view before circles can be added, so the bounds come from the data first.
  const bounds = L.latLngBounds([]);
  pinned.concat(ahead).forEach(h => bounds.extend([h.lat, h.lng]));
  areas.forEach(h => bounds.extend(L.latLng(h.area.lat, h.area.lng).toBounds(h.area.radius * 2)));
  if (pinned.length + ahead.length === 1 && !areas.length) map.setView(bounds.getCenter(), 16);
  else map.fitBounds(bounds, { padding: [24, 24] });
  // The route only runs through holes that are showing, so it grows with each reveal.
  const pts = pinned.map(h => [h.lat, h.lng]);
  if (pts.length > 1) L.polyline(pts, { weight: 3, dashArray: '6 6' }).addTo(map);
  pinned.forEach(h => L.marker([h.lat, h.lng], { title: h.name }).addTo(map).bindPopup(popup(h)));
  // Refs and Jack also see the pubs still to come, greyed out.
  ahead.forEach(h => {
    L.circleMarker([h.lat, h.lng], { radius: 8, color: '#888', fillOpacity: 0.4 }).addTo(map).bindPopup(popup(h)).bindTooltip(h.hole + '. ' + h.name + ', not revealed');
  });
  areas.forEach(h => {
    L.circle([h.area.lat, h.area.lng], { radius: h.area.radius, weight: 1, dashArray: '4 4', fillOpacity: 0.15 }).addTo(map).bindTooltip('Hole ' + h.hole + ', somewhere round here');
  });
}

export function render(root, s) {
  root.append(el('h2', null, 'Course'));
  const shown = s.holes.filter(h => !h.hidden).length;
  if (shown < s.holes.length && !s.holes.some(h => h.hidden && h.name)) {
    root.append(el('p', 'sub', 'Holes are revealed one at a time on the night. Shaded circles show roughly where the next ones are.'));
  }
  const mapEl = el('div'); mapEl.id = 'map'; root.append(mapEl);
  drawMap(mapEl, s);
  s.holes.forEach(h => {
    const c = el('div', 'card');
    // Players get no name for a hidden hole. Refs and Jack see everything, marked as not revealed yet.
    if (h.hidden && !h.name) {
      c.append(el('h3', null, 'Hole ' + h.hole));
      c.append(el('p', 'sub', 'Not revealed yet. A ref reveals it when it is time to move.'));
      root.append(c);
      return;
    }
    c.append(el('h3', null, h.hole + '. ' + h.name + (h.hidden ? ' (not revealed yet)' : '')));
    c.append(el('p', 'sub', h.address));
    c.append(el('p', null, (h.drink || 'Drink to be announced')));
    if (h.kind === 'race') c.append(el('p', 'pill', 'Boat race and pokies'));
    if (h.hazard) c.append(el('p', 'flag', HAZARD[h.hazard] || h.hazard));
    if (h.hole === 3) c.append(el('p', 'sub', 'Then the L2 light rail from Randwick to the Surry Hills stop, about 15 minutes.'));
    if (hasPin(h) || (h.hidden && h.lat != null)) c.append(directions(h));
    root.append(c);
  });
}

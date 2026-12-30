// Ordering and filtering for the storm list. Pure, so it is unit-testable.

export const FILTERS = {
  all: () => true,
  tornado: s => s.type === 'Tornado',
  thunder: s => /Thunderstorm/.test(s.event || ''),
  tropical: s => s.type === 'Hurricane',
  flood: s => /Flood/.test(s.event || ''),
  wind: s => s.type === 'Wind',
  winter: s => s.type === 'Winter',
  marine: s => /Marine|^(Storm|Gale) Warning$/.test(s.event || '')
};

export const NEW_MS = 10 * 60 * 1000;

export function milesBetween(a, b) {
  const rad = d => d * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
}

export function arrange(storms, { sort = 'latest', filter = 'all', here = null, state = '' } = {}) {
  const time = s => Date.parse(s.sentAt || s.lastUpdate || '') || 0;
  const by = sort === 'severe' ? (a, b) => (b.intensity || 0) - (a.intensity || 0)
    : sort === 'near' && here ? (a, b) => (b.coversMe ? 1 : 0) - (a.coversMe ? 1 : 0) || milesBetween(here, a) - milesBetween(here, b)
    : (a, b) => time(b) - time(a);
  return storms.filter(FILTERS[filter] || FILTERS.all)
    .filter(s => !state || (s.states || []).includes(state))
    .sort(by);
}

export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.round((now - t) / 60000));
  if (min < 1) return 'just now';
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${min % 60} min ago`;
}

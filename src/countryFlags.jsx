import React from 'react';

const COUNTRY_NAME_TO_CODE = {
  india: 'in', 'united states': 'us', usa: 'us', us: 'us', 'united kingdom': 'gb', uk: 'gb', england: 'gb',
  canada: 'ca', australia: 'au', germany: 'de', france: 'fr', spain: 'es', italy: 'it', russia: 'ru',
  china: 'cn', japan: 'jp', 'south korea': 'kr', korea: 'kr', brazil: 'br', mexico: 'mx', argentina: 'ar',
  netherlands: 'nl', poland: 'pl', ukraine: 'ua', turkey: 'tr', indonesia: 'id', philippines: 'ph',
  vietnam: 'vn', thailand: 'th', malaysia: 'my', singapore: 'sg', pakistan: 'pk', bangladesh: 'bd',
  'sri lanka': 'lk', nepal: 'np', uae: 'ae', 'united arab emirates': 'ae', 'saudi arabia': 'sa',
  egypt: 'eg', 'south africa': 'za', nigeria: 'ng', kenya: 'ke', sweden: 'se', norway: 'no',
  denmark: 'dk', finland: 'fi', switzerland: 'ch', austria: 'at', belgium: 'be', portugal: 'pt',
  greece: 'gr', israel: 'il', iran: 'ir', iraq: 'iq', 'new zealand': 'nz', ireland: 'ie',
  czechia: 'cz', 'czech republic': 'cz', hungary: 'hu', romania: 'ro', uzbekistan: 'uz', kazakhstan: 'kz',
  armenia: 'am', azerbaijan: 'az', georgia: 'ge', peru: 'pe', colombia: 'co', chile: 'cl', cuba: 'cu'
};

export function getCountryCode(country) {
  if (!country) return '';
  const clean = String(country).trim().toLowerCase();
  if (!clean) return '';
  if (/^[a-z]{2}$/.test(clean)) return clean;
  return COUNTRY_NAME_TO_CODE[clean] || '';
}

export function normalizeCountryLabel(country) {
  const clean = String(country || '').trim();
  if (!clean) return 'Global';
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function CountryFlag({ country, size = 18 }) {
  const code = getCountryCode(country);
  if (!code) {
    return <span title={country || 'Global'} style={{ marginRight: 6, fontSize: size - 2 }}>🌐</span>;
  }
  return (
    <img
      src={`https://flagcdn.com/24x18/${code}.png`}
      alt={country}
      title={country}
      width={Math.round(size * 1.33)}
      height={size}
      style={{ borderRadius: 2, objectFit: 'cover', verticalAlign: 'middle', marginRight: 6, boxShadow: '0 0 0 1px rgba(0,0,0,0.12)' }}
      loading="lazy"
    />
  );
}
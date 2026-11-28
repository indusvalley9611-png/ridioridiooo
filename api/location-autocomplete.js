// Server-side only. Never include the provider key in the Expo bundle.
const cache = new Map();
let day = '', used = 0;
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({error:'method'});
  // Production remains disabled until a shared, durable quota is configured.
  if (process.env.VERCEL_ENV !== 'preview' || process.env.GEOAPIFY_SEARCH_ENABLED !== 'true')
    return res.status(503).json({error:'disabled'});
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const country = req.query.country;
  if (q.length < 3 || q.length > 160 || !['IN','FR'].includes(country))
    return res.status(400).json({error:'invalid_query'});
  const key = process.env.GEOAPIFY_API_KEY;
  if (!key) return res.status(503).json({error:'unconfigured'});
  const id = country + ':' + q.normalize('NFC').toLowerCase();
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return res.status(200).json(hit.data);
  const today = new Date().toISOString().slice(0,10);
  if (day !== today) {day=today;used=0;}
  // Per-instance preview limit, NOT a global quota.
  if (used >= 120) return res.status(429).json({error:'preview_limit'});
  used++;
  const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');
  url.search = new URLSearchParams({text:q,filter:'countrycode:'+country.toLowerCase(),format:'json',limit:'10',apiKey:key}).toString();
  try {
    const upstream = await fetch(url, {signal:AbortSignal.timeout(3000)});
    if (!upstream.ok) return res.status(503).json({error:'provider_unavailable'});
    const body = await upstream.json();
    if (!Array.isArray(body.results)) return res.status(502).json({error:'invalid_response'});
    const results = body.results.filter(p => p.country_code === country.toLowerCase() && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180 && typeof p.place_id==='string' && typeof p.formatted==='string').map(p=>({
      placeId:'geoapify-'+p.place_id,
      name:p.name || p.address_line1 || p.formatted,
      address:p.formatted,
      coordinates:{latitude:p.lat,longitude:p.lon},
      isDemo:false,countryCode:country,district:p.county||p.district,state:p.state,postcode:p.postcode,
      category:({city:'city',street:'street',state:'state',suburb:'locality',amenity:'amenity'})[p.result_type]||'poi'
    }));
    const data = {results, attribution:'Powered by Geoapify'};
    if(cache.size>=500) cache.delete(cache.keys().next().value);
    cache.set(id,{data,until:Date.now()+300000});
    return res.status(200).json(data);
  } catch { return res.status(503).json({error:'provider_unavailable'}); }
};

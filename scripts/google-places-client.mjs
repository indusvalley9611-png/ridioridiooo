import { randomUUID } from 'node:crypto';

// Server-side only. No key in web bundle, no persistent response cache.
export function createGooglePlacesClient({ key, fetchImpl = fetch }) {
  if (!key) throw new Error('GOOGLE_MAPS_SERVER_KEY is required');
  const headers = { 'X-Goog-Api-Key': key };
  async function request(url, options) {
    const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Google Places HTTP ' + response.status);
    return response.json();
  }
  return {
    newSession: () => randomUUID(),
    async autocomplete(input, token) {
      const payload = await request('https://places.googleapis.com/v1/places:autocomplete', {
        method:'POST', headers: { ...headers, 'Content-Type':'application/json', 'X-Goog-FieldMask':'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text' },
        body: JSON.stringify({ input, includedRegionCodes:['in'], regionCode:'in', languageCode:'en', sessionToken:token }),
      });
      return (payload.suggestions || []).map(x=>x.placePrediction).filter(p=>p?.placeId && p?.text?.text);
    },
    async details(id,token) {
      if (!/^[A-Za-z0-9_-]{1,500}$/.test(id)) throw new Error('Invalid place ID');
      const query = new URLSearchParams({ sessionToken:token, languageCode:'en', regionCode:'in' });
      return request('https://places.googleapis.com/v1/places/'+encodeURIComponent(id)+'?'+query, {
        method:'GET', headers:{ ...headers, 'X-Goog-FieldMask':'id,location,addressComponents' },
      });
    },
  };
}

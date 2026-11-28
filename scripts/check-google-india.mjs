import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createGooglePlacesClient } from './google-places-client.mjs';

const cases=JSON.parse(await readFile(new URL('./fixtures/india-location-benchmark.json',import.meta.url),'utf8'));
const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const aliases = new Map([['bengaluru',['bangalore']],['gurugram',['gurgaon']],['sri vijaya puram',['port blair','sri vijaya puram']],['puducherry',['pondicherry']],['kochi',['cochin','ernakulam']],['jammu and kashmir',['jammu & kashmir']],['odisha',['orissa']],['uttarakhand',['uttaranchal']],['delhi',['new delhi','national capital territory of delhi']],['dadra and nagar haveli and daman and diu',['dadra and nagar haveli','daman and diu']],['andaman and nicobar islands',['andaman & nicobar islands']]]);
function contains(haystack, expected) {
  return [expected,...(aliases.get(expected.toLowerCase())||[])].some(x=>normalize(haystack).includes(normalize(x)));
}
function nameMatches(prediction,test) {
  const text=prediction.structuredFormat?.mainText?.text || prediction.text?.text || '';
  // Deliberately strict: a vague related city does not qualify.
  return contains(text,test.expected);
}
function detailMatches(detail,test) {
  const loc=detail.location;
  const components=detail.addressComponents || [];
  const country=components.find(x=>x.types?.includes('country'))?.shortText;
  const state=components.find(x=>x.types?.includes('administrative_area_level_1'));
  return country==='IN' && Number.isFinite(loc?.latitude) && Number.isFinite(loc?.longitude) &&
    loc.latitude>=6 && loc.latitude<=38 && loc.longitude>=67 && loc.longitude<=98 &&
    !!state && (contains(state.longText,test.region)||contains(state.shortText,test.region));
}
function validateManifest() {
  assert.equal(cases.length,120);
  assert.equal(new Set(cases.map(x=>x.id)).size,cases.length);
  assert.equal(new Set(cases.map(x=>x.region)).size,36);
  for(const test of cases) assert.ok(test.query && test.expected && test.category && test.region && test.city);
}
validateManifest();
if (!process.argv.includes('--live')) {
  // Local tests do not contact Google or spend money.
  assert.equal(nameMatches({text:{text:'Presidency University Hostel'}},{expected:'presidency university hostel'}),true);
  assert.equal(nameMatches({text:{text:'Bengaluru'}},{expected:'presidency university hostel'}),false);
  assert.equal(detailMatches({location:{latitude:13.1,longitude:77.6},addressComponents:[{types:['country'],shortText:'IN'},{types:['administrative_area_level_1'],longText:'Karnataka'}]},{region:'Karnataka'}),true);
  assert.equal(detailMatches({location:{latitude:13.1,longitude:77.6},addressComponents:[{types:['country'],shortText:'FR'}]},{region:'Karnataka'}),false);
  const fake=createGooglePlacesClient({key:'fixture',fetchImpl:async(url,options)=>{
    assert.ok(url.startsWith('https://places.googleapis.com/v1/'));
    assert.equal(options.headers['X-Goog-Api-Key'],'fixture');
    if(options.method==='POST'){const body=JSON.parse(options.body);assert.deepEqual(body.includedRegionCodes,['in']);assert.ok(body.sessionToken);return {ok:true,json:async()=>({suggestions:[{placePrediction:{placeId:'fixture_id',text:{text:'Fixture'}}}]})};}
    assert.equal(options.headers['X-Goog-FieldMask'],'id,location,addressComponents');
    return {ok:true,json:async()=>({id:'fixture_id'})};
  }});
  const token=fake.newSession(); assert.equal((await fake.autocomplete('Fixture',token))[0].placeId,'fixture_id');assert.equal((await fake.details('fixture_id',token)).id,'fixture_id');
  console.log('PASS benchmark manifest: 120 candidate queries across 36 states/UTs; mocked country, name and API request contract checks. No live score.');
} else {
  assert.equal(process.env.INDIA_BENCHMARK_APPROVED,'yes','Set INDIA_BENCHMARK_APPROVED=yes after reviewing billing and quota (up to 240 API calls)');
  const api=createGooglePlacesClient({key:process.env.GOOGLE_MAPS_SERVER_KEY});
  const summary=new Map();let passed=0;
  for(const test of cases){
    const stats=summary.get(test.region)||{pass:0,total:0};stats.total++;
    let ok=false;
    try {
      const token=api.newSession();
      const predictions=await api.autocomplete(test.query,token);
      const prediction=predictions.slice(0,5).find(p=>nameMatches(p,test));
      if(prediction) ok=detailMatches(await api.details(prediction.placeId,token),test);
    } catch(error) {
      console.error('FAIL',test.id,error.message);
      if(/HTTP (401|403|429)/.test(error.message)) {console.error('Stopped: credential, permission or quota problem; no coverage score.');process.exit(2);}
    }
    if(ok){passed++;stats.pass++;}summary.set(test.region,stats);
    console.log(ok?'PASS':'FAIL',test.id,test.region,test.category);
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  for(const [region,stats] of summary) console.log(region,stats.pass+'/'+stats.total);
  const score=passed/cases.length;
  console.log('Representative top-five name/region/country benchmark:',passed+'/'+cases.length,(score*100).toFixed(1)+'%');
  console.log('Not a measure of nationwide completeness or entrance-level coordinate accuracy. No provider response content retained.');
  process.exitCode=score>=0.95?0:1;
}

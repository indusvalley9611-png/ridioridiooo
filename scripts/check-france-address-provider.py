"""Small public-address provider smoke test, not a nationwide accuracy benchmark.

No user data, keys, or live YANA traffic. One request at a time, bounded by
12 fixed public queries, stopped on rate limit or transport failure.
"""
import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request

CASES = [
    ("5 avenue Anatole France Paris", "75007", 48.858, 2.295),
    ("Place Bellecour Lyon", "69002", 45.757, 4.832),
    ("Vieux Port Marseille", "13002", 43.296, 5.370),
    ("Place du Capitole Toulouse", "31000", 43.604, 1.444),
    ("Place Massena Nice", "06000", 43.697, 7.270),
    ("Place du Commerce Nantes", "44000", 47.214, -1.558),
    ("Place Kleber Strasbourg", "67000", 48.583, 7.746),
    ("Place de la Comedie Montpellier", "34000", 43.608, 3.880),
    ("Place de la Bourse Bordeaux", "33000", 44.841, -0.570),
    ("Place du General de Gaulle Lille", "59800", 50.637, 3.064),
    ("Place de la Republique Rennes", "35000", 48.109, -1.679),
    ("Place de Jaude Clermont Ferrand", "63000", 45.777, 3.081),
]
ORIGIN = "https://data.geopf.fr/geocodage/search"


def main():
    results = []
    for query, postcode, lat, lon in CASES:
        url = ORIGIN + "?" + urllib.parse.urlencode({
            "q": query, "limit": 5, "autocomplete": 1, "index": "address",
        })
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "YANA-provider-smoke/1.0"})
            with urllib.request.urlopen(req, timeout=10) as response:
                if urllib.parse.urlsplit(response.geturl()).hostname != "data.geopf.fr":
                    raise ValueError("unexpected provider")
                features = json.loads(response.read())["features"]
            passed = False
            for feature in features:
                x, y = feature["geometry"]["coordinates"][:2]
                # Approximate local distance; 1 km tolerance for public landmarks.
                distance = math.hypot((y-lat)*111.2, (x-lon)*111.2*math.cos(math.radians(lat)))
                if str(feature["properties"].get("postcode")) == postcode and distance <= 1:
                    passed = True
                    break
            results.append({"query": query, "pass": passed})
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, TypeError) as error:
            results.append({"query": query, "pass": False, "provider_error": type(error).__name__})
            break
        time.sleep(1)
    print("YANA_FR_PROVIDER_SMOKE " + json.dumps({"planned": len(CASES), "attempted": len(results), "passed": sum(r["pass"] for r in results), "results": results}))
    # Diagnostic only: approximate public fixture points are not launch evidence.


if __name__ == "__main__":
    main()

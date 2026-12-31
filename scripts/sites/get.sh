#!/bin/sh
set -eu
root=$(mktemp -d ./sites-build.XXXXXX)
trap 'rm -rf "$root"' EXIT
get(){ d="$root/$1"; mkdir "$d"; curl -fLsS -A Mozilla/5.0 --max-time 55 "$2" -o "$d/data" && echo "$d $(wc -c < "$d/data")"; }
get earth https://diverearth.com/open-data/dive-sites.geojson &
get city https://diverearth.com/api/towns &
get ne https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_map_units.geojson &
get commons https://codeload.github.com/opendiving/opendiving-commons/tar.gz/refs/heads/main &
get zip https://github.com/616fun/thermocline-site-data/releases/download/v2026-11-23/thermocline-osm-sites-2026-11-23.zip &
query='SELECT ?i ?iLabel ?c ?countryLabel ?adminLabel (GROUP_CONCAT(DISTINCT ?a;separator="|") AS ?aliases) WHERE {
 VALUES ?type {wd:Q2141554 wd:Q26205080}
 ?i wdt:P31 ?type.
 OPTIONAL {?i wdt:P625 ?c}
 OPTIONAL {?i wdt:P17 ?country}
 OPTIONAL {?i wdt:P131 ?admin}
 OPTIONAL {?i skos:altLabel ?a FILTER(lang(?a)="en")}
 SERVICE wikibase:label {bd:serviceParam wikibase:language "en".}
} GROUP BY ?i ?iLabel ?c ?countryLabel ?adminLabel'
get wikidata "https://query.wikidata.org/sparql?format=json&query=$(node -p 'encodeURIComponent(process.argv[1])' "$query")" &
mkdir "$root/osm"
curl -fLsS -A offline-site-catalogue/1.0 --max-time 60 --data-urlencode 'data=[out:json][timeout:90];(nwr["sport"~"scuba_diving"]["name"];nwr["scuba_diving:divespot"]["scuba_diving:divespot"!="no"];);out tags center;' https://overpass-api.de/api/interpreter -o "$root/osm/data" &
get cities https://download.geonames.org/export/dump/cities5000.zip &
get provinces https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson &
wait
node scripts/build-sites.mjs "$root/earth/data" "$root/city/data" "$root/ne/data" "$root/commons/data" "$root/zip/data" "$root/wikidata/data" "$root/cities/data" "$root/provinces/data" "$root/osm/data"

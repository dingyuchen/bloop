# Offline dive sites

Retrieved 2026-12-31. The 4,185 records in sites.json occupy 931,492 bytes. Use for logging only. Names, positions, access, legal dive status and hazards are unverified. Some wrecks are protected, including HMS Royal Oak.

## Distribution

This derivative database is offered under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Show this credit visibly with site search and retain the links and notices in the offline credits.

> Dive sites © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Diver Earth](https://diverearth.com), OpenDiving Commons and Thermocline, modified under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Town names adapted from [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Includes Wikidata (CC0), Natural Earth and NOAA Florida Keys and Thunder Bay National Marine Sanctuaries (public domain).

When shipping, publish the corresponding machine-readable sites.json freely outside any store DRM with this notice and licence links, and link the download from credits. Keep derivative databases under ODbL and offer updates on the same terms. Retain CC BY rights in GeoNames content. The credit UI and public download are release tasks outside this data build.

## Provenance

Kept includes merged records. New counts are first-source IDs, so counting only IDs understates contributions. Raw counts precede type, provenance and label filters.

|Input|Raw|Kept|Merged|New|
|---|---:|---:|---:|---:|
|Diver Earth|3480|3211|15|3196|
|Wikidata direct|455|356|305|51|
|Overpass direct|4602|3187|2872|315|
|OpenDiving Commons OSM|3560|3174|3035|139|
|Commons Wikidata|290|283|283|0|
|Commons Florida Keys NOAA|89|89|0|89|
|Commons Thunder Bay NOAA|51|51|0|51|
|Commons contributions|2|2|0|2|
|Commons FWC|278|0|0|0|
|Thermocline|13740|3121|2881|240|
|Individual evidence|105|105|3|102|
|OpenDiveMap|3123|0|0|0|

- [Diver Earth](https://diverearth.com/open-data) ODbL location layer dated 2026-10-06 plus towns. Required OSM or Wikidata provenance, excluding 41 web-only rows.
- [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) CC0. Direct instances of Q2141554 or Q26205080. The supplied 480 bindings represent 455 items. Take the first coordinate per item. For subpages with no coordinates, keep the final site name when a country is present and use the parent region. Exclude general diving articles.
- [OpenDiving Commons](https://github.com/opendiving/opendiving-commons) ODbL archive including CC0 contributions and US government public-domain [Florida Keys](https://floridakeys.noaa.gov/mbuoy/) and [Thunder Bay](https://thunderbay.noaa.gov/) moorings. Skipped FWC artificial reefs without stronger diving evidence.
- [Thermocline](https://github.com/616fun/thermocline-site-data/releases/tag/v2026-11-23) ODbL OSM extracts. 3,890 candidates from dive_site, checked inland list and wrecks with recorded depth up to 150 ft. Suppressed generic blue holes and most cenotes. Depth alone cannot confirm diving.
- [OSM terms](https://www.openstreetmap.org/copyright). The supplied Overpass snapshot includes named scuba features and non-negative divespot tags. Reject business and service tags across extracts by source ID or coordinates rounded to five decimals. This can also remove sites sharing a facility's position. Direct OSM precedes Commons, so 315 new IDs include records previously represented by other sources. Of these, 112 have no old position within 0.0001 degrees, including 82 tagged divespots.
- [Natural Earth](https://github.com/nvkelso/natural-earth-vector) public domain 10m map units and provinces. [GeoNames](https://www.geonames.org/about.html) cities5000 CC BY 4.0. Selected nearby town names, discarded other fields. Country fallback uses polygon containment or nearest boundary vertex. Nearby labels use up to three towns and a province boundary within about 40 km, upstream regions and hand-defined geographic boxes. Offshore and border assignments may be wrong. Prefer mapped dive regions, islands, atolls and parks, then nearby towns of at least 100,000 within 20 km. Retain smaller places for matching. 2,855 areas and 120 coordinate pairs are null.
- scripts/sites/extra.json records individual name and location facts with a source URL and optional alternate spellings after the URL. Sources include OSM, Wikimedia, government records, open research and photo metadata found via Openverse. No article text, photos, descriptions or commercial guide compilations copied. The wall at Columbia Reef and the Padang Bay jetty are described geographically in photo captions. Their common dive names are normalized. Unknown positions remain null.
- [OpenDiveMap](https://opendivemap.com/docs) advertises ODbL. Checked all four pages of its [sites feed](https://api.opendivemap.com/v1/sites?limit=1000&offset=0). The source tag was SSI for 3,114 and absent for nine. No explicit OSM, Wikidata or own-contribution records. [OpenDeepMap](https://opendeepmap.com/) lists ODbL but no usable download was linked. Excluded both, Diveboard, commercial lists and Wikivoyage (share-alike compatibility unresolved).

## Reproduction and quality

Run `sh scripts/sites/get.sh` from the clone root with Node 24+, Python 3 and curl. Live snapshots can change. Each input is isolated and archives are read without extraction. Normalized name and alias matches within about 3.5 km merge into the earlier record. Numbering remains significant. Local-only spellings and some businesses or duplicates may remain.

The build used the supplied direct snapshots plus freshly fetched archives. The same live queries returned 4,593 OSM elements and the same 455 Wikidata IDs on a later check. Network inputs are build-time only. The tests load the bundled JSON.

Fresh random sample of 60 without replacement, visual label review. No definite businesses. One questionable generic label, Rastplatz in Switzerland (1/60, 1.7%). Abbreviations such as BB 1 are hard to evaluate. This does not verify diveability or positions.

Run `node scripts/sites/coverage.mjs`. Both sets were written before their respective first checks. The original benchmark improved from 129/161 to 161/161. The 100 further targets in benchmark2 improved from 50 to 97. Combined coverage is 258/261 (98.9%). The remaining targets are USS Arizona and USS Utah in the United States and King Kong in Thailand. Memorial wrecks were not added on location evidence alone.

The metric is a country-restricted substring search on names and aliases after ASCII punctuation removal. It can overcount shared names or combined sites and miss spelling variants. For example, the Philippines Cathedral match is at Pescador Island. The Jetty matches Padang Bai. Nearby spellings with different coordinates and sites named in different scripts can still duplicate. Area boxes and offshore country estimates are approximate.

## Offline coastlines

[Global Self-consistent Hierarchical High-resolution Geography (GSHHG) 2.3.7](https://www.soest.hawaii.edu/pwessel/gshhg/), Paul Wessel and Walter H. F. Smith, University of Hawaii and NOAA. Distributed under [LGPL v3 or later](https://www.gnu.org/licenses/lgpl-3.0.html). See [the distribution notice](../map/LICENSE.TXT).

The bundled data is clipped, simplified, quantized and delta encoded by
`scripts/build-coast.mjs`. The full resolution shoreline supplies half-degree
cells within two degrees of catalogue sites, including empty sea cells, and
10-degree cells worldwide. Simplification tolerances are 0.0006° near sites,
0.003° in surrounding cells and 0.006° worldwide. World coordinates are
rounded to 0.002°. Run `node src/map/coverage.mjs` to check layer selection. These maps are for logging only.

# Rediscover Blok M map

Street data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The derived database in [streets.json.gz](streets.json.gz) is available under
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It contains only
selected public geometry and road names. No player data is involved.

The 16 December 2026 snapshot covers the official edition with a margin.
To refresh, save the [OSM XML extract](https://api.openstreetmap.org/api/0.6/map?bbox=106.786,-6.251,106.808,-6.231)
and run `python3 extract.py /path/to/map.osm` here. Verify attribution and
coverage before distributing a refreshed extract. The snapshot is local
context, not a routing graph. It omits some paths, buildings and relations.
The raised building layer is stylized. Map pins and walking destinations
still come from the match. Recheck the park and M Bloc approach points
in the field before changing any coordinates.

The three stylized illustrations are from the Kelana Ria Blok M prototype.
They show the reading park, music market and bus terminal. They are decorative,
not evidence of signage, access, safety, exact entrances or answers.

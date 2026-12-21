# Feasibility decision for both demo neighborhoods

Use homeowner-confirmed recommendations only outside deterministic storm fixtures. No source qualified for automatic dispatch or billing. This is a negative readiness finding, not evidence that stations lack observations.

|Candidate probe|Evidence in Cloud|
|---|---|
|Solterra equivalent, [KAPA latest](https://api.weather.gov/stations/KAPA/observations/latest)|HTTPS proxy refused CONNECT with 403|
|Maple Grove equivalent, [KBJC latest](https://api.weather.gov/stations/KBJC/observations/latest)|HTTPS proxy refused CONNECT with 403|
|[NOAA station inventory](https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt)|same refusal|

Reproduce with curl -fsSL against each link. These are regional probes only. Synthetic polygons are placeholders, so station proximity and elevation representativeness cannot be inferred from seed geometry. No observation samples were retrieved. Station availability of measured new snow, actual cadence, historical completeness, typical and worst latency, correction behavior, units and permitted commercial volume are unverified for both candidates.

The supplied review cites [NWS](https://www.weather.gov/documentation/services-web-api) for ingestion and quality delays and [Open-Meteo ECMWF](https://open-meteo.com/en/docs/ecmwf-api) for modeled preceding-interval snowfall. Both documentation requests were also blocked. A historical timestamp cannot establish measurement. Even four scheduled polls per hour produce at most one independent increment from an hourly report. A daily total cannot resolve two independent 12-hour windows.

Before changing policy, select representative nonresidential reference points, compare station distances and elevation, and sample a full snow season per source. Retain interval units and revisions, count covered intervals over expected intervals, measure median and maximum receipt delay from interval end and compare corrections against dispatch decisions. Confirm licensing and quotas for 96 requests per station per day plus retries at 15-minute polling. Require reviewer acceptance of coverage and delay targets before enabling automatic observations.

# Live data layers

Falakun can show two kinds of live data on the globe. Both are **off** until you turn them on in **Layers > Live data**, and each has its own switch. Nothing is fetched while a layer is off.

Your browser asks each service directly. There is no Falakun server in between, no account and no key; requests carry no cookies and no referrer. Polling stops when you turn the layer off, when the tab is hidden, and when the view no longer shows what the layer draws.

## Aircraft (live)

- **Source:** [adsb.lol](https://adsb.lol/), `https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}`. The data is under the Open Database License (ODbL) 1.0; the page credits it as "Aircraft positions: adsb.lol contributors, ODbL".
- **When it shows:** zoom in until the Earth fills the screen (the Earth's radius on screen reaches half the shorter side of the window), with the clock at the live time (press **Now**). Until then a line at the bottom left says what to do. The zoom now goes in further than before, so the area around a city can fill the screen.
- **What it asks for:** aircraft within 250 nautical miles (the most the service allows) of the point under the middle of the view, at most once every 30 seconds. Moving the view by more than a third of that radius asks for the new area at the next allowed moment. A dashed circle shows the area of the data on screen.
- **Daily limit:** adsb.lol allows about 500 requests a day for each browser without a key. Falakun counts its own requests on this device and stops at 450 for the day; the Layers panel then says "Paused for today". Failed requests back off, up to five minutes apart.
- **Privacy:** aircraft are left out when adsb.lol flags them as military, or as on the PIA or LADD lists (owners who asked not to be shown), when they have no ICAO address (marked with `~`, such as TIS-B tracks), or when their address is in the US military block (`ADF7C8` to `AFFFFF`).
- **How it is drawn:** each aircraft is a small airliner outline drawn for Falakun, turned to its track and placed at its height above the ground. Between updates it moves along its track at its ground speed, for no more than 90 seconds. Colours follow height: grey on the ground, then green, blue, violet, gold and red from low to above 12,200 m. Aircraft without a track are dots. Callsigns show when there are 40 or fewer.
- **Card:** tap an aircraft for its callsign, registration, type, category, height (metres, with feet), ground speed (km/h, with knots), track, ICAO address and the age of its position. A Global Hawk (ICAO type `GLHK`) also shows the Global Hawk model.

## Earthquakes, past day

- **Source:** the [USGS earthquake feed](https://earthquake.usgs.gov/earthquakes/feed/), `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson`: magnitude 2.5 and above in the past day. Public domain; credited as "Earthquakes: USGS".
- **When it shows:** whenever the Earth is drawn as a globe. The feed only covers the past day, so with the clock far from now the marks are hidden and a line says so.
- **What it asks for:** the feed every five minutes while the layer is on.
- **How it is drawn:** a circle on the surface that grows with magnitude, red for the past hour, orange for the past six hours and gold for the rest of the day. Magnitude 5 and larger are labelled.
- **Card:** place, magnitude and its type, depth, time, and a link to the USGS event page. Links in the feed that do not point to the USGS event page are replaced by it. The USGS tsunami flag is shown when set; it marks a large event at sea and does not mean that a tsunami happened.

## Checks

`tests/live.test.js` checks the request URL, the privacy filter, both parsers, the motion between updates, the polling rules (gap, refresh, back-off, daily limit) and the page wiring, using the small fixtures in `tests/fixtures/` (`adsb-point.json`, `usgs-2.5_day.geojson`). The tests never reach the network.

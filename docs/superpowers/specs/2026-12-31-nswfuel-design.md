# NSW Fuel: design

Status: approved 31 Dec 2026

## Intent
An installable web app at `nswfuel.robcloud.org` that answers "where is the cheapest fuel now?" in NSW, shows price history, and says if it is better to fill up now or wait. It must feel like `bus.robcloud.org`: clean and fast. The owner lives in Hong Kong, so saved NSW places matter as much as "near me".

**Goals**
- Live prices, at most about 30 minutes behind the NSW source.
- Daily averages from August 2016; daily prices for each station for 2 years.
- A fill-up signal based on the price cycle, with its past accuracy shown.
- Useful offline: last prices, with their age.

**Not included:** login, price alerts, Tasmania, holidays as a forecast input.

**Failure, even if it works:** old prices shown as current; a signal shown without evidence; a slow first screen.

## Approaches
| | Trade-off |
|---|---|
| **A. Files in R2 (chosen)** | Fastest, fits the free plan. A new chart type needs a change to the nightly job. |
| B. D1 database | Flexible queries, but about 7 million rows (estimate). Probably needs Workers Paid. |
| C. GitHub Actions only | Fewest parts, but schedules run late, so live prices get old. |

## Parts
1. **App** (Cloudflare Pages, connected to GitHub): TypeScript, Vite, Leaflet, vite-plugin-pwa, idb-keyval. No framework. Theme, fonts and navigation follow `busArrivals-pwa`.
2. **Price Worker** (cron, every 30 minutes): gets an access token, calls "all prices", saves the response to R2 as `live/latest.json` and as a dated snapshot. It does not parse the prices, because the free plan allows 10 ms of CPU. The API key and secret are Worker secrets and never reach the browser.
3. **Nightly job** (GitHub Actions, Python): imports new monthly files, adds our snapshots for months not yet published, builds the history files, runs the forecast, uploads to R2.
4. **Data host:** R2 bucket on `nswfuel-data.robcloud.org`, with CORS for the app.

Quota: 48 calls a day is 1,488 in a 31-day month, against a listed 2,500.

## Data files
| File | Content |
|---|---|
| `live/latest.json` | NSW response, unchanged |
| `history/averages.json` | Daily average by fuel, with area and brand splits, from 2016 |
| `history/station/<code>.json` | Daily price for each fuel, last 2 years |
| `signal.json` | Per area and fuel: signal, expected 7-day change, past accuracy, date |
| `holidays.json` | NSW public holidays for chart marks |

## Import rules (found in the 124 real files)
- XLSX and CSV both occur, and the file extension or listed format can be wrong. Detect by content.
- Header is on row 1, 2, 3 or 4. August 2016 uses `FuelType`, not `FuelCode`.
- Blank station cells repeat the row above.
- Dates are real dates or `d/mm/yyyy` text.
- October 2020 and May 2022 also contain the next month. Remove duplicates.
- Files have no station code. Match to live stations by normalised address; report the match rate and do not guess.

## Screens
- **Nearby:** fuel picker, place picker, map with price pins, list by price, signal strip, age of data.
- **Station:** all fuels, address, directions link, 2-year chart with holiday marks.
- **Trends:** averages by fuel, brand and area; ranges 1M, 6M, 1Y, 5Y, All.
- **Saved:** places and stations, stored on the device.

## Signal
- Inputs: recent price changes and position in the cycle. Holidays are chart marks only.
- "Fill up now" if the expected 7-day change is +3 c/L or more; "Wait" if it is -3 c/L or less; otherwise "No clear change".
- Shown for an area and fuel only if a test on past data gives 7-day error at least 25% below "no change" and correct direction at least 75% of the time (moves above 3 c/L).
- Evidence, Sydney U91, 2020 to 2026: error 5.3 c/L against 8.9; direction 85%. Holidays changed this to 5.2 and 84%. Across 51 holiday events, the change in the 7 days before was -0.4 c/L (normal range -2.9 to +3.0).
- Hidden if the signal is more than 2 days old.

## Errors
- NSW API fails: keep the last file, show its age, and warn after 2 hours.
- Nightly job fails: the old history stays; GitHub sends a failure email.
- Location refused: use the last saved place, or Sydney.

## Tests
- Import: small samples of each irregular format.
- App logic: parsing, sorting, distance, data age, signal text.
- Browser run on phone and desktop sizes, in light and dark, with the production security headers.
- Live site check after deploy.

## My calls (change any of them)
- Default fuel U91; the app remembers your choice.
- Public repo, public app, attribution to NSW FuelCheck (the dataset lists Creative Commons Attribution Share-Alike).
- Snapshots are deleted after the official monthly file replaces them.

## Measured on 31 Dec 2026 (one trial call with the demo key NSW publishes)
- "All prices" v1 works: 1.77 MB, 250 KB compressed, NSW (and ACT) only. 2,411 fuel stations.
- The list also holds 911 EV charger prices: excluded.
- 38 prices are more than 90 days old, some from 2022: hidden. Prices more than 7 days old show their age.
- 99.4% of stations match the history by address or name.
- Tokens last 12 hours. The Worker keeps its token in KV, so token calls stay near 62 a month.

## Changes from the first draft, and why
- One snapshot file per Sydney day, overwritten each run: the last one is the day's close. No clean-up job needed.
- `history/averages.json` is split by fuel (`history/avg-U91.json`), so a phone loads only what it shows.
- Map tiles are OpenStreetMap. The NSW government map is too busy at town level.
- The four petrol grades share one signal, the mean of their forecasts: separate ones were no better and sometimes disagreed. Tested on 2020 to 2026 over five areas, only Sydney petrol passed (error 5.1 c/L against 8.8; direction 86%). Diesel and the other areas get no signal.
- A forecast under 3 c shows nothing: on past prices the change then stayed within 3 c only 29% of the time.
- Place search uses the suburbs and postcodes of stations, so a suburb with no station is not found.

## Needed from the owner
- NSW API key and secret, saved as Worker secrets.
- An R2 access token for GitHub Actions, saved as repository secrets.

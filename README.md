# NSW Fuel

The cheapest petrol and diesel near you in New South Wales, as an installable web app: https://nswfuel.robcloud.org

- **Nearby:** map and list around you or a suburb. Best value counts your fill, your discounts and the drive there.
- **Usually cheap:** how a station compares with the others within 10 km over 90 days.
- **Station:** all fuels, directions, and daily prices for two years.
- **Log:** your fill-ups, and what you saved against the stations nearby. Stays on the device; one CSV file is the backup.
- **Trends:** daily averages since August 2016, by area, brand and fuel.
- **Signal:** "Fill up now" or "Wait", from Sydney's price cycle. Shown only where it passed a test on past prices, with a scorecard of how each one turned out.

## How it works

| Part | What it does |
|---|---|
| `src/` | The app: TypeScript, Vite, Leaflet. Cloudflare Pages builds it on every push to `main`. |
| `worker/` | Worker `nswfuel-prices`: copies the NSW price list to R2 every 30 minutes. Emails the owner when prices stop for 3 hours or the nightly job for 36. |
| `pipeline/` | Nightly GitHub job: monthly NSW files and our daily snapshots in, history and signal files out. |
| R2 bucket `nswfuel` | The data, public at `https://nswfuel-data.robcloud.org`. |

The design and the evidence for the signal are in `docs/superpowers/specs/`.

## Set-up

1. Register at [api.nsw.gov.au](https://api.nsw.gov.au/Product/Index/22), create an app and subscribe it to the Fuel API.
2. Cloudflare dashboard, Workers, `nswfuel-prices`, Settings, Variables and Secrets: add the **secrets** `NSW_API_KEY`, `NSW_API_SECRET` and `ALERT_TO` (where failure emails go: a verified destination address in Email Routing).
3. Cloudflare dashboard, R2, API tokens: create a token with *Object Read & Write* on the bucket `nswfuel` only.
4. GitHub, this repo, Settings, Secrets and variables, Actions: add the **secrets** `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, and the **variable** `R2_ACCOUNT_ID`.
5. GitHub, Actions, *Nightly history*, Run workflow. The first run reads ten years of files and takes a few minutes.

## Develop

```sh
npm install
npm run dev
npm test                                          # app and Worker
pip install -r pipeline/requirements.txt       # made from requirements.in: see its first lines
python -m pytest pipeline
python pipeline/build.py --local out              # real history into out/; needs out/live/latest.json for the station files
npm run build && node scripts/browser_check.cjs out shots   # needs Playwright
cd worker && npx wrangler deploy                  # after a change to the Worker
```

A new host the app reads from must be added to the Content-Security-Policy in `public/_headers`.

Data: NSW Government, FuelCheck, Creative Commons Attribution Share-Alike. Map: © OpenStreetMap contributors.

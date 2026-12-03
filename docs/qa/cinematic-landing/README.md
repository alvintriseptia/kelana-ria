# Kelana Ria cinematic landing review

The Festival Poster landing page opens at `/`. The development Design Lab also mounts the same page at `/design-lab/landing/`.

## Launch

Use the Node version in `.nvmrc` and run these commands from the repository root.

```sh
npm ci
npm run build
PORT=3000 KELANA_ENV=local KELANA_DATABASE_PATH=:memory: npm start
```

Open [the homepage](http://localhost:3000/). To use the development Lab, run the API workspace on port 8787 and start the web workspace with `npm run dev --workspace @kelana-ria/web`. Restarting the in-memory API resets review rooms.

## A short review walk

1. Open either edition cover to read its introduction. **Lihat permainan** opens the catalog. **Punya kode?** opens the shared join dialog. Use **Menu** to choose a chapter.
2. Select one of the three numbered locations in the city. Read its story below the model. Try keyboard Tab and Enter as well as touch.
3. Inspect Monas, answer the clue, and read the story. Compare both answers, try replay, or skip. Mission state is local to the mounted page. The fact about the flame is sourced from [Jakarta Tourism](https://enjoy.jakarta.go.id/article/monumen-nasional-monas).
4. Switch between the transit and landmark paths. The available edition links come from the running catalog API. With the current official local seed, two Hide & Seek editions are listed. Rediscover Blok M remains in field verification, tracked by [#339](https://github.com/alvintriseptia/kelana-ria/issues/339).
5. Turn a journal page. In Studio Kreator, open the sketch and return to the model. Follow the Studio CTA to reach the existing signed-out gate. The final scene leads to the catalog.
6. Exercise returning-player paths in **Menu**. A local room created through the catalog also appears above the opening. The menu and footer expose the existing account, join, history, about and supported install actions. The demo appears when the API supplies a valid video ID.

## Decisions

The opening uses the Festival Poster direction with cobalt and orange screen prints, live typography, and equal space for Jakarta Edition and Rediscover Blok M. Each cover expands with a keyboard or touch. A matching published catalog title links to its pack and version. Other covers lead to the adventure selector.

The Monas observation uses the gameplay Lab's `MissionPanel` and Nature Green styling. The local example accepts “api”, “nyala api”, “lidah api” and “obor”. Both outcomes return to the map. Completing the example changes no room or score.

The four later chapters use format-specific miniatures, a photographic journal, the creator's sketchbook and a closing panorama. Native chapter links and the menu provide direct access throughout.

## Implementation boundary

| Concern | Source and behavior |
| --- | --- |
| Chapters and input | `apps/web/src/urban-journey/` contains shared Preact views driven by an artwork map, catalog view data and callbacks. |
| Landing adapter | `apps/web/src/landing-page.tsx` connects existing room storage, account, join modal, catalog, runtime video configuration and PWA helpers to the shared view. Edition links carry the actual pack ID and version from the catalog. Purchases and admissions remain in their normal flows. |
| Motion | The existing lazy `mountLandingGsap` lifecycle runs camera movement and a route draw after scrolling begins. Local CSS feedback handles selection and press. The reduced-motion composition settles immediately. Page disposal aborts listeners and requests, and reverts GSAP. |
| Isolation | The router loads the landing page on demand. Its artwork and motion stay outside the catalog precache. The nested Design Lab HTML entry is available in Vite development. |
| Fixtures and failure states | Browser QA uses an isolated in-memory server, local rooms, failed image/API requests, emulated offline mode, and an intercepted configured video. Replay and reset are available without external services. |
| Artwork | [Manifest, provenance, layer contract and crop specifications](ARTWORK.md) |
| Evidence | [Rendered screenshots and measurements](evidence/README.md) |

## Verification commands

```sh
npm run build
npm run qa:landing --workspace @kelana-ria/web
npm run qa --workspace @kelana-ria/web
npm run qa:design-lab --workspace @kelana-ria/web
node apps/web/qa/cinematic-landing.mjs
node apps/web/qa/cinematic-profile.mjs
python3 -m unittest discover -s factory -v
```

The browser checks accept the existing `CHROMIUM_PATH` override. The profile measures the production homepage. It writes its results under `apps/web/qa-results/cinematic-landing/`.

Physical-device behavior and first-time visitor comprehension still need field review.

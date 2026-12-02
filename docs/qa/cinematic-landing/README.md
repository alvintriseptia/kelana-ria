# Kelana Ria cinematic landing review

**Review route** `/design-lab/landing/`
**Review boundary** Internal Design Lab, awaiting visual acceptance.
**Baseline** `ec47b64755a08d03ecbe0dc02a9a68e9adad84de`. The review branch includes the current entry/results Lab and runtime-profile decisions. The existing Lab links to this journey under **Indeks pratinjau**.

## Launch

Use the Node version in `.nvmrc` and run these commands from the repository root.

```sh
npm ci
npm run build
KELANA_ENV=local KELANA_DATABASE_PATH=:memory: npm start --workspace @kelana-ria/api
```

In another terminal start Vite and open [the internal preview](http://localhost:3000/design-lab/landing/).

```sh
npm run dev --workspace @kelana-ria/web -- --port 3000 --strictPort
```

The API listens on 8787. Vite proxies same-origin API traffic to it. A different local API can be selected through `KELANA_API_ORIGIN`. Restarting the in-memory API resets its review rooms. The discovery mission works immediately with no account or device permissions.

## A short review walk

1. In the opening, follow **Monas** along the route to the city diorama. **Lihat Cara Bermain** jumps to the example mission. Scroll from the opening to see the change from city to miniature. Use **Menu** to choose any chapter.
2. Select one of the three numbered locations in the city. Read its story below the model. Try keyboard Tab and Enter as well as touch.
3. Inspect Monas, answer the clue, and read the story. Compare both answers, try replay, or skip. Mission state is local to the mounted page. The fact about the flame is sourced from [Jakarta Tourism](https://enjoy.jakarta.go.id/article/monumen-nasional-monas).
4. Switch between the transit and landmark paths. The available edition links come from the running catalog API. With the current official local seed, two Hide & Seek editions are listed. Rediscover Blok M remains in field verification, tracked by [#339](https://github.com/alvintriseptia/kelana-ria/issues/339).
5. Turn a journal page. In Studio Kreator, open the sketch and return to the model. Follow the Studio CTA to reach the existing signed-out gate. The final scene leads to the catalog.
6. Exercise returning-player paths in **Menu**. A local room created through the catalog also appears below the opening. The menu and footer expose the existing account, join, history, about and supported install actions. The demo appears when the API supplies a valid video ID.

## Decisions

The opening uses Monas as a visual landmark and as the first optional shortcut. As the visitor scrolls, a photographic plate gives way to a scale model. Its buttons, route line and story remain usable independently of the images. The tutorial asks one observation question with a generous reveal for either answer. Discovery is the entire reward.

The crossroads reuses the same model-making materials at object scale. A change of format changes the miniature, map plate, description and edition destinations together. The journal gives the story a quieter photographic interval. In the workshop, an independent sketch leaf shows how observing a detail can lead to writing a mission. The final aerial view returns the visitor to the real city.

The expressive profile keeps the approved forest, lime, cream, gold and navy palette with DM Sans and Barlow Condensed. The opening uses angled lime lettering strips, a perforated ticket for the catalog link, and a dashed route laid over the city. The Monas wayfinding sign leads into the diorama. On phones the story sits below the monument, with one compact menu and a full chapter trail. Native document scrolling, native fragment links and native menu dialog behavior keep every chapter reachable.

## Implementation boundary

| Concern | Source and behavior |
| --- | --- |
| Chapters and input | `apps/web/src/urban-journey/` contains shared Preact views driven by an artwork map, catalog view data and callbacks. The chapter components can be mounted by the public route after acceptance. |
| Review adapter | `apps/web/src/design-lab/landing/` connects existing room storage, account, join modal, catalog, runtime video configuration and PWA helpers to the shared view. Edition links carry the actual pack ID and version from the catalog. Purchases and admissions remain in their normal flows. |
| Motion | The existing lazy `mountLandingGsap` lifecycle runs camera movement and a route draw after scrolling begins. Local CSS feedback handles selection and press. The reduced-motion composition settles immediately. Page disposal aborts listeners and requests, and reverts GSAP. |
| Isolation | The nested Vite HTML entry is reachable in the development Lab. The default production build continues to use the public `index.html` as its entry. No new framework, backend route, entitlement, service-worker route or precache asset is required. |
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

The browser checks accept the existing `CHROMIUM_PATH` override. The cinematic profile bundles only the internal review entry in a temporary directory. It writes its results under `apps/web/qa-results/cinematic-landing/`.

## Production integration after visual acceptance

1. Record the reviewed Git revision, accepted chapters and requested changes. Coordinate the public adapter change with the owners of current Studio, catalog and game-admission work.
2. Obtain final art approval, record source permissions, and verify crops and accessibility against the accepted screenshots. Replace the illustrative workshop plate with independent production layers when available.
3. Bind the accepted shared view to the public landing mount and its existing navigation callbacks. Move only approved assets into a production asset directory. Reuse the existing shell, account, join, resume, guide, install and video services. Recheck edition and admission state from the server at integration time.
4. Run the normal public-route tests, preview journeys, install/offline checks and three-run catalog cold-load profile. Add a production landing profile before rollout. Verify the final bundle graph, worker shell, browser history, responsive layouts and focus restoration.
5. Review on physical Android and iOS phones and in installed mode. Collect first-time participant observations on hotspot discovery, clue comprehension and navigation. Publish through the repository's ordinary approval and release process.

Physical-device behavior, participant comprehension, final commissioned artwork and owner visual acceptance remain open.

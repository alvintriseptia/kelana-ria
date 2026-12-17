# Claim the City · Blok M Rush

The homepage and `/play` enter the official Rediscover Blok M online edition through the catalog. If unavailable, players can choose another Claim edition. The catalog controls account access, room creation and resume. The shared ClaimTabletop UI consumes the authorized match, GPS and standings. The HUD compares the current team with the highest-ranked opponent. Skor lists every team.

`online.tsx` and `online.css` supply the Rush artwork and type. The live board uses `../claim/rush-match.css` and retains MapLibre for player markers, team updates and camera state. Run `npm run qa:rulebook-claim -w @kelana-ria/web` to test multiplayer with simulated locations.

## Optional shared-phone game

Choose the one-phone link in the edition details or open `/play?local=1`. Run `npm run dev` or use `npm run build` and `npm start` from the repository root.

A pair plays cooperatively or two teams pass one device between turns. Each team gets three turns and one double-point attempt. A better performance can transfer territory. Only completed turns are saved in this browser. Check-in is self-reported. The optional location marker helps orient players. Room invitations and account-backed online editions keep their own rules and storage.

- `challenges.js` contains the on-site instructions. `game.js` handles the timers, inputs, handoffs, scoring and local history.
- `board.js` projects the bundled OpenStreetMap extract with a Three.js camera onto canvas. See `map-license.txt` for the extract bounds, encoding and attribution. Heights are illustrative. Confirm venue access and route details on site before an organized event.
- `npm run qa:landing -w @kelana-ria/web` exercises both launch paths, three co-op missions, reload, a competitive takeover, passes and results with simulated inputs. Screenshots go to `apps/web/qa-results/rush-*.png`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { createTestCommunity, makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

test("Studio Claim invite rooms keep guest seats, mode boundaries and repeatable runs", async t => {
  const clock = { now: 1_800_000_000_000 };
  const email = "official@kelana.test";
  const server = createSoloServer({
    databasePath: ":memory:", now: () => clock.now,
    allowSandboxAuthOtp: true, officialEditionEmail: email, publishBundledClaimEditions: false,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const endpoint = "/api/rulebooks";
  const host = makeClient(origin);
  const outsider = makeClient(origin);
  const draft = { packId: "official-rediscover-blok-m", version: 1, roomMode: "sandbox" };
  const create = { ...draft, type: "start-claim-playtest" };
  assert.equal((await outsider.post(endpoint, create)).status, 401);
  await signInWithSandboxOtp(outsider, "outsider@kelana.test", "Outsider");
  assert.equal((await outsider.post(endpoint, create)).status, 404);
  await signInWithSandboxOtp(host, email, "Official host");
  const studio = (await host.get(`${endpoint}?role=writer`)).body;
  for (const id of [draft.packId, "official-jakarta-edition"]) {
    const { pack, snapshot } = studio.versions.find(record => record.packId === id && record.version === 1);
    const summary = `Uji privat ${pack.meta.title}`;
    const saved = await host.post(endpoint, {
      type: "save-draft", intent: "studio-edit", pack: { ...pack, meta: { ...pack.meta, summary } }, snapshot,
    });
    assert.equal(saved.status, 200, `${id}: ${JSON.stringify(saved.body)}`);
    assert.equal(saved.body.record.pack.meta.summary, summary);
  }
  const [first, retry] = await Promise.all([host.post(endpoint, create), host.post(endpoint, create)]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.room.playtestRoom, retry.body.room.playtestRoom);
  const room = { ...draft, playtestRoom: first.body.room.playtestRoom };
  const act = (client, type, fields = {}, key = room) => client.post(endpoint, { ...key, type, ...fields });
  async function accepted(client, type, fields, key) {
    const response = await act(client, type, fields, key);
    assert.equal(response.status, 200, `${type} ${JSON.stringify(response.body)}`);
    return response.body;
  }
  assert.equal((await accepted(host, "read-claim-playtest-setup", {}, draft)).activeRoom.playtestRoom, room.playtestRoom);
  assert.equal((await act(outsider, "read-claim-team-lobby")).status, 404);
  assert.equal((await act(outsider, "read-claim-invite", { roomMode: "competitive-tabletop" })).status, 404);
  assert.equal((await act(host, "read-claim-team-lobby", { publicRoom: `C-${"0".repeat(32)}` })).status, 404);
  const catalog = (await host.get(`${endpoint}/catalog`)).body;
  assert.ok(!catalog.editions.some(item => item.packId === draft.packId));
  assert.ok(!catalog.activeRooms.some(item => item.roomCode === room.playtestRoom));

  const east = makeClient(origin);
  const west = makeClient(origin);
  const { invitation } = await accepted(east, "read-claim-invite");
  assert.deepEqual(invitation.teams.map(team => team.memberCount), [0, 0]);
  assert.ok(!JSON.stringify(invitation).includes("correctChoiceId"));
  const [one, two] = invitation.teams.map(team => team.teamId);
  assert.equal(first.body.room.speed, 1);
  assert.equal((await act(host, "start-claim-team-match")).body.error, "teams-not-ready");
  await accepted(east, "join-claim-invite", { teamId: one, name: "Timur" });
  await accepted(west, "join-claim-invite", { teamId: two, name: "Barat" });
  assert.equal((await act(east, "set-claim-sandbox-speed", { speed: 4 })).status, 403);
  assert.equal((await act(host, "set-claim-sandbox-speed", { speed: 3 })).status, 400);
  assert.equal((await accepted(host, "set-claim-sandbox-speed", { speed: 2 })).room.speed, 2);
  assert.equal((await accepted(west, "read-claim-team-lobby")).room.speed, 2);
  const events = `${origin}${endpoint}/claim-team/sandbox/${draft.packId}/${draft.version}/events?playtestRoom=${room.playtestRoom}`;
  assert.equal((await fetch(events)).status, 404);
  const cookie = [...east.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  const stream = await fetch(events, { headers: { cookie }, signal: AbortSignal.timeout(4000) });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get("content-type"), /^text\/event-stream/);
  const decoder = new TextDecoder();
  let updates = "";
  for await (const chunk of stream.body) {
    updates += decoder.decode(chunk, { stream: true });
    if (updates.includes("event: rev")) break;
  }
  assert.match(updates, /event: rev/);
  const member = makeClient(origin);
  await accepted(member, "join-claim-invite", { teamId: one, name: "Anggota" });
  assert.equal((await act(member, "set-claim-team-ready", { ready: true })).status, 403);
  assert.equal((await act(east, "start-claim-team-match")).status, 403);
  await accepted(east, "set-claim-team-ready", { ready: true });
  await accepted(west, "set-claim-team-ready", { ready: true });
  await accepted(host, "start-claim-team-match");
  assert.equal((await act(host, "set-claim-sandbox-speed", { speed: 4 })).status, 409);
  assert.equal((await act(outsider, "read-claim-invite")).status, 404);
  assert.equal((await act(outsider, "join-claim-invite", { teamId: one, name: "Terlambat" })).body.error, "claim-invite-closed");
  const lobby = (await accepted(east, "read-claim-team-lobby")).lobby;
  assert.equal(lobby.teamId, one);
  assert.equal(lobby.isCaptain, true);
  assert.equal(lobby.roster.length, 1);
  const match = await accepted(east, "read-claim-team-match");
  assert.equal(match.scope, "team");
  assert.equal(match.room.locationMode, "selected-landmark");
  assert.equal(match.sandbox.facilitator, undefined);
  const move = { action: { type: "select-location", landmarkId: "bm-m-bloc", actionId: "studio-location-1" } };
  assert.equal((await act(member, "claim-team-match-action", move)).status, 403);
  await accepted(east, "claim-team-match-action", move);
  await accepted(east, "claim-team-match-action", move);
  assert.equal((await accepted(east, "read-claim-team-match")).tabletop.movement.atLandmarkId, "bm-m-bloc");
  assert.equal((await accepted(east, "read-claim-team-match")).tabletop.movement.travel, null);
  await accepted(east, "claim-team-match-action", {
    action: { type: "start", landmarkId: "bm-m-bloc", actionId: "studio-challenge-1" },
  });
  const nextMove = { action: { type: "select-location", landmarkId: "bm-blok-m-plaza", actionId: "studio-location-2" } };
  assert.equal((await act(east, "claim-team-match-action", nextMove)).body.error, "team-busy");
  const pause = { actionId: "pause-claim-test", action: { type: "pause" } };
  assert.equal((await act(east, "claim-sandbox-control", pause)).status, 403);
  await accepted(host, "claim-sandbox-control", pause);
  await accepted(host, "claim-sandbox-control", {
    actionId: "finish-claim-test", action: { type: "advance", durationMs: 7_200_000 },
  });
  assert.equal((await accepted(host, "read-claim-playtest-report")).report.state, "insufficient-cohort");
  assert.equal((await act(east, "claim-team-match-action", nextMove)).body.error, "game-ended");
  assert.equal((await act(east, "read-claim-playtest-report")).status, 404);
  assert.equal((await accepted(host, "read-claim-playtest-setup", {}, draft)).latestCompletedRoom.playtestRoom, room.playtestRoom);
  const newRoom = (await host.post(endpoint, create)).body.room;
  assert.notEqual(newRoom.playtestRoom, room.playtestRoom);
  const waiting = { ...draft, playtestRoom: newRoom.playtestRoom };
  await accepted(host, "close-claim-team-lobby", {}, waiting);
  assert.equal((await act(outsider, "read-claim-invite", {}, waiting)).status, 404);

  assert.equal((await host.post(endpoint, { ...create, roomMode: "competitive-tabletop" })).status, 400);
  const third = await host.post(endpoint, create);
  assert.equal(third.status, 200, JSON.stringify(third.body));
  const threeTeamRoom = { ...draft, playtestRoom: third.body.room.playtestRoom };
  await accepted(host, "save-claim-invite-team", { name: "Tim 3", requestId: "third-team" }, threeTeamRoom);
  await accepted(host, "set-claim-sandbox-speed", { speed: 2 }, threeTeamRoom);
  const teams = (await accepted(host, "read-claim-team-lobby", {}, threeTeamRoom)).lobby.teams;
  assert.equal(teams.length, 3);
  await Promise.all(teams.map(async (team, index) => {
    const guest = makeClient(origin);
    await accepted(guest, "join-claim-invite", { teamId: team.teamId, name: `Kapten ${index + 1}` }, threeTeamRoom);
    await accepted(guest, "set-claim-team-ready", { ready: true }, threeTeamRoom);
  }));
  await accepted(host, "start-claim-team-match", {}, threeTeamRoom);
  clock.now += 3_600_001;
  await accepted(host, "read-claim-team-match", {}, threeTeamRoom);
  const report = (await accepted(host, "read-claim-playtest-report", {}, threeTeamRoom)).report;
  assert.equal(report.state, "available");
  assert.equal(report.teamsStarted, 3);
  assert.equal(report.controls.pause, 0);
});

test("Claim Studio validates authored drafts and launches private GPS and Sandbox rooms", async t => {
  const server = createSoloServer({ databasePath: ":memory:", allowSandboxAuthOtp: true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const client = makeClient(`http://127.0.0.1:${server.address().port}`);
  const endpoint = "/api/rulebooks";
  const create = { type: "create-claim-studio-draft", title: "Jelajah Kota", byline: "Tim QA", cityLabel: "Kota Uji" };
  assert.equal((await client.post(endpoint, create)).status, 401);
  await signInWithSandboxOtp(client, "creator@kelana.test", "Kreator");
  const created = await client.post(endpoint, { ...create, communitySlug: await createTestCommunity(client) });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { pack, snapshot, packId, version } = created.body.record;
  assert.equal(pack.session.minTeams, 2);
  assert.deepEqual(snapshot.boundaryPolygon, []);
  const key = { packId, version };
  const launch = { ...key, type: "start-claim-playtest", roomMode: "real-gps" };
  assert.equal((await client.post(endpoint, launch)).body.error, "validation-failed");
  assert.equal((await client.post(endpoint, { type: "save-draft", pack, snapshot, rehashSnapshot: true })).body.error, "validation-failed");
  const save = { type: "save-draft", intent: "studio-edit", pack, snapshot };
  pack.meta.title = "Jelajah Baru";
  const saved = await client.post(endpoint, save);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.record.pack.meta.title, "Jelajah Baru");
  assert.equal(saved.body.validation.ok, false);
  assert.equal((await client.post(endpoint, { ...save, snapshot: { ...snapshot, startPoint: null } })).status, 400);
  snapshot.startPoint = { id: "start", name: "Titik Awal", accessNotes: "Pintu depan", latitude: -6.2, longitude: 106.8 };
  snapshot.boundaryPolygon = [
    { latitude: -6.21, longitude: 106.79 }, { latitude: -6.19, longitude: 106.79 }, { latitude: -6.19, longitude: 106.81 },
    { latitude: -6.21, longitude: 106.81 },
  ];
  pack.geography.landmarks = [{
    ...snapshot.startPoint, id: "gallery", name: "Galeri", transitSummary: "Jalan kaki", publicHours: "09–17",
    challenge: { timeLimitMs: 60_000, effortMinutes: 3, steps: [{ primitive: "photo_proof", prompt: "Foto pintu galeri" }] },
  }];
  pack.session.minTeams = 3;
  pack.session.maxTeams = 4;
  assert.equal((await client.post(endpoint, save)).body.validation.ok, true);
  const checked = await client.post(endpoint, { ...key, type: "check-claim-studio-draft" });
  assert.equal(checked.body.validation.ok, true);
  for (const roomMode of ["real-gps", "sandbox"]) {
    const room = await client.post(endpoint, { ...launch, roomMode });
    assert.equal(room.status, 200, JSON.stringify(room.body));
  }
  const real = (await client.post(endpoint, launch)).body.room;
  assert.equal(real.speed, 1);
  const roomKey = { ...key, roomMode: "real-gps", playtestRoom: real.playtestRoom };
  const lobby = (await client.post(endpoint, { ...roomKey, type: "read-claim-team-lobby" })).body;
  assert.equal(lobby.lobby.teams.length, 2);
  assert.equal(lobby.lobby.invite.minTeams, 3);
  assert.equal(lobby.lobby.invite.maxTeams, 4);
  assert.equal(lobby.lobby.invite.minTeamSize, pack.session.minTeamSize);
  assert.equal((await client.post(endpoint, { ...roomKey, type: "set-claim-sandbox-speed", speed: 2 })).status, 400);
  assert.equal((await client.post(endpoint, { ...roomKey, type: "claim-sandbox-control", action: { type: "pause" } })).status, 400);
  const guest = makeClient(`http://127.0.0.1:${server.address().port}`);
  const invite = await guest.post(endpoint, { ...roomKey, type: "read-claim-invite" });
  assert.equal(invite.body.invitation.roomMode, "real-gps");
  const teamId = invite.body.invitation.teams[0].teamId;
  assert.equal((await guest.post(endpoint, { ...roomKey, type: "join-claim-invite", teamId, name: "Kapten" })).status, 200);
  assert.equal((await guest.post(endpoint, { ...roomKey, type: "set-claim-team-ready", ready: true })).body.error, "team-needs-players");
  assert.equal((await guest.post(endpoint, { ...roomKey, roomMode: "sandbox", type: "read-claim-team-lobby" })).status, 404);
});

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

test("Jakarta invitation rooms start with dynamic teams and keep guest seats across a restart", async t => {
  const dir = await mkdtemp(join(tmpdir(), "jakarta-invite-"));
  const now = 1_800_000_000_000;
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  async function listen(port = 0) {
    server = createSoloServer({ databasePath: join(dir, "game.sqlite"), runtimeMode: "local", now: () => now, allowSandboxAuthOtp: true });
    await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
    return server.address().port;
  }
  const port = await listen();
  const origin = `http://127.0.0.1:${port}`;
  const endpoint = "/api/rulebooks";
  const host = makeClient(origin);
  const outsider = makeClient(origin);
  const pack = { packId: "official-jakarta-edition", version: 1 };
  const create = { ...pack, type: "create-public-claim-lobby", setup: "invite", requestId: "jakarta-invite-qa" };
  assert.equal((await outsider.post(endpoint, create)).status, 401);
  const signedIn = await signInWithSandboxOtp(host, "host@jakarta-invite.test", "Host QA");
  const listing = (await host.get(`${endpoint}/catalog`)).body.editions.find(item => item.packId === pack.packId);
  assert.equal(listing.inviteLobby, true);
  const created = await host.post(endpoint, create);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal((await host.post(endpoint, create)).body.publicRoom, created.body.publicRoom);
  const room = { ...pack, publicRoom: created.body.publicRoom, roomMode: "real-gps" };
  const act = (client, type, fields = {}) => client.post(endpoint, { ...room, type, ...fields });
  const accepted = async (client, type, fields) => {
    const response = await act(client, type, fields);
    assert.equal(response.status, 200, `${type} ${JSON.stringify(response.body)}`);
    return response.body;
  };
  const lobby = (client = host) => accepted(client, "read-claim-team-lobby").then(result => result.lobby);
  const shortcut = async client => (await client.get(`${endpoint}/catalog`)).body.activeRooms
    .find(item => item.roomCode === room.publicRoom);
  assert.equal((await shortcut(host)).phase, "lobby");
  assert.equal(await shortcut(outsider), undefined);
  const initial = await lobby();
  assert.deepEqual(initial.teams.map(team => team.name), ["Tim 1", "Tim 2"]);
  const invitePath = `${endpoint}/claim-team/invites/${initial.invite.code}`;
  assert.equal((await outsider.get(invitePath)).body.invitation.publicRoom, room.publicRoom);
  assert.equal((await act(outsider, "read-claim-team-lobby")).status, 404);
  assert.equal((await act(host, "start-claim-team-match")).body.error, "teams-not-ready");

  await accepted(host, "save-claim-invite-team", { teamId: initial.teams[0].teamId, name: "Jelajah Kota" });
  const add = index => accepted(host, "save-claim-invite-team", { name: `Pelacak ${index}`, requestId: `add-team-${index}` });
  await Promise.all(Array.from({ length: 10 }, (_, i) => add(i + 3)));
  await add(12);
  assert.equal((await act(host, "save-claim-invite-team", { name: "Nama lain", requestId: "add-team-12" })).status, 409);
  const teams = (await lobby()).teams;
  assert.equal(teams.length, 12);

  async function joinTeam(team, name) {
    const guest = makeClient(origin);
    const preview = await accepted(guest, "read-claim-invite");
    assert.equal(preview.invitation.teams.length, 12);
    assert.deepEqual(Object.keys(preview.invitation.teams[0]).sort(), ["memberCount", "name", "teamId"]);
    const joined = await accepted(guest, "join-claim-invite", { teamId: team.teamId, name });
    assert.equal(joined.lobby.teamId, team.teamId);
    assert.equal(joined.lobby.invite.names[joined.lobby.invite.playerId], name);
    return guest;
  }
  const groups = await Promise.all(teams.map(async (team, i) => {
    const captain = await joinTeam(team, `Kapten ${i + 1}`);
    assert.equal((await lobby(captain)).isCaptain, true);
    assert.equal((await act(captain, "set-claim-team-ready", { ready: true })).body.error, "team-needs-players");
    const member = await joinTeam(team, `Anggota ${i + 1}`);
    await accepted(captain, "set-claim-team-ready", { ready: true });
    return { captain, member };
  }));
  const first = groups[0];
  const firstTeam = teams[0].teamId;
  const more = await Promise.all(Array.from({ length: 10 }, (_, i) => joinTeam(teams[0], `Tambahan ${i + 1}`)));
  assert.equal((await lobby()).teams[0].memberCount, 12);
  assert.equal((await lobby()).teams[0].ready, false);
  const memberLobby = await lobby(first.member);
  const captainLobby = await lobby(first.captain);
  assert.equal(Object.keys(memberLobby.invite.names).length, 12);
  assert.equal(memberLobby.roster.length, 1);
  assert.equal(JSON.stringify(await lobby()).includes(signedIn.body.user.userId), false);
  assert.equal(JSON.stringify(await lobby()).includes([...first.member.cookies.values()][0]), false);
  assert.equal((await act(first.member, "set-claim-team-ready", { ready: true })).status, 403);
  assert.equal((await act(first.captain, "move-claim-invite-player", { teamId: teams[1].teamId })).body.error, "transfer-before-moving");
  await accepted(host, "transfer-claim-captain", { teamId: firstTeam, memberId: memberLobby.invite.playerId });
  await accepted(first.captain, "join-claim-invite", { teamId: teams[1].teamId, name: "Ignore retry" });
  assert.equal((await lobby(first.captain)).teamId, firstTeam);
  assert.equal((await lobby(first.captain)).isCaptain, false);
  assert.equal((await lobby(first.captain)).invite.playerId, captainLobby.invite.playerId);
  await accepted(first.member, "set-claim-team-ready", { ready: true });

  const late = makeClient(origin);
  await accepted(late, "read-claim-invite");
  const [start, lateJoin] = await Promise.all([
    act(host, "start-claim-team-match"), act(late, "join-claim-invite", { teamId: firstTeam, name: "Pemain terlambat" }),
  ]);
  if (start.status === 200) assert.equal(lateJoin.body.error, "claim-invite-closed");
  else {
    assert.equal(start.body.error, "teams-not-ready");
    assert.equal(lateJoin.status, 200);
    await accepted(late, "move-claim-invite-player", { teamId: null });
    await accepted(first.member, "set-claim-team-ready", { ready: true });
  }
  const started = await accepted(host, "start-claim-team-match");
  assert.equal(started.match.standings.length, 12);
  assert.equal(started.match.deadline - started.match.now, 480 * 60_000);
  assert.equal((await outsider.get(invitePath)).status, 404);
  assert.equal((await first.member.get(invitePath)).body.invitation.publicRoom, room.publicRoom);
  assert.equal((await act(outsider, "read-claim-team-match")).status, 404);
  assert.equal((await act(first.member, "move-claim-invite-player", { teamId: teams[1].teamId })).status, 400);
  assert.equal((await accepted(more[0], "read-claim-team-match")).match.isCaptain, false);

  const action = { type: "start", actionId: "guest-start-landmark", landmarkId: "jkt-monas", fix: {
    latitude: -6.17615, longitude: 106.82292, accuracy: 5, timestamp: now,
  } };
  assert.equal((await act(first.captain, "claim-team-match-action", { action })).body.error, "captain-only");
  assert.equal((await shortcut(first.member)).roomKind, "claim-team");
  assert.equal((await shortcut(first.member)).phase, "active");
  await accepted(first.member, "claim-team-match-action", { action });
  const receipt = { receiptActionId: action.actionId };
  assert.equal((await accepted(first.member, "read-claim-team-match", receipt)).actionAccepted, true);
  assert.equal((await accepted(first.captain, "read-claim-team-match", receipt)).actionAccepted, false);
  const photoPath = `${endpoint}/claim-team/photos/${pack.packId}/1/missing/0?claimRoom=${room.publicRoom}`;
  assert.equal((await outsider.get(photoPath)).status, 404);
  assert.equal((await first.member.get(photoPath)).status, 409);
  const submitPath = `${endpoint}/claim-team/${pack.packId}/1/submit?claimRoom=${room.publicRoom}`;
  assert.equal((await outsider.post(submitPath, {})).status, 404);
  assert.equal((await first.captain.post(submitPath, {})).body.error, "captain-only");

  await new Promise(resolve => server.close(resolve));
  const restartedPort = await listen();
  const reconnect = makeClient(`http://127.0.0.1:${restartedPort}`);
  const cookie = Array.from(first.member.cookies, ([name, value]) => `${name}=${value}`).join("; ");
  const readRestored = async (type, fields) => {
    const result = await reconnect.post(endpoint, { ...room, type, ...fields }, { cookie });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body;
  };
  const restored = (await readRestored("read-claim-team-lobby")).lobby;
  assert.equal(restored.isCaptain, true);
  assert.equal(restored.invite.playerId, memberLobby.invite.playerId);
  assert.equal(restored.teams[0].name, "Jelajah Kota");
  assert.equal(restored.teams[0].memberCount, 12);
  const replayed = await readRestored("read-claim-team-match", receipt);
  assert.equal(replayed.actionAccepted, true);
  const restoredMatch = replayed.match;
  assert.equal(restoredMatch.standings.length, 12);
  assert.equal(restoredMatch.attempt.landmarkId, "jkt-monas");
});

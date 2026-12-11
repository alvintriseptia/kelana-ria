import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSoloServer } from "../../api/dist/index.js";
import { claimTeamDraft } from "../../api/test/fixtures/claim-team-draft.mjs";
import { createQaCommunity, signInQaContext } from "./studio-navigation.mjs";

export async function verifyClaimTeamReconnect(browser, staticDir) {
  const directory = await mkdtemp(join(tmpdir(), "kelana-browser-claim-"));
  const databasePath = join(directory, "claim.sqlite");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const contexts = [context];
  let clock = 1_800_000_000_000;
  let server;
  let port = 0;
  async function startServer() {
    server = createSoloServer({ databasePath, staticDir, allowSandboxAuthOtp: true, now: () => clock });
    await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
    port = server.address().port;
  }
  async function stopServer() {
    if (!server) return;
    const previous = server;
    server = undefined;
    await new Promise(resolve => previous.close(resolve));
  }
  try {
    await startServer();
    const origin = `http://127.0.0.1:${port}`;
    const packId = "qa-private-claim-reconnect";
    const version = 1;
    const accounts = {};
    for (const name of ["host", "east", "east-member", "west", "west-member", "outsider"]) {
      clock += 16 * 60_000;
      const member = name === "east-member" ? context : await browser.newContext();
      if (member !== context) contexts.push(member);
      const { user } = await signInQaContext(member, origin, `reconnect-${name}@kelana.test`);
      accounts[name] = { id: user.userId, context: member };
    }
    async function send(actor, type, extra = {}, expectedStatus = 200) {
      const response = await accounts[actor].context.request.post(`${origin}/api/rulebooks`, {
        data: { type, packId, version, ...extra },
      });
      const body = await response.json();
      assert.equal(response.status(), expectedStatus, JSON.stringify(body));
      return body;
    }
    const bundle = claimTeamDraft(packId);
    const point = bundle.pack.geography.landmarks[0];
    point.challenge = {
      effortMinutes: 4, timeLimitMs: 3 * 60_000,
      steps: [{ primitive: "observation_input", prompt: "Private browser QA task.", inputMode: "text", acceptedAnswers: ["taman"] }],
    };
    const communitySlug = await createQaCommunity(accounts.host.context, origin);
    await send("host", "save-draft", { ...bundle, rehashSnapshot: true, communitySlug });
    await send("host", "create-claim-team-lobby", { roster: ["east", "west"].map(team => ({
      teamId: team, captainId: accounts[team].id,
      memberIds: [accounts[team].id, accounts[`${team}-member`].id],
    })) });
    for (const team of ["east", "west"]) await send(team, "set-claim-team-ready", { ready: true });
    const { match } = await send("host", "start-claim-team-match");

    const path = `/api/rulebooks/claim-team/${packId}/${version}/events`;
    const outsider = await accounts.outsider.context.request.get(origin + path);
    assert.equal(outsider.status(), 404);
    const page = await context.newPage();
    await page.goto(origin + "/catalog");
    await page.evaluate(path => {
      window.claimTeamFeed = { revisions: [], openings: 0 };
      const source = new EventSource(path);
      source.addEventListener("open", () => window.claimTeamFeed.openings++);
      source.addEventListener("rev", event => window.claimTeamFeed.revisions.push({ id: event.lastEventId, ...JSON.parse(event.data) }));
    }, path);
    await page.waitForFunction(() => window.claimTeamFeed.revisions.length === 1);
    const act = (actor, action, status) => send(actor, "claim-team-match-action", { action }, status);
    const fix = () => ({ latitude: point.latitude, longitude: point.longitude, accuracy: 20, timestamp: clock });
    const start = { type: "start", landmarkId: point.id, actionId: "browser-start", fix: fix() };
    assert.equal((await act("east-member", start, 403)).error, "captain-only");
    const { attemptId, revision: startedRevision } = await act("east", start);
    await page.waitForFunction(revision => window.claimTeamFeed.revisions.at(-1)?.revision === revision, startedRevision);
    const original = (await send("east-member", "read-claim-team-match")).match.attempt;
    assert.equal(original.id, attemptId);
    assert.equal((await send("west", "read-claim-team-match")).match.attempt, null);

    await stopServer();
    clock += 5_000;
    await startServer();
    await page.waitForFunction(() => window.claimTeamFeed.openings >= 2);
    assert.equal((await page.evaluate(() => window.claimTeamFeed.revisions)).length, 2);
    assert.deepEqual((await send("east-member", "read-claim-team-match")).match.attempt, original);

    const submit = { type: "submit", attemptId, actionId: "browser-submit", responses: [{ inputValue: "taman" }], fix: fix() };
    const accepted = await act("east", submit);
    assert.equal(accepted.ownership, "acquired");
    await page.waitForFunction(revision => window.claimTeamFeed.revisions.at(-1)?.revision === revision, accepted.revision);
    assert.deepEqual(await act("east", submit), accepted);
    const revisions = await page.evaluate(() => window.claimTeamFeed.revisions);
    assert.equal(revisions.length, 3);
    assert.ok(revisions.every(({ id, revision }, index) => id === String(revision) &&
      (index === 0 || revision > revisions[index - 1].revision)));

    clock = match.deadline;
    const frozen = await send("east-member", "read-claim-team-match");
    await page.waitForFunction(revision => window.claimTeamFeed.revisions.at(-1)?.revision === revision, frozen.revision);
    assert.deepEqual(frozen.match.result.winnerTeamIds, ["east"]);
    const { events } = await send("east-member", "read-claim-team-history", { activity: "challenge" });
    assert.equal(events.filter(event => event.kind === "succeeded").length, 1);
    assert.doesNotMatch(JSON.stringify(events), /taman|Private browser QA task/);

    const roomMode = "competitive-tabletop";
    const staged = await send("host", "create-claim-team-lobby", {
      roomMode, speed: 2,
      roster: ["east", "west"].map(team => ({ teamId: team, captainId: accounts[team].id, memberIds: [accounts[team].id] })),
      manifest: { starts: ["east", "west"].map(teamId => ({ teamId, landmarkId: point.id })), routes: [] },
    });
    assert.deepEqual(staged.room, { mode: roomMode, speed: 2, coreOnly: true, virtualGameplayAvailable: true });
    for (const team of ["east", "west"]) await send(team, "set-claim-team-ready", { roomMode, ready: true });
    await send("host", "start-claim-team-match", { roomMode });
    await send("outsider", "read-claim-team-match", { roomMode }, 404);
    assert.equal((await send("west", "read-claim-team-match", { roomMode })).room.mode, roomMode);
  } finally {
    await Promise.all(contexts.map(member => member.close()));
    await stopServer();
    await rm(directory, { recursive: true, force: true });
  }
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const [image, previous] = process.argv.slice(2);
if (!image) throw new Error("Usage: node deploy/smoke.mjs IMAGE [PREVIOUS_IMAGE]");
const name = "kelana-smoke-" + randomUUID().slice(0, 12);
const volumes = [name + "-data", name + "-snapshot"];
const jsonHeaders = { "content-type": "application/json" };
let active;

function docker(...args) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 45_000 }).trim();
}

async function ready(origin) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(origin + "/api/health", { signal: AbortSignal.timeout(1500) });
      if (response.ok) return response.json();
    } catch {
      // The listener is still starting.
    }
    await delay(250);
  }
  throw new Error("Container health did not become ready");
}

async function start(tag, volume) {
  active = docker("run", "--detach", "--init", "--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--publish", "127.0.0.1::8787",
    "--volume", volume + ":/var/lib/kelana", "--env", "KELANA_ENV=test",
    "--env", "ALLOW_SANDBOX_AUTH_OTP=1",
    "--env", "KELANA_DATABASE_PATH=/var/lib/kelana/game.sqlite", tag);
  const origin = "http://" + docker("port", active, "8787/tcp");
  const health = await ready(origin);
  assert.equal(health.runtimeMode, "test");
  assert.equal(health.staticWeb, true);
  assert.equal(health.allowSimulatedLocation, false);
  assert.notEqual(docker("exec", active, "id", "-u"), "0");
  docker("exec", active, "/bin/sh", "-c", "test ! -e /app/.env && test ! -e /run/secrets/proxy_ca");
  return origin;
}

async function signIn(origin) {
  const challenge = await fetch(origin + "/api/auth/request-otp", {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ email: "release-smoke@example.test" }),
  });
  assert.equal(challenge.status, 200, "Request the organizer's sandbox OTP");
  const { challengeId, sandboxCode } = await challenge.json();
  assert.ok(challengeId && sandboxCode, "Sandbox OTP challenge must include a code");

  const verified = await fetch(origin + "/api/auth/verify-otp", {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ challengeId, code: sandboxCode }),
  });
  assert.equal(verified.status, 200, "Verify the organizer's sandbox OTP");
  const session = verified.headers.getSetCookie().find(cookie => cookie.startsWith("kelana_session="));
  assert.ok(session, "Sign-in must issue a session cookie");
  return session.split(";", 1)[0];
}

function stop(legacyImage = false) {
  docker("stop", "--time", "25", active);
  const code = docker("inspect", "--format", "{{.State.ExitCode}}", active);
  assert.ok(code === "0" || (legacyImage && code === "143"), "Unexpected container exit code: " + code);
  docker("rm", active);
  active = undefined;
}

async function waitForRevision(origin, room, cookie) {
  const response = await fetch(origin + "/api/rulebooks/rooms/" + room + "/events", {
    headers: { Cookie: cookie }, signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes("event: rev")) {
    const next = await reader.read();
    assert.equal(next.done, false, "Stream closed before initial revision");
    text += decoder.decode(next.value, { stream: true });
  }
  return reader;
}

async function verifyRoom(origin, room, cookie) {
  const response = await fetch(origin + "/api/rulebooks/rooms/" + room, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).room.code, room);
}

try {
  for (const volume of volumes) docker("volume", "create", volume);
  const origin = await start(image, volumes[0]);
  const manifest = await fetch(origin + "/manifest.webmanifest");
  assert.equal((await manifest.json()).start_url, "/catalog");
  assert.match(await (await fetch(origin + "/sw.js")).text(), /kelana-ria-shell-/);
  assert.match(await (await fetch(origin + "/catalog")).text(), /Kelana Ria/);
  const cookie = await signIn(origin);
  const begin = await fetch(origin + "/api/rulebooks", {
    method: "POST", headers: { ...jsonHeaders, Cookie: cookie },
    body: JSON.stringify({ type: "create-free-room", packId: "official-jakarta-compact-seek", version: 3, mode: "group" }),
  });
  assert.equal(begin.status, 200, "The signed-in organizer can create a room");
  const room = (await begin.json()).roomCode;
  const stream = await waitForRevision(origin, room, cookie);
  const nodeRssKiB = Number(docker("exec", active, "node", "-e", `
    const fs = require("node:fs");
    const pid = fs.readdirSync("/proc").filter(id => /^\\d+$/.test(id)).find(id => {
      try {
        return fs.readFileSync("/proc/" + id + "/cmdline", "utf8").split("\\0")[1] === "apps/api/dist/index.js";
      } catch {
        return false;
      }
    });
    const status = fs.readFileSync("/proc/" + pid + "/status", "utf8");
    console.log(/^VmRSS:\\s+(\\d+) kB/m.exec(status)[1]);
  `));
  const diskBytes = docker("exec", active, "du", "-sb", "/var/lib/kelana").split(/\s+/)[0];
  stop();
  assert.equal((await stream.read()).done, true, "Graceful stop closes existing SSE");
  console.log(JSON.stringify({ imageBytes: Number(docker("image", "inspect", "--format", "{{.Size}}", image)),
    nodeRssKiB, activeDataBytes: Number(diskBytes) }));

  // The source process is stopped and its WAL is closed before taking this disposable copy.
  docker("run", "--rm", "--read-only", "--entrypoint", "/bin/sh",
    "--volume", volumes[0] + ":/snapshot:ro", "--volume", volumes[1] + ":/var/lib/kelana",
    image, "-c", "cp -a /snapshot/. /var/lib/kelana/");
  const restart = await start(image, volumes[0]);
  await verifyRoom(restart, room, cookie);
  const reconnected = await waitForRevision(restart, room, cookie);
  await reconnected.cancel();
  stop();
  const rollback = await start(previous ?? image, volumes[1]);
  await verifyRoom(rollback, room, cookie);
  stop(Boolean(previous));
  console.log(previous ? "Clean container, PWA, SSE restart and previous-image restore passed"
    : "Clean container, PWA, SSE restart and disposable snapshot restore passed");
} catch (error) {
  if (active) console.error(docker("logs", "--tail", "12", active));
  throw error;
} finally {
  if (active) docker("rm", "-f", active);
  for (const volume of volumes) docker("volume", "rm", volume);
}

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { constants } from "node:os";

const envFileOptions = ["../../.env", ".env"]
  .filter((path) => existsSync(path))
  .map((path) => `--env-file=${path}`);

const api = spawn(process.execPath, [...envFileOptions, "dist/index.js", ...process.argv.slice(2)], {
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => api.kill(signal));
}

api.on("exit", (code, signal) => {
  process.exitCode = code ?? 128 + constants.signals[signal];
});

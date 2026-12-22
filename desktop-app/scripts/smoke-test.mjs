import { spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electronPath from "electron";

await access("out/main/index.cjs");
await access("out/preload/index.cjs");
await access("out/renderer/index.html");

const electronArgs = ["out/main/index.cjs", "--disable-gpu"];
// GitHub-hosted Linux runners do not provide the root-owned 4755
// chrome-sandbox helper. Limit the workaround to this short-lived CI smoke
// process; packaged application runs keep Electron's normal sandbox.
if (process.platform === "linux" && process.env.CI) {
  electronArgs.push("--no-sandbox");
}

// A hidden window on a throw-away profile: the user's data stays untouched.
const userData = await mkdtemp(join(tmpdir(), "glo-smoke-"));
const env = {
  ...process.env,
  ELECTRON_ENABLE_SECURITY_WARNINGS: "1",
  GLO_E2E_USER_DATA: userData,
  GLO_E2E_HIDDEN: "1",
};
// Set inside another Electron app; Electron would start as plain Node.
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, electronArgs, {
  cwd: process.cwd(),
  env,
  stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
child.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

const exitCode = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    child.kill("SIGTERM");
    resolve(0);
  }, 2500);
  child.once("error", reject);
  child.once("exit", (code) => {
    clearTimeout(timer);
    resolve(code ?? 1);
  });
});

await rm(userData, { recursive: true, force: true, maxRetries: 5 });

if (exitCode !== 0) {
  throw new Error(`Electron smoke test exited with ${exitCode}: ${output}`);
}

console.log("Electron smoke test passed: main, preload, and renderer started.");

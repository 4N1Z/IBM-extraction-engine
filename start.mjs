// Hosted start (Railway etc.): runs both apps in one container.
// Next.js takes the public $PORT; the engine stays private on ENGINE_PORT (default 4000),
// which matches web's default ENGINE_URL (http://localhost:4000).
// If either process exits, the other is stopped too, so the host restarts the pair.
import { spawn } from "node:child_process";

const publicPort = process.env.PORT ?? "3000";
const enginePort = process.env.ENGINE_PORT ?? "4000";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
if (publicPort === enginePort) {
  console.error(`PORT is ${publicPort}, the engine's private port. Delete the PORT variable (the host sets it) and redeploy.`);
  process.exit(1);
}

const procs = [
  spawn(npm, ["--prefix", "server", "start"], { stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, PORT: enginePort } }),
  spawn(npm, ["--prefix", "web", "start", "--", "-p", publicPort, "-H", "0.0.0.0"], { stdio: "inherit", shell: process.platform === "win32", env: process.env }),
];

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const p of procs) p.kill("SIGTERM");
  setTimeout(() => process.exit(code), 3000).unref();
};
for (const p of procs) p.on("exit", (code) => stop(code ?? 1));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => stop(0));

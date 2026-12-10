// Process, CPU, GPU and network figures from `omenrgb metrics`, which stays
// running and prints one JSON line for every line written to it.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const TIMEOUT_MS = 4000;

let child = null;
let buffer = "";
const waiting = [];

function findCli() {
  const candidates = [
    process.env.OMEN_CLI,
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "OmenRgbKeyboard", "omenrgb.exe"),
    // Shipped with the packaged app, so this works before the driver is installed.
    process.resourcesPath && path.join(process.resourcesPath, "driver", "omenrgb.exe"),
  ];
  // Running from source: a driver checkout next to this one.
  if (!__dirname.includes("app.asar")) {
    candidates.push(path.resolve(__dirname, "..", "..", "OmenWinDrv", "build", "omenrgb.exe"));
  }
  return candidates.find((p) => p && fs.existsSync(p));
}

function stop() {
  const old = child;
  child = null;
  buffer = "";
  while (waiting.length) waiting.shift()(null);
  old?.kill();
}

function start() {
  const cli = findCli();
  if (!cli) return false;
  const proc = spawn(cli, ["metrics"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  child = proc;
  const gone = () => {
    if (child === proc) stop();
  };
  proc.on("error", gone);
  proc.on("exit", gone);
  proc.stdin.on("error", gone);
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (child !== proc) return;
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      let parsed = null;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue; // e.g. an older omenrgb printing its usage text
      }
      waiting.shift()?.(parsed);
    }
  });
  return true;
}

/** Resolves to the latest figures, or null when they are unavailable. */
function sample() {
  if (!child && !start()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(stop, TIMEOUT_MS);
    waiting.push((value) => {
      clearTimeout(timer);
      resolve(value);
    });
    child.stdin.write("sample\n");
  });
}

module.exports = { sample };

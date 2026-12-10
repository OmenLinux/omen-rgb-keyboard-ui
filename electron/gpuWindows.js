// GPU mode switching through the OmenWinDrv service (optimus-manager's role on Linux).
const driver = require("./driverWindows");

const REPO_URL = "https://github.com/OmenLinux/omen-rgb-keyboard-ui";
const MODES = ["integrated", "hybrid", "nvidia"];
const SWITCH_TIMEOUT_MS = 35000; // enabling or disabling a GPU takes a while

async function getStatus() {
  const r = await driver.read("gpu/status");
  const fields = Object.fromEntries(
    String(r.value ?? "")
      .split(" ")
      .map((part) => part.split("=")),
  );
  const supported = r.ok && fields.supported === "1";
  const mode = (m) => (MODES.includes(m) ? m : null);

  let message = "Ready";
  if (!r.ok) message = "The OmenWinDrv service is not answering. Install or update it, then try again.";
  else if (!supported) message = "No NVIDIA GPU was found.";

  return {
    platform: "win32",
    installed: supported,
    daemonActive: r.ok,
    currentMode: mode(fields.mode),
    nextMode: mode(fields.next),
    availableModes: String(fields.modes ?? "").split(",").filter(mode),
    message,
    repoUrl: REPO_URL,
  };
}

async function switchMode(mode) {
  if (!MODES.includes(mode)) return { ok: false, error: "Bad mode" };
  const r = await driver.write("gpu/mode", mode, SWITCH_TIMEOUT_MS);
  const status = await getStatus();
  if (!r.ok) return { ok: false, error: r.error, status };
  return { ok: true, mode, status, message: r.value === "restart" ? "restart" : undefined };
}

module.exports = { getStatus, switchMode };

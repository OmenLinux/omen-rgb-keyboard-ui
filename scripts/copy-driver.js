// Puts the Windows driver into driver/ so that electron-builder ships it.
// Looks for it in ../OmenWinDrv unless OMEN_DRIVER_DIR says otherwise.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const source = path.resolve(process.env.OMEN_DRIVER_DIR || path.join(root, "..", "OmenWinDrv"));
const target = path.join(root, "driver");
const files = ["build/omenrgb.exe", "build/omen-key-agent.exe", "install.ps1", "uninstall.ps1", "LICENSE"];

const missing = files.filter((file) => !fs.existsSync(path.join(source, file)));
if (missing.length) {
  console.error(`Missing in ${source}: ${missing.join(", ")}. Run build.cmd there first.`);
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target);
for (const file of files) fs.copyFileSync(path.join(source, file), path.join(target, path.basename(file)));
console.log(`Copied the driver from ${source}`);

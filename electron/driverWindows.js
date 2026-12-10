// Talks to the OmenWinDrv service, which stands in for the Linux driver's sysfs.
// One request line per connection; the reply is "ok [value]" or "err <message>".
const net = require("net");

const PIPE = `\\\\.\\pipe\\${process.env.OMEN_PIPE_NAME || "omen-rgb-keyboard"}`;
const TIMEOUT_MS = 4000;
const MAX_REPLY = 4096;

function request(line, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve) => {
    let data = "";
    let done = false;
    const socket = net.connect(PIPE);
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "Driver service timed out" }), timeoutMs);

    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${line}\n`));
    socket.on("data", (chunk) => {
      data += chunk;
      const end = data.indexOf("\n");
      if (end < 0) {
        if (data.length > MAX_REPLY) finish({ ok: false, error: "Reply is too long" });
        return;
      }
      const reply = data.slice(0, end);
      if (reply === "ok" || reply.startsWith("ok ")) finish({ ok: true, value: reply.slice(3) });
      else finish({ ok: false, error: reply.slice(4) || "Driver error" });
    });
    socket.on("error", (e) => finish({ ok: false, error: e.message, code: e.code }));
    socket.on("close", () => finish({ ok: false, error: "Driver service closed the connection" }));
  });
}

async function read(name) {
  const r = await request(`get ${name}`);
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error };
}

async function write(name, value, timeoutMs) {
  const text = String(value ?? "");
  if (text.length > 2048 || /[\r\n\0]/.test(text.trim())) return { ok: false, error: "Invalid value" };
  const r = await request(`set ${name} ${text.trim()}`, timeoutMs);
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error };
}

async function getStatus() {
  const r = await request("status");
  const denied = r.code === "EPERM" || r.code === "EACCES";
  const rgb = r.ok && /\brgb=1\b/.test(r.value);
  const fan = r.ok && /\bfan=1\b/.test(r.value);

  let message;
  if (denied) message = "The OmenWinDrv service is running, but this account may not use it.";
  else if (!r.ok) message = "Driver service not detected. Install OmenWinDrv; status updates automatically.";
  else if (rgb && fan) message = "RGB and fan control ready.";
  else if (rgb) message = "RGB keyboard driver ready.";
  else if (fan) message = "Fan control ready (RGB zones not detected).";
  else message = "The driver service found no supported hardware.";

  return {
    platform: "win32",
    supported: true,
    sysfsReady: rgb,
    sysfsWritable: rgb,
    fanSysfsReady: fan,
    fanSysfsWritable: fan,
    moduleLoaded: r.ok,
    message,
  };
}

module.exports = { getStatus, read, write };

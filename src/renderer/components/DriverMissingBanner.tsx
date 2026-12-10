import { useEffect, useState } from "react";
import { useDriver } from "../driverContext";

/**
 * Windows: a way to install the driver that is there whenever its service is not
 * answering, whatever was chosen on the welcome card.
 */
export function DriverMissingBanner({ hidden }: { hidden: boolean }) {
  const { status, refresh } = useDriver();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const windows = window.omenShell?.platform === "win32";
  const missing = windows && status !== null && status !== undefined && !status.moduleLoaded;

  // The service can stop, or appear, while the app is open.
  useEffect(() => {
    if (!windows) return;
    const id = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(id);
  }, [windows, refresh]);

  useEffect(() => {
    if (!missing) setNote(null);
  }, [missing]);

  if (!missing || hidden) return null;

  const install = async () => {
    setBusy(true);
    setNote("Getting the latest driver. Approve the Windows prompt when it appears.");
    try {
      const r = await window.omenDriver?.installDriverOneClick();
      setNote(r?.ok ? (r.message ?? "Driver installed.") : (r?.error ?? "Could not start the installer."));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gfx-banner gfx-banner--warn driver-missing" role="status">
      <div className="gfx-banner__text">
        <strong>The keyboard and fan driver is not running.</strong> {note}
      </div>
      <button type="button" className="btn-outline btn-outline--sm" disabled={busy} onClick={() => void install()}>
        {busy ? "Installing…" : "Install driver"}
      </button>
    </div>
  );
}

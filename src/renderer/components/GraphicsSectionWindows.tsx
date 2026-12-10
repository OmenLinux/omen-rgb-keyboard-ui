import { useCallback, useEffect, useState } from "react";
import type { OptimusMode, OptimusStatus } from "../types";
import { MODE_CARDS, modeLabel } from "./graphicsModes";

type Props = { onToast?: (msg: string) => void };

function warning(mode: OptimusMode, current: OptimusMode | null): string {
  if (mode === "integrated") {
    return "The NVIDIA GPU will be turned off. Close games and other apps using it first. Monitors plugged into NVIDIA ports will go dark.";
  }
  if (mode === "nvidia") return "The NVIDIA GPU will drive the display after you restart the PC.";
  if (current === "nvidia") return "Hybrid graphics will apply after you restart the PC.";
  return "The NVIDIA GPU will be turned back on.";
}

export function GraphicsSectionWindows({ onToast }: Props) {
  const [status, setStatus] = useState<OptimusStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmMode, setConfirmMode] = useState<OptimusMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await window.omenOptimus?.getStatus();
    if (next) setStatus(next);
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const confirmSwitch = async () => {
    const mode = confirmMode;
    if (!mode || !window.omenOptimus) return;
    setConfirmMode(null);
    setBusy(true);
    setError(null);
    try {
      const r = await window.omenOptimus.switchMode(mode);
      if (r.status) setStatus(r.status);
      if (!r.ok) {
        setError(r.error ?? "Switch failed.");
        onToast?.("Couldn't switch GPU mode.");
      } else {
        onToast?.(r.message === "restart" ? "Restart your PC to finish switching." : `${modeLabel(mode)} mode`);
      }
    } finally {
      setBusy(false);
    }
  };

  const installed = status?.installed === true;
  const current = status?.currentMode ?? null;
  const next = status?.nextMode ?? null;
  const pending = next !== null && next !== current;
  // What was last asked for, which is what the cards should show as chosen.
  const chosen = next ?? current;

  return (
    <section className="view is-active gfx-view" id="view-graphics" data-view="graphics" role="tabpanel">
      <div className="panel-head">
        <h2 className="panel-head__title">Graphics</h2>
        <p className="panel-head__lead">Switch between Battery, Hybrid, and Performance GPU modes.</p>
      </div>

      {error ? (
        <div className="gfx-banner gfx-banner--warn" role="alert">
          <div className="gfx-banner__text">{error}</div>
        </div>
      ) : null}

      {status && !installed ? (
        <div className="gfx-banner gfx-banner--warn" role="status">
          <div className="gfx-banner__text">{status.message}</div>
        </div>
      ) : null}

      {installed ? (
        <>
          <div className="gfx-status" aria-live="polite">
            <span className="gfx-status__lbl">Current mode</span>
            <span className="gfx-status__val">{modeLabel(current)}</span>
            {pending ? <span className="gfx-status__next">After restart: {modeLabel(next)}</span> : null}
          </div>

          <div className="gfx-modes" role="group" aria-label="GPU mode">
            {MODE_CARDS.map((card) => {
              const selected = chosen === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`gfx-mode gfx-mode--${card.id}${selected ? " is-active" : ""}`}
                  disabled={busy || !status?.availableModes?.includes(card.id)}
                  aria-pressed={selected}
                  onClick={() => (selected ? onToast?.(`Already on ${modeLabel(card.id)}`) : setConfirmMode(card.id))}
                >
                  <span className="gfx-mode__title">{card.title}</span>
                  <span className="gfx-mode__blurb">{card.blurb}</span>
                  <span className="gfx-mode__detail">{card.detail}</span>
                  {selected ? <span className="gfx-mode__badge">{pending ? "After restart" : "Active"}</span> : null}
                </button>
              );
            })}
          </div>

          <p className="gfx-footnote">
            Switching to or from Performance needs a restart. Greyed-out modes are not available right now.
          </p>
        </>
      ) : null}

      {confirmMode ? (
        <div
          className="gfx-confirm-backdrop"
          role="presentation"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setConfirmMode(null);
          }}
        >
          <div className="gfx-confirm" role="dialog" aria-modal="true" aria-labelledby="gfx-confirm-title">
            <h3 id="gfx-confirm-title" className="gfx-confirm__title">
              Switch to {modeLabel(confirmMode)}?
            </h3>
            <p className="gfx-confirm__body">{warning(confirmMode, current)}</p>
            <div className="gfx-confirm__actions">
              <button type="button" className="btn-outline" onClick={() => setConfirmMode(null)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" onClick={() => void confirmSwitch()}>
                Switch GPU
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

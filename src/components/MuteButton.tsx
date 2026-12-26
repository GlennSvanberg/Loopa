import { useState } from "react";
import { isMuted, loadMute, setMuted, sfx } from "../audio";

export function MuteButton() {
  const [muted, setMutedState] = useState(() => loadMute());
  return (
    <button
      type="button"
      className="btn btn-secondary !px-3 !py-2 text-sm"
      data-testid="mute-button"
      onClick={() => {
        const next = !isMuted();
        setMuted(next);
        setMutedState(next);
        if (!next) sfx.click();
      }}
    >
      {muted ? "Ljud av" : "Ljud på"}
    </button>
  );
}

import { useState } from "react";
import { isMuted, loadMute, setMuted, sfx } from "../audio";

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4.5 9.2v5.6h3.1L12 18.6V5.4L7.6 9.2H4.5zm10.2.3a3.4 3.4 0 0 1 0 5.1l-1.1-1.2a1.9 1.9 0 0 0 0-2.7l1.1-1.2z"
      />
      {muted ? (
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          d="M16.2 8.2 20 16.2M20 8.2l-3.8 8"
        />
      ) : (
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          d="M16.8 7.1a5.4 5.4 0 0 1 0 9.8"
        />
      )}
    </svg>
  );
}

export function MuteButton({ compact = false }: { compact?: boolean }) {
  const [muted, setMutedState] = useState(() => loadMute());
  const toggle = () => {
    const next = !isMuted();
    setMuted(next);
    setMutedState(next);
    if (!next) sfx.click();
  };

  if (compact) {
    return (
      <button
        type="button"
        className="pointer-events-auto grid h-6 w-6 place-items-center rounded-full text-[#1c1712]"
        data-testid="mute-button"
        aria-label={muted ? "Ljud av" : "Ljud på"}
        onClick={toggle}
      >
        <SpeakerIcon muted={muted} />
      </button>
    );
  }

  return (
    <button
      type="button"
      className="btn btn-secondary !px-3 !py-2 text-sm"
      data-testid="mute-button"
      onClick={toggle}
    >
      {muted ? "Ljud av" : "Ljud på"}
    </button>
  );
}

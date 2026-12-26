import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ColorPicker } from "../components/ColorPicker";
import { MuteButton } from "../components/MuteButton";
import { sfx } from "../audio";
import { createRoom, wsBase } from "../session";
import { PLAYER_COLORS } from "../../shared/types";
import { resolvePlayerName } from "../../shared/playerName";
import { storedPlayerName, writeStoredPlayerName } from "../playerStorage";
import { isValidRoomCode, normalizeRoomCode } from "../../shared/rooms";

export function Home() {
  const nav = useNavigate();
  const multiplayer = Boolean(wsBase());
  const [name, setName] = useState(() => storedPlayerName());
  const [color, setColor] = useState(() => localStorage.getItem("loopa-color") || PLAYER_COLORS[0]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const joinCode = useMemo(() => normalizeRoomCode(code), [code]);

  function persist() {
    writeStoredPlayerName(resolvePlayerName(name.trim()));
    localStorage.setItem("loopa-color", color);
  }

  function onNameChange(next: string) {
    setName(next);
    writeStoredPlayerName(next);
  }

  async function onCreate() {
    persist();
    sfx.click();
    const base = wsBase();
    if (!base) {
      setError("Multiplayer kräver VITE_WS_URL. Kör solo så länge.");
      return;
    }
    setBusy(true);
    try {
      const room = await createRoom(base);
      nav(`/room/${room}`);
    } catch {
      setError("Kunde inte skapa rum.");
    } finally {
      setBusy(false);
    }
  }

  function onJoin() {
    persist();
    sfx.click();
    if (!isValidRoomCode(joinCode)) {
      setError("Skriv en giltig kod på 4 bokstäver.");
      return;
    }
    nav(`/room/${joinCode}`);
  }

  function onSolo() {
    persist();
    sfx.click();
    nav("/solo");
  }

  return (
    <div className="arcade-bg min-h-full px-4 py-8 md:px-6 md:py-10">
      <div className="mx-auto flex w-full max-w-[min(1040px,100%)] flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#64748b]">Arcade</p>
            <h1 className="font-[Outfit] text-6xl font-extrabold leading-none tracking-tight md:text-7xl">Loopa</h1>
            <p className="mt-2 text-lg font-semibold text-[#334155]">Rita. Stäng. Ta mark.</p>
          </div>
          <MuteButton />
        </div>

        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <div className="panel p-5 md:p-6">
            <label className="mb-2 block text-sm font-extrabold">Namn</label>
            <input
              data-testid="name-input"
              className="field mb-4"
              value={name}
              placeholder="Ditt namn"
              maxLength={16}
              onChange={(e) => onNameChange(e.target.value)}
            />
            <label className="mb-2 block text-sm font-extrabold">Färg</label>
            <ColorPicker value={color} onChange={setColor} />
          </div>

          <div className="panel flex flex-col gap-3 p-5 md:p-6">
          <button data-testid="solo-button" className="btn btn-primary" onClick={onSolo}>
            Spela solo
          </button>
          <button
            data-testid="create-room"
            className="btn btn-teal"
            onClick={onCreate}
            disabled={busy}
          >
            Skapa rum
          </button>
          <div className="flex gap-2">
            <input
              data-testid="join-code"
              className="field uppercase"
              placeholder="KOD"
              maxLength={4}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button data-testid="join-room" className="btn btn-secondary shrink-0 whitespace-nowrap" onClick={onJoin}>
              Gå med
            </button>
          </div>
          {!multiplayer && (
            <p className="text-sm font-semibold text-[#64748b]">
              Solo med botar funkar direkt. Sätt VITE_WS_URL för rum och TV-läge.
            </p>
          )}
          {error && <p className="text-sm font-extrabold text-[#c81d4a]">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

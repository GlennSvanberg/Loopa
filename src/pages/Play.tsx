import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ColorPicker } from "../components/ColorPicker";
import { MuteButton } from "../components/MuteButton";
import { QrCode } from "../components/QrCode";
import { sfx } from "../audio";
import { angleFromSteer, createSteer } from "../input";
import {
  drawGame,
  drawMinimap,
  followCamera,
  noteGameplay,
  stepFx,
  stepParticles,
  type Camera,
  type Particle,
} from "../render";
import { interpolateSnapshots } from "../interpolate";
import { LocalSession, NetSession, wsBase, type SessionView } from "../session";
import { DEFAULT_SETTINGS, PLAYER_COLORS, type LobbySettings } from "../../shared/types";
import { isValidRoomCode, normalizeRoomCode } from "../../shared/rooms";
import {
  displayPlayerName,
  resolvePlayerName,
  sanitizeLobbyNameInput,
} from "../../shared/playerName";
import { storedPlayerName, writeStoredPlayerName } from "../playerStorage";
import { useVisualViewportHeight } from "../viewport";

function isPhone() {
  return window.matchMedia("(max-width: 820px), (pointer: coarse)").matches;
}

function deathReasonText(player: {
  deathReason?: string | null;
  killedByName?: string | null;
}): string {
  if (player.deathReason === "cut") return `Klippt av ${player.killedByName ?? "någon"}`;
  if (player.deathReason === "self") return "Körde på ditt eget streck";
  if (player.deathReason === "head_on") return "Krockade med en annan spelare";
  if (player.deathReason === "wiped") return "Hela ditt område togs";
  return "Du åkte ut";
}

function killFeedText(event: {
  reason: string;
  killerName: string;
  victimName: string;
}): string {
  if (event.reason === "cut") return `${event.killerName} klippte ${event.victimName}`;
  if (event.reason === "self") return `${event.victimName} körde på sitt eget streck`;
  if (event.reason === "head_on") return `${event.victimName} krockade`;
  if (event.reason === "wiped") return `${event.victimName} förlorade hela området`;
  return `${event.victimName} åkte ut`;
}

export function Play({ solo = false, tv = false }: { solo?: boolean; tv?: boolean }) {
  useVisualViewportHeight();
  const { code: rawCode } = useParams();
  const nav = useNavigate();
  const code = rawCode ? normalizeRoomCode(rawCode) : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<SessionView | null>(null);
  const [mapOnPhone, setMapOnPhone] = useState(false);
  const [thumb, setThumb] = useState<{ x: number; y: number } | null>(null);
  const sessionRef = useRef<LocalSession | NetSession | null>(null);
  const viewRef = useRef<SessionView | null>(null);
  const steerRef = useRef(createSteer());
  const camRef = useRef<Camera>({ x: 48, y: 48, zoom: 18 });
  const particlesRef = useRef<Particle[]>([]);
  const lastKills = useRef(0);
  const lastPct = useRef(0);
  const fxTick = useRef(-1);
  const fxPct = useRef(new Map<number, number>());
  const [name, setName] = useState(() => storedPlayerName());
  const [color, setColor] = useState(() => localStorage.getItem("loopa-color") || PLAYER_COLORS[0]);

  const joinUrl = useMemo(() => {
    if (!code) return "";
    return `${window.location.origin}/room/${code}`;
  }, [code]);

  useEffect(() => {
    if (!solo && (!code || !isValidRoomCode(code))) {
      nav("/");
      return;
    }
    let session: LocalSession | NetSession;
    const connectName = resolvePlayerName(storedPlayerName().trim());
    if (solo) {
      session = new LocalSession(connectName, color, { ...DEFAULT_SETTINGS });
    } else {
      const base = wsBase();
      if (!base) {
        return;
      }
      session = new NetSession(base, code!, connectName, color, tv ? "tv" : "player");
      session.connect();
    }
    sessionRef.current = session;
    const unsub = session.subscribe((next) => {
      viewRef.current = next;
      setView(next);
    });
    return () => {
      unsub();
      session.dispose();
      sessionRef.current = null;
    };
    // name/color applied at connect; lobby can customize later
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solo, code, tv]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", " "].includes(k)) {
        e.preventDefault();
      }
      if (down) steerRef.current.keys.add(k);
      else steerRef.current.keys.delete(k);
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const canvas = canvasRef.current;
      const session = sessionRef.current;
      const live = viewRef.current;
      const curr = session?.render.curr ?? live?.snapshot ?? null;
      if (canvas && curr && live) {
        const snap = interpolateSnapshots(session?.render.prev ?? null, curr, session?.render.arrivedAt ?? now, now);
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
          canvas.width = Math.floor(rect.width * dpr);
          canvas.height = Math.floor(rect.height * dpr);
        }
        const ctx = canvas.getContext("2d")!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const overview = tv || mapOnPhone;
        const you = snap.players.find((p) => p.id === live.you);
        const spectateTarget =
          you && !you.alive ? snap.players.find((p) => p.alive) ?? you : you;
        if (overview) {
          camRef.current.x = snap.arenaCx;
          camRef.current.y = snap.arenaCy;
          const fit = Math.min(rect.width, rect.height) / ((snap.arenaShape?.boundRadius ?? snap.arenaRadius) * 2.35);
          camRef.current.zoom = fit;
        } else if (spectateTarget) {
          followCamera(
            camRef.current,
            spectateTarget.x,
            spectateTarget.y,
            Math.max(10, Math.min(rect.width, rect.height) / 22) * (128 / snap.gridSize),
          );
        }

        if (curr.tick < fxTick.current) {
          fxPct.current.clear();
          fxTick.current = -1;
        }
        if (curr.tick !== fxTick.current) {
          noteGameplay(fxPct.current, curr, particlesRef.current);
          fxTick.current = curr.tick;
        }

        if (curr.killFeed.length > lastKills.current) {
          const k = curr.killFeed[0];
          if (k.victimId === live.you) {
            sfx.die();
            navigator.vibrate?.(40);
          } else sfx.kill();
        }
        lastKills.current = curr.killFeed.length;

        const liveYou = curr.players.find((p) => p.id === live.you);
        if (liveYou && liveYou.pct > lastPct.current + 0.4) {
          sfx.capture();
          navigator.vibrate?.(18);
        }
        if (liveYou) lastPct.current = liveYou.pct;

        stepFx(dt);
        stepParticles(particlesRef.current, dt);
        drawGame(ctx, snap, camRef.current, particlesRef.current, live.you, overview);
        if (minimapRef.current && live.phase === "playing") {
          drawMinimap(minimapRef.current, snap, live.you);
        }

        const youScreen = you
          ? {
              x: rect.width / 2 + (you.x - camRef.current.x) * camRef.current.zoom,
              y: rect.height / 2 + (you.y - camRef.current.y) * camRef.current.zoom,
            }
          : null;
        const angle = angleFromSteer(steerRef.current, youScreen);
        if (angle !== null && live.phase === "playing") {
          sessionRef.current?.sendAngle(angle);
        }

        const loopa = window.__loopa ?? {
          getSnapshot: () => curr,
          setAngle: (a: number) => sessionRef.current?.sendAngle(a),
          start: () => sessionRef.current?.start(),
          frames: 0,
        };
        loopa.getSnapshot = () => curr;
        loopa.setAngle = (a: number) => sessionRef.current?.sendAngle(a);
        loopa.start = () => sessionRef.current?.start();
        loopa.frames = (loopa.frames ?? 0) + 1;
        window.__loopa = loopa;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [tv, mapOnPhone]);

  if (!solo && !wsBase()) {
    return (
      <div className="arcade-bg grid min-h-full place-items-center p-6">
        <div className="panel p-5 font-extrabold">Multiplayer kräver VITE_WS_URL.</div>
      </div>
    );
  }

  if (!view) {
    return <div className="arcade-bg grid min-h-full place-items-center font-extrabold">Laddar…</div>;
  }

  const snap = view.snapshot;
  const ranked = snap?.players ?? [];
  const you = ranked.find((p) => p.id === view.you);
  const rank = you ? ranked.findIndex((p) => p.id === you.id) + 1 : 0;
  const joystickMode = Boolean(
    view.tvMode && !tv && isPhone() && !mapOnPhone && view.phase !== "lobby" && !you?.eliminated,
  );
  const arenaFullscreen = view.phase !== "lobby" || tv;
  const youLobby = view.lobbyPlayers.find((p) => p.id === view.you);
  const isHost = view.you === view.hostId && view.you !== 0;

  return (
    <div
      className={`arcade-bg relative ${
        arenaFullscreen
          ? "viewport-fill"
          : "min-h-[var(--loopa-vh,100dvh)] h-auto overflow-auto"
      }`}
      data-testid={tv ? "tv-view" : "play-view"}
    >
      {view.phase === "lobby" && !tv && (
        <Lobby
          view={view}
          solo={solo}
          isHost={isHost || solo}
          joinUrl={joinUrl}
          name={name}
          color={youLobby?.color ?? color}
          onName={(n) => {
            const next = sanitizeLobbyNameInput(n);
            setName(next);
            writeStoredPlayerName(next);
            sessionRef.current?.customize(next, youLobby?.color ?? color);
          }}
          onColor={(c) => {
            setColor(c);
            localStorage.setItem("loopa-color", c);
            sessionRef.current?.customize(name, c);
          }}
          onSettings={(s) => sessionRef.current?.updateSettings(s)}
          onStart={() => {
            writeStoredPlayerName(resolvePlayerName(name.trim()));
            sfx.start();
            sessionRef.current?.start();
          }}
          onTvMode={(enabled) => {
            if (sessionRef.current instanceof NetSession) sessionRef.current.setTv(enabled);
          }}
          onTv={() => {
            if (sessionRef.current instanceof NetSession) sessionRef.current.setTv(true);
            window.open(`/room/${code}/tv`, "_blank");
          }}
        />
      )}

      {(view.phase !== "lobby" || tv) && (
        <>
          <div ref={wrapRef} className="absolute inset-0">
            <canvas
              ref={canvasRef}
              data-testid="game-canvas"
              className="h-full w-full touch-none"
              onPointerDown={(e) => {
                if (joystickMode) return;
                const r = e.currentTarget.getBoundingClientRect();
                const coarse = e.pointerType === "touch" || window.matchMedia("(pointer: coarse)").matches;
                if (coarse) {
                  (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
                  steerRef.current.pointer = { x: e.clientX, y: e.clientY };
                  steerRef.current.joy = { x: 0, y: 0 };
                  setThumb({ x: e.clientX - r.left, y: e.clientY - r.top });
                } else {
                  steerRef.current.joy = null;
                  steerRef.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
                }
              }}
              onPointerMove={(e) => {
                if (joystickMode) return;
                const r = e.currentTarget.getBoundingClientRect();
                const coarse = e.pointerType === "touch" || window.matchMedia("(pointer: coarse)").matches;
                if (coarse && steerRef.current.pointer) {
                  const dx = e.clientX - steerRef.current.pointer.x;
                  const dy = e.clientY - steerRef.current.pointer.y;
                  const mag = Math.hypot(dx, dy) || 1;
                  steerRef.current.joy = { x: dx / Math.max(36, mag), y: dy / Math.max(36, mag) };
                  setThumb({ x: e.clientX - r.left, y: e.clientY - r.top });
                } else if (!coarse) {
                  steerRef.current.joy = null;
                  steerRef.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
                }
              }}
              onPointerUp={(e) => {
                const coarse = e.pointerType === "touch" || window.matchMedia("(pointer: coarse)").matches;
                if (coarse) {
                  steerRef.current.pointer = null;
                  steerRef.current.joy = null;
                  setThumb(null);
                }
              }}
              onPointerCancel={() => {
                steerRef.current.pointer = null;
                steerRef.current.joy = null;
                setThumb(null);
              }}
            />
          </div>

          {!joystickMode && (
            <Hud
              view={view}
              tv={tv}
              joinUrl={joinUrl}
              code={code}
              minimapRef={minimapRef}
            />
          )}

          {!joystickMode && thumb && (
            <div
              data-testid="thumb-ring"
              className="pointer-events-none absolute z-10 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70 bg-white/20"
              style={{ left: thumb.x, top: thumb.y }}
            />
          )}

          {joystickMode && you && you.alive && (
            <JoystickPad
              name={you.name}
              color={you.color}
              pct={you.pct}
              rank={rank}
              onVec={(x, y) => {
                steerRef.current.joy = { x, y };
              }}
              onMap={() => setMapOnPhone(true)}
            />
          )}
          {joystickMode && you && !you.alive && !you.eliminated && (
            <div
              className="absolute inset-0 z-20 grid place-items-center p-6 text-center text-white"
              style={{ background: you.color }}
              data-testid="joystick-dead"
            >
              <div>
                <p className="font-[Outfit] text-4xl font-extrabold">Du åkte ut</p>
                <p className="mt-2 text-lg font-extrabold" data-testid="death-reason">
                  {deathReasonText(you)}
                </p>
                <p className="mt-2 text-lg font-extrabold">
                  {you.respawnInMs > 0 ? `Tillbaka om ${Math.ceil(you.respawnInMs / 1000)}s` : "Väntar på rundan"}
                </p>
              </div>
            </div>
          )}

          {!joystickMode && you && !you.alive && view.phase === "playing" && (
            <div
              className="pop-in panel absolute inset-x-4 top-20 z-20 mx-auto max-w-md p-4 text-center"
              data-testid="death-overlay"
            >
              {you.eliminated ? (
                <>
                  <p className="font-[Outfit] text-2xl font-extrabold">Utslagen – ingen fri yta kvar</p>
                  <p className="mt-1 text-sm font-extrabold">Du tittar på resten av rundan</p>
                  {solo && (
                    <button
                      data-testid="eliminated-new-round"
                      className="btn btn-primary mt-3 w-full"
                      onClick={() => sessionRef.current?.rematch()}
                    >
                      Ny runda
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p className="font-[Outfit] text-2xl font-extrabold">Du åkte ut</p>
                  <p className="mt-1 text-base font-extrabold" data-testid="death-reason">
                    {deathReasonText(you)}
                  </p>
                  <p className="mt-1 text-sm font-extrabold">
                    {you.respawnInMs > 0 ? `Tillbaka om ${Math.ceil(you.respawnInMs / 1000)}s` : "Väntar på rundan"}
                  </p>
                </>
              )}
            </div>
          )}

          {mapOnPhone && (
            <button
              className="btn btn-secondary absolute bottom-4 left-1/2 z-20 -translate-x-1/2"
              onClick={() => setMapOnPhone(false)}
            >
              Tillbaka till styrning
            </button>
          )}

          {view.phase === "ended" && snap && (
            <Podium
              view={view}
              canRematch={solo || isHost}
              onRematch={() => sessionRef.current?.rematch()}
            />
          )}
        </>
      )}

      {tv && view.phase === "lobby" && (
        <div className="absolute inset-0 z-10 grid place-items-center p-6">
          <div className="panel max-w-xl p-8 text-center">
            <p className="text-sm font-extrabold uppercase tracking-[0.2em]">TV-vy</p>
            <h2 className="font-[Outfit] text-5xl font-extrabold">{code}</h2>
            <p className="mt-2 font-bold">Skanna och hoppa in</p>
            <div className="mt-4 flex justify-center">
              <QrCode value={joinUrl} size={220} />
            </div>
          </div>
        </div>
      )}

      {view.error && (
        <div className="absolute inset-x-4 top-4 z-30 panel p-4 font-extrabold">{view.error}</div>
      )}
    </div>
  );
}

function Lobby({
  view,
  solo,
  isHost,
  joinUrl,
  name,
  color,
  onName,
  onColor,
  onSettings,
  onStart,
  onTv,
  onTvMode,
}: {
  view: SessionView;
  solo: boolean;
  isHost: boolean;
  joinUrl: string;
  name: string;
  color: string;
  onName: (n: string) => void;
  onColor: (c: string) => void;
  onSettings: (s: LobbySettings) => void;
  onStart: () => void;
  onTv: () => void;
  onTvMode: (enabled: boolean) => void;
}) {
  const s = view.settings;
  const set = (patch: Partial<LobbySettings>) => onSettings({ ...s, ...patch });
  return (
    <div
      className="relative z-10 mx-auto flex min-h-full w-full max-w-[min(1040px,100%)] flex-col gap-4 p-4 md:gap-5 md:p-6"
      data-testid="lobby"
    >
      <div className="flex items-center justify-between">
        <Link to="/" className="font-extrabold">
          ← Loopa
        </Link>
        <MuteButton />
      </div>
      <div className="panel p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-[#64748b]">
              {solo ? "Solo" : "Rum"}
            </p>
            <h2 className="font-[Outfit] text-4xl font-extrabold md:text-5xl">{solo ? "Botmatch" : view.code}</h2>
          </div>
          {!solo && joinUrl && <QrCode value={joinUrl} />}
        </div>
        {!solo && (
          <p className="mt-2 break-all text-sm font-semibold text-[#64748b]" data-testid="join-url">
            {joinUrl}
          </p>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:items-start md:gap-5">
        <div className="flex flex-col gap-4 md:gap-5">
          <div className="panel p-5 md:p-6">
            <label className="mb-2 block text-sm font-extrabold">Namn</label>
            <input
              data-testid="lobby-name"
              className="field mb-3"
              value={name}
              placeholder="Ditt namn"
              maxLength={16}
              onChange={(e) => onName(e.target.value)}
            />
            <ColorPicker value={color} onChange={onColor} />
          </div>

          <div className="panel p-5 md:p-6">
            <h3 className="mb-3 font-extrabold">Spelare</h3>
            <ul className="flex flex-col gap-2" data-testid="player-list">
              {view.lobbyPlayers
                .filter((p) => p.role !== "tv")
                .map((p) => (
                  <li key={p.id} className="flex items-center gap-2 font-extrabold">
                    <span className="swatch h-4 w-4 rounded-full" style={{ background: p.color }} />
                    {displayPlayerName(p.name)}
                    {p.id === view.hostId ? " · värd" : ""}
                  </li>
                ))}
            </ul>
          </div>
        </div>

        <div className="panel p-5 md:p-6">
        <h3 className="mb-3 font-extrabold">Lobbyval</h3>
        <SettingRow label="Rundläge">
          <Chip on={s.mode === "timed"} disabled={!isHost} onClick={() => set({ mode: "timed" })}>
            Tid
          </Chip>
          <Chip on={s.mode === "elimination"} disabled={!isHost} onClick={() => set({ mode: "elimination" })}>
            Eliminering
          </Chip>
        </SettingRow>
        <SettingRow label="Arenastorlek">
          <Chip on={s.arenaSize === "small"} disabled={!isHost} onClick={() => set({ arenaSize: "small" })}>
            Liten
          </Chip>
          <Chip on={s.arenaSize === "normal"} disabled={!isHost} onClick={() => set({ arenaSize: "normal" })}>
            Normal
          </Chip>
          <Chip on={s.arenaSize === "large"} disabled={!isHost} onClick={() => set({ arenaSize: "large" })}>
            Stor
          </Chip>
        </SettingRow>
        <SettingRow label="Fart">
          <Chip on={s.speed === "calm"} disabled={!isHost} onClick={() => set({ speed: "calm" })}>
            Lugn
          </Chip>
          <Chip on={s.speed === "normal"} disabled={!isHost} onClick={() => set({ speed: "normal" })}>
            Normal
          </Chip>
          <Chip on={s.speed === "fast"} disabled={!isHost} onClick={() => set({ speed: "fast" })}>
            Snabb
          </Chip>
        </SettingRow>
        <SettingRow label="Antal botar">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <Chip key={n} on={s.botCount === n} disabled={!isHost} onClick={() => set({ botCount: n })}>
              {n}
            </Chip>
          ))}
        </SettingRow>
        <SettingRow label="Bot-svårighetsgrad">
          <Chip on={s.botDifficulty === "easy"} disabled={!isHost} onClick={() => set({ botDifficulty: "easy" })}>
            Lätt
          </Chip>
          <Chip on={s.botDifficulty === "normal"} disabled={!isHost} onClick={() => set({ botDifficulty: "normal" })}>
            Normal
          </Chip>
          <Chip on={s.botDifficulty === "mean"} disabled={!isHost} onClick={() => set({ botDifficulty: "mean" })}>
            Elak
          </Chip>
        </SettingRow>
        {!solo && (
          <SettingRow label="TV-läge">
            <Chip
              on={!view.tvMode}
              disabled={!isHost}
              onClick={() => onTvMode(false)}
            >
              Av
            </Chip>
            <Chip
              on={view.tvMode}
              disabled={!isHost}
              onClick={() => onTvMode(true)}
            >
              Delat TV-läge
            </Chip>
          </SettingRow>
        )}
        </div>
      </div>

      {isHost && (
        <div className="flex flex-wrap gap-3 pb-6 md:col-span-2">
          <button data-testid="start-game" className="btn btn-primary" onClick={onStart}>
            Starta
          </button>
          {!solo && view.tvMode && (
            <button data-testid="open-tv" className="btn btn-teal" onClick={onTv}>
              Öppna TV-vy
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <p className="mb-2 text-sm font-extrabold">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Chip({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="chip" data-on={on} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function Hud({
  view,
  tv,
  joinUrl,
  code,
  minimapRef,
}: {
  view: SessionView;
  tv: boolean;
  joinUrl: string;
  code: string | null;
  minimapRef: RefObject<HTMLCanvasElement | null>;
}) {
  const snap = view.snapshot;
  if (!snap) return null;
  const time =
    snap.settings.mode === "timed"
      ? `${Math.ceil(snap.timeLeftMs / 1000)}s`
      : `${snap.players.filter((p) => p.alive).length} kvar`;
  const feed = snap.killFeed
    .filter((k) => snap.tick - k.tick < 78)
    .slice(0, 3);
  return (
    <>
      <div
        className="hud pointer-events-none absolute left-2 top-2 z-10 min-w-[7.25rem] px-1.5 py-1"
        data-testid="leaderboard"
      >
        {snap.players.slice(0, tv ? 6 : 5).map((p) => (
          <div
            key={p.id}
            className={`flex items-center gap-1 text-[10px] font-extrabold leading-4 ${
              p.eliminated ? "opacity-45" : !p.alive ? "opacity-70" : ""
            }`}
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            <span key={`${p.id}-${p.pct.toFixed(0)}-${p.eliminated ? "e" : p.alive ? "a" : "r"}`} className="pct-pop tabular-nums text-[#64748b]">
              {p.eliminated ? "ute" : !p.alive ? (p.respawnInMs > 0 ? `${Math.ceil(p.respawnInMs / 1000)}s` : "väntar") : `${p.pct.toFixed(0)}%`}
            </span>
          </div>
        ))}
      </div>
      <div
        className="hud pointer-events-none absolute right-2 top-2 z-10 flex items-center gap-1 px-1.5 py-0.5"
        data-testid="timer"
      >
        <p className="font-[Outfit] text-sm font-extrabold tabular-nums leading-none">{time}</p>
        <MuteButton compact />
      </div>
      {feed.length > 0 && (
        <div
          className="pointer-events-none absolute left-2 z-10 flex max-w-[min(70vw,16rem)] flex-col gap-1"
          style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
          data-testid="kill-feed"
        >
          {feed.map((k, i) => {
            const age = snap.tick - k.tick;
            const opacity = Math.max(0.18, 1 - age / 78);
            return (
              <p
                key={`${k.tick}-${i}`}
                className="hud-toast truncate px-2 py-0.5 text-[10px] font-extrabold leading-4"
                style={{ opacity }}
              >
                {killFeedText(k)}
              </p>
            );
          })}
        </div>
      )}
      {view.phase === "playing" && (
        <canvas
          ref={minimapRef}
          data-testid="minimap"
          aria-hidden="true"
          className={`minimap-frame pointer-events-none absolute right-3 z-10 rounded-full ${
            tv ? "h-[128px] w-[128px]" : "h-24 w-24 md:h-32 md:w-32"
          }`}
          style={{
            bottom: tv
              ? "max(8.6rem, calc(8.6rem + env(safe-area-inset-bottom, 0px)))"
              : "max(0.75rem, env(safe-area-inset-bottom, 0px))",
          }}
        />
      )}
      {tv && (
        <div className="hud pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 px-2 py-1.5" data-testid="tv-qr">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-wide">Rum</p>
            <p className="font-[Outfit] text-xl font-extrabold leading-none">{code}</p>
          </div>
          <QrCode value={joinUrl} size={72} />
        </div>
      )}
    </>
  );
}

function JoystickPad({
  name,
  color,
  pct,
  rank,
  onVec,
  onMap,
}: {
  name: string;
  color: string;
  pct: number;
  rank: number;
  onVec: (x: number, y: number) => void;
  onMap: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  function handle(e: React.PointerEvent) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let x = (e.clientX - cx) / (r.width / 2);
    let y = (e.clientY - cy) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    setKnob({ x, y });
    onVec(x, y);
  }

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-between p-5 text-white"
      style={{ background: color }}
      data-testid="joystick-mode"
    >
      <div className="w-full text-center">
        <p className="font-[Outfit] text-3xl font-extrabold">{name}</p>
        <p className="text-lg font-extrabold">
          {pct.toFixed(1)}% · plats {rank}
        </p>
      </div>
      <div
        ref={ref}
        data-testid="joystick"
        className="relative h-64 w-64 touch-none rounded-full border border-white/70 bg-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_16px_40px_rgba(15,23,42,0.18)]"
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          handle(e);
        }}
        onPointerMove={(e) => {
          if (dragging.current) handle(e);
        }}
        onPointerUp={() => {
          dragging.current = false;
          setKnob({ x: 0, y: 0 });
          onVec(0, 0);
        }}
      >
        <div
          className="absolute h-24 w-24 rounded-full border border-white/80 bg-gradient-to-b from-white to-slate-100 shadow-[0_12px_24px_rgba(15,23,42,0.2),inset_0_10px_16px_rgba(255,255,255,0.9)]"
          style={{
            left: `calc(50% + ${knob.x * 70}px - 48px)`,
            top: `calc(50% + ${knob.y * 70}px - 48px)`,
          }}
        />
      </div>
      <button className="btn btn-secondary" data-testid="show-map" onClick={onMap}>
        Visa kartan
      </button>
    </div>
  );
}

function Podium({
  view,
  canRematch,
  onRematch,
}: {
  view: SessionView;
  canRematch: boolean;
  onRematch: () => void;
}) {
  const snap = view.snapshot!;
  const winners = snap.players.filter((p) => snap.winnerIds.includes(p.id));
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-slate-900/30 p-4 backdrop-blur-sm" data-testid="podium">
      <div className="pop-in panel w-full max-w-md p-6 text-center">
        <p className="text-sm font-extrabold uppercase tracking-[0.2em]">Rundan slut</p>
        <h2 className="mt-1 font-[Outfit] text-4xl font-extrabold">
          {winners.map((w) => w.name).join(" & ") || "Ingen"} vann
        </h2>
        <ol className="mt-4 space-y-1 text-left font-extrabold">
          {snap.players.slice(0, 5).map((p, i) => (
            <li key={p.id}>
              {i + 1}. {p.name} — {p.pct.toFixed(1)}%
            </li>
          ))}
        </ol>
        {canRematch && (
          <button data-testid="rematch" className="btn btn-primary mt-5 w-full" onClick={onRematch}>
            Spela igen
          </button>
        )}
      </div>
    </div>
  );
}

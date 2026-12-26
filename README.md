# Loopa

Snabb Paper.io 2-liknande arena: rita en svans, stäng loopen, ta mark. Inga mynt, inga shoppar — bara rundor.

Svenskt UI. Solo med botar fungerar utan server. Multiplayer, rumskoder och TV-läge körs mot en Cloudflare Worker med Durable Objects.

## Frontend (Vercel)

```bash
npm install
npm run dev
```

Bygg:

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Sätt miljövariabeln `VITE_WS_URL` (eller `NEXT_PUBLIC_WS_URL`) till Worker-URL:en, till exempel `https://loopa.<account>.workers.dev`. Utan variabeln startar spelet i lokalt sololäge.

Vercel deployar från repo-roten. `vercel.json` skickar alla routes till `index.html` så `/room/ABCD` fungerar.

## Backend (Cloudflare Workers + Durable Objects)

```bash
cd worker
npm install
npx wrangler deploy
```

Lokal server:

```bash
cd worker
npx wrangler dev --ip 0.0.0.0 --port 8787
```

Starta sedan frontend med:

```bash
VITE_WS_URL=http://127.0.0.1:8787 npm run dev
```

Varje 4-teckens rumskod (utan O/0/I/1) ägs av ett Durable Object som kör auktoritativa 30 Hz-tick och WebSockets.

## Kontroller

- Dator: musen styr fritt 360° mot pekaren; WASD eller piltangenter sätter en målvinkel som svänger i mjuka bågar
- Mobil: dra var som helst för fri 360°-styrning längs vektorn från startpunkten, med en diskret tumring där fingret tar
- TV-läge är valfritt: värden slår på **Delat TV-läge** och öppnar TV-vyn; först då får telefoner styrspaksläge, med **Visa kartan** för att se arenan

## Rundlägen

- **Tid** — 2 minuter, störst yta vinner, återkomst efter 2,5 s på en fri neutral yta. Finns ingen tillräckligt stor yta kvar är spelaren utslagen resten av rundan. Rundan slutar också när bara en spelare är kvar.
- **Eliminering** — sist kvar vinner

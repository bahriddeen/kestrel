# KESTREL

A powered-armour simulator that runs on your own computer: take a 152-part suit apart, put it on, and fly it through a living city.

The suit (KESTREL), the assistant (AEGIS), the laboratory and the city of Meridian, with its cars and people, are original designs. No film models are used.

## Play

**In the browser, nothing to install: [bahriddeen.github.io/kestrel](https://bahriddeen.github.io/kestrel/).** Use Chrome or Edge on a computer with a keyboard and mouse. The first visit downloads about 50 MB.

## Run it on your own computer

**New here? Follow [SETUP.md](SETUP.md), step by step.** In short: you need [Node.js](https://nodejs.org) 22.12 or newer and a recent Chrome or Edge.

- **macOS:** double-click `launch.command`
- **Windows:** double-click `launch.bat`
- **Linux:** `./launch.sh`

The first start installs and builds, then the app opens at http://127.0.0.1:5173. On a Mac it opens in Chrome when Chrome is installed. If KESTREL is already running, starting it again just opens the page. For another port: `PORT=5174 ./launch.command`.

By hand: `npm ci`, `npm run build`, `npm start`. For development: `npm run dev`.

Keys are listed in [CONTROLS.md](CONTROLS.md). What works, what was tested and what is limited: [docs/FEATURES.md](docs/FEATURES.md).

## Optional online services

Everything works without them. Both are read from a private `.env` file by the local server; keys never reach the browser, and the server only answers pages on this computer.

**ElevenLabs voice.** `npx -y @elevenlabs/cli@latest onboard init` stores your key in `.env`. AEGIS then speaks with an ElevenLabs voice, and falls back to your system voice when the service is unavailable. Each spoken line is sent to ElevenLabs and uses credits; a repeated line is paid for once per server run. `AEGIS_VOICE_ID` picks another voice. Pause menu > Sound switches speech off or back to a system voice.

`npm run sounds` records 28 sound effects into `public/assets/sfx` with your key and credits; delete a file to record it again. The repository does not include them, because ElevenLabs does not allow sharing them as separate files. Without them the game makes its own sounds.

**Claude for free conversation.** Without it AEGIS understands a fixed but broad set of commands. To switch it on, copy the settings from `.env.example`, set `AEGIS_AI=1` and sign in:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

It uses Claude Opus 5.6, which is billed to your Console organisation and needs 30-day data retention. If that model declines a request, the server lets a fallback model answer.

## Checks and tools

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests: sound, flight solver, command parser, both back ends (against stand-ins). Needs Node 22.18 or newer |
| `npm run build && npm run test:e2e` | The 22-step acceptance test in Chrome, about 40 seconds |
| `npm run assets` | Rebuilds the 3D models from their Blender scripts |
| `npm run typecheck` | TypeScript check |

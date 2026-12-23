# Set up and play KESTREL

**Just want to play?** Open [bahriddeen.github.io/kestrel](https://bahriddeen.github.io/kestrel/) in Chrome or Edge on a computer. Nothing to install.

The steps below put the game on your own computer, so it also works offline and can use your own voice and AI keys. You need no account and no key to play.

## 1. Install two things

- [Node.js](https://nodejs.org), version 22.12 or newer. The "LTS" button on that page is the right one.
- A recent [Chrome](https://www.google.com/chrome/) or Edge.

A computer with a reasonable graphics chip helps. KESTREL was built and tested on a MacBook Pro with an M3 Pro. It also installs and builds on Linux. Playing on Windows and Linux should work but has not been tried yet.

## 2. Get the game

**Without Git:** [download the ZIP](https://github.com/bahriddeen/kestrel/archive/refs/heads/main.zip) and unpack it. On Windows, right-click the ZIP and choose "Extract all"; it does not work from inside the ZIP.

**With Git:**

```bash
git clone https://github.com/bahriddeen/kestrel.git
```

## 3. Start it

Open the folder and start the file for your system:

| System | Start |
| --- | --- |
| macOS | double-click `launch.command` |
| Windows | double-click `launch.bat` |
| Linux | run `./launch.sh` in a terminal |

The first start downloads what it needs (about 500 MB on disk in all) and builds the game, so it needs the internet and some patience. Later starts are quick and work offline.

Your browser then opens http://127.0.0.1:5173. Click **Enter the laboratory**.

**If your system refuses to open the file:**

- **macOS** may say it cannot check the file. Open System Settings > Privacy & Security, scroll down and choose "Open Anyway".
- **Windows** may show "Windows protected your PC". Choose "More info", then "Run anyway".
- **Any system:** open a terminal in the folder and run `node tools/launch.mjs`. It does the same thing.

## 4. First flight

1. Walk to the suit with **W A S D** and the mouse.
2. Stand on the platform and press **E** to put it on. **Space** skips ahead.
3. Press **M**, click a place on the map, and the suit flies there.
4. Press **F** to land or take off.
5. **Esc** opens the menu and gives the mouse back.

All keys: [CONTROLS.md](CONTROLS.md).

## Stop and update

Press **Ctrl + C** in the window that opened with the game, or close that window. To update, run `git pull`, or download the ZIP again, and start it as before.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Install Node.js" or "needs Node.js 22.12 or newer" | Install the current version from [nodejs.org](https://nodejs.org), then start again |
| The picture stutters | Esc > Graphics > choose a lower Quality |
| A black page, or no 3D picture | Turn on "Use graphics acceleration when available" in the browser's System settings, then restart the browser |
| Port 5173 is in use | macOS and Linux: `PORT=5174 node tools/launch.mjs`. Windows PowerShell: `$env:PORT=5174; node tools/launch.mjs` |
| No sound | Click once inside the page, then check Esc > Sound |
| AEGIS does not hear you | Allow the microphone for the page, or press **Enter** and type instead |

## Optional extras

The assistant's ElevenLabs voice, recorded sound effects and free conversation through Claude need your own keys. The game is complete without them. See [README.md](README.md#optional-online-services).

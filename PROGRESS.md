# Progress

## Done
Armour, workshop, suit-up, flight, laboratory, city, visor, AEGIS, panels, sound, saving, launch scripts, tests. Details and test status: [docs/FEATURES.md](docs/FEATURES.md).

## Remaining
- Hear AEGIS's ElevenLabs voice in the app (the key itself is tested), and try the Claude connection with the real service.
- Try a real microphone, a physical gamepad, Windows and Linux.
- Optional: compress the models, let people react to flying and noise, ElevenLabs speech recognition for browsers without their own.

## Decisions
- Original suit, assistant and city, because no usable models were supplied.
- One command path: keys, panels, speech and the online model all call `act.*` in `src/core/actions.ts`, which returns what really happened.
- One simulation state, `S`. The visor and AEGIS read it; nothing shows invented numbers.
- Fixed light count, so shaders never recompile during play.
- Keys live in `.env`, read only by `server/`. Speech goes through `/api/aegis/speech`.
- Recordings replace synthesised sounds at matched loudness; without the files the synthesis stays.
- ElevenLabs Flash model for speech, because a cockpit voice must answer fast.
- The suit is an original design. No film models are used, because those designs belong to their studios.
- The ElevenLabs recordings stay out of the repository: their terms do not allow sharing effects as separate files. The synthesised sounds take their place.
- Cars and people are built by scripts, like the suit, so shapes are ours and can be rebuilt; unseen or far ones are drawn with much lighter models to keep the speed.
- Gait numbers live apart from the pose code, so a unit test can prove that feet never skate.
- The picture is gathered at screen resolution over time; drawing every pixel each frame at Retina size would halve the frame rate.
- Dynamic resolution follows the average frame time; a 60 Hz screen only shows 16.7 or 33.3 ms, so single frames say little.

## Known issues
See "Known limits" in [docs/FEATURES.md](docs/FEATURES.md).

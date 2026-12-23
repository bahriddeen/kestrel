# Feature report

Status on 22 December 2026, measured on the development Mac in Chrome. "Tested" means run in the real app, not only read in code.

## Acceptance test

All 22 steps pass on the production build with no page errors (`npm run test:e2e`). Keys, clicks and drags are real. Assembly and long flights run faster than real time, the microphone is a stand-in, and headings while walking are set by the script.

## Working and tested

- **Armour:** 152 separate parts with weight, material, power, temperature, condition and connections; drag and drop, exploded view, sections, layers, clear and x-ray view, cross-section, isolation, full rebuild.
- **Movement:** walking and running follow measured human joint curves. The foot rolls heel to toe and stays put on the ground, the passing knee stays bent, arms swing against the legs, and the body leans into acceleration. Flying, falling, jumping and landing have their own poses.
- **Picture:** drawn small, then gathered over several frames at the screen's full resolution, up to 2 pixels per point.
- **Suit-up:** six robot arms, interrupt, reverse, resume, replay, exit.
- **Flight:** six thrusters pushing on one rigid body at 120 steps a second; hover, assisted, manual, high speed, vertical, descent, free fall with automatic recovery, emergency landing, autopilot with landing, altitude hold.
- **City:** streets, towers, parks, river, bridges, tunnel, airport, day and night, rain, storm, fog, clouds. Seven kinds of vehicle with interiors, glass, working lamps and indicators, and eight dressed people who walk with the suit's measured gait and step round you. Shapes and badges are invented. Buildings, parked and moving vehicles, tree trunks and street furniture are solid.
- **Visor:** live values only; normal, night, thermal, scan, navigation and diagnostics.
- **AEGIS:** typed and spoken commands run the same functions as the keys and report refusals; warnings for energy, heat, sink rate and obstacles.
- **Cameras, photo mode, map, key changes, gamepad (simulated device), charging, saving** of finish, settings, records and conversation.
- **Sound:** synthesised in the browser. `npm run sounds` can replace 28 of the sounds with ElevenLabs recordings, which are not part of the repository.

## Performance (1512 x 900 window on a Retina screen, M3 Pro)

| Quality | Laboratory | Over the city |
| --- | --- | --- |
| Low | 60 fps | 60 fps |
| Medium | 60 | 57 to 60 |
| High | 60 | 38 to 41, or 58 to 60 with dynamic resolution (the default) |
| Ultra | 49 | 29 to 33 |
| Cinematic | 29 | 19 to 21, meant for pictures |

The detailed cars and people were timed against the previous version in alternating runs at High with a fixed resolution: no measurable difference in flight (about 25 ms a frame), and about 0.7 ms, or 3 %, more on a busy street. At the default setting both hold 60 fps there. All figures vary by a few frames with the load and warmth of the computer.

Figures are with dynamic resolution off unless noted. Cinematic never lowers its resolution. From High upwards the finished picture is 3024 x 1800; dynamic resolution only changes how finely each single frame is drawn.

## Not tested

- AEGIS speaking through ElevenLabs inside the app. The key and service work (a test clip came back on 22 December 2026), but the app's own voice endpoint and its fallback were only tested against a stand-in.
- The Claude connection with the real service (stand-in only).
- A real microphone and a physical gamepad.
- Playing on Windows, Linux, Safari, Firefox and slower computers. Installing, unit tests and building pass on Linux.

## Known limits

- **Speech recognition** uses the browser's own. Chrome may send the recording to Google; browsers without it open the text box instead.
- **Pedestrians** step round you and give way, but they are not solid to cars or to each other, and there are eight models, varied by colour and size. They do not react to anything else you do. Building interiors are empty and walls disappear from inside.
- **Reflections** in glass are approximate. Trees simplify at 220 m and end near 2 km.
- **City density** follows the quality chosen at start-up; restart after changing it.
- **WebGPU** is not used; the renderer is WebGL2.
- **Models** are about 51 MB. The web version sends them compressed, about 22 MB on the first visit.
- **Web version** has no Claude chat, no ElevenLabs voice and no recorded sounds; those need the version on your own computer. It needs a keyboard and mouse, so phones only get a note.
- **Look:** detailed and physically lit, but real-time. It is not indistinguishable from film. From arm's length, faces and clothing of passers-by still look like a game.
- **Moving cars and people** can show fine dotted edges, most of all when the computer is busy and dynamic resolution goes down.
- **Moving limbs** are a little softer than the rest while running, because the picture step tracks the suit as one body.

# Game design: Orbit Knight

- **Title:** Orbit Knight
- **One-line pitch:** Blades of light circle you. Hold to swing them wide, let go to pull them tight. Survive the neon swarm and break the Prism.
- **Core mechanic (the one verb):** hold / release. Holding swings the orbit wide: more reach, more damage per hit, slower spin. Releasing pulls it tight: fast spin, heavy knockback, a shield that eats enemy shots.
- **Loop:** a run is about 2.5 to 3 minutes. Enemies stream in from the edges and get tougher every 30 s. Kills drop shards; collect them to level up and pick 1 of 3 upgrades. At 2:30 the Prism (boss) arrives. Break it to win.
- **Win / lose / score:** win by breaking the Prism. Lose when your 5 hearts are gone. Score = kills; best score and best time are saved.
- **Controls:** the knight follows the mouse. Hold the mouse button (or Space) to swing wide. WASD / arrows move too. Upgrade cards are clicked (or keys 1-3).
- **Screen:** top bar (hearts, timer, kills, level + shard bar, best, sound). The play area (16:9 canvas, arena 480x270 units, drawn crisp at the device's resolution). Side panel: orbit gauge, your build (upgrade icons with tooltips), how to play. Modals: title, level-up picks, win / game over with stats.
- **Art (style: neon synthwave vector):** everything is glowing vector lines drawn in code: a pulsing grid floor that ripples from explosions, a magenta/cyan palette, bloom, blade motion trails, additive sparks, chromatic split on hits. Title and cover add a synthwave sun over a perspective grid horizon. No pixel art, no image assets. Every shape faces where it is going or its target (the knight faces its movement, enemies face the knight).
- **Enemies:** Drone (slow chaser), Dart (fast weaving), Brute (tough hexagon), Ram (telegraphs, then charges), Spitter (keeps distance, fires orbs), boss Prism (rings of shots, summons drones).
- **Juice:** hit flashes, sparks, screen shake, floating damage numbers, grid ripples, chromatic flash when hurt, synth sound effects made with WebAudio (mute in the top bar).
- **Out of scope:** music track, touch-only controls beyond follow + hold, meta progression, more than one stage.
- **Playtest bot:** steers away from threats and toward shards, swings wide when enemies are in reach and pulls tight when shots or enemies get close, picks upgrades from a priority list. Checks: rules (orbit, damage, knockback, blocking, leveling, boss), whole runs end, the bot reaches the boss and wins some runs, the idle player loses fast.

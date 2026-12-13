# Commute Worlds — commute across cultures

A **light-weight Stardew-like RPG** in **pixel 3D** (low-poly 3D rendered at low
resolution). You commute through **Tokyo → Metro USA → Shanghai**, each with its own
palette, landmark, and culturally-flavored stress. Tend a garden, punch stress monsters
on the commute, buy freedom, escape the rat race.

Play at http://localhost:5173 (`npm run dev`).

## Features

- **Title screen + save/load** — a start/continue screen; progress (money, freedom, city,
  garden) is saved to `localStorage` and restored on continue.
- **3 NPCs with dialogue** — Mrs. Sato, Bao the shopkeeper, and a fellow commuter each
  have a couple of lines; walk up and talk to them.
- **Per-city music** — the lo-fi track shifts tempo/pitch per city (Tokyo / Metro USA /
  Shanghai) as a distinct feel.

## The loop

- **A 3D city** — a living street (moving cars that obey **traffic lights**, **crosswalks**,
  **road signs**, and **pedestrians**) inside a dense procedural cityscape of varied
  buildings and secondary roads. Home 🏠, shop 🛒, work 💼, and a station 🚉.
- **A garden** — plant 🌱 → grows → harvest 🌻 (sell for 💰).
- **Commute to work** — at home 🏠, choose how you commute (walk 🚶, drive 🚗, taxi 🚕, bus 🚌,
  or metro 🚇 — each has its own vehicle, speed, and fare). Stress monsters spawn in the city
  and chase you; punch them (relieve stress, earn 💰) and reach work 💼 to clock in and get paid.
- **Travel between cities** — walk into 🚉 to commute to the next city, which rebuilds
  the whole neighborhood in a new style.
- **Economy + goal** — spend money at the shop to fill your 🕊️ freedom meter; at 100%
  you escape the rat race.

## Transport modes

| Mode | Cost | Speed | Vehicle |
| --- | --- | --- | --- |
| 🚶 Walk | free | 1.0× | on foot |
| 🚗 Drive | free | 1.3× | your car |
| 🚕 Taxi | ¥8 | 1.6× | a yellow cab |
| 🚌 Bus | ¥3 | 1.25× | a city bus |
| 🚇 Metro | ¥4 | 1.9× | a train car |

## The three cities

| City | Sky / palette | Landmark | Stress monsters |
| --- | --- | --- | --- |
| Tokyo | cool blue-grey | a red torii gate | red / violet / grey |
| Metro USA | warm blue | a yellow taxi | gold / red / cyan |
| Shanghai | hazy blue | a glowing tower | orange / cyan / violet |

## Controls

- **Move** — `WASD` / arrows, or tap/click a spot (camera follows you)
- **Interact / punch** — `Space` or `E` (tap near an object to interact)

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build → dist/
```

## Assets

- `public/assets/commuter.glb` — an early Tripo character (unused; the in-game protagonist is a
  clean procedural low-poly commuter with proper proportions)
- `public/assets/music.mp3` — lo-fi background loop (SeedMusic 1.0, Dreamina)

## Structure

```
src/
  game.ts     the whole game (cities, 3D hub, garden, combat+boss, economy, pixel renderer)
  sfx.ts      WebAudio sound effects
  main.ts     entry point
  styles.css  HUD styling
public/assets/ commuter.glb · music.mp3
```

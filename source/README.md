# OmniGlass OS (v1 development)

Windows desktop companion for Star Citizen. Reads the game's own `Game.log` and public game files locally; optional sync with OmniGlass.org.

This repository is the v1 line, started from the 0.2.x source of `Belpire-Carnival/omniglass-desktop` (kept as the `upstream` remote). Engine fixes are cherry-picked from upstream; v1 UI work lives here only.

See the original README history for build commands: `npm install`, `npm test`, `npm run dev`, `npm run build`.

## Licence

OmniGlass OS is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License,
version 3, as published by the Free Software Foundation (see `LICENSE`). It is distributed in the hope that it will be
useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

Copyright (C) 2026 Belpire Interactive.

Not covered by the licence:

- **Names and marks.** "FinTac OmniGlass", "OmniGlass OS" and "OmniGlass Prism" are trademarks of Belpire Interactive. A fork
  must use its own name and icon.
- **The OmniGlass Prism typeface** is not in this repository and is not licensed for redistribution.
- **Star Citizen content.** Star Citizen, its game data, names and artwork belong to Cloud Imperium Games. This is an
  unofficial fan project, not affiliated with or endorsed by Cloud Imperium Games.
- **Third-party code** keeps its own licence: see `third_party/` (Smart Citizen, Apache-2.0) and the package lock files.

The public copy of this source, refreshed with every release, is in the `source/` folder of
[FinTac-Omniglass/omniglass-release](https://github.com/FinTac-Omniglass/omniglass-release).

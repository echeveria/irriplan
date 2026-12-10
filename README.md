# Irriplan

Plan a garden irrigation system: draw the yard, place trees, shrubs and obstacles, add sprinklers and drip lines, and see at once what gets watered, what stays dry, and what is in the way.

![Irriplan: a sample yard with sprinkler and drip coverage](docs/screenshot.png)

- **Live coverage.** Every change recomputes which ground one sprinkler reaches, where two or more overlap, what the drip lines cover, and what stays dry, in square metres.
- **What blocks the spray.** Trees, shrubs and obstacles stop the jet. Irriplan names the sprinkler and what blocks it, and shows how much water lands outside the yard.
- **Plan and isometric views**, undo and redo, and projects saved on your own machine.
- **English and Bulgarian.**

## Install on Omarchy / Arch Linux

Download `irriplan-<version>-any.pkg.tar.zst` from the [latest release](https://github.com/echeveria/irriplan/releases/latest) and install it:

```bash
sudo pacman -U irriplan-*-any.pkg.tar.zst
```

Then open **Irriplan** from the app launcher (`Super + Space`). It starts its own small server on this machine (`127.0.0.1:3210`, a systemd user service) and opens in a window of its own as an Omarchy web app. Projects are kept in `~/.local/state/irriplan`. Create a local account the first time, or try it without one.

To build the package yourself: `cd packaging/arch && makepkg -si`.

Stop the background server with `systemctl --user stop irriplan`. Remove the app with `sudo pacman -R irriplan`; your projects in `~/.local/state/irriplan` stay.

## Run from source

```bash
npm install
npm run dev        # server on :3001, interface on http://localhost:5173
```

As a single process: `npm run build`, then `npm start` (http://localhost:3001 serves the interface and the API). With Docker: `docker compose up -d --build`.

Checks: `npm test` and `npm run typecheck`.

## License

GNU General Public License, version 3. See `LICENSE`.

---

## На български

Планиране на поливни системи: очертаваш двора, нареждаш дървета, храсти и препятствия, слагаш разпръсквачи и капково и виждаш какво се полива, какво остава сухо и какво пречи.

### Пускане

```bash
npm install
npm run dev        # сървър на :3001 и интерфейс на http://localhost:5173
```

За работа като един процес:

```bash
npm run build      # сглобява интерфейса в web/dist
npm start          # http://localhost:3001 поднася и него, и API-то
```

Проверки: `npm test` и `npm run typecheck`.

С Docker, без да се инсталира Node:

```bash
docker compose up -d --build   # http://localhost:3001
```

Базата е във том `irriplan-data`. Настройките са в `compose.yaml`.

### Настройки на сървъра

| Променлива | Какво прави | По подразбиране |
|---|---|---|
| `PORT`, `HOST` | къде слуша | `3001`, `127.0.0.1` |
| `IRRIPLAN_DB` | файлът с базата | `server/irriplan.sqlite` |
| `IRRIPLAN_REGISTRATION=closed` | спира новите акаунти; старите влизат | отворена |
| `IRRIPLAN_SECURE_COOKIES=1` | бисквитката само по HTTPS | включено при `npm start` |

Зад HTTPS прокси `npm start` работи както е. За проба на готовата версия по обикновен HTTP от друг компютър сложи `IRRIPLAN_SECURE_COOKIES=0`.

### Как е подредено

- `core/`: планът и изчисленията (покритие, засенчване, площи). Без браузър и без сървър; ползват го и двете.
- `server/`: Node, Fastify, SQLite през `node:sqlite`. Акаунти с имейл и парола, проекти по собственик.
- `web/`: React и TypeScript с Vite. Платното е собствен Canvas 2D код в `PlanCanvas.tsx`.

Мерките са в метри, ъглите в градуси, y расте надолу. Покритието се смята по решетка с клетки от 20 см нагоре; струята спира в храст, в ствол на дърво и в препятствие.

### Лиценз

GNU General Public License, версия 3. Пълният текст е в `LICENSE`.

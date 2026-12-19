# Changelog

All notable changes to Quack Presence are listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Each version is a tag and a GitHub
release of this repo; its section here is that release's notes. A change a user notices adds its
line under [Unreleased], and `npm run release` turns that section into the version.

## [Unreleased]

### Changed

- Indigo replaces yellow as the accent of the three windows: Salvar, Instalar and Atualizar, the tray's main switch when it is on, the open tab, the chosen pill and the keyboard focus ring. The chosen pill and tab now have a soft indigo background with an indigo outline instead of a white one. Gold stays in the logo and the app name; the status dot keeps its green and red.
- The settings window of Quack Presence Dev says "Quack Presence Dev" at the top.

## [1.3.2] - 2026-12-15

### Changed

- The tray and settings use a blue and gold status icon. Quack Presence Dev shows sample activity in a separate profile.

## [1.3.1] - 2026-12-05

### Changed
- The rail, big titles, big numbers, corner buttons and panels of the three windows now use the layout kit shared with Quackify. The settings rail is wider, the panels are rounder, and the big numbers (the version in the tray, the three in Comportamento) are larger, with their labels no longer in capitals. The colours stay the same.
- The settings window is 32 px taller, so Comportamento fits with the larger numbers.
- The activity type, Quando ocioso, each project's state and the tray's card modes are now one segmented row each, instead of separate pills. Modo do card in the settings window stays as separate pills.

### Fixed
- In the settings window's card preview, the field chips (projeto, thread, atividade, modelo, agentes) no longer touch each other when the line wraps onto several rows, and they sit a little further from the dots between them.

## [1.3.0] - 2026-12-04

### Changed
- The tray panel is now a set of separate rounded panels: the current card with its switch and the card modes, the version, and a row of buttons at the bottom. The colours stay the same, and the chosen card mode is light instead of yellow.
- The settings window is wider, with the Card, Comportamento and Projetos tabs as icons on a rail at the left and the card preview in view on every tab. It draws its own title bar with Minimizar and Fechar; Fechar turns red on hover and closes the window like Cancelar.
- In the settings window, the activity type, Quando ocioso and each project's state are rows of buttons, and the three numbers in Comportamento are shown big, with their units.
- The installer's round close button is replaced by square Minimizar and Fechar buttons, and its options sit in a rounded panel.

## [1.2.0] - 2026-11-19

### Changed
- New look for everything Quack Presence draws: the tray panel, the settings window and the installer. Darker and calmer, with yellow only on the logo and on the main action of each screen.
- The settings window is now three tabs (Card, Comportamento, Projetos) instead of one long scroll, and the activity type is a row of buttons next to the card preview.
- In the tray panel, Reconectar, config.json, log and Sair are icon buttons with a tooltip, and the card modes always fit on one line.
- Salvar in the settings window now writes only the fields you changed in it, instead of the whole form.
- The number fields in the settings window say when a value was out of range and what it was adjusted to.
- The installer shows a green check on the logo when it finishes, and Instalar stays off until the folder is read.

### Fixed
- The card modes show in the order they have in config.json, in the panel and in the settings window. They were sorted alphabetically.
- A project named `__proto__` no longer breaks saving its settings.

## [1.1.6] - 2026-11-12

### Added
- A Verificar button in the panel looks for a new version right away, instead of waiting for the automatic check every 6 hours. It says when you already have the newest version; when there is one, it installs it (with Atualizar sozinho on) or shows the Atualizar button.

### Changed
- Quack Presence uses less memory. The settings window now opens when you click it and really closes when you leave it, instead of staying loaded in the background, and its windows draw without the GPU. With the panel closed it now keeps about 100 MB instead of about 225 MB, with one process less.

## [1.1.5] - 2026-11-12

### Fixed
- Quack Presence no longer uses CPU and GPU while its panel and settings window are closed or out of focus: it used about half a CPU core all the time, drawing the green status dot's animation in windows nobody could see.

## [1.1.4] - 2026-11-12

### Fixed
- Uninstalling now also removes the on/off setting Task Manager keeps for the Start with Windows entry, so a later install does not come back with it switched off.

## [1.1.3] - 2026-11-12

### Changed
- Start with Windows now opens `Quack Presence.exe` from the Run key, so Task Manager's Startup tab shows it as Quack Presence with its icon instead of `quack-presence.vbs`. The app's exe is now `Quack Presence.exe` (it was `quack-presence-tray.exe`), and the update points the Start menu shortcut at it. An install that had the old script switches over on its first start after the update, keeping it on or off as it was.

## [1.1.2] - 2026-11-05

### Fixed
- The installer no longer closes in the middle of the install, and reopens Quack Presence if the install fails.

## [1.1.1] - 2026-11-05

### Fixed
- The installer closes only the running Quack Presence, never another Node process, and reopens it if the install fails.

### Changed
- Quack Presence needs Node 22.13 or newer (`node:sqlite` without a flag).

## [1.1.0] - 2026-11-05

### Added
- Its own installer and automatic updates from GitHub, with an Update button in the tray panel.

[Unreleased]: https://github.com/EnderexDev/Quack-Presence/compare/v1.3.2...HEAD
[1.3.2]: https://github.com/EnderexDev/Quack-Presence/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/EnderexDev/Quack-Presence/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/EnderexDev/Quack-Presence/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.6...v1.2.0
[1.1.6]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.5...v1.1.6
[1.1.5]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.4...v1.1.5
[1.1.4]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/EnderexDev/Quack-Presence/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/EnderexDev/Quack-Presence/releases/tag/v1.1.0

# Chroma Quill

A vibe-writing app. Every project gets its own look and its own soundtrack, so opening a project puts you straight back in its mood.

## Features

- **Home screen:** every project as a folder (coloured by its background), total words and characters across projects, and a writing habit: today's words against a daily goal, current and best streak, and a 14-day chart.
- **Projects and scenes:** scenes you can reorder, rename, import (.md) and export (.md, or the whole project as a .zip).
- **Real pages:** text is laid out on A4 sheets that each hold a fixed number of lines, with sizes in points like a word processor. Every paragraph style snaps to the line grid, and headings keep with the next paragraph, so pages never cut a line.
  - **Document:** continuous (one long sheet with dashed page breaks, the default on phones), or separate pages stacked like Word, one or two across.
  - **Notebook:** a yellow spiral pad. Pages flip up over the 3D spiral.
  - **Exercise book:** a two-page lined spread with a stapled binding. Pages turn over the binding.
  - **Book:** a storybook spread on textured paper with page edges. Pages turn like a printed book.
  - Status bar with page navigation, zoom (also Ctrl + scroll) and the one/two-page view.
- **Text panel (left):** Title, Heading 1–3 and Normal paragraph styles; bold, italic, underline, strikethrough, alignment, lists and clear formatting; solid or gradient text colour; free Google Fonts. Each paragraph style has its own settings: font, size, colour, bold, italic, alignment and spacing (in lines), plus first-line indent for Normal.
- **Look panel (right):** light/dark theme; background from gradient and solid swatches, your own colours or your own image (separate desktop and phone images), with dim and sparkles; paper colour, opacity and blur so you can type over the background; sheet size. On wide screens both panels dock beside the page.
- **Music from your own files:** add mp3, m4a, wav or mp4 audio to a project. Mini player with skip, ±10s, volume and mute, A–B section looping and song looping.
  - Visualizer: bars, wave or rings, reacting to the real audio, in a colour you pick
  - Remembers the last song and where you stopped, and keeps a history of everything you played while writing the project (its soundtrack)
- **Optional Spotify Premium connection**, tucked away at the bottom of Music. Each user makes their own free Spotify developer app (Spotify caps shared apps at a few users), so there's a [setup guide](spotify.html) that's upfront about what does and doesn't work. With Spotify the visualizer plays an ambient animation, because its audio can't be analysed.
- **Synonyms** for the word at the cursor, via the free [Datamuse API](https://www.datamuse.com/api/)
- **Proofreading** of a scene or selection, via the free [LanguageTool](https://languagetool.org/) API. Suggestions only; nothing is rewritten unless you tap a fix.
- **Installable app:** install it from Chrome or Edge (or the Install app button on the home screen) to get its own icon and a full-screen window with no address bar. It also opens offline.
- Autosaves as you type. No accounts, no server.

### Shortcuts

| Keys | Does |
| --- | --- |
| Ctrl+B / I / U | Bold / italic / underline |
| Ctrl+Alt+T | Title |
| Ctrl+Alt+1, 2, 3 | Heading 1, 2, 3 |
| Ctrl+Alt+0 | Normal |
| ← → / Page Up, Page Down | Previous / next page (when you're not typing; Esc leaves the text) |
| Ctrl + scroll, Ctrl + / − | Zoom the pages (trackpad pinch works too) |
| Ctrl+0 | Reset zoom to 100% |
| M | Mute / unmute music (when you're not typing) |
| Ctrl+S | Save now |

## Privacy

Everything (text, settings, images, songs, writing stats) is stored in your browser's IndexedDB on your device. Text only leaves the device when you press **Synonyms** (the one word) or **Proofread** (the scene or selection, sent to LanguageTool).

Clearing your browser's site data deletes your projects, so use **Export project** for backups.

## Run it

It's a static site with no build step.

```bash
git clone https://github.com/MuhammadHussain06/ChromaQuill.git
cd ChromaQuill
python3 -m http.server 8000
# open http://localhost:8000
```

Or enable GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

## Releasing

Run `scripts/bump-version.sh` before pushing. It stamps a new version on the stylesheet, every script and `version.txt`. Browsers then load the update, and a page opened from an older saved copy notices and reloads itself.

## Structure

```
index.html        layout and panels
css/style.css     themes, page styles, player
js/app.js         projects, scenes, panels, text and look settings, music panel, export/import
js/editor.js      rich-text editing, formatting commands, sanitising
js/pager.js       A4 pagination, document scrolling, flips and page turns, zoom
js/home.js        home screen, project folders, writing habit stats
js/md.js          Markdown import and export
js/look.js        applies a project's look and paragraph styles; background and sparkles
js/music.js       audio player, A–B loop, visualizer
js/tools.js       synonyms and proofreading
js/spotify.js     optional Spotify Premium connection (PKCE login, playback)
spotify.html      Spotify setup guide
js/presets.js     defaults, swatches, fonts
sw.js             offline support (network first, cache only when offline)
manifest.webmanifest, icons/   installable app details
js/db.js          IndexedDB wrapper
```

## Roadmap

- Desktop and Android builds with Tauri, saving projects as plain .md folders on disk
- Folder sync between devices (for example with Syncthing)
- Native media-session control (lock-screen player) so any music app works without setup

## License

MIT

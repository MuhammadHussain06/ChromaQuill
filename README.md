# ColourPencil

A vibe-writing app. Every project gets its own look and its own soundtrack, so opening a project puts you straight back in its mood.

## Features

- **Projects and scenes:** each project holds scenes you can reorder, rename, import (.md) and export (.md, or the whole project as a .zip).
- **Look, per project**
  - Light and dark theme
  - Background: gradient and solid swatches, your own colours, or your own image (separate desktop and phone images), with dim and optional sparkles
  - Page: Document, Lined (exercise book) or Notebook (yellow paper with spiral rings), with paper colour, opacity and blur, so you can type straight onto your background
  - Text: colour swatches, any colour, or a gradient across the letters
  - Free Google Fonts: serif, sans, typewriter, handwriting and mono, plus size and page width
- **Music from your own files:** add mp3, m4a, wav or mp4 audio to a project. Mini player with skip, ±10s, A–B section looping and song looping.
  - Visualizer: bars, wave or rings, in a colour you pick
  - Remembers the last song and where you stopped, and keeps a history of everything you played while writing the project (its soundtrack)
  - Records which songs played during each scene
- **Optional Spotify Premium connection**, tucked away at the bottom of Music. Each user makes their own free Spotify developer app (Spotify caps shared apps at a few users), so there's a [setup guide](spotify.html) that's upfront about what does and doesn't work. On a computer it plays inside the tab with the Web Playback SDK; on phones it remote-controls the Spotify app.
- **Synonyms** for the word at the cursor, via the free [Datamuse API](https://www.datamuse.com/api/)
- **Proofreading** of a scene or selection, via the free [LanguageTool](https://languagetool.org/) API. Suggestions only; nothing is rewritten unless you tap a fix.
- Autosaves as you type. No accounts, no server.

## Privacy

Everything (text, settings, images, songs) is stored in your browser's IndexedDB on your device. Text only leaves the device when you press **Synonyms** (the one word) or **Proofread** (the scene or selection, sent to LanguageTool).

Clearing your browser's site data deletes your projects, so use **Export project** for backups.

## Run it

It's a static site with no build step.

```bash
git clone https://github.com/MuhammadHussain06/ColourPencil.git
cd ColourPencil
python3 -m http.server 8000
# open http://localhost:8000
```

Or enable GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

## Structure

```
index.html        layout and panels
css/style.css     themes, page styles, player
js/app.js         projects, scenes, look panel, music panel, export/import
js/look.js        applies a project's look; background and sparkles
js/music.js       audio player, A–B loop, visualizer
js/tools.js       synonyms and proofreading
js/spotify.js     optional Spotify Premium connection (PKCE login, playback)
spotify.html      Spotify setup guide
js/presets.js     defaults, swatches, fonts
js/db.js          IndexedDB wrapper
```

## Roadmap

- Desktop and Android builds with Tauri, saving projects as plain .md folders on disk
- Folder sync between devices (for example with Syncthing)
- Native media-session control (lock-screen player) so any music app works without setup

## License

MIT

# TubeTool – Playlist Search

A browser extension (Chrome, Edge, and Firefox) that adds a live search box to YouTube's **"Save to playlist"** desktop popup, letting you instantly filter your playlists by title instead of scrolling through a long list.

## Features

- **Instant filtering** — results update as you type, on every keystroke
- **Case- and accent-insensitive** matching
- **Clear button** — one click (or press `Escape`) to reset the search
- **Dark & light mode** — automatically matches YouTube's current theme
- **No permissions required** — the extension only runs on `youtube.com` and injects no remote code
- **Keyboard safe** — does not interfere with YouTube's own keyboard shortcuts; all events are contained inside the search bar

## Building

`build.sh` packages the extension for each store, copying the shared source files
alongside the right manifest for that target:

```
./build.sh            # builds both dist/TubeTool-chrome.zip and dist/TubeTool-firefox.xpi
./build.sh chrome      # Chrome/Edge only
./build.sh firefox     # Firefox only
```

## Installation

### Chrome / Edge (unpacked, for development)

1. Run `./build.sh chrome`, then unzip `dist/TubeTool-chrome.zip` into a folder (or just
   copy `manifest.chrome.json` → `manifest.json` alongside `content.js`, `content.css`,
   and `icons/`)
2. Open `chrome://extensions` (`edge://extensions` on Edge)
3. Enable **Developer mode** → **Load unpacked** → select that folder

### Firefox (temporary, for development/testing)

1. Run `./build.sh firefox`, then unzip `dist/TubeTool-firefox.xpi` into a folder (or just
   copy `manifest.firefox.json` → `manifest.json` alongside `content.js`, `content.css`,
   and `icons/`)
2. Open `about:debugging` in Firefox
3. Click **This Firefox** → **Load Temporary Add-on…** → select the `manifest.json` inside
   that folder

The extension stays active until Firefox is restarted.

### Permanent (via AMO)

The extension is available at:
`https://addons.mozilla.org/firefox/addon/tubetool-playlist-search/`

## Usage

1. Open any YouTube video page
2. Click the **Save** button (bookmark icon) below the video
3. A search box appears at the top of the playlist popup
4. Type to filter — only matching playlists are shown
5. Press `Escape` or click **✕** to clear the filter

## File structure

```
TubeTool/
├── manifest.chrome.json    Extension manifest for Chrome/Edge (Manifest V3)
├── manifest.firefox.json   Extension manifest for Firefox (Manifest V3 + gecko settings)
├── build.sh                Packages dist/TubeTool-chrome.zip and dist/TubeTool-firefox.xpi
├── content.js              Content script — detects the dialog, injects the search bar
├── content.css             Styles for the search bar (light + dark theme)
├── icons/
│   ├── icon-16.png
│   ├── icon-32.png
│   ├── icon-48.png
│   ├── icon-96.png
│   └── icon-128.png
└── README.md
```

## How it works

YouTube is a single-page application that renders its popup UI with custom elements.  A `MutationObserver` watches `document.body` for the appearance of `<yt-contextual-sheet-layout>` (or the legacy `<ytd-add-to-playlist-renderer>`).  When the "Save to…" panel is detected, the script injects a search `<input>` between the panel header and the playlist list, then filters the `<toggleable-list-item-view-model>` rows live as the user types.

Multiple selector fallbacks are in place so the extension keeps working across YouTube A/B experiments and future UI changes.

## Privacy

This extension:
- Does **not** collect any data
- Does **not** make any network requests
- Does **not** store anything (no `localStorage`, no `IndexedDB`, no cookies)
- Only runs on `www.youtube.com`

## License

MIT

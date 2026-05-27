# TubeTool – Playlist Search

A Firefox extension that adds a live search box to YouTube's **"Save to playlist"** desktop popup, letting you instantly filter your playlists by title instead of scrolling through a long list.

## Features

- **Instant filtering** — results update as you type, on every keystroke
- **Case- and accent-insensitive** matching
- **Clear button** — one click (or press `Escape`) to reset the search
- **Dark & light mode** — automatically matches YouTube's current theme
- **No permissions required** — the extension only runs on `youtube.com` and injects no remote code
- **Keyboard safe** — does not interfere with YouTube's own keyboard shortcuts; all events are contained inside the search bar

## Installation (Firefox)

### Temporary (for development/testing)

1. Open `about:debugging` in Firefox
2. Click **This Firefox** → **Load Temporary Add-on…**
3. Select the `manifest.json` file inside this folder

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
├── manifest.json   Extension manifest (Manifest V2)
├── content.js      Content script — detects the dialog, injects the search bar
├── content.css     Styles for the search bar (light + dark theme)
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

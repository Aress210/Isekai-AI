# Isekai AI (Web)

A simple BYOK story chatbot that runs in your browser. Uses [OpenRouter](https://openrouter.ai/) for AI responses.

## Run locally

1. Open a terminal in this project folder.
2. Start a local server (pick one):

   **Python 3:**
   ```bash
   python -m http.server 8000
   ```

   **Python 2:**
   ```bash
   python -m SimpleHTTPServer 8000
   ```

3. Open **http://localhost:8000** in your browser.

> Do not open `index.html` directly from the file explorer (`file://`). Some features (PWA, fetch) work best over `http://localhost`.

## Mobile testing

1. Connect your phone and PC to the same Wi‑Fi.
2. Find your PC’s local IP (e.g. `ipconfig` on Windows).
3. On your phone’s browser, open `http://YOUR_PC_IP:8000`.
4. Use “Add to Home Screen” for a fullscreen app-like experience.

## First-time setup

1. Open **Settings** (gear icon).
2. Paste your **OpenRouter API key**.
3. Confirm the model (default: `mistralai/mistral-nemo`).
4. Tap **Save**.

## Features

- **New chat** — fresh story files per session
- **Story files** — edit response instructions, timeline, character, and progression per chat
- **Tap AI messages** to edit them
- **Rename / archive / delete** chats from the sidebar
- **Auto-extract** — lines starting with `@@CHARACTER:` or `@@PROGRESSION:` in AI replies append to the matching file
- **Usage tracking** — per API call (last response tokens + cost), per-chat cumulative cost, and all-time totals from OpenRouter-reported usage

## Usage & billing display

The usage strip above the chat shows metrics for the **latest API call only**:

- **Last call input/output tokens** — from OpenRouter `usage.prompt_tokens` and `usage.completion_tokens`
- **Response cost** — billed cost for that single call (`usage.cost` when provided)
- **Chat cost** — running total of all response costs in the current chat

Open **Usage** in the top bar for all-time input/output/total tokens and total cost across every chat.

If OpenRouter omits `cost` on a response but token counts are present, the app estimates cost from the model’s published OpenRouter pricing and labels it **(estimated)**.

**Reset** performs a hard reset: all-time totals and every chat’s usage, last-call stats, and per-call ledger are cleared.

## Files

| File | Purpose |
|------|---------|
| `index.html` | App layout |
| `style.css` | Dark theme styles |
| `script.js` | App logic & OpenRouter API |
| `manifest.json` | PWA install / fullscreen |
| `images/icon.svg` | App icon |

Data is stored in your browser’s `localStorage` (chat sessions, files, and usage). The API key is not persisted and must be re-entered after reload.

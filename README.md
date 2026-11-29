# Multi-Platform AI Stealth (v5.0)

A stealthy, AI-powered browser extension designed to discreetly solve online quizzes using vision models. Runs in the background, takes screenshots of active quizzes, and highlights correct answers using subtle, custom CSS modifications to avoid detection.

---

## 🚀 What's New in v5.0

* **Cloud Key Vault & Headless AI Proxy (`/server`):**
  * Your OpenRouter API key is **never saved locally in the browser**.
  * Keys are stored on your private server, encrypted at rest with **AES-256-GCM**.
  * **Headless architecture**: Zero public website or HTML front-end for bots to crawl. You authenticate and save your key directly inside the extension popup.
  * **Quick Log-Out**: Instantly revoke and wipe sessions with one click.
  * **100% Free Hosting Ready**: Easily deploys to Render.com, Koyeb, or Railway in under 2 minutes with free HTTPS.

* **Complete Naurok System Rework:**
  * **Replaced legacy 4-color layout**: Modern Naurok quizzes are no longer treated like a Kahoot clone. Supports index-based selection (1, 2, 3...), multi-select checkboxes (`1,3`), matching pairs (`1:2; 2:4`), and open-text entry.
  * **Live & Homework Modes**: Works on `/test/play/<uuid>` interactive tests and homework lists.
  * **Built-in Anti-Cheat Evasion (`naurok_anticheat.js`)**: Neutralizes Naurok's `visibilitychange`, tab focus tracking, and `/test/api/focus` telemetry in the `MAIN` world so teachers never see "left the tab" warnings.
  * **Manual Trigger (`Shift+A`)**: Force instant analysis on any question at any time.

* **Stealth Engine Refinement:**
  * Cleaned up to only keep the most effective subtle styles: **Subtle Bold**, **Subtle Italic**, and **Ghost Cursor**.
  * **5-Second Hover Steps Delay**: AI reasoning steps only reveal if the cursor continuously rests over the correct answer for $\ge 5$ seconds.

* **Lightweight Popup UI:**
  * Removed bulky legacy tabs (chat assistant, prompt editor, sniper history, dead telemetry endpoints) to make the extension featherweight and instantaneous to load.

---

## 🛠️ Setup & Installation

### 1. Run or Deploy the Proxy Server
Follow the instructions in [`server/README.md`](server/README.md):
- **Free Render.com Deployment** (recommended, 2 min setup).
- Or run locally:
  ```bash
  cd server
  npm install
  node server.js
  ```

### 2. Load the Extension in Chrome
1. Open Chrome and go to `chrome://extensions/`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `KahootHackerAI` folder.
4. Open the extension popup:
   - Enter your server URL (e.g. `https://your-service.onrender.com` or `http://localhost:3000`).
   - Register or Log In.
   - Enter your OpenRouter API key (`sk-or-...`) to save it securely to your private vault.

---

## 🎮 Controls & Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Shift+X` | **Panic Mode**: Instantly scrubs all injected stealth styles and evidence from the active page. |
| `Shift+A` | **Manual Solve Trigger**: Forces visual AI analysis on the current question in Classtime and Naurok. |
| Hover (5s) | **Reveal Steps**: Hovering over the highlighted answer for 5 seconds reveals the AI's step-by-step reasoning. |

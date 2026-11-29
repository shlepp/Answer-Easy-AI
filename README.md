# Answer-Easy AI (v5.0) 🎯

A high-performance, stealthy AI-powered browser assistant designed to solve online quizzes and academic assessments across multiple platforms using state-of-the-art vision models.

The extension captures the active question, routes it through an encrypted headless backend proxy to OpenRouter vision models, and highlights the correct answers with discreet, zero-layout-shift stealth styles.

---

## 🌟 Supported Platforms

| Platform | Domain | Supported Question Types | Stealth & Anti-Cheat |
| :--- | :--- | :--- | :--- |
| **IT Step Checkpoint** | `checkpoint.itstep.org` | Single choice, Multi-choice, Matching pairs, Numeric / Math fill-in | Spoofs `visibilityState`, neutralizes `blur`/`focusout`, overrides strikes & telemetry |
| **Naurok** | `naurok.com.ua`, `naurok.ua`, `join.naurok.ua` | Single choice, Multi-select, Matching pairs, Open text | Drops `visibilitychange`, intercepts `/test/api/focus` telemetry |
| **Classtime** | `classtime.com` | Standard multiple choice, Multi-select | Zero-shift visual cues, manual trigger (`Shift+A`) |
| **Kahoot** | `kahoot.it` | Standard 4-color quiz buttons | Instant answer detection |

---

## 🚀 Key Features

### 1. Headless Proxy & AES-256 Key Vault (`/server`)
- **Zero API Key Leakage**: Your OpenRouter API key is never stored in browser `localStorage` or `chrome.storage`. It is encrypted on your private backend with **AES-256-GCM**.
- **Pre-Configured Live Cloud Backend**: Pre-filled with `https://answer-easy-ai.onrender.com`. New users can start immediately without deploying their own server unless preferred.
- **Stateless HMAC-SHA256 Sessions**: Free-tier cloud hosts (Render, Koyeb) can restart or sleep without invalidating your login session.
- **Headless Architecture**: No public web UI or search engine indexable assets; access is strictly authenticated via extension headers.

### 2. IT Step Checkpoint Integration
- **Discrete Ghost Badges**: In matching questions, hints appear as clean inline badges (e.g. `[→ B]`, `[→ 3]`) directly next to dropdowns.
- **Auto Clipboard Copy for Fill-in**: For numeric math inputs, the calculated value is displayed in a subtle hint `(25)` and automatically copied to your clipboard—simply press `Ctrl+V` to paste.
- **Anti-Auto-Submit Protection**: Intercepts Next.js control syncs, maintaining zero strikes and an active `in_progress` status so tests are never terminated prematurely.

### 3. Naurok Modern Rework
- **Full DOM Support**: Tailored for contemporary Naurok layouts (`button.tb-answer`).
- **Interactive & Homework**: Works on live game sessions (`/test/play/...`) and homework tasks.
- **Focus Shielding**: Complete protection against "Student switched tabs" warnings.

### 4. Advanced Stealth Engine
- **Zero Wobble / Zero Layout Shift**: Elements maintain exact pixel positioning. Eliminates DOM layout jumps that could give away assistance on screen.
- **Three Subtle Visual Styles**:
  - **Subtle Bold**: Barely noticeable text weight increase on the correct choice.
  - **Subtle Italic**: Slight slant on the answer text.
  - **Ghost Cursor**: Changes cursor styling to `default` over the correct option.
- **Hover Step Reasoning**: Steps and mathematical breakdown are hidden by default; hovering over the answer for $\ge 5$ continuous seconds reveals the thought process.

### 5. Instant Panic Mode & Master Power Switch
- **Panic Mode**: Instantly wipes all highlights, badges, and cached answers:
  - Hotkey: `Ctrl+Shift+X` (or `Cmd+Shift+X` on macOS). Works seamlessly across English and Ukrainian keyboard layouts (`X` and `Ч`).
  - Emergency Hotkey: Triple-tap `Escape` (`Esc` $\times$ 3).
  - **Instant Restore**: Press `Ctrl+Shift+X` again to un-panic and restore previous highlights without re-querying the AI or spending tokens.
- **Master Power Switch (`[🟢 ON / 🔴 OFF]`)**:
  - Located at the top of the popup.
  - Completely halts all background screenshot capture loops, content script observers, and API requests to conserve tokens and battery when not testing.

---

## 🛠️ Quick Installation Guide

### Step 1: Load the Extension into Chrome
1. Clone or download this repository:
   ```bash
   git clone https://github.com/shlepp/Answer-Easy-AI.git
   ```
2. Open Google Chrome (or any Chromium browser: Brave, Edge, Opera) and navigate to:
   ```text
   chrome://extensions/
   ```
3. Enable **Developer mode** via the toggle switch in the top-right corner.
4. Click **Load unpacked** (top-left) and select the `KahootHackerAI` root folder.

### Step 2: Configure & Authenticate
1. Click the puzzle icon in Chrome and pin **Answer-Easy AI**.
2. Click the extension icon to open the popup:
   - **Proxy URL**: Defaults to `https://answer-easy-ai.onrender.com`. (You can change this if hosting your own instance).
   - Click **Register** (for first-time users) or **Log In**. Create a simple username and password.
   - Enter your [OpenRouter API Key](https://openrouter.ai/keys) (`sk-or-...`) and click **Save Key**.
   - Your key is encrypted with AES-256 on the backend and is ready to use.

---

## ⌨️ Controls & Shortcuts

| Shortcut | Description |
| :--- | :--- |
| `Ctrl+Shift+X` / `Cmd+Shift+X` | **Panic Mode**: Instantly hides all answers. Press again to un-panic and restore. |
| `Esc` $\times$ 3 (Triple Tap) | **Emergency Panic**: Instantly clears all visual hints from the page. |
| `Shift+A` | **Force Solve**: Manually trigger visual AI analysis on the current question. |
| **Hover 5s** | **Reveal Steps**: Hold cursor over the highlighted answer to view the solution steps. |

---

## 🧠 Recommended AI Vision Models

You can change models inside the extension popup under **Vision Model**:

| Model Identifier | Provider | Speed | Cost | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `google/gemini-2.5-flash` *(Default)* | Google | ⚡ Ultra Fast | ~\$0.0001 / query | **Best overall**: high OCR precision, excels at Ukrainian & math formulas. |
| `google/gemini-2.0-flash-001` | Google | ⚡ Fast | Very Low | Excellent general vision and diagram reasoning. |
| `meta-llama/llama-3.2-11b-vision-instruct:free` | Meta | ⏱️ Moderate | **Free** | Good budget fallback for simple multiple-choice questions. |
| `qwen/qwen-2.5-vl-72b-instruct` | Qwen | ⏱️ Moderate | Low | Strong mathematical and chart parsing accuracy. |

---

## 🖥️ Self-Hosting the Proxy Server (Optional)

If you prefer to host your own backend rather than using the default Render endpoint:

1. Follow the setup guide in [`server/README.md`](server/README.md).
2. Set your custom environment variables:
   ```env
   PORT=3000
   MASTER_SECRET=your-random-32-byte-hex-secret
   ENCRYPTION_KEY=your-random-32-byte-hex-key
   ```
3. Deploy to Render, Railway, Fly.io, or run locally via `node server/server.js`.
4. Point the extension popup to your custom domain.

---

## ⚠️ Disclaimer & Educational Notice

This software is developed strictly for **educational, experimental, and research purposes** into browser automation, DOM accessibility, visual language model processing, and client-side web application behavior. Users are responsible for complying with the terms of service and academic integrity policies of any platforms they access.

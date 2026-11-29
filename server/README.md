# Stealth AI Proxy Server

Headless, encrypted backend proxy and API key vault for the Multi-Platform AI Stealth extension.

## Why this exists
- **Zero local API key exposure**: Your OpenRouter API key is encrypted with AES-256-GCM and stored only on your private server.
- **No website / public front-end**: The root route returns a headless JSON response. There is no web portal for bots, scanners, or scrapers to target.
- **Centralized & Remote Kill-Switch**: Log out from the extension popup with one click to instantly revoke access on that device.

---

## 🚀 100% Free 2-Minute Deployment (Render.com)

1. **Push this repo to GitHub** (public or private).
2. Go to [Render.com](https://render.com) and sign in (free).
3. Click **New +** -> **Web Service**.
4. Connect your GitHub repository.
5. Configure the service:
   - **Root Directory**: `server`
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
   - **Instance Type**: `Free`
6. Under **Environment Variables**, add:
   - `MASTER_SECRET` = (any random 32-character string or passphrase)
   - `ALLOW_PUBLIC_REGISTRATION` = `false` *(locks registration automatically after you create your account)*
7. Click **Deploy Web Service**.
8. Copy your free HTTPS URL (e.g. `https://my-stealth-proxy.onrender.com`).
9. Paste that URL into the extension popup under **Server URL**, register your account, and paste your OpenRouter key. Done!

---

## 💻 Local Running (Optional)

```bash
cd server
npm install
node server.js
```
The server will run at `http://localhost:3000`.

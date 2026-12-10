# Self-Hosting the WatchBrowser Server

Run the WatchBrowser web app and transit API proxy directly on your own computer (Windows, macOS, or Linux) with **Node.js 20+** and zero `npm install` dependencies.

## 1. Install Node.js

Install [Node.js LTS (20 or 22+)](https://nodejs.org/) if you do not have it already. Verify in a terminal or PowerShell:

```sh
node -v
```

## 2. Start the local server

From the unzipped folder (or `web/` in the repository):

- **Windows**: Double-click `start-server.bat`, or run in PowerShell:
  ```powershell
  node server.mjs
  ```
- **macOS / Linux**:
  ```sh
  node server.mjs
  ```

The server listens on `http://127.0.0.1:8787` by default. Open `http://127.0.0.1:8787/?demo=1` in your desktop browser to verify it works.

### Optional environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8787` | Local port to listen on |
| `HOST` | `0.0.0.0` | Bind address (`127.0.0.1` for local-only) |
| `DATA_MODE` | `auto` | `auto` (live with demo fallback), `live`, or `mock` |
| `UPSTREAM_BASE` | `https://bus.avianjay.sbs` | Upstream YABus-compatible transit API base URL |

Example in PowerShell:

```powershell
$env:PORT = "8080"
$env:DATA_MODE = "auto"
node server.mjs
```

## 3. Expose over HTTPS (required by WatchBrowser)

WatchBrowser requires an `https://` URL. Keep `node server.mjs` running, then expose port `8787` with one of these options:

### Option A: Cloudflare Quick Tunnel (fastest, no domain needed)

Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (on Windows: `winget install Cloudflare.cloudflared`), then run in a second terminal:

```sh
cloudflared tunnel --url http://127.0.0.1:8787
```

Copy the `https://<random-name>.trycloudflare.com` URL printed in the terminal. (The URL changes when you restart `cloudflared`.)

### Option B: Permanent custom domain via Cloudflare Named Tunnel

1. In [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) -> **Networks** -> **Tunnels**, create a tunnel.
2. Add a **Public Hostname** (for example `watch.yourdomain.com`) pointing to `http://127.0.0.1:8787`.
3. Install the connector service on your computer using the command Cloudflare shows:
   ```powershell
   cloudflared.exe service install <YOUR_TUNNEL_TOKEN>
   ```

### Option C: Tailscale Funnel (permanent `.ts.net` HTTPS URL)

If you use [Tailscale](https://tailscale.com/):

```sh
tailscale funnel 8787
```

## 4. Point WatchBrowser on your Apple Watch to your server

1. Open **WatchBrowser** on your Apple Watch.
2. **Touch and hold the bottom-right corner** of the screen to open **網站設定** (Website Settings).
3. Enter your `https://...` URL and tap **開啟** (Open).
4. The custom URL is saved across app relaunches. Tap **恢復預設網址** in the same menu anytime to return to `https://applewatch.598787.xyz`.

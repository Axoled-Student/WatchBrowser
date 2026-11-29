# Windows 11: update hosting and install the watch app

## Update the hosted app

Install Git and Node.js 24, then run in PowerShell from the repository root:

```powershell
node --test web/worker.test.mjs
Set-Location web
npx wrangler@4.169.0 login
npx wrangler@4.169.0 whoami
npx wrangler@4.169.0 deploy --dry-run
npx wrangler@4.169.0 deploy
```

Sign in to the Cloudflare account that owns the Worker and `598787.xyz`. The config attaches `applewatch.598787.xyz` to `watchbrowser-transit`. If using another account, change the route to a domain you control; do not overwrite an existing DNS record or tunnel. For a browser/simulator smoke test use [the demo URL](https://applewatch.598787.xyz/?demo=1).

### Alternative: run a local server and expose it with a named tunnel

Use a separate staging hostname (for example, `applewatch-dev.598787.xyz`) to avoid changing the active Worker hostname:

```powershell
Set-Location web
npx wrangler@4.169.0 dev --ip 127.0.0.1 --port 8080
```

In Zero Trust, create a remotely managed Cloudflare Tunnel and add a public hostname for that staging name pointing to `http://127.0.0.1:8080`. Install the tunnel connector from an elevated PowerShell using the command provided in the dashboard:

```powershell
cloudflared.exe service install <TUNNEL_TOKEN_FROM_DASHBOARD>
```

Keep that token private. The local server must keep running. Long-press the bottom-right corner in the watch app and set the new `https://…` address. To reuse the **production** name for a tunnel rather than a Worker, explicitly plan a cutover: remove that hostname's Worker Custom Domain, confirm the existing DNS configuration, then assign the hostname to the tunnel. Do not try to assign a tunnel CNAME while the Worker owns the same hostname.

## Build and sign for Apple Watch Ultra 1

The unsigned release bundle is a **watchOS `.app` archive**, not an installable iPhone IPA. Unzip it on a Mac. A ZIP, an ad-hoc `codesign -s -` signature, or wrapping it in a generic `Payload` directory will not make the watch trust it. We did not verify a Windows-only installer. Treat AltStore/Sideloadly as iPhone-focused tools, not a proven path for a standalone watchOS bundle. An iPhone companion wrapper would be a different project with separate provisioned targets and would still need to be tested.

The practical route from a Windows PC is to use a physical or remote Mac with Xcode and access to the paired watch, or have someone with that setup install it. Build from source in preference to manually re-signing the ZIP:

1. Use a watchOS runtime/version supported by the original Ultra, with watchOS 26.0 or later for this build. Install Xcode and XcodeGen on the Mac; run `xcodegen generate` and open `WatchBrowser.xcodeproj`.
2. Pair the watch to its iPhone. Enable Developer Mode when prompted. In Xcode's Devices and Simulators / Device Hub, connect the paired iPhone and make the watch available as a development destination.
3. Pick your Apple Developer team in **Signing & Capabilities** (ensure the watch is eligible for provisioning and registered if your team requires it). Use a unique bundle identifier if needed. Do not use `CODE_SIGNING_ALLOWED=NO` for deployment to the watch.
4. Build and run the standalone watch scheme against the actual watch. Confirm that the default HTTPS site loads and diagnostics are functional there. Signing does not guarantee the private WebKit API is allowed on the device.

To re-sign an existing archive instead of rebuilding, you need a matching Apple Development certificate/private key, a provisioning profile valid for the bundle ID and actual watch, and matching signed entitlements. Embed the watch provisioning profile and sign using Apple's `codesign` on the Mac; then attempt installation with the watch-aware Xcode tooling. If you need to change bundle IDs or entitlements, rebuild from the project instead.

### Reproduce the unsigned archive on a Mac

```sh
xcodegen generate
xcodebuild -project WatchBrowser.xcodeproj -scheme WatchBrowser -configuration Release \
  -destination 'generic/platform=watchOS' -derivedDataPath .build/device \
  CODE_SIGNING_ALLOWED=NO build
ditto -c -k --keepParent .build/device/Build/Products/Release-watchos/WatchBrowser.app \
  .build/WatchBrowser-unsigned-watchOS.zip
```

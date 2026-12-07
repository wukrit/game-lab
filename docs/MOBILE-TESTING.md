# Mobile Development & Tailscale HTTPS Testing

Mobile browsers (**iOS Safari** and **Android Chrome**) strictly require a **Secure Context (`https://` or `localhost`)** for WebGPU (`navigator.gpu`). Opening a dev server over plain HTTP (`http://100.x.y.z:5173`) makes `navigator.gpu` evaluate to `undefined` and silently forces Three.js onto WebGL2.

## Serving Over Tailscale HTTPS

Use the built-in helper script:

```bash
bun run dev:mobile
```

What `scripts/dev-mobile.ts` does automatically:

1. Detects this machine's Tailscale MagicDNS hostname (`tailscale status --json`).
2. Starts Vite on `127.0.0.1:5173` with `allowedHosts: ['.ts.net']` and `wss://` HMR configured for Tailscale HTTPS.
3. Runs `tailscale serve --bg --https=8444 http://127.0.0.1:5173` (using port `8444` by default so it won't collide with `:443` or `:8443`; customize via `--port <port>`).
4. Prints the clickable HTTPS gallery URL (`https://<hostname>.<tailnet>.ts.net:8444/`) and direct game links.
5. Cleans up the Tailscale serve rule automatically on `Ctrl+C`.

> **First-time Tailscale setup:** Ensure **MagicDNS** and **HTTPS Certificates** are enabled in your Tailscale admin console (`DNS` tab).

### Confirming Real WebGPU on Your Phone

Every game template shows a small backend pill (`WEBGPU` or `WEBGL2`) in the top-left HUD so you can verify immediately on your phone that WebGPU initialized over HTTPS.

## Mobile Touch Controls (`@lab/core`)

All templates wire `attachTouchControls()` from `@lab/core`, which uses the native **Pointer Events API** (`pointerId`-tracked multi-touch, zero dependencies):

- **Left-half floating thumbstick:** Appears where your left thumb touches, applies deadzone + circular clamping, and feeds normalized `(x, y)` directly into `InputManager` (`input.axis(..., 'x' | 'y')`).
- **Right-side action buttons:** Configurable primary/secondary buttons (e.g. `Hop` → `Space`, `Reset` → `KeyR`) feeding `InputManager` (`isDown` / `wasPressed`) with optional haptic vibration.
- **Optional right-half camera look:** Pass `onLook(dx, dy)` for first- or third-person camera rotation.
- **Auto-show & desktop preview:** Automatically renders on touch devices (`pointer: coarse` / `maxTouchPoints > 0`), or append `?touch=1` to any URL on desktop to preview and test touch controls.

If a future game specifically needs specialized multi-stick widgets beyond `TouchControls`, two maintained zero-dependency npm libraries are good opt-in choices:

- `joystick-controller` (`2.x`, Pointer Events API, lightweight)
- `nipplejs` (`1.x`, built-in TypeScript types, `dynamic`/`semi`/`static` modes)

## Mobile Viewport & CSS Rules

Every `games/<slug>/index.html` must include:

- `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />`
- `height: 100dvh; touch-action: none; overscroll-behavior: none; user-select: none; -webkit-touch-callout: none;`
- Safe-area padding on HUD/controls: `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, `env(safe-area-inset-left)`, `env(safe-area-inset-right)`.

## Headless Mobile Smoke Check

Verify portrait framing (`390×844`) and touch overlay rendering from the terminal:

```bash
bun run smoke <slug> --mobile
```

Screenshots are saved to `.smoke/<slug>/mobile-01-initial.png`, `mobile-02-stepped.png`, and `mobile-03-overview.png`.

## Native Packaging Notes (iOS, macOS, Windows)

`bun run export-game <slug>` produces a self-contained relative-path bundle (`exports/<slug>/`) that can be wrapped natively with performance matching Safari/Chrome:

- **iOS:** Capacitor or a thin Swift `WKWebView` wrapper (same WebKit + Nitro JIT + Metal WebGPU/WebGL2 as iOS Safari, plus native `CoreHaptics`, orientation lock, and instant offline disk loads).
- **macOS & Windows:** **Tauri v2** (~8 MB overhead; `WKWebView` on macOS, WebView2 Chromium on Windows) or **Electron** (~120 MB; one pinned Chromium + Dawn WebGPU across macOS/Windows/SteamOS and reliable Steamworks/Overlay support).
- **Critical WebGPU rule:** Never load packaged games over `file://` — WebGPU (`navigator.gpu`) requires a secure context (`https://localhost`, `https://tauri.localhost`, or a privileged scheme) or Three.js silently falls back to WebGL2.

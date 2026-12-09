# 📋 SPEC.md - Retro-Pi Hub Specification Contract

---

## 🌍 Trilingual Executive Summary / Resumo Executivo Trilíngue / Resumen Ejecutivo Trilingüe

### 🇺🇸 English
**Retro-Pi Hub** turns a Raspberry Pi (running RetroPie or Raspberry Pi OS) into a local-network retro gaming hub. It serves a lightweight web application enabling devices on the same LAN (smartphones, tablets, PCs) to browse the local ROM library, play titles in the browser via self-hosted WebAssembly (**EmulatorJS**), synchronize battery saves (**SRAM / `.srm`**) bidirectionally with the living room TV (RetroArch) using lock protection and optimistic concurrency, and connect to an experimental WebSocket signaling foundation for v2 peer-to-peer Netplay.

### 🇧🇷 Português (Brasil)
O **Retro-Pi Hub** transforma um Raspberry Pi (com RetroPie ou Raspberry Pi OS) em uma central de retro gaming para a rede local. Ele serve uma aplicação web leve que permite a dispositivos na mesma LAN (smartphones, tablets e PCs) navegar pelo catálogo de ROMs, jogar diretamente no navegador via WebAssembly auto-hospedado (**EmulatorJS**), sincronizar saves de bateria (**SRAM / `.srm`**) bidirecionalmente com a TV da sala (RetroArch) com proteção contra sobrescrita e concorrência otimista, além de fornecer uma base experimental de sinalização WebSocket para Netplay P2P na v2.

### 🇪🇸 Español
**Retro-Pi Hub** convierte una Raspberry Pi (con RetroPie o Raspberry Pi OS) en un centro de juegos retro para la red local. Sirve una aplicación web ligera que permite a los dispositivos en la misma LAN (smartphones, tabletas, PC) explorar la biblioteca local de ROMs, jugar en el navegador mediante WebAssembly autoalojado (**EmulatorJS**), sincronizar partidas guardadas de batería (**SRAM / `.srm`**) de forma bidireccional con el televisor (RetroArch) con bloqueo de sesión activa y concurrencia optimista, y ofrecer una base experimental de señalización WebSocket para Netplay P2P en v2.

---

## 🎯 1. Problem Statement & Goals

### Problem Statement
1. **Hardware Tethering:** Retro games running on a living room Raspberry Pi are physically tied to the HDMI TV and local controllers. When the TV is occupied or players are in another room, the library is inaccessible.
2. **Save Fragmentation:** Playing the same game on multiple devices risks fragmented save files. RetroArch `.state` files are not portable between native ARM binaries and 32-bit WebAssembly cores.
3. **Host CPU & Network Contention:** Video streaming or centralized input relaying overloads a Raspberry Pi 3B's CPU, MicroSD I/O, and Wi-Fi interface.
4. **External CDN Dependency:** Browser emulators that depend on public CDNs fail when the Raspberry Pi runs on an air-gapped local network or portable hotspot.

### Key Terms
- **RetroPie / Runcommand Hooks:** Raspberry Pi gaming distribution whose lifecycle hooks (`runcommand-onstart.sh` and `runcommand-onend.sh`) bracket native RetroArch launches.
- **EmulatorJS:** Browser-based WebAssembly frontend wrapping Libretro emulation cores, virtual touch controls, and Gamepad API bindings.
- **Akita Way & Public Seams:** Engineering discipline requiring TDD-first verification strictly against stable module boundaries (public HTTP routes, WebSocket protocols, and exported TypeScript service APIs) rather than private internals.

### Goals
- **Air-Gapped LAN Operation:** Serve the web UI, ROM streams, artwork, and EmulatorJS `.wasm`/JS assets directly from the Raspberry Pi over plain LAN HTTP without public internet access.
- **Safe Bidirectional SRAM Sharing:** Share canonical `<stem>.srm` battery saves between TV RetroArch and browser sessions with active-TV locking, `baseSha256` optimistic concurrency, atomic writes, and rolling backup snapshots.
- **Pi 3B Resource Discipline:** Yield CPU/I/O priority to RetroArch (`Nice=5`, `IOSchedulingClass=best-effort`), cache catalog scans in memory, and execute emulation on the client browser rather than the Pi CPU.
- **Experimental Netplay Signaling:** Provide a working `/ws/netplay` room-code signaling foundation (`create_room`, `join_room`, SDP/ICE relay) ready for deterministic WASM sync in v2.

### Alternatives Considered
Rejected approaches and architectural trade-offs are documented in [docs/adr/0001](docs/adr/0001-backend-runtime-fastify-typescript.md)–[0011](docs/adr/0011-test-harness-vitest-public-seams.md):
- **Centralized Pi Video/Input Relay** (rejected in [ADR-0003](docs/adr/0003-netplay-webrtc-datachannel-signaling.md)): Overloads Pi 3B CPU/Wi-Fi; client-side WASM + P2P signaling keeps host load minimal.
- **Cross-Architecture `.state` Sync** (rejected in [ADR-0002](docs/adr/0002-save-sync-sram-concurrency-lock.md)): ARM native vs WASM 32-bit memory layouts differ; only hardware-standard `.srm`/`.sav` SRAM is shared.
- **Public CDN EmulatorJS Loading** (rejected in [ADR-0006](docs/adr/0006-offline-self-hosted-emulatorjs.md)): Fails offline; provisioning self-hosted assets under `/emulatorjs/` via `scripts/setup-pi.sh` removes runtime CDN reliance.
- **Inotify + `pgrep` Polling vs Stateless Hook + PID Liveness** (simplified in [ADR-0007](docs/adr/0007-tv-session-detection-hooks-and-fallback.md)): On-demand `/dev/shm/retroarch_active.json` reads with `$PPID` liveness checks avoid background watcher state and dead-lock hangovers.
- **Vue 3 / Vite / Pinia Bundle vs Static TS Client** (simplified in [ADR-0009](docs/adr/0009-frontend-vue3-vite-netplay-discovery.md)): Serving compiled TypeScript service modules (`tsc`) + static HTML/JS/CSS eliminates Vite bundling overhead on low-RAM Pi hardware while preserving typed unit-tested seams.

### Constraints & Mitigations
| Constraint | Impact | Mitigation |
| :--- | :--- | :--- |
| **Pi 3B CPU & MicroSD I/O** | Concurrent catalog scans or save writes could stutter RetroArch on TV. | `Nice=5` and `IOSchedulingClass=best-effort` in [retropi-hub.service](scripts/retropi-hub.service); 30s TTL in-memory catalog cache (`POST /api/catalog/rescan` for manual refresh); atomic temp-file + `fs.rename` save writes. |
| **Plain-HTTP LAN Context (`http://<pi-ip>:3000`)** | Remote browsers disable `crypto.subtle`, Service Workers, and `navigator.clipboard.writeText` outside HTTPS/localhost. | Pure-TS SHA-256 (`sha256Hex`), `document.execCommand('copy')` clipboard fallback, and server-hosted `/emulatorjs/` offline support instead of requiring a browser Service Worker on remote clients. |
| **64 KiB `keepalive` Browser Cap** | `fetch(..., { keepalive: true })` aborts payloads exceeding ~64 KiB (e.g., PSX/N64/NDS SRAM). | Guard `keepalive: true` to serialized JSON <= 60 KiB, falling back to standard `fetch` for larger saves, paired with 3s debounced sync and explicit quit flushing. |
| **Stale TV Lock & Post-Exit Overwrite Race** | A RetroArch crash leaves `/dev/shm/retroarch_active.json`; a stale browser tab exiting later could overwrite newer TV `.srm`. | [runcommand-onstart.sh](scripts/retropie/runcommand-onstart.sh) records `PID=$PPID` (`runcommand.sh`); `TvLockService` checks `process.kill(pid, 0)` in production; `baseSha256` optimistic concurrency returns `409 CONFLICT_STALE_BASE`. |

---

## 💡 2. Solution Overview & Architecture

Retro-Pi Hub runs as a lightweight local-network daemon alongside RetroPie:
- **Backend Hub Daemon ([`packages/server`](packages/server)):** Built with Fastify and TypeScript on Node.js 20+ LTS. Serves catalog metadata (including EmulationStation `gamelist.xml`), boxart media (`/api/media/:system/*`), HTTP Range ROM streams, self-hosted `/emulatorjs/` assets (`EMULATORJS_DIR`, defaulting to `public/emulatorjs`), bidirectional SRAM save sync/download/slots/promote with rolling snapshots, stateless `TvLockService` reads of `/dev/shm/retroarch_active.json` (with PID liveness verification), and `/ws/netplay` WebSocket signaling.
- **Frontend Web Client ([`packages/client`](packages/client)):** Built with static HTML/CSS/vanilla JS ([`packages/client/static/`](packages/client/static/)) importing compiled TypeScript services (`packages/client/src/services/*.ts` -> `dist/services/*.js`). Delegates touch controls, physical Gamepad API mapping, and browser caching to EmulatorJS's native runtime (`EJS_VirtualGamepad`, `EJS_Buttons.gamepad`, `EJS_Buttons.cacheManager`), while handling pure-TS SHA-256, debounced `SaveSyncManager`, `FavoritesService`, and room-code signaling.
- **Shared Contracts ([`packages/shared`](packages/shared)):** Single source of truth for DTOs, `SUPPORTED_SYSTEMS` (12 platforms), `canonicalRomStem`, `isValidSlotName`, and payload/signaling validators.

```mermaid
flowchart TD
    subgraph Host ["Raspberry Pi Host (RetroPie / Linux)"]
        TV["HDMI TV / RetroArch Native"]
        RAM["/dev/shm/retroarch_active.json<br/>(Runcommand Hooks, PID=$PPID)"]
        Storage["/home/pi/RetroPie/roms/<br/>ROMs, gamelist.xml & SRAM (.srm)"]

        subgraph HubServer ["Hub Server (Fastify + TypeScript, Node 20 LTS)"]
            StaticServe["Static Engine<br/>/ & /emulatorjs/ (Self-Hosted WASM)"]
            CatalogAPI["Catalog & Media API<br/>(TTL Cache + /api/media/:system/*)"]
            RomAPI["ROM Range Stream<br/>(HTTP 200 / 206 / 416)"]
            SaveSync["SaveSyncService<br/>(Download, Sync, Slots, Promote, Snapshots)"]
            TVLock["TvLockService<br/>(Stateless /dev/shm read + PID check)"]
            Signaling["WebSocket Signaling<br/>/ws/netplay (Experimental v2 Foundation)"]
        end
    end

    subgraph Client ["Player Browser (Phone / Tablet / PC)"]
        WebUI["Static HTML/JS + TS Services<br/>(SaveSyncManager, sha256Hex, Favorites)"]
        WASM["EmulatorJS<br/>(WASM Core + Native Touch/Gamepad/Cache)"]
    end

    TV -->|Writes lock on start| RAM
    TV -->|Persists SRAM| Storage
    RAM -->|On-demand read + PID check| TVLock
    TVLock --> SaveSync
    Storage <--> SaveSync
    Storage --> CatalogAPI
    Storage --> RomAPI

    CatalogAPI -->|Catalog & artwork| WebUI
    RomAPI -->|Range stream ROM| WASM
    StaticServe -->|Serve UI & WASM assets| WebUI
    WebUI <-->|GET .srm & Debounced POST sync| SaveSync
    WebUI <-->|Room Code / SDP-ICE Relay| Signaling
```

---

## 👤 3. User Stories & Acceptance Criteria

### **US-01: ROM Catalog Browsing & Metadata**
> **As a** retro gamer on my smartphone or laptop,  
> **I want to** browse available retro systems, titles, and boxart hosted on my Raspberry Pi,  
> **So that** I can filter and launch a game without copying files manually.

- **AC-01.1:** `GET /api/catalog` returns `SystemCatalogDTO[]` (`system`, `name`, `coreName`, `gamesCount`, `games`) across `SUPPORTED_SYSTEMS` (`snes`, `nes`, `gba`, `gb`, `genesis`, `psx`, `mastersystem`, `sega32x`, `n64`, `nds`, `psp`, `megadrive`). Production server caches the scan in memory (`cacheTtlMs = 30000`), and `POST /api/catalog/rescan` invalidates and refreshes the index on demand.
- **AC-01.2:** Each `RomItemDTO` includes `id`, `system`, `title`, `fileName`, `fileSizeBytes`, `hasSramSave`, and optional metadata (`boxartUrl`, `thumbnailUrl`, `description`, `genre`, `rating`, `releaseDate`, `developer`, `publisher`, `players`, `language`) parsed from `gamelist.xml` (or fallback image folders) and served via `GET /api/media/:system/*` with path-traversal protection (`403 FORBIDDEN`). Multi-region duplicates are collapsed by canonical title, prioritizing PT-BR, USA, `.zip`, and titles with existing `.srm`/`.sav` saves.
- **AC-01.3:** Catalog indexing scans flat per-system folders (`<romsDir>/<system>/`), ignoring subdirectories and hidden/system files (e.g., `.DS_Store`, `._*`).

---

### **US-02: Resumable HTTP Range ROM Streaming**
> **As a** mobile user on local Wi-Fi,  
> **I want** ROMs to stream reliably with byte-range seeking and browser-native caching,  
> **So that** large cartridge and disc images load cleanly without exhausting device memory.

- **AC-02.1:** `GET /api/roms/:system/:rom` returns:
  - `200 OK` with `Accept-Ranges: bytes` and `Content-Length` when no `Range` header is sent.
  - `206 Partial Content` with `Content-Range`, `Content-Length`, and `Accept-Ranges: bytes` for valid byte ranges including suffix ranges (`bytes=-N`).
  - `416 Range Not Satisfiable` (`Content-Range: bytes */<totalSize>`) for malformed or out-of-bounds ranges (e.g. `bytes=-` or `start >= totalSize`).
  - `400` for unknown systems, `403` for path traversal, and `404` when the ROM file is absent.
- **AC-02.2:** Client-side ROM and core caching is delegated to EmulatorJS's built-in cache manager (`EJS_Buttons.cacheManager`), avoiding duplicate in-memory or IndexedDB `ArrayBuffer` copies for 500 MB+ PSX/PSP images. (`RomCacheService` remains a lightweight unit-tested fetch-deduplication utility.)

---

### **US-03: Self-Hosted Offline EmulatorJS Launch**
> **As a** user operating the Raspberry Pi on an offline LAN or portable hotspot,  
> **I want** the web client to load EmulatorJS and WASM cores directly from the Pi,  
> **So that** playing games requires no public internet connection.

- **AC-03.1:** `scripts/setup-pi.sh` provisions a pinned EmulatorJS release into `public/emulatorjs/`. The Hub Server serves `/emulatorjs/` with `Cache-Control: public, max-age=31536000, immutable` and `Content-Type: application/wasm` for `.wasm` binaries.
- **AC-03.2:** Before launching a game, the client probes `/emulatorjs/loader.js` (`HEAD`). When present, it sets `EJS_pathtodata = '/emulatorjs/'` and loads `/emulatorjs/loader.js` with zero external CDN requests (`index.html` includes no Google Fonts or external CDN tags; CDN fallback occurs only with a console warning when `public/emulatorjs/` has not been provisioned).

---

### **US-04: Controls & Client Preferences**
> **As a** player on a phone or laptop,  
> **I want** touch controls on mobile, physical controller support when paired, and persistent favorites/settings,  
> **So that** I can play comfortably on any device.

- **AC-04.1:** On-screen touch controls (`EJS_VirtualGamepad`, toggleable via `hub_touch_controls`) and HTML5 Gamepad API mapping (`EJS_Buttons.gamepad`) are provided by EmulatorJS without a conflicting custom overlay. `VirtualGamepadController` provides a standalone pure-TS controller state machine seam for unit verification.
- **AC-04.2:** Favorites (`FavoritesService` under `hub_favorites`) and RetroAchievements credentials (`hub_ra_username`, `hub_ra_token`) persist in browser `localStorage`.

---

### **US-05: Debounced Bidirectional SRAM Battery Save Synchronization**
> **As a** player progressing through a game in the browser,  
> **I want** my existing `.srm` battery save to load at launch and automatically sync back to the Raspberry Pi,  
> **So that** progress is shared cleanly with RetroArch on the TV.

- **AC-05.1 (Canonical ROM Stem):** Server, shared contracts (`canonicalRomStem`), client (`stripRomExtension`), and RetroPie hooks (`${ROM_FILENAME%.*}`) strip directory prefixes and known ROM extensions so web and TV target the exact same `<stem>.srm` file.
- **AC-05.2 (Launch Download):** Before booting EmulatorJS, the client requests `GET /api/saves/:system/:rom?slot=tv_shared` (falling back to `.sav` for `tv_shared` if `.srm` is absent). If `200 OK`, it reads the `X-Save-Sha256` header as `baseSha256` and wires the binary blob URL to `window.EJS_loadSaveURL` (not `EJS_loadStateURL`).
- **AC-05.3 (Debounced Upload & Optimistic Concurrency):** EmulatorJS `EJS_onSaveSave` events notify `SaveSyncManager.onSramMutated`, starting a 3-second debounce timer. On flush, `POST /api/saves/:system/:rom/sync` sends JSON `SaveSyncRequestDTO` (`{ system, romName, slot, sramBase64, sha256, timestamp, baseSha256? }`) computed with pure-TS `sha256Hex` and chunked `uint8ArrayToBase64`. The server validates `isValidSystem`, `isValidSlotName` (`/^[a-zA-Z0-9_-]{1,32}$/`), route-to-payload consistency, SHA-256 hash match, and `baseSha256` match against any existing `.srm` (`409 CONFLICT_STALE_BASE` on mismatch), then writes atomically via temp file + `fs.rename`.
- **AC-05.4 (Unload Flush):** `visibilitychange` (`hidden`), `beforeunload`, and explicit game quit invoke `SaveSyncManager.handlePageUnload()`. Payloads <= 60 KiB are sent with `fetch(..., { keepalive: true })`; larger saves fall back to standard `fetch` to avoid browser `keepalive` cap aborts.

---

### **US-06: Active TV Session Lock & Backup Snapshots**
> **As a** household user,  
> **I want** the Hub to protect the active TV save while RetroArch is running on HDMI and keep backup snapshots before overwrites,  
> **So that** web sessions never clobber an active TV playthrough.

- **AC-06.1:** [runcommand-onstart.sh](scripts/retropie/runcommand-onstart.sh) writes `/dev/shm/retroarch_active.json` atomically with `PID=$PPID` (parent `runcommand.sh` PID); [runcommand-onend.sh](scripts/retropie/runcommand-onend.sh) removes it. `GET /api/saves/tv_lock_status` reports global TV activity (`{ active, session? }`) and `GET /api/saves/:system/:rom/lock-status` reports `TvLockStatusDTO`. When `checkPidLiveness: true` (enabled in the server daemon), `TvLockService` probes `process.kill(pid, 0)` and treats dead PIDs as stale (`isLocked: false`).
- **AC-06.2:** Any `POST /api/saves/:system/:rom/sync` (`slot: 'tv_shared'`) or `POST /api/saves/:system/:rom/promote` while the TV lock is active for that system/ROM returns `409 LOCKED_BY_TV`.
- **AC-06.3:** Before overwriting an existing save file, `SaveSyncService` writes a backup snapshot to `<savesDir>/snapshots/<system>/<stem>.<slot>.<timestamp>.srm.bak`, keeping the 5 most recent snapshots per `<stem>.<slot>` and seeding revision counters from disk on startup.

---

### **US-07: Save Slots & TV Promotion**
> **As a** player with a personal save slot,  
> **I want** to list save slots for a ROM and promote a personal slot to the active TV `.srm`,  
> **So that** I can transfer browser progress onto the living room TV once the TV is idle.

- **AC-07.1:** `GET /api/saves/:system/:rom/slots` returns `SaveSlotDTO[]` (`slot`, `isTvShared`, `lastModified`, `fileSizeBytes`) for `tv_shared` (`<stem>.srm`/`.sav`) and named slots (`<stem>.<slot>.srm`) without truncating slot names.
- **AC-07.2:** `POST /api/saves/:system/:rom/promote` (`{ sourceSlot }`) validates system/slot/ROM, rejects `409 LOCKED_BY_TV` if locked, returns `404` if the source slot file is absent, snapshots any existing `tv_shared` save, atomically promotes the slot to `<stem>.srm`, and returns `SavePromoteResponseDTO` (`{ success, promotedFrom, sha256, savedAt }`). *(Note: browser UI slot-picker and rollback controls are deferred to a follow-up UI iteration.)*

---

### **US-08: Experimental WebRTC Signaling Foundation (v2 Netplay)**
> **As a** developer and future multiplayer user,  
> **I want** a room-code WebSocket signaling coordinator on the Hub,  
> **So that** v2 peer-to-peer EmulatorJS Netplay has a tested pairing and SDP/ICE relay foundation.

- **AC-08.1:** `NetplaySignalingManager` (`/ws/netplay`) handles `create_room` (generating a 4-character alphanumeric room code and returning `room_created`), `join_room` (notifying peers with `peer_joined`), targeted or room-broadcast `sdp_offer` / `sdp_answer` / `ice_candidate` relay (`targetPeerId`), clean disconnect tracking (`roomPeerId` removal + `peer_left`), and TTL pruning of stale rooms (`roomTtlMs`, default 30 minutes).
- **AC-08.2:** Clicking Multiplayer in the client connects to `/ws/netplay` to request a server-issued 4-character room code (falling back cleanly if offline) and constructs `/#join=${roomCode}` with plain-HTTP clipboard fallback. Live `RTCPeerConnection` / `RTCDataChannel` transport and deterministic WASM input/state synchronization are **deferred to v2**.

---

## 🧵 4. Public Seams & Test Boundary Contracts

Following the *Akita Way* and Michael Feathers' seam model, automated tests target these public seams exclusively:

| Seam ID | Public Entrypoint | Contract / Behavior | Implementing Module |
| :--- | :--- | :--- | :--- |
| **SEAM-01** | `GET /api/catalog`, `POST /api/catalog/rescan` | Returns `SystemCatalogDTO[]` with `gamelist.xml` metadata and deduplication; `rescan` clears TTL cache and returns `{ success, systems }`. | [`catalog.routes.ts`](packages/server/src/routes/catalog.routes.ts), [`catalog.service.ts`](packages/server/src/services/catalog.service.ts) |
| **SEAM-02** | `GET /api/media/:system/*` | Streams boxart/thumbnails with MIME type, `immutable` caching, `400` invalid system, `403` path-traversal block, `404` missing file. | [`media.routes.ts`](packages/server/src/routes/media.routes.ts) |
| **SEAM-03** | `GET /api/roms/:system/:rom` | Streams ROMs with `200 OK`, `206 Partial Content` (including suffix ranges `bytes=-N`), `416` unsatisfiable ranges, `400`/`403`/`404`. | [`rom.routes.ts`](packages/server/src/routes/rom.routes.ts), [`rom-stream.service.ts`](packages/server/src/services/rom-stream.service.ts) |
| **SEAM-04** | `GET /`, `GET /emulatorjs/*` | Serves static client assets (`clientDistDir`) and self-hosted EmulatorJS (`emulatorJsDir`) with `application/wasm` and `max-age=31536000, immutable`. | [`app.ts`](packages/server/src/app.ts), [`index.ts`](packages/server/src/index.ts) |
| **SEAM-05** | `GET /api/saves/:system/:rom`, `POST .../sync`, `GET .../slots`, `POST .../promote` | Binary `.srm` download (`X-Save-Sha256`), validated SHA-256 + `baseSha256` sync, slot listing, atomic promotion, snapshots, `409` conflict/lock. | [`save.routes.ts`](packages/server/src/routes/save.routes.ts), [`save-sync.service.ts`](packages/server/src/services/save-sync.service.ts) |
| **SEAM-06** | `GET /api/saves/tv_lock_status`, `GET /api/saves/:system/:rom/lock-status`, `TvLockService` | Stateless read of `/dev/shm/retroarch_active.json` with optional `checkPidLiveness` (`process.kill(pid, 0)`) returning `{ active, session? }` / `TvLockStatusDTO`. | [`tv-lock.service.ts`](packages/server/src/services/tv-lock.service.ts), [`save.routes.ts`](packages/server/src/routes/save.routes.ts) |
| **SEAM-07** | `ws /ws/netplay` (`NetplaySignalingManager`) | Validates `SignalingMessage`, manages 4-char rooms, targeted/broadcast SDP & ICE relay, disconnect cleanup, and stale-room TTL pruning. | [`netplay-signaling.ts`](packages/server/src/signaling/netplay-signaling.ts) |
| **SEAM-08** | `SaveSyncManager`, `sha256Hex`, `uint8ArrayToBase64`, `stripRomExtension` | 3s debounced SRAM flush, `handlePageUnload()` keepalive/fetch switch, pure-TS SHA-256, chunked Base64, canonical stem stripping. | [`save-sync-manager.service.ts`](packages/client/src/services/save-sync-manager.service.ts), [`sha256.service.ts`](packages/client/src/services/sha256.service.ts) |
| **SEAM-09** | `FavoritesService`, `RomCacheService` | `localStorage` favorite persistence and in-memory ROM fetch deduplication utility. | [`favorites.service.ts`](packages/client/src/services/favorites.service.ts), [`rom-cache.service.ts`](packages/client/src/services/rom-cache.service.ts) |
| **SEAM-10** | `WebRtcPeerCoordinator`, `VirtualGamepadController`, `generateJoinQrSvg` | Experimental signaling room coordinator, join SVG helper, and controller button state machine. | [`netplay-coordinator.service.ts`](packages/client/src/services/netplay-coordinator.service.ts), [`virtual-gamepad.service.ts`](packages/client/src/services/virtual-gamepad.service.ts) |

---

## 📐 5. Data Contracts & Validation (`packages/shared`)

[`packages/shared`](packages/shared/src/index.ts) is the **single source of truth** for all shared DTOs, constants, and validators (do not duplicate interface definitions outside this package):

- **Catalog & Systems ([`catalog.ts`](packages/shared/src/catalog.ts)):**
  - `SUPPORTED_SYSTEMS` (12 platforms: `snes`, `nes`, `gba`, `gb`, `genesis`, `psx`, `mastersystem`, `sega32x`, `n64`, `nds`, `psp`, `megadrive`), `SystemDefinition`, and `isValidSystem(system)`.
  - `RomItemDTO` (core fields plus optional `gamelist.xml` metadata: `thumbnailUrl`, `description`, `genre`, `rating`, `releaseDate`, `developer`, `publisher`, `players`, `language`) and `SystemCatalogDTO`.
- **Save Sync & TV Lock ([`saves.ts`](packages/shared/src/saves.ts)):**
  - `canonicalRomStem(romName)` and `isValidSlotName(slot)` (`/^[a-zA-Z0-9_-]{1,32}$/`).
  - `SaveSyncRequestDTO` (including optional `baseSha256`), `SaveSyncResponseDTO`, `SavePromoteRequestDTO`, `SavePromoteResponseDTO`, `SaveSlotDTO`, `TvLockStatusDTO`, `ValidationResult`, and `validateSaveSyncRequest(data)`.
- **Netplay Signaling ([`signaling.ts`](packages/shared/src/signaling.ts)):**
  - `SignalingAction`, `SignalingMessage<T>` (including optional `targetPeerId`), `SignalingValidationResult`, and `validateSignalingMessage(data)`.

---

## 🚫 6. Explicitly Out of Scope

1. **Native Save State Sync (`.state`):** Transferring volatile emulator memory dumps between ARM native RetroArch and 32-bit WASM cores is excluded due to cross-architecture incompatibility.
2. **Video Streaming / Remote Cloud Gaming:** Emulation runs in the client browser via WebAssembly; the Raspberry Pi does not capture or encode video streams.
3. **WAN / Global Internet Relay (Coturn):** Designed strictly for local home Wi-Fi / LAN; public STUN/TURN NAT traversal is excluded.
4. **Third-Party Runtime CDN Dependencies:** Runtime operation must not depend on public CDNs (`unpkg`, `jsdelivr`, Google Fonts, or `cdn.emulatorjs.org` once `/emulatorjs/` is provisioned).
5. **v2 Full P2P Netplay & Multi-Slot Browser UI:** Live `RTCPeerConnection` / `RTCDataChannel` deterministic WASM input sync, scannable QR matrix encoding, and browser slot-picker/rollback UI are deferred beyond v1.

---

## 🔍 7. Traceability Matrix

| Scope / User Story | Seam ID | Implementing Source | Test File Seam | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **Shared Contracts** | — | [`packages/shared/src/index.ts`](packages/shared/src/index.ts) | [`contracts.spec.ts`](packages/shared/tests/contracts.spec.ts) | `npm test -w packages/shared` |
| **US-01** (Catalog & Cache) | `SEAM-01` | [`catalog.service.ts`](packages/server/src/services/catalog.service.ts) | [`catalog.spec.ts`](packages/server/tests/catalog.spec.ts) | `npm test -w packages/server` |
| **US-01** (`gamelist.xml`) | `SEAM-01` | [`gamelist-parser.service.ts`](packages/server/src/services/gamelist-parser.service.ts) | [`gamelist-parser.spec.ts`](packages/server/tests/gamelist-parser.spec.ts) | `npm test -w packages/server` |
| **US-01** (Boxart Media) | `SEAM-02` | [`media.routes.ts`](packages/server/src/routes/media.routes.ts) | [`media-stream.spec.ts`](packages/server/tests/media-stream.spec.ts) | `npm test -w packages/server` |
| **US-02** (Range Stream) | `SEAM-03` | [`rom-stream.service.ts`](packages/server/src/services/rom-stream.service.ts) | [`rom-stream.spec.ts`](packages/server/tests/rom-stream.spec.ts) | `npm test -w packages/server` |
| **US-03** (Static / WASM) | `SEAM-04` | [`app.ts`](packages/server/src/app.ts) | [`static-assets.spec.ts`](packages/server/tests/static-assets.spec.ts) | `npm test -w packages/server` |
| **US-05** (Save Sync) | `SEAM-05` | [`save-sync.service.ts`](packages/server/src/services/save-sync.service.ts) | [`save-sync.spec.ts`](packages/server/tests/save-sync.spec.ts) | `npm test -w packages/server` |
| **US-06** (TV Lock) | `SEAM-06` | [`tv-lock.service.ts`](packages/server/src/services/tv-lock.service.ts) | [`tv-lock.spec.ts`](packages/server/tests/tv-lock.spec.ts) | `npm test -w packages/server` |
| **US-07** (Slots & Promote) | `SEAM-05` | [`save.routes.ts`](packages/server/src/routes/save.routes.ts) | [`save-slots.spec.ts`](packages/server/tests/save-slots.spec.ts) | `npm test -w packages/server` |
| **US-08** (WS Signaling) | `SEAM-07` | [`netplay-signaling.ts`](packages/server/src/signaling/netplay-signaling.ts) | [`signaling.spec.ts`](packages/server/tests/signaling.spec.ts) | `npm test -w packages/server` |
| **US-05** (Pure-TS SHA-256) | `SEAM-08` | [`sha256.service.ts`](packages/client/src/services/sha256.service.ts) | [`sha256.spec.ts`](packages/client/tests/sha256.spec.ts) | `npm test -w packages/client` |
| **US-05** (Sync Lifecycle) | `SEAM-08` | [`save-sync-manager.service.ts`](packages/client/src/services/save-sync-manager.service.ts) | [`save-sync-lifecycle.spec.ts`](packages/client/tests/save-sync-lifecycle.spec.ts) | `npm test -w packages/client` |
| **US-04** (Favorites) | `SEAM-09` | [`favorites.service.ts`](packages/client/src/services/favorites.service.ts) | [`favorites.spec.ts`](packages/client/tests/favorites.spec.ts) | `npm test -w packages/client` |
| **US-02** (Client Cache) | `SEAM-09` | [`rom-cache.service.ts`](packages/client/src/services/rom-cache.service.ts) | [`catalog-and-cache.spec.ts`](packages/client/tests/catalog-and-cache.spec.ts) | `npm test -w packages/client` |
| **US-04** (Gamepad State) | `SEAM-10` | [`virtual-gamepad.service.ts`](packages/client/src/services/virtual-gamepad.service.ts) | [`virtual-gamepad.spec.ts`](packages/client/tests/virtual-gamepad.spec.ts) | `npm test -w packages/client` |
| **US-08** (Peer Coordinator) | `SEAM-10` | [`netplay-coordinator.service.ts`](packages/client/src/services/netplay-coordinator.service.ts) | [`netplay-coordinator.spec.ts`](packages/client/tests/netplay-coordinator.spec.ts) | `npm test -w packages/client` |

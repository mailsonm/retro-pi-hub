# 📖 CONTEXT.md - Retro-Pi Hub

Documento vivo de arquitetura, domínio e glossário ubíquo (*Ubiquitous Language*) do projeto **Retro-Pi Hub**.

---

## 🎯 Visão do Projeto
O **Retro-Pi Hub** transforma um Raspberry Pi (com RetroPie ou Raspberry Pi OS) em uma central de retro gaming para a rede local (LAN). Ele serve uma aplicação web leve permitindo jogar títulos clássicos diretamente no navegador (smartphones, tablets e PCs) via WebAssembly auto-hospedado (**EmulatorJS**), sincronizar saves de bateria (**SRAM / `.srm`**) bidirecionalmente com a TV da sala (RetroArch) com proteção por lock e concorrência otimista, além de fornecer sinalização WebSocket (`/ws/netplay`) como base experimental para Netplay P2P na v2.

---

## 🗣️ Glossário Ubíquo (Ubiquitous Language)

| Termo | Definição | Contexto de Uso |
| :--- | :--- | :--- |
| **Hub Server** | Daemon Fastify + TypeScript em Node.js 20+ LTS ([`packages/server/src/index.ts`](packages/server/src/index.ts), [`app.ts`](packages/server/src/app.ts)) que indexa ROMs e `gamelist.xml`, faz streaming HTTP Range de ROMs/mídias, gerencia saves/snapshots/TV lock e atua como servidor de sinalização `/ws/netplay`. | Backend / Infraestrutura |
| **Web Client** | Interface web estática ([`packages/client/static/index.html`](packages/client/static/index.html), [`app.js`](packages/client/static/app.js), [`style.css`](packages/client/static/style.css)) integrada a módulos TypeScript compilados (`tsc`) em [`packages/client/src/services/`](packages/client/src/services/save-sync-manager.service.ts). Delega touch virtual, Gamepad API e cache de ROMs ao runtime nativo do EmulatorJS. | Frontend / Cliente |
| **Shared Protocol Core** | Fonte única de verdade para DTOs, `SUPPORTED_SYSTEMS` (12 sistemas), `canonicalRomStem`, `isValidSlotName` e validadores ([`packages/shared/src/index.ts`](packages/shared/src/index.ts)). | Contratos / Tipagem |
| **EmulatorJS** | Runtime WebAssembly no navegador empacotando cores Libretro (Emscripten) e controles touch/gamepad nativos, executando a emulação 100% no cliente sem sobrecarregar a CPU do Raspberry Pi. | Emulação Web |
| **Self-Hosted WASM Bundle** | Ativos do EmulatorJS (`loader.js`, `emulator.min.js`, cores `.wasm`) provisionados em `public/emulatorjs/` via [`scripts/setup-pi.sh`](scripts/setup-pi.sh) e servidos em `/emulatorjs/` para operação sem internet na LAN. | Emulação Web / Offline |
| **SRAM (Battery Save / `.srm` / `.sav`)** | Memória não-volátil do cartucho compartilhada entre RetroArch nativo (TV) e WASM (navegador) usando o mesmo prefixo canônico (`canonicalRomStem`). | Persistência / Saves |
| **Save State (`.state`)** | Snapshot bruto da memória do emulador em execução. Mantido estritamente local no navegador; nunca sincronizado com a TV. | Persistência / Volátil |
| **Active TV Lock (`TvLockService`)** | Leitura stateless sob demanda de `/dev/shm/retroarch_active.json` ([`tv-lock.service.ts`](packages/server/src/services/tv-lock.service.ts)) com verificação opcional de liveness do PID (`process.kill(pid, 0)`), bloqueando sobrescritas em `tv_shared` (`409 LOCKED_BY_TV`) enquanto o RetroArch estiver ativo. | Sincronização / Concorrência |
| **Runcommand Hooks** | Scripts [`runcommand-onstart.sh`](scripts/retropie/runcommand-onstart.sh) (gravando `PID=$PPID` do `runcommand.sh`) e [`runcommand-onend.sh`](scripts/retropie/runcommand-onend.sh) instalados por [`install-retropie-hooks.sh`](scripts/install-retropie-hooks.sh). | Hardware / Host |
| **Debounced SRAM Sync** | Debounce de 3 segundos em [`SaveSyncManager`](packages/client/src/services/save-sync-manager.service.ts) com hash SHA-256 em TypeScript puro ([`sha256.service.ts`](packages/client/src/services/sha256.service.ts)) para contextos HTTP LAN sem `crypto.subtle`, validação `baseSha256` e flush em `visibilitychange`/`beforeunload` (`keepalive: true` para payloads <= 60 KiB). | Persistência / Lifecycle |
| **Save Revision Snapshot** | Cópia de backup gravada antes de sobrescrever um save em `<savesDir>/snapshots/<system>/<stem>.<slot>.<timestamp>.srm.bak` (mantendo as últimas 5 revisões por slot). | Persistência / Auditoria |
| **Profile Slot** | Identificador de slot (`tv_shared` ou slot nomeado `[a-zA-Z0-9_-]{1,32}`) em [`SaveSyncService`](packages/server/src/services/save-sync.service.ts), com suporte a promoção via `POST /api/saves/:system/:rom/promote`. | Domínio / Usuários |
| **Signaling Server (Experimental)** | Servidor WebSocket [`NetplaySignalingManager`](packages/server/src/signaling/netplay-signaling.ts) em `/ws/netplay` para salas de 4 caracteres e relay de SDP/ICE. A camada completa de `RTCDataChannel` e lockstep/rollback WASM fica para a v2. | Rede / Netplay (v2) |
| **ROM Vault & Metadata** | Diretórios planos por plataforma (`/home/pi/RetroPie/roms/<system>/`), metadados `gamelist.xml` ([`gamelist-parser.service.ts`](packages/server/src/services/gamelist-parser.service.ts)), scraper Python ([`scrape_metadata.py`](scripts/scrape_metadata.py)) e streaming de capas ([`media.routes.ts`](packages/server/src/routes/media.routes.ts)). | Storage / Dados |

---

## 🏛️ Registros de Decisões de Arquitetura (ADRs)

| ADR | Título | Status |
| :--- | :--- | :--- |
| [ADR-0001](docs/adr/0001-backend-runtime-fastify-typescript.md) | Backend Runtime and Framework: Node.js + Fastify + TypeScript | Aceito (Emendado 2026-12-08) |
| [ADR-0002](docs/adr/0002-save-sync-sram-concurrency-lock.md) | Save Synchronization Strategy: SRAM Format with Concurrency Lock | Aceito |
| [ADR-0003](docs/adr/0003-netplay-webrtc-datachannel-signaling.md) | Netplay Architecture: WebRTC DataChannel with Local WebSocket Signaling | Aceito (Emendado 2026-12-08) |
| [ADR-0004](docs/adr/0004-rom-delivery-range-indexeddb-cache.md) | ROM Delivery and Caching Strategy: HTTP Range Requests & IndexedDB | Aceito (Emendado 2026-12-08) |
| [ADR-0005](docs/adr/0005-multi-profile-save-versioning.md) | Save Management: Multi-Profile Versioning with Shared TV Default | Aceito |
| [ADR-0006](docs/adr/0006-offline-self-hosted-emulatorjs.md) | Offline-First Self-Hosted EmulatorJS Distribution | Aceito (Emendado 2026-12-08) |
| [ADR-0007](docs/adr/0007-tv-session-detection-hooks-and-fallback.md) | TV Session Detection: Runcommand Hooks with Process Fallback | Aceito (Emendado 2026-12-08) |
| [ADR-0008](docs/adr/0008-sram-sync-debounced-lifecycle.md) | SRAM Synchronization Lifecycle: Debounced Events and Beacon Exit | Aceito (Emendado 2026-12-08) |
| [ADR-0009](docs/adr/0009-frontend-vue3-vite-netplay-discovery.md) | Frontend Architecture: Static TS Client & Netplay Discovery | Aceito (Emendado 2026-12-08) |
| [ADR-0010](docs/adr/0010-monorepo-npm-workspaces.md) | Monorepo Topology: npm Workspaces (`packages/{shared,server,client}`) | Aceito (Emendado 2026-12-08) |
| [ADR-0011](docs/adr/0011-test-harness-vitest-public-seams.md) | Test Harness: Unified Vitest on Public Seams | Aceito (Emendado 2026-12-08) |

---

## 📐 Fronteiras Arquiteturais (Bounding Contexts)

1. **Catalog, Metadata & Media ([`packages/server`](packages/server/src/services/catalog.service.ts) + [`packages/shared`](packages/shared/src/catalog.ts)):** Indexação plana por sistema em `ROMS_DIR/<system>/`, deduplicação multi-região (PT-BR/USA), cache em memória com TTL (`30000` ms no daemon) e `POST /api/catalog/rescan`, parsing de `gamelist.xml` ([`gamelist-parser.service.ts`](packages/server/src/services/gamelist-parser.service.ts)), streaming de capas (`/api/media/:system/*`) e streaming de ROMs com `Range Requests` (`200`/`206`/`416`) via [`rom-stream.service.ts`](packages/server/src/services/rom-stream.service.ts).
2. **Emulation Runtime & Web UI ([`packages/client`](packages/client/static/app.js)):** UI estática com filtros por plataforma/PT-BR/Multiplayer/Gênero/Favoritos ([`favorites.service.ts`](packages/client/src/services/favorites.service.ts)), preferências de RetroAchievements e touch controls, carga preferencial do EmulatorJS auto-hospedado (`/emulatorjs/loader.js`), controles touch/gamepad e cache gerenciados nativamente pelo EmulatorJS.
3. **Netplay Signaling Foundation ([`packages/server`](packages/server/src/signaling/netplay-signaling.ts) + [`packages/client`](packages/client/src/services/netplay-coordinator.service.ts)):** Handshake WebSocket em `/ws/netplay` para criação de salas de 4 caracteres, relay SDP/ICE (`targetPeerId`), limpeza de peers desconectados e poda de salas expiradas (base experimental para a v2 do Netplay P2P).
4. **Save & TV Lock Synchronization ([`packages/server`](packages/server/src/services/save-sync.service.ts) + [`packages/client`](packages/client/src/services/save-sync-manager.service.ts) + [`scripts/retropie/`](scripts/retropie/runcommand-onstart.sh)):** Hooks `runcommand` gravando `PID=$PPID` em `/dev/shm/retroarch_active.json`, leitura stateless com verificação de liveness em `TvLockService`, download binário de `.srm` (`GET /api/saves/:system/:rom`), upload com SHA-256 em TS puro e `baseSha256`, listagem/promoção de slots e até 5 snapshots de backup por slot.

# 🎮 Retro-Pi Hub

> **Local-Network Retro Gaming Hub with Self-Hosted EmulatorJS, Bidirectional SRAM Sync & Experimental WebSocket Signaling**

---

## 🌍 Languages / Idiomas / Idiomas
- [🇺🇸 English](#-english)
- [🇧🇷 Português (Brasil)](#-português-brasil)
- [🇪🇸 Español](#-español)

---

## 🇺🇸 English

### Overview
**Retro-Pi Hub** turns your Raspberry Pi 3B/4/5 (running RetroPie or Raspberry Pi OS) into a local-network retro gaming server. Players on the same LAN can browse ROMs (with `gamelist.xml` metadata, boxart, favorites, and multi-region deduplication), play in any modern browser via self-hosted WebAssembly (**EmulatorJS**), load and sync in-game battery saves (**SRAM / `.srm`**) bidirectionally with the living room TV (RetroArch) protected by Active TV Lock and `baseSha256` concurrency checks, and test the experimental `/ws/netplay` WebSocket signaling foundation (full P2P `RTCDataChannel` WASM sync is planned for v2).

### Quick Start on Raspberry Pi 3B / RetroPie

1. **Format & Flash SD Card:**
   Flash the official **RetroPie image** (or Raspberry Pi OS 32/64-bit) onto your MicroSD card using Raspberry Pi Imager.
2. **Boot and connect to local Wi-Fi / Ethernet.**
3. **Open terminal on the Pi (via SSH or F4 in EmulationStation):**
   ```bash
   cd ~
   git clone https://github.com/mailsonm/retro-pi-hub.git
   cd retro-pi-hub
   sudo bash scripts/setup-pi.sh
   ```
   *The installer ensures **Node.js 20 LTS**, provisions self-hosted EmulatorJS assets into `public/emulatorjs/` for offline `/emulatorjs/` serving (or prints offline copy instructions if air-gapped), builds all workspace packages, installs RetroPie `runcommand` hooks, and configures the `retropi-hub.service` `systemd` unit (`Nice=5`, `IOSchedulingClass=best-effort`).*
4. **Play:**
   Open any mobile or desktop browser on the same Wi-Fi and navigate to:
   `http://<raspberry-pi-ip>:3000`

---

## 🇧🇷 Português (Brasil)

### Visão Geral
O **Retro-Pi Hub** transforma seu Raspberry Pi 3B/4/5 (com RetroPie ou Raspberry Pi OS) em uma central de emulação distribuída para a rede doméstica. Os jogadores na mesma LAN podem navegar pelo catálogo de ROMs (com metadados de `gamelist.xml`, capas, favoritos e deduplicação multi-região), jogar no navegador via WebAssembly auto-hospedado (**EmulatorJS**), carregar e sincronizar saves de bateria (**SRAM / `.srm`**) bidirecionalmente com a TV da sala (RetroArch) com proteção de lock ativo e verificação `baseSha256`, além de contar com a base experimental de sinalização WebSocket `/ws/netplay` (sincronização P2P completa via `RTCDataChannel` prevista para a v2).

### Como colocar no Cartão SD e no Raspberry Pi 3B

1. **Gravar o Cartão MicroSD:**
   Grave a imagem oficial do **RetroPie** (ou Raspberry Pi OS) no seu cartão MicroSD utilizando o *Raspberry Pi Imager*. Habilite o Wi-Fi e o SSH nas opções avançadas.
2. **Inicializar o Pi:**
   Insira o cartão no Raspberry Pi 3B, ligue na TV via HDMI e aguarde a inicialização do EmulationStation.
3. **Instalação em 1 comando no Pi (via SSH ou pressionando F4):**
   ```bash
   cd ~
   git clone https://github.com/mailsonm/retro-pi-hub.git
   cd retro-pi-hub
   sudo bash scripts/setup-pi.sh
   ```
   *O instalador garante o **Node.js 20 LTS**, provisiona os arquivos do EmulatorJS em `public/emulatorjs/` para servir `/emulatorjs/` offline (ou exibe instruções de cópia manual caso esteja sem internet), compila os pacotes, instala os hooks do `runcommand` no RetroPie e configura o serviço `systemd` (`Nice=5`, `IOSchedulingClass=best-effort`).*
4. **Jogar no Celular, Tablet ou PC:**
   No navegador de qualquer aparelho conectado no mesmo Wi-Fi da casa, acesse:
   `http://<ip-do-raspberry-pi>:3000`

---

## 🇪🇸 Español

### Descripción General
**Retro-Pi Hub** convierte su Raspberry Pi 3B/4/5 (con RetroPie o Raspberry Pi OS) en un centro de juegos retro en red local. Permite explorar el catálogo de ROMs (con metadatos `gamelist.xml`, carátulas, favoritos y deduplicación multirregión), jugar en el navegador mediante WebAssembly autoalojado (**EmulatorJS**), cargar y sincronizar partidas guardadas de batería (**SRAM / `.srm`**) de forma bidireccional con el televisor (RetroArch) mediante bloqueo de sesión activa y control de concurrencia `baseSha256`, e incluye la base experimental de señalización WebSocket `/ws/netplay` (sincronización P2P completa vía `RTCDataChannel` planificada para v2).

### Pasos para Instalar en Raspberry Pi 3B con Tarjeta SD

1. **Grabar la Tarjeta MicroSD:**
   Instale la imagen oficial de **RetroPie** en la tarjeta MicroSD usando *Raspberry Pi Imager*. Configure Wi-Fi y SSH.
2. **Encender la Raspberry Pi:**
   Inserte la tarjeta en la Raspberry Pi 3B y conéctela a la TV.
3. **Instalación en 1 comando (vía SSH o terminal F4):**
   ```bash
   cd ~
   git clone https://github.com/mailsonm/retro-pi-hub.git
   cd retro-pi-hub
   sudo bash scripts/setup-pi.sh
   ```
   *El instalador configura **Node.js 20 LTS**, descarga los archivos de EmulatorJS en `public/emulatorjs/` para servir `/emulatorjs/` sin internet (o muestra instrucciones de copia manual si está desconectado), compila todos los paquetes, instala los hooks de `runcommand` en RetroPie y configura el servicio `systemd` (`Nice=5`, `IOSchedulingClass=best-effort`).*
4. **Acceder desde cualquier dispositivo:**
   Abra el navegador en su smartphone o PC en la misma red local:
   `http://<ip-de-la-pi>:3000`

---

## 🧪 Testing & Verification
```bash
npm run typecheck  # Typechecks all monorepo workspace packages
npm run build      # Builds shared contracts, server daemon, and client static/service bundle
npm test           # Runs the Vitest suite across shared, server, and client packages
```

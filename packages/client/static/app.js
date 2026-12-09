// Retro-Pi Hub Client Application
import { SaveSyncManager } from './services/save-sync-manager.service.js';
import { RomCacheService } from './services/rom-cache.service.js';
import { generateJoinQrSvg } from './services/netplay-coordinator.service.js';
import { FavoritesService } from './services/favorites.service.js';
import { sha256Hex, uint8ArrayToBase64, stripRomExtension } from './services/sha256.service.js';

// State
let allGames = [];
let currentFilter = 'all';
let currentGenre = 'all';
let filterPtBrOnly = false;
let filterMultiplayerOnly = false;
let filterFavoritesOnly = false;
let currentSearch = '';
let activeRunningGame = null;
let currentSaveSyncManager = null;
let activeSaveObjectUrl = null;
const romCache = new RomCacheService();
const favoritesService = new FavoritesService();

// Register page lifecycle flush listeners once
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    currentSaveSyncManager?.handlePageUnload();
  }
});

window.addEventListener('beforeunload', () => {
  currentSaveSyncManager?.handlePageUnload();
});

// DOM Elements
const catalogView = document.getElementById('catalog-view');
const playerView = document.getElementById('player-view');
const gameGrid = document.getElementById('game-grid');
const searchInput = document.getElementById('search-input');
const systemFilters = document.getElementById('system-filters');
const filterChipFavorites = document.getElementById('filter-chip-favorites');
const favCounter = document.getElementById('fav-counter');
const filterChipPtbr = document.getElementById('filter-chip-ptbr');
const filterChipMultiplayer = document.getElementById('filter-chip-multiplayer');
const genreSelect = document.getElementById('genre-select');
const gameCounter = document.getElementById('game-counter');
const tvStatusBadge = document.getElementById('tv-status-badge');
const tvAlertBanner = document.getElementById('tv-alert-banner');

// Player Elements
const btnFloatBack = document.getElementById('btn-float-back');

// Active Game Banner Elements
const activeGameBanner = document.getElementById('active-game-banner');
const activeGameName = document.getElementById('active-game-name');
const activeGameSystem = document.getElementById('active-game-system');
const btnResumeGame = document.getElementById('btn-resume-game');
const btnCloseActiveGame = document.getElementById('btn-close-active-game');

// Details Modal Elements
const gameDetailsModal = document.getElementById('game-details-modal');
const btnDetailsClose = document.getElementById('btn-details-close');
const detailsCover = document.getElementById('details-cover');
const detailsTitle = document.getElementById('details-title');
const detailsSystemBadge = document.getElementById('details-system-badge');
const detailsFilesize = document.getElementById('details-filesize');
const detailsGenre = document.getElementById('details-genre');
const detailsYear = document.getElementById('details-year');
const detailsDeveloper = document.getElementById('details-developer');
const detailsDesc = document.getElementById('details-desc');
const btnDetailsPlay = document.getElementById('btn-details-play');
const btnDetailsFav = document.getElementById('btn-details-fav');
let selectedDetailsGame = null;

// Settings Modal Elements
const btnOpenSettings = document.getElementById('btn-open-settings');
const settingsModal = document.getElementById('settings-modal');
const btnSettingsClose = document.getElementById('btn-settings-close');
const raUsernameInput = document.getElementById('ra-username');
const raTokenInput = document.getElementById('ra-token');
const settingTouchControls = document.getElementById('setting-touch-controls');
const btnSaveSettings = document.getElementById('btn-save-settings');

// Purge any stale overrides
localStorage.removeItem('hub_gba_core');
localStorage.removeItem('hub_threads');

// Netplay Modal Elements
const btnNetplayOpen = document.getElementById('btn-netplay-open');
const netplayModal = document.getElementById('netplay-modal');
const btnNetplayClose = document.getElementById('btn-netplay-close');
const qrContainer = document.getElementById('qr-container');
const shareLinkInput = document.getElementById('share-link-input');
const btnCopyLink = document.getElementById('btn-copy-link');

// 1. Fetch Catalog & TV Lock Status
async function loadCatalog() {
  try {
    const res = await fetch('/api/catalog');
    if (!res.ok) throw new Error('Falha ao carregar catálogo');
    const systems = await res.json();
    
    allGames = [];
    for (const sys of systems) {
      if (sys.games && sys.games.length > 0) {
        for (const g of sys.games) {
          allGames.push({
            ...g,
            coreName: sys.coreName,
            systemLabel: sys.name
          });
        }
      }
    }

    renderGames();
  } catch (err) {
    console.error(err);
    gameCounter.textContent = 'Erro ao conectar ao Retro-Pi Hub.';
  }
}

async function checkTvLock() {
  try {
    const res = await fetch('/api/saves/tv_lock_status').catch(() => null);
    if (res && res.ok) {
      const data = await res.json();
      if (data.active) {
        tvStatusBadge.className = 'badge badge-tv-active';
        tvStatusBadge.textContent = '📺 TV Em Uso';
        tvAlertBanner.classList.remove('hidden');
        return;
      }
    }
    tvStatusBadge.className = 'badge badge-tv-idle';
    tvStatusBadge.textContent = '📺 TV Livre';
    tvAlertBanner.classList.add('hidden');
  } catch {
    // ignore
  }
}

// 2. Render Game Grid with Boxart
function renderGames() {
  const filtered = allGames.filter(game => {
    const matchesSystem = (currentFilter === 'all') || (game.system === currentFilter);
    const matchesGenre = (currentGenre === 'all') || (game.genre && game.genre.toLowerCase().includes(currentGenre.toLowerCase()));

    const isPt = game.language === 'pt-br' || /(\b|_|-)(brazil|brasil|portugu[eê]s|t-por|pt-br)(\b|_|-)/i.test(game.fileName + ' ' + (game.title || ''));
    const matchesPtBr = !filterPtBrOnly || isPt;

    const matchesMulti = !filterMultiplayerOnly || (game.players && game.players >= 2);
    const matchesFav = !filterFavoritesOnly || favoritesService.isFavorite(game.id);

    const q = currentSearch.toLowerCase().trim();
    if (!q) return matchesSystem && matchesGenre && matchesPtBr && matchesMulti && matchesFav;

    const matchesTitle = game.title.toLowerCase().includes(q);
    const matchesGenreText = game.genre && game.genre.toLowerCase().includes(q);
    const matchesDev = game.developer && game.developer.toLowerCase().includes(q);
    const matchesYear = game.releaseDate && game.releaseDate.includes(q);

    return matchesSystem && matchesGenre && matchesPtBr && matchesMulti && matchesFav && (matchesTitle || matchesGenreText || matchesDev || matchesYear);
  });

  gameCounter.textContent = `${filtered.length} jogos encontrados (${allGames.length} no total)`;
  if (favCounter) {
    favCounter.textContent = `(${favoritesService.getFavoritesCount()})`;
  }

  if (filtered.length === 0) {
    gameGrid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-muted);">
        ${filterFavoritesOnly ? 'Nenhum jogo adicionado aos favoritos ainda. Clique na estrelinha (☆) de qualquer jogo para favoritá-lo!' : 'Nenhum jogo encontrado para os filtros selecionados.'}
      </div>
    `;
    return;
  }

  gameGrid.innerHTML = filtered.map(game => {
    const sizeMb = (game.fileSizeBytes / (1024 * 1024)).toFixed(1);
    const sizeText = sizeMb > 0.1 ? `${sizeMb} MB` : `${Math.round(game.fileSizeBytes / 1024)} KB`;
    const saveBadge = game.hasSramSave ? '<div class="card-save-status">💾 Save Sincronizado</div>' : '';
    const genreText = game.genre ? `<div class="game-subinfo">${escapeHtml(game.genre)}</div>` : '';

    const isPt = game.language === 'pt-br' || /(\b|_|-)(brazil|brasil|portugu[eê]s|t-por|pt-br)(\b|_|-)/i.test(game.fileName + ' ' + (game.title || ''));
    const ptbrBadge = isPt ? '<span class="badge-ptbr" title="Jogo Traduzido para Português">🇧🇷 PT-BR</span>' : '';
    const playersBadge = (game.players && game.players >= 2) ? `<span class="badge-multiplayer" title="Multijogador ${game.players} Jogadores">👥 ${game.players}P</span>` : '';

    const isFav = favoritesService.isFavorite(game.id);
    const favIcon = isFav ? '⭐' : '☆';
    const favTitle = isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
    const favBtnHtml = `
      <button class="btn-card-fav ${isFav ? 'is-fav' : ''}" data-id="${escapeHtml(game.id)}" title="${favTitle}">
        ${favIcon}
      </button>
    `;

    const coverHtml = game.boxartUrl ? `
      <img class="card-cover" src="${escapeHtml(game.boxartUrl)}" alt="${escapeHtml(game.title)}" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
      <div class="card-placeholder" style="display: none;">
        <span class="placeholder-icon">🕹️</span>
        <span>${escapeHtml(game.system.toUpperCase())}</span>
      </div>
    ` : `
      <div class="card-placeholder">
        <span class="placeholder-icon">🕹️</span>
        <span>${escapeHtml(game.system.toUpperCase())}</span>
      </div>
    `;

    return `
      <div class="game-card" data-id="${escapeHtml(game.id)}">
        <div class="card-media">
          ${coverHtml}
          ${favBtnHtml}
          <div class="card-top-badges">
            <span class="sys-badge badge-${game.system}">${game.system}</span>
            <span class="file-size-badge">${sizeText}</span>
          </div>
        </div>
        <div class="card-content">
          <div>
            <h3 class="game-title" title="${escapeHtml(game.title)}">${escapeHtml(game.title)}</h3>
            <div class="card-tags">
              ${ptbrBadge}
              ${playersBadge}
            </div>
            ${genreText}
            ${saveBadge}
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-details" data-id="${escapeHtml(game.id)}" title="Ver detalhes e sinopse">
              ℹ️ Info
            </button>
            <button class="btn btn-primary btn-play" data-id="${escapeHtml(game.id)}">
              ▶ Jogar
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Attach card favorite toggle handlers
  document.querySelectorAll('.btn-card-fav').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      const isNowFav = favoritesService.toggleFavorite(id);
      e.currentTarget.classList.toggle('is-fav', isNowFav);
      e.currentTarget.textContent = isNowFav ? '⭐' : '☆';
      e.currentTarget.title = isNowFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
      if (favCounter) {
        favCounter.textContent = `(${favoritesService.getFavoritesCount()})`;
      }
      if (filterFavoritesOnly) {
        renderGames();
      }
    });
  });

  // Attach card & button click handlers
  document.querySelectorAll('.btn-play').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = e.currentTarget.dataset.id;
      const game = allGames.find(g => g.id === id);
      if (game) launchPlayer(game);
    });
  });

  document.querySelectorAll('.btn-details, .card-media, .game-title').forEach(el => {
    el.addEventListener('click', (e) => {
      const card = e.currentTarget.closest('.game-card');
      const id = card ? card.dataset.id : e.currentTarget.dataset.id;
      const game = allGames.find(g => g.id === id);
      if (game) openGameDetails(game);
    });
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 3. Game Details Modal
function openGameDetails(game) {
  selectedDetailsGame = game;
  detailsTitle.textContent = game.title;
  detailsSystemBadge.className = `sys-badge badge-${game.system}`;
  detailsSystemBadge.textContent = game.systemLabel || game.system.toUpperCase();
  
  const sizeMb = (game.fileSizeBytes / (1024 * 1024)).toFixed(1);
  detailsFilesize.textContent = sizeMb > 0.1 ? `${sizeMb} MB` : `${Math.round(game.fileSizeBytes / 1024)} KB`;

  detailsGenre.textContent = game.genre || 'Gênero: Clássico';
  detailsYear.textContent = game.releaseDate ? `Ano: ${game.releaseDate.substring(0, 4)}` : 'Ano: N/D';
  detailsDeveloper.textContent = game.developer ? `Dev: ${game.developer}` : 'Dev: N/D';

  detailsDesc.textContent = game.description || 'Sinopse não disponível para este jogo.';

  if (game.boxartUrl) {
    detailsCover.src = game.boxartUrl;
    detailsCover.style.display = 'block';
  } else {
    detailsCover.src = '';
    detailsCover.style.display = 'none';
  }

  updateDetailsFavButton();
  gameDetailsModal.classList.remove('hidden');
}

function updateDetailsFavButton() {
  if (!selectedDetailsGame || !btnDetailsFav) return;
  const isFav = favoritesService.isFavorite(selectedDetailsGame.id);
  btnDetailsFav.textContent = isFav ? '⭐ Favoritado' : '☆ Favoritar';
  btnDetailsFav.title = isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
  btnDetailsFav.classList.toggle('is-fav', isFav);
}

btnDetailsFav?.addEventListener('click', () => {
  if (!selectedDetailsGame) return;
  favoritesService.toggleFavorite(selectedDetailsGame.id);
  updateDetailsFavButton();
  if (favCounter) {
    favCounter.textContent = `(${favoritesService.getFavoritesCount()})`;
  }
  renderGames();
});

btnDetailsClose.addEventListener('click', () => {
  gameDetailsModal.classList.add('hidden');
  selectedDetailsGame = null;
});

btnDetailsPlay.addEventListener('click', () => {
  if (selectedDetailsGame) {
    gameDetailsModal.classList.add('hidden');
    launchPlayer(selectedDetailsGame);
  }
});

// 4. Launch Emulator Player (with Keep-Alive & Active Game Bar)
async function launchPlayer(game) {
  // If user clicks play on the already active game, simply resume
  if (activeRunningGame && activeRunningGame.id === game.id) {
    resumeActiveGame();
    return;
  }

  // If another game was running, flush save before loading new one
  if (currentSaveSyncManager && currentSaveSyncManager.hasUncommittedChanges()) {
    currentSaveSyncManager.handlePageUnload();
  }

  activeRunningGame = game;
  updateActiveGameBanner();

  catalogView.classList.add('hidden');
  playerView.classList.remove('hidden');

  // Setup SaveSyncManager with canonical ROM stem and pure-TS SHA-256
  const romStem = stripRomExtension(game.fileName);
  let baseSha256 = null;

  const buildSyncPayload = (system, rom, slot, data) => {
    const sha256 = sha256Hex(data);
    const sramBase64 = uint8ArrayToBase64(data);
    const dto = {
      system,
      romName: rom,
      slot,
      sramBase64,
      sha256,
      timestamp: Date.now(),
      ...(baseSha256 ? { baseSha256 } : {})
    };
    return {
      sha256,
      body: JSON.stringify(dto)
    };
  };

  currentSaveSyncManager = new SaveSyncManager({
    system: game.system,
    romName: romStem,
    slot: 'tv_shared',
    syncFn: async (system, rom, slot, data) => {
      const { sha256, body } = buildSyncPayload(system, rom, slot, data);
      const res = await fetch(
        `/api/saves/${encodeURIComponent(system)}/${encodeURIComponent(rom)}/sync`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body
        }
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw { statusCode: res.status, ...err };
      }

      baseSha256 = sha256;
      return { success: true };
    },
    emergencySyncFn: (system, rom, slot, data) => {
      const { sha256, body } = buildSyncPayload(system, rom, slot, data);
      const payloadBytes = new TextEncoder().encode(body).byteLength;
      const KEEPALIVE_MAX_BYTES = 60 * 1024;
      const fetchOptions = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        ...(payloadBytes <= KEEPALIVE_MAX_BYTES ? { keepalive: true } : {})
      };

      fetch(
        `/api/saves/${encodeURIComponent(system)}/${encodeURIComponent(rom)}/sync`,
        fetchOptions
      )
        .then((res) => {
          if (res.ok) {
            baseSha256 = sha256;
          }
        })
        .catch(() => {});
    }
  });

  // Setup EmulatorJS in #game-container
  const container = document.getElementById('game-container');
  container.innerHTML = '<div id="game" style="width:100%;height:100%;"></div>';

  // Prefer self-hosted EmulatorJS bundle for offline/air-gapped LAN reliability
  let ejsBasePath = 'https://cdn.emulatorjs.org/stable/data/';
  try {
    const probeRes = await fetch('/emulatorjs/loader.js', { method: 'HEAD' });
    if (probeRes.ok) {
      ejsBasePath = '/emulatorjs/';
    } else {
      console.warn(
        `[Retro-Pi Hub] Self-hosted /emulatorjs/loader.js unavailable (HTTP ${probeRes.status}); falling back to CDN.`
      );
    }
  } catch (err) {
    console.warn('[Retro-Pi Hub] Failed to probe /emulatorjs/loader.js; falling back to CDN.', err);
  }

  delete window.EJS_threads;
  if (activeSaveObjectUrl) {
    URL.revokeObjectURL(activeSaveObjectUrl);
    activeSaveObjectUrl = null;
  }
  delete window.EJS_loadStateURL;
  delete window.EJS_loadSaveURL;

  window.EJS_player = '#game';
  window.EJS_core = game.coreName || 'snes9x';
  window.EJS_gameUrl = `/api/roms/${encodeURIComponent(game.system)}/${encodeURIComponent(game.fileName)}`;
  window.EJS_pathtodata = ejsBasePath;
  window.EJS_startOnLoaded = true;

  // Wire EmulatorJS SRAM save callback to debounced SaveSyncManager
  window.EJS_onSaveSave = (data) => {
    const raw = data instanceof Uint8Array
      ? data
      : data?.save instanceof Uint8Array
        ? data.save
        : data?.save instanceof ArrayBuffer
          ? new Uint8Array(data.save)
          : data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : null;
    if (raw && raw.byteLength > 0) {
      currentSaveSyncManager?.onSramMutated(raw);
    }
  };

  // Configure EmulatorJS Buttons (Save state, load state, settings, gamepad mapper)
  window.EJS_Buttons = {
    playPause: true,
    restart: true,
    mute: true,
    settings: true,
    fullscreen: true,
    saveState: true,
    loadState: true,
    screenRecord: false,
    gamepad: true,
    cheat: true,
    volume: true,
    saveSavFiles: true,
    loadSavFiles: true,
    quickSave: true,
    quickLoad: true,
    screenshot: true,
    cacheManager: true
  };

  // Configure Touch Gamepad (Only EmulatorJS native touch controls, zero dual overlay!)
  const touchSetting = localStorage.getItem('hub_touch_controls');
  const enableTouch = touchSetting !== 'false';
  window.EJS_VirtualGamepad = enableTouch;

  // Configure RetroAchievements if set
  const raUser = localStorage.getItem('hub_ra_username');
  const raToken = localStorage.getItem('hub_ra_token');
  if (raUser && raToken) {
    window.EJS_retroachievements = {
      enabled: true,
      username: raUser,
      token: raToken
    };
  }

  // Attempt to load existing SRAM save into EJS_loadSaveURL
  try {
    const saveRes = await fetch(
      `/api/saves/${encodeURIComponent(game.system)}/${encodeURIComponent(romStem)}?slot=tv_shared`
    );
    if (saveRes.ok) {
      const headerSha = saveRes.headers.get('X-Save-Sha256');
      if (headerSha) {
        baseSha256 = headerSha;
      }
      const saveBlob = await saveRes.blob();
      activeSaveObjectUrl = URL.createObjectURL(saveBlob);
      window.EJS_loadSaveURL = activeSaveObjectUrl;
    }
  } catch {
    // ignore
  }

  // Load loader.js dynamically if not present
  if (!document.getElementById('ejs-loader-script')) {
    const script = document.createElement('script');
    script.id = 'ejs-loader-script';
    script.src = `${ejsBasePath}loader.js`;
    document.body.appendChild(script);
  } else if (window.EJS_emulator) {
    // Reload page if needed to reinitialize another core
    window.location.reload();
  }
}

// 5. Minimize & Resume Handling (Keep-Alive & Auto-Pause)
function pauseEmulator() {
  try {
    if (window.EJS_emulator) {
      if (typeof window.EJS_emulator.pause === 'function') {
        window.EJS_emulator.pause();
      } else if (!window.EJS_emulator.paused && typeof window.EJS_emulator.togglePlaying === 'function') {
        window.EJS_emulator.togglePlaying();
      }
    }
    if (window.EJS_emulator?.audioCtx && window.EJS_emulator.audioCtx.state === 'running') {
      window.EJS_emulator.audioCtx.suspend().catch(() => {});
    }
  } catch (e) {
    console.warn('Could not pause emulator:', e);
  }
}

function resumeEmulator() {
  try {
    if (window.EJS_emulator) {
      if (typeof window.EJS_emulator.play === 'function') {
        window.EJS_emulator.play();
      } else if (window.EJS_emulator.paused && typeof window.EJS_emulator.togglePlaying === 'function') {
        window.EJS_emulator.togglePlaying();
      }
    }
    if (window.EJS_emulator?.audioCtx && window.EJS_emulator.audioCtx.state === 'suspended') {
      window.EJS_emulator.audioCtx.resume().catch(() => {});
    }
  } catch (e) {
    console.warn('Could not resume emulator:', e);
  }
}

btnFloatBack?.addEventListener('click', () => {
  minimizePlayer();
});

function minimizePlayer() {
  pauseEmulator();
  playerView.classList.add('hidden');
  catalogView.classList.remove('hidden');
  updateActiveGameBanner();
}

function resumeActiveGame() {
  if (!activeRunningGame) return;
  catalogView.classList.add('hidden');
  playerView.classList.remove('hidden');
  resumeEmulator();
}

btnResumeGame.addEventListener('click', () => {
  resumeActiveGame();
});

function updateActiveGameBanner() {
  if (activeRunningGame) {
    activeGameName.textContent = activeRunningGame.title;
    activeGameSystem.textContent = activeRunningGame.system.toUpperCase();
    activeGameSystem.className = `sys-badge badge-${activeRunningGame.system}`;
    activeGameBanner.classList.remove('hidden');
  } else {
    activeGameBanner.classList.add('hidden');
  }
}

function quitCurrentGame() {
  if (currentSaveSyncManager && currentSaveSyncManager.hasUncommittedChanges()) {
    currentSaveSyncManager.handlePageUnload();
  }

  pauseEmulator();
  try {
    if (window.EJS_emulator?.audioCtx) {
      window.EJS_emulator.audioCtx.close().catch(() => {});
    }
  } catch {}

  activeRunningGame = null;
  currentSaveSyncManager = null;

  const container = document.getElementById('game-container');
  if (container) container.innerHTML = '';

  try {
    delete window.EJS_emulator;
  } catch {}

  activeGameBanner.classList.add('hidden');
  playerView.classList.add('hidden');
  catalogView.classList.remove('hidden');
}

btnCloseActiveGame.addEventListener('click', quitCurrentGame);

// 6. Settings Modal (RetroAchievements & Touch Controls)
btnOpenSettings.addEventListener('click', () => {
  raUsernameInput.value = localStorage.getItem('hub_ra_username') || '';
  raTokenInput.value = localStorage.getItem('hub_ra_token') || '';
  settingTouchControls.checked = localStorage.getItem('hub_touch_controls') !== 'false';
  settingsModal.classList.remove('hidden');
});

btnSettingsClose.addEventListener('click', () => {
  settingsModal.classList.add('hidden');
});

btnSaveSettings.addEventListener('click', () => {
  localStorage.setItem('hub_ra_username', raUsernameInput.value.trim());
  localStorage.setItem('hub_ra_token', raTokenInput.value.trim());
  localStorage.setItem('hub_touch_controls', settingTouchControls.checked ? 'true' : 'false');

  settingsModal.classList.add('hidden');
  alert('Configurações salvas com sucesso! As alterações serão aplicadas na próxima sessão.');
});

// 7. 2P Netplay Modal
const netplayStatusMsg = document.getElementById('netplay-status-msg');
let activeNetplaySocket = null;

function generateFallbackRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function renderNetplayRoom(roomCode, statusText) {
  const host = window.location.hostname;
  const port = Number(window.location.port || (window.location.protocol === 'https:' ? '443' : '80'));
  const joinUrl = `${window.location.origin}/#join=${roomCode}`;

  shareLinkInput.value = joinUrl;
  qrContainer.innerHTML = generateJoinQrSvg(host, port, roomCode);
  if (netplayStatusMsg && statusText) {
    netplayStatusMsg.textContent = statusText;
  }
}

function closeNetplaySocket() {
  if (activeNetplaySocket) {
    try {
      activeNetplaySocket.close();
    } catch {}
    activeNetplaySocket = null;
  }
}

btnNetplayOpen.addEventListener('click', () => {
  closeNetplaySocket();
  shareLinkInput.value = 'Conectando ao servidor de sinalização...';
  qrContainer.innerHTML = '';
  if (netplayStatusMsg) {
    netplayStatusMsg.textContent = 'Criando sala de Netplay...';
  }
  netplayModal.classList.remove('hidden');

  let settled = false;
  const fallback = () => {
    if (settled) return;
    settled = true;
    closeNetplaySocket();
    const fallbackCode = generateFallbackRoomCode();
    renderNetplayRoom(
      fallbackCode,
      `Modo local/offline: sala ${fallbackCode} (sinalização WS indisponível).`
    );
  };

  if (typeof WebSocket !== 'function') {
    fallback();
    return;
  }

  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}/ws/netplay`;
  const timeoutId = setTimeout(() => fallback(), 3000);

  try {
    const ws = new WebSocket(wsUrl);
    activeNetplaySocket = ws;

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ action: 'create_room' }));
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.action === 'room_created' && msg.roomCode) {
          settled = true;
          clearTimeout(timeoutId);
          renderNetplayRoom(
            msg.roomCode,
            `Sala ${msg.roomCode} criada! Aguardando conexão P2P do Jogador 2...`
          );
        } else if (msg.action === 'peer_joined') {
          if (netplayStatusMsg) {
            netplayStatusMsg.textContent = `Jogador 2 entrou na sala ${msg.roomCode || ''}!`;
          }
        } else if (msg.action === 'peer_left') {
          if (netplayStatusMsg) {
            netplayStatusMsg.textContent = 'Jogador 2 desconectou.';
          }
        } else if (msg.action === 'error' && !settled) {
          clearTimeout(timeoutId);
          fallback();
        }
      } catch {
        // ignore malformed signaling frame
      }
    });

    ws.addEventListener('error', () => {
      clearTimeout(timeoutId);
      fallback();
    });

    ws.addEventListener('close', () => {
      clearTimeout(timeoutId);
      if (!settled) {
        fallback();
      }
    });
  } catch {
    clearTimeout(timeoutId);
    fallback();
  }
});

btnNetplayClose.addEventListener('click', () => {
  closeNetplaySocket();
  netplayModal.classList.add('hidden');
});

btnCopyLink.addEventListener('click', async () => {
  const showCopied = () => {
    btnCopyLink.textContent = 'Copiado! ✓';
    setTimeout(() => { btnCopyLink.textContent = 'Copiar Link'; }, 2000);
  };

  shareLinkInput.select();
  if (typeof shareLinkInput.setSelectionRange === 'function') {
    shareLinkInput.setSelectionRange(0, shareLinkInput.value.length);
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(shareLinkInput.value);
      showCopied();
      return;
    } catch {
      // Fallback to execCommand for plain HTTP LAN sessions
    }
  }

  try {
    if (document.execCommand('copy')) {
      showCopied();
    }
  } catch {
    // ignore
  }
});

// 8. Filters & Search Listeners
searchInput.addEventListener('input', (e) => {
  currentSearch = e.target.value;
  renderGames();
});

filterChipFavorites?.addEventListener('click', () => {
  filterFavoritesOnly = !filterFavoritesOnly;
  filterChipFavorites.classList.toggle('active', filterFavoritesOnly);
  renderGames();
});

filterChipPtbr?.addEventListener('click', () => {
  filterPtBrOnly = !filterPtBrOnly;
  filterChipPtbr.classList.toggle('active', filterPtBrOnly);
  renderGames();
});

filterChipMultiplayer?.addEventListener('click', () => {
  filterMultiplayerOnly = !filterMultiplayerOnly;
  filterChipMultiplayer.classList.toggle('active', filterMultiplayerOnly);
  renderGames();
});

genreSelect?.addEventListener('change', (e) => {
  currentGenre = e.target.value;
  renderGames();
});

systemFilters.addEventListener('click', (e) => {
  if (e.target.classList.contains('filter-btn')) {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    e.target.classList.add('active');
    currentFilter = e.target.dataset.system;
    renderGames();
  }
});

// 10. Service Worker Registration
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Initialize
loadCatalog();
checkTvLock();
setInterval(checkTvLock, 10000);

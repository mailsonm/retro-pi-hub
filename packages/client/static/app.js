// Retro-Pi Hub Client Application
import { SaveSyncManager } from './services/save-sync-manager.service.js';
import { RomCacheService } from './services/rom-cache.service.js';
import { generateJoinQrSvg } from './services/netplay-coordinator.service.js';
import { FavoritesService } from './services/favorites.service.js';
import { sha256Hex, uint8ArrayToBase64, stripRomExtension } from './services/sha256.service.js';
import { createDefaultFilterCriteria, isPtBrGame, filterAndSortGames, countActiveFilters, paginateItems } from './services/catalog-filter.service.js';

// State
const PAGE_SIZE = 60;
let allGames = [];
let filterCriteria = createDefaultFilterCriteria();
let visibleCount = PAGE_SIZE;
let lastFilteredGames = [];
let searchDebounceTimer = null;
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
const btnClearSearch = document.getElementById('btn-clear-search');
const systemFilters = document.getElementById('system-filters');
const filterChipFavorites = document.getElementById('filter-chip-favorites');
const favCounter = document.getElementById('fav-counter');
const filterChipPtbr = document.getElementById('filter-chip-ptbr');
const filterChipMultiplayer = document.getElementById('filter-chip-multiplayer');
const genreSelect = document.getElementById('genre-select');
const sortSelect = document.getElementById('sort-select');
const btnResetFilters = document.getElementById('btn-reset-filters');
const gameCounter = document.getElementById('game-counter');
const loadMoreContainer = document.getElementById('load-more-container');
const btnLoadMore = document.getElementById('btn-load-more');
const tvStatusBadge = document.getElementById('tv-status-badge');
const tvAlertBanner = document.getElementById('tv-alert-banner');
const connectionStatusBadge = document.getElementById('connection-status-badge');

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
    setConnectionStatus(true);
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
    setConnectionStatus(false);
    gameCounter.textContent = 'Erro ao conectar ao Retro-Pi Hub.';
  }
}

function setConnectionStatus(isOnline) {
  if (!connectionStatusBadge) return;
  connectionStatusBadge.className = isOnline ? 'badge badge-online' : 'badge badge-offline';
  connectionStatusBadge.innerHTML = isOnline
    ? '<span aria-hidden="true">●</span> Online'
    : '<span aria-hidden="true">●</span> Offline';
}

async function checkTvLock() {
  try {
    const res = await fetch('/api/saves/tv_lock_status').catch(() => null);
    if (res && res.ok) {
      setConnectionStatus(true);
      const data = await res.json();
      if (data.active) {
        tvStatusBadge.className = 'badge badge-tv-active';
        tvStatusBadge.innerHTML = '<span aria-hidden="true">📺</span> TV Em Uso';
        tvAlertBanner.classList.remove('hidden');
        return;
      }
      tvStatusBadge.className = 'badge badge-tv-idle';
      tvStatusBadge.innerHTML = '<span aria-hidden="true">📺</span> TV Livre';
      tvAlertBanner.classList.add('hidden');
      return;
    }
    setConnectionStatus(false);
    tvStatusBadge.className = 'badge badge-tv-idle';
    tvStatusBadge.innerHTML = '<span aria-hidden="true">📺</span> TV Livre';
    tvAlertBanner.classList.add('hidden');
  } catch {
    setConnectionStatus(false);
  }
}

function renderGameCardHtml(game, idx) {
  const sizeMb = (game.fileSizeBytes / (1024 * 1024)).toFixed(1);
  const sizeText = sizeMb > 0.1 ? `${sizeMb} MB` : `${Math.round(game.fileSizeBytes / 1024)} KB`;
  const saveBadge = game.hasSramSave ? '<div class="card-save-status"><span aria-hidden="true">💾</span> Save Sincronizado</div>' : '';
  const genreText = game.genre ? `<div class="game-subinfo">${escapeHtml(game.genre)}</div>` : '';

  const isPt = isPtBrGame(game);
  const ptbrBadge = isPt ? '<span class="badge-ptbr" title="Jogo Traduzido para Português"><span aria-hidden="true">🇧🇷</span> PT-BR</span>' : '';
  const playersBadge = (game.players && game.players >= 2) ? `<span class="badge-multiplayer" title="Multijogador ${game.players} Jogadores"><span aria-hidden="true">👥</span> ${game.players}P</span>` : '';

  const isFav = favoritesService.isFavorite(game.id);
  const favIcon = isFav ? '⭐' : '☆';
  const favTitle = isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
  const favBtnHtml = `
    <button type="button" class="btn-card-fav ${isFav ? 'is-fav' : ''}" data-id="${escapeHtml(game.id)}" title="${favTitle}" aria-label="${favTitle}" aria-pressed="${isFav}">
      ${favIcon}
    </button>
  `;

  const imgPriorityAttrs = idx < 2
    ? 'fetchpriority="high"'
    : 'loading="lazy" decoding="async"';

  const coverHtml = game.boxartUrl ? `
    <img class="card-cover" src="${escapeHtml(game.boxartUrl)}" alt="${escapeHtml(game.title)}" ${imgPriorityAttrs} onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
    <div class="card-placeholder" style="display: none;">
      <span class="placeholder-icon" aria-hidden="true">🕹️</span>
      <span>${escapeHtml(game.system.toUpperCase())}</span>
    </div>
  ` : `
    <div class="card-placeholder">
      <span class="placeholder-icon" aria-hidden="true">🕹️</span>
      <span>${escapeHtml(game.system.toUpperCase())}</span>
    </div>
  `;

  const deferredClass = idx >= 12 ? ' game-card--deferred' : '';

  return `
    <article class="game-card${deferredClass}" data-id="${escapeHtml(game.id)}">
      <div class="card-media">
        ${coverHtml}
        ${favBtnHtml}
        <div class="card-top-badges">
          <span class="sys-badge badge-${escapeHtml(game.system)}">${escapeHtml(game.system)}</span>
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
          <button type="button" class="btn btn-secondary btn-details" data-id="${escapeHtml(game.id)}" title="Ver detalhes e sinopse">
            <span aria-hidden="true">ℹ️</span> Info
          </button>
          <button type="button" class="btn btn-primary btn-play" data-id="${escapeHtml(game.id)}">
            <span aria-hidden="true">▶</span> Jogar
          </button>
        </div>
      </div>
    </article>
  `;
}

function updateLoadMoreControls(hasMore, remaining) {
  if (!loadMoreContainer || !btnLoadMore) return;
  loadMoreContainer.classList.toggle('hidden', !hasMore);
  if (hasMore) {
    btnLoadMore.textContent = `Carregar mais jogos (${remaining} restantes)`;
  }
}

function appendMoreGames() {
  if (!lastFilteredGames.length) return;
  const prevCount = visibleCount;
  visibleCount += PAGE_SIZE;
  const { visible, hasMore, remaining } = paginateItems(lastFilteredGames, visibleCount);
  const nextBatch = visible.slice(prevCount);
  if (nextBatch.length > 0) {
    const html = nextBatch
      .map((game, offset) => renderGameCardHtml(game, prevCount + offset))
      .join('');
    gameGrid.insertAdjacentHTML('beforeend', html);
  }
  updateLoadMoreControls(hasMore, remaining);
}

// 2. Render Game Grid with Boxart
function renderGames() {
  const filtered = filterAndSortGames(
    allGames,
    filterCriteria,
    (id) => favoritesService.isFavorite(id)
  );
  lastFilteredGames = filtered;

  gameCounter.textContent = `${filtered.length} jogos encontrados (${allGames.length} no total)`;
  if (favCounter) {
    favCounter.textContent = `(${favoritesService.getFavoritesCount()})`;
  }

  const activeFilters = countActiveFilters(filterCriteria);
  if (btnResetFilters) {
    btnResetFilters.classList.toggle('hidden', activeFilters === 0);
  }

  if (filtered.length === 0) {
    updateLoadMoreControls(false, 0);
    const emptyMsg = filterCriteria.favoritesOnly
      ? 'Nenhum jogo adicionado aos favoritos ainda. Clique na estrelinha (☆) de qualquer jogo para favoritá-lo!'
      : 'Nenhum jogo encontrado para os filtros selecionados.';
    const resetBtnHtml = activeFilters > 0
      ? '<button type="button" id="btn-empty-reset-filters" class="btn btn-secondary" data-action="reset-filters">✕ Limpar filtros</button>'
      : '';
    gameGrid.innerHTML = `
      <div class="empty-state-box">
        <p>${emptyMsg}</p>
        ${resetBtnHtml}
      </div>
    `;
    return;
  }

  const { visible, hasMore, remaining } = paginateItems(filtered, visibleCount);
  gameGrid.innerHTML = visible.map((game, idx) => renderGameCardHtml(game, idx)).join('');
  updateLoadMoreControls(hasMore, remaining);
}

function resetAllFilters() {
  clearTimeout(searchDebounceTimer);
  filterCriteria = createDefaultFilterCriteria();
  visibleCount = PAGE_SIZE;

  if (searchInput) searchInput.value = '';
  if (btnClearSearch) btnClearSearch.classList.add('hidden');
  if (genreSelect) genreSelect.value = 'all';
  if (sortSelect) sortSelect.value = 'title-asc';

  if (filterChipFavorites) {
    filterChipFavorites.classList.remove('active');
    filterChipFavorites.setAttribute('aria-pressed', 'false');
  }
  if (filterChipPtbr) {
    filterChipPtbr.classList.remove('active');
    filterChipPtbr.setAttribute('aria-pressed', 'false');
  }
  if (filterChipMultiplayer) {
    filterChipMultiplayer.classList.remove('active');
    filterChipMultiplayer.setAttribute('aria-pressed', 'false');
  }

  systemFilters?.querySelectorAll('.filter-btn').forEach((btn) => {
    const isAll = btn.dataset.system === 'all';
    btn.classList.toggle('active', isAll);
    btn.setAttribute('aria-pressed', String(isAll));
  });

  renderGames();
}

// Delegated click handler on #game-grid
gameGrid.addEventListener('click', (e) => {
  const resetBtn = e.target.closest('[data-action="reset-filters"]');
  if (resetBtn) {
    resetAllFilters();
    return;
  }

  const favBtn = e.target.closest('.btn-card-fav');
  if (favBtn) {
    e.stopPropagation();
    const id = favBtn.dataset.id;
    if (!id) return;
    const isNowFav = favoritesService.toggleFavorite(id);
    favBtn.classList.toggle('is-fav', isNowFav);
    favBtn.textContent = isNowFav ? '⭐' : '☆';
    const favTitle = isNowFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
    favBtn.title = favTitle;
    favBtn.setAttribute('aria-label', favTitle);
    favBtn.setAttribute('aria-pressed', String(isNowFav));
    if (favCounter) {
      favCounter.textContent = `(${favoritesService.getFavoritesCount()})`;
    }
    if (filterCriteria.favoritesOnly || filterCriteria.sort === 'favorites-first') {
      renderGames();
    }
    return;
  }

  const playBtn = e.target.closest('.btn-play');
  if (playBtn) {
    e.stopPropagation();
    const id = playBtn.dataset.id;
    const game = allGames.find(g => g.id === id);
    if (game) launchPlayer(game);
    return;
  }

  const detailsTrigger = e.target.closest('.btn-details, .card-media, .game-title');
  if (detailsTrigger) {
    const card = detailsTrigger.closest('.game-card');
    const id = card ? card.dataset.id : detailsTrigger.dataset.id;
    const game = allGames.find(g => g.id === id);
    if (game) openGameDetails(game);
  }
});

// Progressive load-more button & IntersectionObserver
btnLoadMore?.addEventListener('click', appendMoreGames);

if ('IntersectionObserver' in window && loadMoreContainer) {
  const loadMoreObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !loadMoreContainer.classList.contains('hidden')) {
        appendMoreGames();
      }
    },
    { rootMargin: '240px 0px' }
  );
  loadMoreObserver.observe(loadMoreContainer);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openModalDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function closeModalDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') {
    if (dialog.open) dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

function attachDialogLightDismissFallback(dialog) {
  if (!dialog || ('closedBy' in HTMLDialogElement.prototype)) return;
  let startedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (e) => {
    startedOnBackdrop = e.target === dialog;
  });
  dialog.addEventListener('pointerup', (e) => {
    if (startedOnBackdrop && e.target === dialog) {
      closeModalDialog(dialog);
    }
    startedOnBackdrop = false;
  });
}

[gameDetailsModal, netplayModal, settingsModal].forEach(attachDialogLightDismissFallback);

gameDetailsModal?.addEventListener('close', () => {
  selectedDetailsGame = null;
});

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
  openModalDialog(gameDetailsModal);
}

function updateDetailsFavButton() {
  if (!selectedDetailsGame || !btnDetailsFav) return;
  const isFav = favoritesService.isFavorite(selectedDetailsGame.id);
  btnDetailsFav.textContent = isFav ? '⭐ Favoritado' : '☆ Favoritar';
  btnDetailsFav.title = isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos';
  btnDetailsFav.setAttribute('aria-pressed', String(isFav));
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
  closeModalDialog(gameDetailsModal);
});

btnDetailsPlay.addEventListener('click', () => {
  if (selectedDetailsGame) {
    const gameToLaunch = selectedDetailsGame;
    closeModalDialog(gameDetailsModal);
    launchPlayer(gameToLaunch);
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
  openModalDialog(settingsModal);
});

btnSettingsClose.addEventListener('click', () => {
  closeModalDialog(settingsModal);
});

btnSaveSettings.addEventListener('click', () => {
  localStorage.setItem('hub_ra_username', raUsernameInput.value.trim());
  localStorage.setItem('hub_ra_token', raTokenInput.value.trim());
  localStorage.setItem('hub_touch_controls', settingTouchControls.checked ? 'true' : 'false');

  closeModalDialog(settingsModal);
  alert('Configurações salvas com sucesso! As alterações serão aplicadas na próxima sessão.');
});

// 7. 2P Netplay Modal
const netplayStatusMsg = document.getElementById('netplay-status-msg');
let activeNetplaySocket = null;

netplayModal?.addEventListener('close', () => {
  closeNetplaySocket();
});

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
  openModalDialog(netplayModal);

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
  closeModalDialog(netplayModal);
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
  const val = e.target.value;
  if (btnClearSearch) {
    btnClearSearch.classList.toggle('hidden', val.length === 0);
  }
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    filterCriteria.search = val;
    visibleCount = PAGE_SIZE;
    renderGames();
  }, 150);
});

btnClearSearch?.addEventListener('click', () => {
  clearTimeout(searchDebounceTimer);
  searchInput.value = '';
  filterCriteria.search = '';
  btnClearSearch.classList.add('hidden');
  visibleCount = PAGE_SIZE;
  renderGames();
  searchInput.focus();
});

filterChipFavorites?.addEventListener('click', () => {
  filterCriteria.favoritesOnly = !filterCriteria.favoritesOnly;
  filterChipFavorites.classList.toggle('active', filterCriteria.favoritesOnly);
  filterChipFavorites.setAttribute('aria-pressed', String(filterCriteria.favoritesOnly));
  visibleCount = PAGE_SIZE;
  renderGames();
});

filterChipPtbr?.addEventListener('click', () => {
  filterCriteria.ptBrOnly = !filterCriteria.ptBrOnly;
  filterChipPtbr.classList.toggle('active', filterCriteria.ptBrOnly);
  filterChipPtbr.setAttribute('aria-pressed', String(filterCriteria.ptBrOnly));
  visibleCount = PAGE_SIZE;
  renderGames();
});

filterChipMultiplayer?.addEventListener('click', () => {
  filterCriteria.multiplayerOnly = !filterCriteria.multiplayerOnly;
  filterChipMultiplayer.classList.toggle('active', filterCriteria.multiplayerOnly);
  filterChipMultiplayer.setAttribute('aria-pressed', String(filterCriteria.multiplayerOnly));
  visibleCount = PAGE_SIZE;
  renderGames();
});

genreSelect?.addEventListener('change', (e) => {
  filterCriteria.genre = e.target.value;
  visibleCount = PAGE_SIZE;
  renderGames();
});

sortSelect?.addEventListener('change', (e) => {
  filterCriteria.sort = e.target.value;
  visibleCount = PAGE_SIZE;
  renderGames();
});

btnResetFilters?.addEventListener('click', resetAllFilters);

systemFilters.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-btn');
  if (btn) {
    systemFilters.querySelectorAll('.filter-btn').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    filterCriteria.system = btn.dataset.system || 'all';
    visibleCount = PAGE_SIZE;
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

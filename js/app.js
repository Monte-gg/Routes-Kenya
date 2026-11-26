// Routes Kenya — Event Wiring, Navigation State, Theme & PWA Registration

import {
  getStageById,
  filterStages,
  searchRoutes,
  getRouteCardByRef,
  submitFareReport,
  confirmCurrentFare,
  toggleSaveRoute,
  removeSavedRoute,
  getSavedRoutes,
  addSuggestion,
  addOutdatedFlag,
  getProfile,
  saveProfile,
  getSettings,
  saveSettings,
  getNotifications,
  getUnreadNotificationCount,
  addNotification,
  markNotificationRead,
  markAllNotificationsRead,
  dismissNotification,
  clearAllNotifications,
  clearRecentSearches,
  clearAllUserData,
  exportUserDataJSON,
  formatConditionLabel,
  addVehiclePin,
  confirmVehiclePin,
  setMarketFareState,
} from './store.js';

import {
  showToast,
  renderFarePulse,
  renderQuickChips,
  renderRecentSearches,
  populateCountyBrowser,
  populateSaccoFilter,
  populatePinStageSelect,
  renderResultsList,
  renderRouteDetail,
  renderSavedScreen,
  renderSuggestionsList,
  renderProfileScreen,
  renderSettingsScreen,
  renderNotificationsScreen,
  renderVehiclePinsList,
  updateUnreadBadge,
} from './ui.js';

import {
  renderRouteMap,
  destroyRouteMap,
  renderPinRouteMap,
  setDraftVehiclePin,
  focusVehiclePin,
} from './map.js';

// ---------------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------------
const state = {
  screen: 'search', // 'search' | 'results' | 'detail' | 'saved' | 'suggest' | 'profile' | 'settings' | 'notifications'
  previousScreen: 'search',
  condition: 'offPeak',
  fromText: '',
  toText: '',
  results: [],
  vehicleMode: 'all', // 'all' | 'matatu' | 'boda'
  filterMode: 'all', // 'all' | 'matatu' | 'boda' | 'direct' | 'cheapest'
  saccoFilter: 'all',
  activeRoute: null,
  notifFilter: 'all',
  selectedTrafficTag: 'Smooth',
  pinFilter: 'all',
  draftPinCoords: null,
};

// ---------------------------------------------------------------------------
// Theme Management (Light / Dark / System)
// ---------------------------------------------------------------------------
function resolveEffectiveTheme(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function applyTheme(mode) {
  const effective = resolveEffectiveTheme(mode);
  document.documentElement.setAttribute('data-theme', effective);
  const toggleBtn = document.getElementById('theme-toggle-btn');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-label', effective === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    toggleBtn.innerHTML = effective === 'dark'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>';
  }
}

function updateOnlineBadge() {
  const badge = document.getElementById('online-status-badge');
  if (!badge) return;
  const online = navigator.onLine;
  badge.textContent = online ? 'Online' : 'Offline';
  badge.classList.toggle('is-offline', !online);
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
const TAB_SCREENS = new Set(['search', 'saved', 'suggest', 'profile']);

function navigateTo(screenName, { keepPrevious = true } = {}) {
  if (keepPrevious && state.screen !== screenName) {
    state.previousScreen = state.screen;
  }
  if (state.screen === 'detail' && screenName !== 'detail') {
    destroyRouteMap();
  }
  state.screen = screenName;

  document.querySelectorAll('.app-screen').forEach((sec) => {
    sec.hidden = sec.id !== `screen-${screenName}`;
  });

  // Update 4-tab bottom nav
  const activeTab = TAB_SCREENS.has(screenName)
    ? screenName
    : screenName === 'results' || screenName === 'detail'
    ? 'search'
    : 'profile';

  document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === activeTab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  // Refresh screen-specific content
  if (screenName === 'search') {
    renderRecentSearches();
    syncConditionButtons();
  } else if (screenName === 'saved') {
    renderSavedScreen(state.condition);
  } else if (screenName === 'suggest') {
    prefillSuggestFormIfEmpty();
    renderSuggestionsList();
  } else if (screenName === 'profile') {
    renderProfileScreen();
  } else if (screenName === 'settings') {
    renderSettingsScreen();
  } else if (screenName === 'notifications') {
    renderNotificationsScreen(state.notifFilter);
  } else if (screenName === 'pin-route') {
    refreshPinRouteView();
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
}

function syncConditionButtons() {
  document.querySelectorAll('[data-condition]').forEach((btn) => {
    const active = btn.dataset.condition === state.condition;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function syncFilterButtons() {
  document.querySelectorAll('[data-filter-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filterMode === state.filterMode);
  });
}

function setActiveCondition(cond) {
  state.condition = cond;
  syncConditionButtons();
  if (state.screen === 'results') {
    renderResultsList({
      results: state.results,
      condition: state.condition,
      filterMode: state.filterMode,
      saccoFilter: state.saccoFilter,
      fromText: state.fromText,
      toText: state.toText,
    });
  } else if (state.screen === 'detail' && state.activeRoute) {
    renderRouteDetail(state.activeRoute, state.condition);
    renderRouteMap('route-detail-map', state.activeRoute);
  } else if (state.screen === 'saved') {
    renderSavedScreen(state.condition);
  }
}

// ---------------------------------------------------------------------------
// Search & Swap Flow
// ---------------------------------------------------------------------------
async function runSearch(fromVal, toVal) {
  const fromText = String(fromVal || '').trim();
  const toText = String(toVal || '').trim();

  if (!fromText || !toText) {
    showToast('Enter both From and To locations to search.', 'error');
    return;
  }

  state.fromText = fromText;
  state.toText = toText;

  const fromInput = document.getElementById('search-from');
  const toInput = document.getElementById('search-to');
  if (fromInput) fromInput.value = fromText;
  if (toInput) toInput.value = toText;

  const settings = getSettings();
  if (state.vehicleMode === 'boda') {
    state.filterMode = 'boda';
  } else if (state.vehicleMode === 'matatu') {
    state.filterMode = 'matatu';
  } else {
    state.filterMode = settings.defaultSort === 'direct' ? 'direct' : 'all';
  }
  state.saccoFilter = 'all';
  populateSaccoFilter('all');
  syncFilterButtons();

  navigateTo('results');
  renderResultsList({
    results: [],
    condition: state.condition,
    filterMode: state.filterMode,
    saccoFilter: state.saccoFilter,
    fromText,
    toText,
    loading: true,
  });

  const response = await searchRoutes(fromText, toText);
  state.results = response.results;
  state.fromText = response.fromText;
  state.toText = response.toText;

  renderRecentSearches();
  renderResultsList({
    results: state.results,
    condition: state.condition,
    filterMode: state.filterMode,
    saccoFilter: state.saccoFilter,
    fromText: state.fromText,
    toText: state.toText,
    loading: false,
  });
}

async function handleSwap() {
  const fromInput = document.getElementById('search-from');
  const toInput = document.getElementById('search-to');
  const currentFrom = (fromInput?.value || state.fromText || '').trim();
  const currentTo = (toInput?.value || state.toText || '').trim();

  if (!currentFrom && !currentTo) {
    showToast('Enter From and To stages first.');
    return;
  }

  const nextFrom = currentTo;
  const nextTo = currentFrom;

  if (fromInput) fromInput.value = nextFrom;
  if (toInput) toInput.value = nextTo;
  state.fromText = nextFrom;
  state.toText = nextTo;

  showToast(`Swapped: ${nextFrom || '…'} → ${nextTo || '…'}`);

  if (nextFrom && nextTo) {
    await runSearch(nextFrom, nextTo);
  }
}

// ---------------------------------------------------------------------------
// Open Route Detail + Leaflet Map
// ---------------------------------------------------------------------------
function openRouteDetail(routeCard) {
  if (!routeCard) return;
  state.activeRoute = routeCard;
  navigateTo('detail');
  renderRouteDetail(routeCard, state.condition);
  renderRouteMap('route-detail-map', routeCard);
}

function refreshPinRouteView() {
  const filtered = renderVehiclePinsList(state.pinFilter);
  renderPinRouteMap('pin-route-map', filtered, ({ lat, lng }) => {
    state.draftPinCoords = { lat, lng };
    const stageSel = document.getElementById('pin-stage-select');
    if (stageSel) stageSel.value = 'custom';
    const hint = document.getElementById('pin-map-coords-hint');
    if (hint) {
      hint.textContent = `Pinned map spot: ${lat.toFixed(4)}, ${lng.toFixed(4)} — fill details below and tap Pin Vehicle.`;
    }
  });
}

// ---------------------------------------------------------------------------
// Stage Autocomplete Dropdown
// ---------------------------------------------------------------------------
function wireStageAutocomplete(inputId, listId) {
  const input = document.getElementById(inputId);
  const listEl = document.getElementById(listId);
  if (!input || !listEl) return;

  const renderDropdown = () => {
    const q = input.value.trim();
    const matches = filterStages(q);
    if (!matches.length) {
      listEl.innerHTML = `<div class="ac-hint">Press "Find Matatu" for Kenya-wide estimate</div>`;
      listEl.hidden = false;
      return;
    }
    listEl.innerHTML = matches
      .slice(0, 7)
      .map(
        (st) => `
          <button type="button" class="ac-item" data-stage-name="${escapeAttr(st.name)}">
            <strong>${st.name}</strong>
            <small>${st.corridor}</small>
          </button>
        `
      )
      .join('');
    listEl.hidden = false;
  };

  input.addEventListener('focus', renderDropdown);
  input.addEventListener('input', renderDropdown);

  listEl.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('.ac-item');
    if (!btn) return;
    e.preventDefault();
    input.value = btn.dataset.stageName;
    listEl.hidden = true;
  });

  input.addEventListener('blur', () => {
    setTimeout(() => {
      listEl.hidden = true;
    }, 140);
  });
}

function escapeAttr(s) {
  return String(s).replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Modals & Bottom Sheets
// ---------------------------------------------------------------------------
function openOverlay(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function closeOverlay(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function openFareSheet(routeCard) {
  if (!routeCard) return;
  state.activeRoute = routeCard;
  const titleEl = document.getElementById('fare-sheet-title');
  const subEl = document.getElementById('fare-sheet-sub');
  const inputEl = document.getElementById('fare-sheet-amount');
  const condSelect = document.getElementById('fare-sheet-condition');

  if (titleEl) {
    titleEl.textContent = routeCard.isEstimate
      ? 'Log Actual Fare (Upgrade to Verified)'
      : `Update Live Fare · Route ${routeCard.routeNumber}`;
  }
  if (subEl) {
    subEl.textContent = `${routeCard.fromName} → ${routeCard.toName} (${routeCard.sacco})`;
  }
  if (condSelect) condSelect.value = state.condition;
  if (inputEl) {
    const current = routeCard.conditionFares?.[state.condition]?.fare || '';
    inputEl.value = current;
  }

  state.selectedTrafficTag = 'Smooth';
  document.querySelectorAll('[data-traffic-tag]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.trafficTag === 'Smooth');
  });

  openOverlay('fare-sheet-modal');
  setTimeout(() => inputEl?.focus(), 60);
}

function prefillSuggestFormIfEmpty(fromOverride = '', toOverride = '') {
  const fromEl = document.getElementById('suggest-from');
  const toEl = document.getElementById('suggest-to');
  if (!fromEl || !toEl) return;

  if (fromOverride) fromEl.value = fromOverride;
  if (toOverride) toEl.value = toOverride;

  if (!fromEl.value.trim() && !toEl.value.trim()) {
    const profile = getProfile();
    const home = getStageById(profile.homeStageId);
    const work = getStageById(profile.workStageId);
    if (home) fromEl.value = home.name;
    if (work) toEl.value = work.name;
  }
}

// ---------------------------------------------------------------------------
// WhatsApp Share
// ---------------------------------------------------------------------------
async function shareRouteWhatsApp(routeCard) {
  if (!routeCard) return;
  const live = routeCard.conditionFares[state.condition] || routeCard.conditionFares.offPeak;
  const condLabel = formatConditionLabel(state.condition);
  const text = `Routes Kenya: ${routeCard.fromName} → ${routeCard.toName} | Route ${routeCard.routeNumber} (${routeCard.sacco}) | Board at: ${routeCard.boardingLandmark} | Est. Fare: KES ${live.fare} (${condLabel}) | Last matatu: ${routeCard.lastMatatu}`;

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      showToast('WhatsApp share text copied & opening WhatsApp…');
    }
  } catch {
    showToast('Opening WhatsApp share…');
  }
  window.open(waUrl, '_blank', 'noopener,noreferrer');
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  // Top bar controls
  document.getElementById('brand-home-btn')?.addEventListener('click', () => navigateTo('search'));
  document.getElementById('open-pin-route-btn')?.addEventListener('click', () => navigateTo('pin-route'));
  document.getElementById('home-open-pin-route')?.addEventListener('click', () => navigateTo('pin-route'));
  document.getElementById('pin-route-back-btn')?.addEventListener('click', () => navigateTo(state.previousScreen || 'search'));

  document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
    const currentEffective = document.documentElement.getAttribute('data-theme') || 'light';
    const next = currentEffective === 'dark' ? 'light' : 'dark';
    saveSettings({ theme: next });
    applyTheme(next);
    if (state.screen === 'settings') renderSettingsScreen();
    showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'}`);
  });

  document.getElementById('open-notifications-btn')?.addEventListener('click', () => {
    navigateTo('notifications');
  });

  document.getElementById('open-settings-btn')?.addEventListener('click', () => {
    navigateTo('settings');
  });

  document.getElementById('open-about-btn')?.addEventListener('click', () => {
    openOverlay('about-drawer-modal');
  });

  // 4-tab Bottom Nav
  document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigateTo(btn.dataset.tab);
    });
  });

  // Back buttons
  document.getElementById('results-back-btn')?.addEventListener('click', () => navigateTo('search'));
  document.getElementById('detail-back-btn')?.addEventListener('click', () => {
    if (state.previousScreen === 'saved') navigateTo('saved');
    else if (state.previousScreen === 'notifications') navigateTo('notifications');
    else if (state.results.length) navigateTo('results');
    else navigateTo('search');
  });
  document.getElementById('settings-back-btn')?.addEventListener('click', () => navigateTo(state.previousScreen || 'profile'));
  document.getElementById('notifications-back-btn')?.addEventListener('click', () => navigateTo(state.previousScreen || 'search'));

  // Search form
  wireStageAutocomplete('search-from', 'ac-from');
  wireStageAutocomplete('search-to', 'ac-to');

  document.getElementById('search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fromVal = document.getElementById('search-from')?.value || '';
    const toVal = document.getElementById('search-to')?.value || '';
    runSearch(fromVal, toVal);
  });

  document.getElementById('swap-btn')?.addEventListener('click', handleSwap);
  document.getElementById('results-swap-btn')?.addEventListener('click', handleSwap);

  // Transport mode selector on Home
  document.querySelectorAll('[data-vehicle-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.vehicleMode = btn.dataset.vehicleMode;
      document.querySelectorAll('[data-vehicle-mode]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  // 47-County Browser on Home
  const countySelect = document.getElementById('home-county-select');
  const countyActions = document.getElementById('county-quick-actions');
  countySelect?.addEventListener('change', () => {
    if (countyActions) countyActions.hidden = !countySelect.value;
  });
  document.getElementById('county-set-from')?.addEventListener('click', () => {
    const val = countySelect?.value;
    if (!val) return;
    const fromInput = document.getElementById('search-from');
    if (fromInput) fromInput.value = val;
    showToast(`From set to ${val}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('county-set-to')?.addEventListener('click', () => {
    const val = countySelect?.value;
    if (!val) return;
    const toInput = document.getElementById('search-to');
    if (toInput) toInput.value = val;
    showToast(`To set to ${val}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Live Market Fare Pulse (Hike / Normal / Drop)
  document.querySelectorAll('[data-market-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pct = Number(btn.dataset.marketPreset);
      const next = setMarketFareState({ percent: pct });
      renderFarePulse();
      updateUnreadBadge(getUnreadNotificationCount());
      showToast(
        next.percent > 0
          ? `Platform fares updated: Hike +${next.percent}%`
          : next.percent < 0
          ? `Platform fares updated: Drop ${next.percent}%`
          : 'Platform fares reset to Normal (0%)'
      );
      if (state.fromText && state.toText && state.screen === 'results') {
        await runSearch(state.fromText, state.toText);
      }
    });
  });

  // Quick Hike / Drop steppers inside Fare Update Bottom Sheet
  document.querySelectorAll('[data-fare-delta]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('fare-sheet-amount');
      if (!input) return;
      const current = Number(input.value) || 0;
      const delta = Number(btn.dataset.fareDelta) || 0;
      input.value = String(Math.max(10, Math.min(2500, current + delta)));
    });
  });

  // Condition toggles (Home & Results)
  document.querySelectorAll('[data-condition]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveCondition(btn.dataset.condition));
  });

  // Quick chips & Recent searches (delegated)
  document.getElementById('screen-search')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.quick-trip-chip, .recent-chip');
    if (chip) {
      runSearch(chip.dataset.from, chip.dataset.to);
    }
  });

  // Results filters & sort
  document.querySelectorAll('[data-filter-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterMode = btn.dataset.filterMode;
      syncFilterButtons();
      renderResultsList({
        results: state.results,
        condition: state.condition,
        filterMode: state.filterMode,
        saccoFilter: state.saccoFilter,
        fromText: state.fromText,
        toText: state.toText,
      });
    });
  });

  document.getElementById('results-sacco-filter')?.addEventListener('change', (e) => {
    state.saccoFilter = e.target.value;
    renderResultsList({
      results: state.results,
      condition: state.condition,
      filterMode: state.filterMode,
      saccoFilter: state.saccoFilter,
      fromText: state.fromText,
      toText: state.toText,
    });
  });

  // Results list interactions (delegated)
  document.getElementById('results-list')?.addEventListener('click', (e) => {
    const upgradeBtn = e.target.closest('[data-action="upgrade-estimate"]');
    if (upgradeBtn) {
      e.stopPropagation();
      const card = state.results.find((r) => r.id === upgradeBtn.dataset.cardId);
      if (card) openFareSheet(card);
      return;
    }

    const resetBtn = e.target.closest('[data-action="reset-filters"]');
    if (resetBtn) {
      state.filterMode = 'all';
      state.saccoFilter = 'all';
      populateSaccoFilter('all');
      syncFilterButtons();
      renderResultsList({
        results: state.results,
        condition: state.condition,
        filterMode: state.filterMode,
        saccoFilter: state.saccoFilter,
        fromText: state.fromText,
        toText: state.toText,
      });
      return;
    }

    const suggestBtn = e.target.closest('[data-action="suggest-from-empty"]');
    if (suggestBtn) {
      prefillSuggestFormIfEmpty(suggestBtn.dataset.from, suggestBtn.dataset.to);
      navigateTo('suggest');
      return;
    }

    const cardEl = e.target.closest('[data-open-route]');
    if (cardEl) {
      const card = state.results.find((r) => r.id === cardEl.dataset.openRoute);
      if (card) openRouteDetail(card);
    }
  });

  // Route Detail interactions (delegated)
  document.getElementById('detail-content')?.addEventListener('click', (e) => {
    const condBtn = e.target.closest('[data-detail-condition]');
    if (condBtn) {
      setActiveCondition(condBtn.dataset.detailCondition);
      return;
    }
    if (e.target.closest('#detail-upgrade-cta')) {
      openFareSheet(state.activeRoute);
      return;
    }
    if (e.target.closest('#detail-pin-vehicle-btn') && state.activeRoute) {
      const r = state.activeRoute;
      const typeEl = document.getElementById('pin-vehicle-type');
      const labelEl = document.getElementById('pin-route-label');
      const dirEl = document.getElementById('pin-direction');
      const stageSel = document.getElementById('pin-stage-select');
      if (typeEl) typeEl.value = r.isBoda ? 'boda' : 'matatu';
      if (labelEl) labelEl.value = r.isBoda ? 'Boda Boda' : `${r.routeNumber} ${r.sacco}`;
      if (dirEl) dirEl.value = `Toward ${r.toName}`;
      if (stageSel && r.fromStageId) stageSel.value = r.fromStageId;
      navigateTo('pin-route');
      return;
    }
    if (e.target.closest('#open-flag-modal-btn')) {
      openOverlay('flag-modal');
    }
  });

  // Detail sticky action bar
  document.getElementById('detail-confirm-btn')?.addEventListener('click', () => {
    if (!state.activeRoute) return;
    const res = confirmCurrentFare(state.activeRoute, state.condition);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    state.activeRoute = res.updatedCard;
    syncUpdatedCardInResults(res.updatedCard);
    renderRouteDetail(state.activeRoute, state.condition);
    renderRouteMap('route-detail-map', state.activeRoute);
    updateUnreadBadge(getUnreadNotificationCount());
    showToast(`Fare confirmed! Live median: KES ${res.median}`);
  });

  document.getElementById('detail-update-btn')?.addEventListener('click', () => {
    openFareSheet(state.activeRoute);
  });

  document.getElementById('detail-save-btn')?.addEventListener('click', () => {
    if (!state.activeRoute) return;
    const { saved } = toggleSaveRoute(state.activeRoute);
    renderRouteDetail(state.activeRoute, state.condition);
    renderRouteMap('route-detail-map', state.activeRoute);
    updateUnreadBadge(getUnreadNotificationCount());
    showToast(saved ? 'Saved to your commutes (available offline).' : 'Removed from Saved commutes.');
  });

  document.getElementById('detail-whatsapp-btn')?.addEventListener('click', () => {
    shareRouteWhatsApp(state.activeRoute);
  });

  // Fare Update Bottom Sheet
  document.querySelectorAll('[data-traffic-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTrafficTag = btn.dataset.trafficTag;
      document.querySelectorAll('[data-traffic-tag]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  document.getElementById('fare-sheet-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.activeRoute) return;
    const amount = document.getElementById('fare-sheet-amount')?.value;
    const condition = document.getElementById('fare-sheet-condition')?.value || state.condition;

    const res = submitFareReport(state.activeRoute, amount, condition, state.selectedTrafficTag);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }

    state.activeRoute = res.updatedCard;
    state.condition = condition;
    syncConditionButtons();
    syncUpdatedCardInResults(res.updatedCard);

    closeOverlay('fare-sheet-modal');
    updateUnreadBadge(getUnreadNotificationCount());

    if (state.screen === 'detail') {
      renderRouteDetail(state.activeRoute, state.condition);
      renderRouteMap('route-detail-map', state.activeRoute);
    } else if (state.screen === 'results') {
      renderResultsList({
        results: state.results,
        condition: state.condition,
        filterMode: state.filterMode,
        saccoFilter: state.saccoFilter,
        fromText: state.fromText,
        toText: state.toText,
      });
    }

    showToast(
      res.upgraded
        ? `Upgraded to Community Verified! Live median: KES ${res.median}`
        : `Fare updated! Recalculated median: KES ${res.median}`
    );
  });

  // Flag Outdated Modal
  document.getElementById('flag-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.activeRoute) return;
    const reason = document.getElementById('flag-reason')?.value || 'Outdated fare';
    const note = document.getElementById('flag-note')?.value || '';
    addOutdatedFlag({ routeCard: state.activeRoute, reason, note });
    e.target.reset();
    closeOverlay('flag-modal');
    showToast('Thanks! Outdated stage/fare report saved.');
  });

  // Saved Commutes Tab (delegated)
  document.getElementById('saved-list')?.addEventListener('click', (e) => {
    const gotoTab = e.target.closest('[data-goto-tab]');
    if (gotoTab) {
      navigateTo(gotoTab.dataset.gotoTab);
      return;
    }
    const removeBtn = e.target.closest('[data-remove-saved]');
    if (removeBtn) {
      e.stopPropagation();
      removeSavedRoute(removeBtn.dataset.removeSaved);
      renderSavedScreen(state.condition);
      showToast('Removed from Saved commutes.');
      return;
    }
    const openEl = e.target.closest('[data-open-saved]');
    if (openEl) {
      const savedCard = getSavedRoutes().find((c) => c.id === openEl.dataset.openSaved);
      if (savedCard) openRouteDetail(savedCard);
    }
  });

  // Suggest Route Form
  document.getElementById('suggest-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const from = document.getElementById('suggest-from')?.value || '';
    const to = document.getElementById('suggest-to')?.value || '';
    const vehicleType = document.getElementById('suggest-vehicle-type')?.value || 'matatu';
    const routeSacco = document.getElementById('suggest-sacco')?.value || '';
    const normalFare = document.getElementById('suggest-fare')?.value || '';
    const landmark = document.getElementById('suggest-landmark')?.value || '';

    if (!from.trim() || !to.trim()) {
      showToast('Please enter both From and To stages.', 'error');
      return;
    }

    addSuggestion({ from, to, vehicleType, routeSacco, normalFare, landmark });
    e.target.reset();
    renderSuggestionsList();
    updateUnreadBadge(getUnreadNotificationCount());
    showToast('Route suggestion saved to pending queue!');
  });

  // Profile Tab
  document.getElementById('profile-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (document.getElementById('profile-name-input')?.value || '').trim() || 'Commuter';
    const homeStageId = document.getElementById('profile-home-select')?.value;
    const workStageId = document.getElementById('profile-work-select')?.value;
    saveProfile({ name, homeStageId, workStageId });
    renderProfileScreen();
    showToast('Profile saved.');
  });

  document.getElementById('profile-commute-btn')?.addEventListener('click', () => {
    const profile = getProfile();
    const home = getStageById(profile.homeStageId);
    const work = getStageById(profile.workStageId);
    if (home && work) runSearch(home.name, work.name);
  });

  document.getElementById('profile-reverse-btn')?.addEventListener('click', () => {
    const profile = getProfile();
    const home = getStageById(profile.homeStageId);
    const work = getStageById(profile.workStageId);
    if (home && work) runSearch(work.name, home.name);
  });

  document.getElementById('profile-open-settings')?.addEventListener('click', () => navigateTo('settings'));
  document.getElementById('profile-open-notifications')?.addEventListener('click', () => navigateTo('notifications'));

  // Settings Screen
  document.querySelectorAll('[data-setting-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.settingTheme;
      saveSettings({ theme });
      applyTheme(theme);
      renderSettingsScreen();
      showToast(`Theme set to ${theme}`);
    });
  });

  document.querySelectorAll('[data-setting-condition]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cond = btn.dataset.settingCondition;
      saveSettings({ defaultCondition: cond });
      state.condition = cond;
      syncConditionButtons();
      renderSettingsScreen();
      showToast(`Default condition: ${formatConditionLabel(cond)}`);
    });
  });

  document.querySelectorAll('[data-setting-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sort = btn.dataset.settingSort;
      saveSettings({ defaultSort: sort });
      renderSettingsScreen();
      showToast(`Default sort: ${sort === 'direct' ? 'Direct first' : 'Cheapest first'}`);
    });
  });

  document.getElementById('setting-fare-alerts')?.addEventListener('change', (e) => {
    saveSettings({ fareAlerts: e.target.checked });
  });

  document.getElementById('setting-rain-alerts')?.addEventListener('change', (e) => {
    saveSettings({ rainAlerts: e.target.checked });
  });

  document.getElementById('send-test-notif-btn')?.addEventListener('click', () => {
    addNotification({
      category: 'system',
      title: 'Test notification · Routes Kenya',
      body: 'Local fare & rain surge alerts are working on this device.',
      routeRef: null,
    });
    updateUnreadBadge(getUnreadNotificationCount());
    showToast('Test notification sent! Check the bell icon.');
  });

  document.getElementById('clear-recents-btn')?.addEventListener('click', () => {
    clearRecentSearches();
    renderRecentSearches();
    showToast('Recent searches cleared.');
  });

  document.getElementById('export-data-btn')?.addEventListener('click', async () => {
    const json = exportUserDataJSON();
    try {
      await navigator.clipboard.writeText(json);
      showToast('Your Routes Kenya JSON data was copied to clipboard.');
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'routes-kenya-data.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported routes-kenya-data.json');
    }
  });

  document.getElementById('clear-all-data-btn')?.addEventListener('click', () => {
    if (!window.confirm('Clear all saved routes, reports, suggestions, and settings on this device?')) {
      return;
    }
    clearAllUserData();
    const fresh = getSettings();
    state.condition = fresh.defaultCondition;
    syncConditionButtons();
    renderRecentSearches();
    renderSettingsScreen();
    updateUnreadBadge(getUnreadNotificationCount());
    showToast('All local data cleared.');
  });

  // Pin Route / Live Vehicle Pins Screen
  document.querySelectorAll('[data-pin-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pinFilter = btn.dataset.pinFilter;
      refreshPinRouteView();
    });
  });

  document.getElementById('pin-stage-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val && val !== 'custom') {
      const st = getStageById(val);
      if (st) {
        state.draftPinCoords = { lat: st.lat, lng: st.lng };
        setDraftVehiclePin(st.lat, st.lng);
        const hint = document.getElementById('pin-map-coords-hint');
        if (hint) hint.textContent = `Stage selected: ${st.name} (${st.lat.toFixed(4)}, ${st.lng.toFixed(4)})`;
      }
    }
  });

  document.getElementById('pin-use-gps-btn')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('GPS is not supported on this browser. Tap the map or pick a stage.', 'error');
      return;
    }
    showToast('Finding your GPS location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        state.draftPinCoords = { lat, lng };
        const stageSel = document.getElementById('pin-stage-select');
        if (stageSel) stageSel.value = 'custom';
        setDraftVehiclePin(lat, lng);
        const hint = document.getElementById('pin-map-coords-hint');
        if (hint) hint.textContent = `GPS locked: ${lat.toFixed(4)}, ${lng.toFixed(4)} — tap Pin Vehicle below.`;
        showToast('GPS location locked on map!');
      },
      () => {
        showToast('Could not access GPS. Tap anywhere on the map or pick a stage.', 'error');
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  });

  document.getElementById('pin-vehicle-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const vehicleType = document.getElementById('pin-vehicle-type')?.value || 'matatu';
    const status = document.getElementById('pin-status')?.value || 'Boarding at stage';
    const routeLabel = document.getElementById('pin-route-label')?.value || '';
    const stageVal = document.getElementById('pin-stage-select')?.value || 'custom';
    const direction = document.getElementById('pin-direction')?.value || '';

    let lat;
    let lng;
    let stageName = 'Pinned Location';

    if (stageVal && stageVal !== 'custom') {
      const st = getStageById(stageVal);
      if (st) {
        lat = st.lat;
        lng = st.lng;
        stageName = st.name;
      }
    } else if (state.draftPinCoords) {
      lat = state.draftPinCoords.lat;
      lng = state.draftPinCoords.lng;
      stageName = `Map Pin (${lat.toFixed(3)}, ${lng.toFixed(3)})`;
    } else {
      showToast('Tap the map, use My GPS, or select a Stage first.', 'error');
      return;
    }

    const pin = addVehiclePin({
      vehicleType,
      routeLabel,
      sacco: routeLabel,
      stageName,
      direction,
      status,
      lat,
      lng,
    });

    e.target.reset();
    state.draftPinCoords = null;
    refreshPinRouteView();
    focusVehiclePin(pin.id);
    showToast(`Pinned ${pin.routeLabel} at ${pin.stageName}!`);
  });

  document.getElementById('vehicle-pins-list')?.addEventListener('click', (e) => {
    const focusBtn = e.target.closest('[data-focus-pin]');
    if (focusBtn) {
      focusVehiclePin(focusBtn.dataset.focusPin);
      document.getElementById('pin-route-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const confirmBtn = e.target.closest('[data-confirm-pin]');
    if (confirmBtn) {
      const updated = confirmVehiclePin(confirmBtn.dataset.confirmPin);
      refreshPinRouteView();
      if (updated) {
        showToast(`Confirmed ${updated.routeLabel} (${updated.confirmations} spotted)!`);
      }
    }
  });

  // Notifications Screen
  document.querySelectorAll('[data-notif-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.notifFilter = btn.dataset.notifFilter;
      renderNotificationsScreen(state.notifFilter);
    });
  });

  document.getElementById('notif-mark-all-btn')?.addEventListener('click', () => {
    markAllNotificationsRead();
    renderNotificationsScreen(state.notifFilter);
    updateUnreadBadge(0);
    showToast('All notifications marked read.');
  });

  document.getElementById('notif-clear-all-btn')?.addEventListener('click', () => {
    clearAllNotifications();
    renderNotificationsScreen(state.notifFilter);
    updateUnreadBadge(0);
    showToast('Notifications cleared.');
  });

  document.getElementById('notifications-list')?.addEventListener('click', (e) => {
    const dismissBtn = e.target.closest('[data-dismiss-notif]');
    if (dismissBtn) {
      e.stopPropagation();
      dismissNotification(dismissBtn.dataset.dismissNotif);
      renderNotificationsScreen(state.notifFilter);
      updateUnreadBadge(getUnreadNotificationCount());
      return;
    }

    const openEl = e.target.closest('[data-open-notif]');
    if (openEl) {
      const id = openEl.dataset.openNotif;
      const notif = getNotifications().find((n) => n.id === id);
      if (!notif) return;
      markNotificationRead(id);
      updateUnreadBadge(getUnreadNotificationCount());
      if (notif.routeRef) {
        const card = getRouteCardByRef(
          notif.routeRef.routeId,
          notif.routeRef.fromStageId,
          notif.routeRef.toStageId
        );
        if (card) {
          openRouteDetail(card);
          return;
        }
      }
      renderNotificationsScreen(state.notifFilter);
    }
  });

  // Close buttons & backdrop clicks for modals/drawers
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeOverlay(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  // Online / Offline & System theme listeners
  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (getSettings().theme === 'system') applyTheme('system');
    });
  }
}

function syncUpdatedCardInResults(updatedCard) {
  const idx = state.results.findIndex(
    (r) => r.id === updatedCard.id || (r.isEstimate && updatedCard.isCommunityVerified && r.fromName === updatedCard.fromName && r.toName === updatedCard.toName)
  );
  if (idx >= 0) {
    state.results[idx] = updatedCard;
  }
}

// ---------------------------------------------------------------------------
// PWA Service Worker & Standalone App Install (Android + iOS)
// ---------------------------------------------------------------------------
let deferredInstallPrompt = null;

function isStandaloneApp() {
  return (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
}

function isIOSDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

function updateInstallUI() {
  const installed = isStandaloneApp();
  const homeCard = document.getElementById('install-app-card');
  const settingsBtn = document.getElementById('settings-install-btn');
  const settingsStatus = document.getElementById('settings-install-status');
  const modalNativeBtn = document.getElementById('modal-native-install-btn');
  const iosBox = document.getElementById('install-ios-steps');
  const androidBox = document.getElementById('install-android-steps');

  if (homeCard) homeCard.hidden = installed;

  if (settingsBtn) {
    settingsBtn.hidden = installed;
    settingsBtn.textContent = deferredInstallPrompt
      ? 'Install Routes Kenya App'
      : 'Download App (Android / iOS)';
  }
  if (settingsStatus && installed) {
    settingsStatus.textContent = 'Routes Kenya is installed and running in standalone app mode.';
  }
  if (modalNativeBtn) {
    modalNativeBtn.hidden = !deferredInstallPrompt;
  }
  if (iosBox && androidBox) {
    if (isIOSDevice()) {
      iosBox.hidden = false;
      androidBox.hidden = true;
    } else if (deferredInstallPrompt) {
      iosBox.hidden = true;
      androidBox.hidden = false;
    } else {
      iosBox.hidden = false;
      androidBox.hidden = false;
    }
  }
}

async function triggerAppDownload() {
  if (isStandaloneApp()) {
    showToast('Routes Kenya is already installed as an app.');
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    try {
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        showToast('Installing Routes Kenya app…');
      }
    } catch {
      // ignore
    }
    deferredInstallPrompt = null;
    updateInstallUI();
    closeOverlay('install-app-modal');
    return;
  }
  updateInstallUI();
  openOverlay('install-app-modal');
}

function wireInstallEvents() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallUI();
    closeOverlay('install-app-modal');
    showToast('Routes Kenya app installed! Open it from your Home Screen.');
  });

  document.getElementById('home-install-btn')?.addEventListener('click', triggerAppDownload);
  document.getElementById('settings-install-btn')?.addEventListener('click', triggerAppDownload);
  document.getElementById('modal-native-install-btn')?.addEventListener('click', triggerAppDownload);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore SW registration failures in non-SW environments
    });
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
function init() {
  const settings = getSettings();
  state.condition = settings.defaultCondition || 'offPeak';

  applyTheme(settings.theme || 'light');
  updateOnlineBadge();
  renderFarePulse();
  renderQuickChips();
  populateCountyBrowser();
  renderRecentSearches();
  populateSaccoFilter('all');
  populatePinStageSelect();
  syncConditionButtons();
  updateUnreadBadge(getUnreadNotificationCount());
  bindEvents();
  wireInstallEvents();
  updateInstallUI();
  registerServiceWorker();

  // Handle PWA Home Screen shortcut deep links (?tab=pin-route or ?tab=saved)
  const tabParam = new URLSearchParams(window.location.search).get('tab');
  if (tabParam && ['saved', 'suggest', 'profile', 'pin-route'].includes(tabParam)) {
    navigateTo(tabParam, { keepPrevious: false });
  }
}

document.addEventListener('DOMContentLoaded', init);

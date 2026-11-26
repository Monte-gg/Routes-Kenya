// Routes Kenya — Screen Rendering, Bottom Sheets, Modals & Toasts

import { QUICK_TRIPS } from '../data/corridor-data.js';
import {
  formatConditionLabel,
  formatTimeAgo,
  getCounties,
  getSaccos,
  getStages,
  getSavedRoutes,
  isRouteSaved,
  getRecentSearches,
  getSuggestions,
  getProfile,
  getProfileStats,
  getSettings,
  getNotifications,
  getVehiclePins,
  getMarketFareState,
} from './store.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Toast Notification
// ---------------------------------------------------------------------------
let toastTimer = null;
export function showToast(message, variant = 'default') {
  const el = document.getElementById('rk-toast');
  if (!el) return;
  el.textContent = message;
  el.className = `rk-toast show ${variant === 'error' ? 'toast-error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, 3200);
}

// ---------------------------------------------------------------------------
// Home Quick Chips & Recent Searches
// ---------------------------------------------------------------------------
export function renderFarePulse() {
  const market = getMarketFareState();
  const statusEl = document.getElementById('fare-pulse-status');
  const badgeEl = document.getElementById('fare-pulse-badge');
  if (statusEl) {
    statusEl.textContent =
      market.percent > 0
        ? `Fare Hike Active (+${market.percent}%)`
        : market.percent < 0
        ? `Fare Drop Active (${market.percent}%)`
        : 'Normal (0%)';
  }
  if (badgeEl) {
    badgeEl.textContent =
      market.percent > 0
        ? 'Hike applied'
        : market.percent < 0
        ? 'Drop applied'
        : 'Following current rates';
    badgeEl.className = `meta-badge ${
      market.percent > 0 ? 'badge-hike' : market.percent < 0 ? 'badge-fall' : 'badge-neutral'
    }`;
  }
  document.querySelectorAll('[data-market-preset]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.marketPreset) === market.percent);
  });
}

function renderTrendBadge(live) {
  if (!live || !live.delta) return '';
  if (live.delta > 0) {
    return `<span class="meta-badge badge-hike">Hike +KES ${live.delta}</span>`;
  }
  return `<span class="meta-badge badge-fall">Drop -KES ${Math.abs(live.delta)}</span>`;
}

export function renderQuickChips() {
  const container = document.getElementById('quick-chips');
  if (!container) return;
  container.innerHTML = QUICK_TRIPS.map(
    (t) => `
      <button type="button" class="chip-btn quick-trip-chip"
        data-from="${escapeHtml(t.from)}"
        data-to="${escapeHtml(t.to)}">
        ${escapeHtml(t.label)}
      </button>
    `
  ).join('');
}

export function renderRecentSearches() {
  const wrap = document.getElementById('recent-searches-wrap');
  const container = document.getElementById('recent-searches');
  if (!wrap || !container) return;
  const recents = getRecentSearches();
  if (!recents.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  container.innerHTML = recents
    .map(
      (r) => `
        <button type="button" class="chip-btn recent-chip"
          data-from="${escapeHtml(r.fromText)}"
          data-to="${escapeHtml(r.toText)}">
          <span aria-hidden="true">↺</span> ${escapeHtml(r.fromText)} → ${escapeHtml(r.toText)}
        </button>
      `
    )
    .join('');
}

// ---------------------------------------------------------------------------
// Route Results Screen
// ---------------------------------------------------------------------------
export function populateCountyBrowser() {
  const select = document.getElementById('home-county-select');
  if (!select) return;
  const counties = getCounties();
  select.innerHTML =
    `<option value="">Select any of Kenya's 47 counties…</option>` +
    counties
      .map(
        (c) =>
          `<option value="${escapeHtml(c.code === '047' ? 'CBD – Odeon' : `${c.capital} (${c.name})`)}">${escapeHtml(c.code)} · ${escapeHtml(c.name)} (${escapeHtml(c.capital)})</option>`
      )
      .join('');
}

export function populateSaccoFilter(selectedSacco = 'all') {
  const select = document.getElementById('results-sacco-filter');
  const datalist = document.getElementById('kenya-saccos-datalist');
  const saccos = getSaccos();
  if (select) {
    select.innerHTML =
      `<option value="all">All Saccos (${saccos.length})</option>` +
      saccos
        .map(
          (s) =>
            `<option value="${escapeHtml(s)}" ${s === selectedSacco ? 'selected' : ''}>${escapeHtml(s)}</option>`
        )
        .join('');
  }
  if (datalist) {
    datalist.innerHTML = saccos.map((s) => `<option value="${escapeHtml(s)}"></option>`).join('');
  }
}

export function renderResultsList({
  results,
  condition,
  filterMode,
  saccoFilter,
  fromText,
  toText,
  loading = false,
}) {
  const container = document.getElementById('results-list');
  const summaryEl = document.getElementById('results-summary');
  const routeTitleEl = document.getElementById('results-route-title');
  if (!container) return;

  if (routeTitleEl) {
    routeTitleEl.textContent = `${fromText} → ${toText}`;
  }

  if (loading) {
    if (summaryEl) summaryEl.textContent = 'Checking corridors & Kenya-wide road distance…';
    container.innerHTML = `
      <div class="loading-card">
        <div class="spinner" aria-hidden="true"></div>
        <p>Finding matatu stages &amp; calculating live fares…</p>
      </div>
    `;
    return;
  }

  // Apply filter & sort
  let list = [...results];
  if (filterMode === 'direct') {
    list = list.filter((r) => !r.isTransfer);
  } else if (filterMode === 'boda') {
    list = list.filter((r) => r.isBoda || r.vehicleType === 'boda');
  } else if (filterMode === 'matatu') {
    list = list.filter((r) => !r.isBoda && r.vehicleType !== 'boda');
  }
  if (saccoFilter && saccoFilter !== 'all') {
    list = list.filter((r) => r.sacco.toLowerCase().includes(saccoFilter.toLowerCase()));
  }

  if (filterMode === 'cheapest') {
    list.sort(
      (a, b) =>
        (a.conditionFares[condition]?.fare ?? 9999) -
        (b.conditionFares[condition]?.fare ?? 9999)
    );
  } else {
    // Default: Matatu/Bus Direct first, then Transfers, then Boda Boda (unless Boda filter active)
    list.sort((a, b) => {
      if (filterMode !== 'boda' && Boolean(a.isBoda) !== Boolean(b.isBoda)) {
        return a.isBoda ? 1 : -1;
      }
      if (a.isTransfer !== b.isTransfer) return a.isTransfer ? 1 : -1;
      return (
        (a.conditionFares[condition]?.fare ?? 9999) -
        (b.conditionFares[condition]?.fare ?? 9999)
      );
    });
  }

  if (summaryEl) {
    if (list.length === 0) {
      summaryEl.textContent = 'No routes matched this search';
    } else if (list[0].isEstimate) {
      summaryEl.textContent = `Kenya-Wide Estimate · ~${list[0].distanceKm} km road distance`;
    } else if (list[0].isCommunityVerified) {
      summaryEl.textContent = `Community Verified route · ${formatConditionLabel(condition)}`;
    } else {
      summaryEl.textContent = `${list.length} route${list.length > 1 ? 's' : ''} found · ${formatConditionLabel(condition)}`;
    }
  }

  // Empty / Uncovered Fallback (only shown if both local matching and Nominatim fail, or filter hides all)
  if (list.length === 0) {
    const isFilterEmpty = results.length > 0;
    container.innerHTML = `
      <div class="empty-card">
        <img src="assets/logo-routes-kenya.jpg" alt="Routes Kenya buses" class="empty-brand-img" />
        <h3>${isFilterEmpty ? 'No routes match your active filter' : 'We could not locate that route yet'}</h3>
        <p class="muted">
          ${
            isFilterEmpty
              ? 'Try switching the filter back to All or clearing the Sacco filter.'
              : `We searched Waiyaki Way stages and Kenya-wide OpenStreetMap places for "${escapeHtml(fromText)} → ${escapeHtml(toText)}".`
          }
        </p>
        ${
          isFilterEmpty
            ? `<button type="button" class="btn btn-secondary" data-action="reset-filters">Reset Filters</button>`
            : `<button type="button" class="btn btn-primary" data-action="suggest-from-empty" data-from="${escapeHtml(fromText)}" data-to="${escapeHtml(toText)}">Suggest this route</button>`
        }
      </div>
    `;
    return;
  }

  container.innerHTML = list
    .map((card) => {
      const live = card.conditionFares[condition] || card.conditionFares.offPeak;
      const badgeClass = card.isEstimate
        ? 'badge-estimate'
        : card.isCommunityVerified || live.isVerified
        ? 'badge-verified'
        : 'badge-baseline';

      const transferLabel = card.isEstimate
        ? `~${card.durationMins} min drive`
        : card.isTransfer
        ? '1-Transfer'
        : 'Direct';

      const headerLeft = card.isBoda
        ? `<span class="boda-pill">BODA BODA</span>
           <span class="sacco-name">${escapeHtml(card.sacco)}</span>`
        : card.isEstimate
        ? `<span class="estimate-pill">Kenya-Wide Estimate</span>`
        : `<span class="route-num-badge">${escapeHtml(card.routeNumber)}</span>
           <span class="sacco-name">${escapeHtml(card.sacco)}</span>`;

      const upgradeCta = card.isEstimate
        ? `
          <div class="estimate-upgrade-bar">
            <button type="button" class="btn btn-upgrade" data-action="upgrade-estimate" data-card-id="${escapeHtml(card.id)}">
              Know the real fare? Log actual price
            </button>
          </div>
        `
        : '';

      return `
        <article class="route-card ${card.isBoda ? 'is-boda' : card.isEstimate ? 'is-estimate' : ''}" data-open-route="${escapeHtml(card.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(card.sacco)} route details">
          <div class="route-card-top">
            <div class="route-card-identity">
              ${headerLeft}
            </div>
            <div class="fare-pill" aria-label="Fare KES ${live.fare}">KES ${live.fare}</div>
          </div>

          <div class="route-card-badges">
            <span class="meta-badge ${badgeClass}">
              ${card.isEstimate ? `ESTIMATED · ~${card.distanceKm} km` : escapeHtml(live.freshnessLabel)}
            </span>
            ${renderTrendBadge(live)}
            <span class="meta-badge ${card.isTransfer ? 'badge-transfer' : 'badge-direct'}">
              ${escapeHtml(transferLabel)}
            </span>
            ${
              card.reliabilityTag && !card.isEstimate
                ? `<span class="meta-badge badge-neutral">${escapeHtml(card.reliabilityTag)}</span>`
                : ''
            }
          </div>

          <p class="route-landmark">
            <strong>Board:</strong> ${escapeHtml(card.boardingLandmark)}
          </p>

          <div class="route-card-foot">
            <span class="muted">Last matatu: <strong>${escapeHtml(card.lastMatatu)}</strong></span>
            <span class="open-hint">View stage &amp; map ›</span>
          </div>
          ${upgradeCta}
        </article>
      `;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Route Detail Screen
// ---------------------------------------------------------------------------
export function renderRouteDetail(routeCard, activeCondition) {
  const container = document.getElementById('detail-content');
  const saveBtn = document.getElementById('detail-save-btn');
  if (!container || !routeCard) return;

  const live = routeCard.conditionFares[activeCondition] || routeCard.conditionFares.offPeak;
  const saved = isRouteSaved(routeCard.id);

  if (saveBtn) {
    saveBtn.innerHTML = saved
      ? `<span>Saved</span>`
      : `<span>Save</span>`;
    saveBtn.classList.toggle('is-saved', saved);
  }

  const updateBtn = document.getElementById('detail-update-btn');
  if (updateBtn) {
    updateBtn.innerHTML = routeCard.isEstimate
      ? `<span>Log Fare</span>`
      : `<span>Update</span>`;
  }

  const badgeClass = routeCard.isEstimate
    ? 'badge-estimate'
    : routeCard.isCommunityVerified || live.isVerified
    ? 'badge-verified'
    : 'badge-baseline';

  const breakdownHtml = ['offPeak', 'peak', 'rain']
    .map((cond) => {
      const cf = routeCard.conditionFares[cond];
      const active = cond === activeCondition ? 'active' : '';
      return `
        <button type="button" class="fare-cond-card ${active}" data-detail-condition="${cond}">
          <span class="fare-cond-label">${formatConditionLabel(cond)}</span>
          <strong class="fare-cond-price">KES ${cf.fare}</strong>
          <span class="fare-cond-sub">${cf.isVerified ? 'Live median' : routeCard.isEstimate ? 'Est.' : 'Baseline'}</span>
        </button>
      `;
    })
    .join('');

  const stopsHtml = (routeCard.stops || [])
    .map((st) => {
      const dotClass =
        st.role === 'pickup'
          ? 'dot-pickup'
          : st.role === 'dropoff'
          ? 'dot-dropoff'
          : st.role === 'transfer'
          ? 'dot-transfer'
          : 'dot-stop';
      const roleTag =
        st.role === 'pickup'
          ? 'Board'
          : st.role === 'dropoff'
          ? 'Alight'
          : st.role === 'transfer'
          ? 'Transfer'
          : '';
      return `
        <li class="timeline-item">
          <span class="timeline-dot ${dotClass}" aria-hidden="true"></span>
          <span class="timeline-name">${escapeHtml(st.name)}</span>
          ${roleTag ? `<span class="timeline-tag">${roleTag}</span>` : ''}
        </li>
      `;
    })
    .join('');

  const estimateBanner = routeCard.isEstimate
    ? `
      <div class="upgrade-callout">
        <div>
          <strong>Kenya-Wide Distance Estimate (~${routeCard.distanceKm} km)</strong>
          <p class="muted">Calculated via ${routeCard.routingSource === 'osrm' ? 'OSRM road distance' : 'estimated road factor'} (${escapeHtml(routeCard.bandLabel || 'Kenya matatu band')}).</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="detail-upgrade-cta">
          Know the real fare? Log actual price
        </button>
      </div>
    `
    : '';

  container.innerHTML = `
    <section class="detail-hero-card">
      <div class="detail-hero-top">
        <div>
          <div class="route-card-identity">
            ${
              routeCard.isBoda
                ? `<span class="boda-pill">BODA BODA</span>
                   <span class="sacco-name">${escapeHtml(routeCard.sacco)}</span>`
                : routeCard.isEstimate
                ? `<span class="estimate-pill">Kenya-Wide Estimate</span>`
                : `<span class="route-num-badge">${escapeHtml(routeCard.routeNumber)}</span>
                   <span class="sacco-name">${escapeHtml(routeCard.sacco)}</span>`
            }
          </div>
          <h2 class="detail-trip-title">${escapeHtml(routeCard.fromName)} → ${escapeHtml(routeCard.toName)}</h2>
        </div>
        <div class="fare-pill fare-pill-lg" id="detail-hero-fare">KES ${live.fare}</div>
      </div>

      <div class="route-card-badges">
        <span class="meta-badge ${badgeClass}" id="detail-freshness-badge">
          ${routeCard.isEstimate ? `ESTIMATED · ~${routeCard.distanceKm} km` : escapeHtml(live.freshnessLabel)}
        </span>
        ${renderTrendBadge(live)}
        <span class="meta-badge ${routeCard.isTransfer ? 'badge-transfer' : 'badge-direct'}">
          ${routeCard.isTransfer ? '1-Transfer' : routeCard.isEstimate ? `~${routeCard.durationMins} min` : 'Direct'}
        </span>
        <span class="meta-badge badge-neutral" id="detail-active-cond-pill">${formatConditionLabel(activeCondition)}</span>
      </div>
    </section>

    ${estimateBanner}

    <section class="detail-section">
      <h3 class="section-heading">Live Fare Breakdown</h3>
      <p class="muted section-sub">Tap a condition to recalculate the live fare above.</p>
      <div class="fare-breakdown-grid">
        ${breakdownHtml}
      </div>
    </section>

    <section class="detail-section">
      <div class="board-here-callout">
        <span class="board-here-label">BOARD HERE (${routeCard.direction === 'outbound' ? 'RETURN / OUTBOUND' : 'INBOUND'})</span>
        <p class="board-here-text">${escapeHtml(routeCard.boardingLandmark)}</p>
        <div class="hours-row">
          <span>First matatu: <strong>${escapeHtml(routeCard.firstMatatu)}</strong></span>
          <span>Last matatu: <strong>${escapeHtml(routeCard.lastMatatu)}</strong></span>
        </div>
      </div>
    </section>

    <section class="detail-section">
      <h3 class="section-heading">Stage Map</h3>
      <div id="route-detail-map" class="route-map-container" aria-label="Interactive stage map"></div>
    </section>

    <section class="detail-section">
      <h3 class="section-heading">Stops Timeline (${routeCard.stops?.length || 0} stages)</h3>
      <ol class="stops-timeline">
        ${stopsHtml}
      </ol>
    </section>

    <section class="detail-section detail-flag-row">
      <button type="button" class="btn btn-secondary btn-block" id="detail-pin-vehicle-btn" style="margin-bottom:8px;">
        Pin Where This Vehicle Is on Map
      </button>
      <button type="button" class="btn-link-danger" id="open-flag-modal-btn">
        Flag stage or fare as outdated
      </button>
    </section>
  `;
}

// ---------------------------------------------------------------------------
// Saved Commutes Tab
// ---------------------------------------------------------------------------
export function renderSavedScreen(activeCondition) {
  const container = document.getElementById('saved-list');
  if (!container) return;
  const saved = getSavedRoutes();

  if (!saved.length) {
    container.innerHTML = `
      <div class="empty-card">
        <img src="assets/logo-routes-kenya.jpg" alt="Routes Kenya buses" class="empty-brand-img" />
        <h3>No saved commutes yet</h3>
        <p class="muted">Tap <strong>Save</strong> on any route detail screen to keep its stages, landmarks, and fares ready offline.</p>
        <button type="button" class="btn btn-primary" data-goto-tab="search">Find a Matatu</button>
      </div>
    `;
    return;
  }

  container.innerHTML = saved
    .map((card) => {
      const live = card.conditionFares?.[activeCondition] || card.conditionFares?.offPeak || { fare: '--', freshnessLabel: 'Saved' };
      return `
        <article class="saved-card">
          <div class="saved-card-main" data-open-saved="${escapeHtml(card.id)}" role="button" tabindex="0">
            <div class="route-card-top">
              <div class="route-card-identity">
                ${
                  card.isEstimate
                    ? `<span class="estimate-pill">Estimate</span>`
                    : `<span class="route-num-badge">${escapeHtml(card.routeNumber)}</span>
                       <span class="sacco-name">${escapeHtml(card.sacco)}</span>`
                }
              </div>
              <div class="fare-pill">KES ${live.fare}</div>
            </div>
            <p class="saved-trip-line"><strong>${escapeHtml(card.fromName)}</strong> → <strong>${escapeHtml(card.toName)}</strong></p>
            <p class="muted saved-landmark">${escapeHtml(card.boardingLandmark)}</p>
          </div>
          <div class="saved-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-open-saved="${escapeHtml(card.id)}">Open Route</button>
            <button type="button" class="btn btn-ghost-danger btn-sm" data-remove-saved="${escapeHtml(card.id)}">Remove</button>
          </div>
        </article>
      `;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Suggest Tab Pending Queue
// ---------------------------------------------------------------------------
export function renderSuggestionsList() {
  const container = document.getElementById('pending-suggestions-list');
  if (!container) return;
  const list = getSuggestions();
  if (!list.length) {
    container.innerHTML = `<p class="muted">No route suggestions submitted yet.</p>`;
    return;
  }
  container.innerHTML = list
    .map(
      (s) => `
        <div class="suggestion-item">
          <div class="suggestion-top">
            <strong>${escapeHtml(s.from)} → ${escapeHtml(s.to)}</strong>
            <span class="meta-badge badge-neutral">${escapeHtml(s.status)}</span>
          </div>
          <p class="muted">${escapeHtml(s.routeSacco || 'Matatu')} · Normal fare KES ${escapeHtml(s.normalFare || '--')}</p>
          ${s.landmark ? `<p class="muted">Board at: ${escapeHtml(s.landmark)}</p>` : ''}
        </div>
      `
    )
    .join('');
}

// ---------------------------------------------------------------------------
// Profile Tab
// ---------------------------------------------------------------------------
export function renderProfileScreen() {
  const profile = getProfile();
  const stats = getProfileStats();
  const stages = getStages();

  const nameInput = document.getElementById('profile-name-input');
  const homeSelect = document.getElementById('profile-home-select');
  const workSelect = document.getElementById('profile-work-select');

  if (nameInput) nameInput.value = profile.name || 'Commuter';

  const stageOptions = (selectedId) =>
    stages
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}" ${s.id === selectedId ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
      )
      .join('');

  if (homeSelect) homeSelect.innerHTML = stageOptions(profile.homeStageId);
  if (workSelect) workSelect.innerHTML = stageOptions(profile.workStageId);

  const statSaved = document.getElementById('stat-saved');
  const statReports = document.getElementById('stat-reports');
  const statSuggestions = document.getElementById('stat-suggestions');
  if (statSaved) statSaved.textContent = String(stats.savedCount);
  if (statReports) statReports.textContent = String(stats.reportCount);
  if (statSuggestions) statSuggestions.textContent = String(stats.suggestionCount);

  const feed = document.getElementById('profile-activity-feed');
  if (feed) {
    if (!profile.activity || !profile.activity.length) {
      feed.innerHTML = `<li class="muted">Your recent fare reports, saved commutes, and suggestions will appear here.</li>`;
    } else {
      feed.innerHTML = profile.activity
        .map(
          (a) => `
            <li class="activity-item">
              <span>${escapeHtml(a.text)}</span>
              <small class="muted">${formatTimeAgo(a.timestamp)}</small>
            </li>
          `
        )
        .join('');
    }
  }
}

// ---------------------------------------------------------------------------
// Settings Screen
// ---------------------------------------------------------------------------
export function renderSettingsScreen() {
  const settings = getSettings();

  document.querySelectorAll('[data-setting-theme]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.settingTheme === settings.theme);
  });
  document.querySelectorAll('[data-setting-condition]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.settingCondition === settings.defaultCondition);
  });
  document.querySelectorAll('[data-setting-sort]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.settingSort === settings.defaultSort);
  });

  const fareToggle = document.getElementById('setting-fare-alerts');
  const rainToggle = document.getElementById('setting-rain-alerts');
  if (fareToggle) fareToggle.checked = Boolean(settings.fareAlerts);
  if (rainToggle) rainToggle.checked = Boolean(settings.rainAlerts);
}

// ---------------------------------------------------------------------------
// Notifications Screen
// ---------------------------------------------------------------------------
export function renderNotificationsScreen(activeFilter = 'all') {
  const container = document.getElementById('notifications-list');
  if (!container) return;

  document.querySelectorAll('[data-notif-filter]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.notifFilter === activeFilter);
  });

  const all = getNotifications();
  const filtered =
    activeFilter === 'all' ? all : all.filter((n) => n.category === activeFilter);

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-card">
        <img src="assets/logo-routes-kenya.jpg" alt="Routes Kenya buses" class="empty-brand-img" />
        <h3>No notifications here</h3>
        <p class="muted">Fare updates, rain surge alerts, and saved commute reminders will show up here.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered
    .map(
      (n) => `
        <article class="notif-card ${n.read ? 'is-read' : 'is-unread'}">
          <div class="notif-main" data-open-notif="${escapeHtml(n.id)}" role="button" tabindex="0">
            <div class="notif-top">
              <span class="meta-badge badge-${escapeHtml(n.category)}">${escapeHtml(n.category)}</span>
              <small class="muted">${formatTimeAgo(n.timestamp)}</small>
            </div>
            <h4 class="notif-title">${escapeHtml(n.title)}</h4>
            <p class="muted notif-body">${escapeHtml(n.body)}</p>
            ${n.routeRef ? `<span class="open-hint">Tap to open route ›</span>` : ''}
          </div>
          <button type="button" class="notif-dismiss-btn" data-dismiss-notif="${escapeHtml(n.id)}" aria-label="Dismiss notification">✕</button>
        </article>
      `
    )
    .join('');
}

export function updateUnreadBadge(count) {
  const badge = document.getElementById('notif-unread-badge');
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count > 9 ? '9+' : String(count);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

// ---------------------------------------------------------------------------
// Pin Route Screen (Live Vehicle Pins)
// ---------------------------------------------------------------------------
export function populatePinStageSelect() {
  const select = document.getElementById('pin-stage-select');
  if (!select) return;
  const stages = getStages();
  select.innerHTML =
    `<option value="custom">Use Map / GPS Pin</option>` +
    stages
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.county || s.corridor)})</option>`
      )
      .join('');
}

export function renderVehiclePinsList(filterType = 'all') {
  const container = document.getElementById('vehicle-pins-list');
  const summaryEl = document.getElementById('pin-route-summary');
  if (!container) return [];

  document.querySelectorAll('[data-pin-filter]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.pinFilter === filterType);
  });

  const all = getVehiclePins();
  const filtered =
    filterType === 'all' ? all : all.filter((p) => p.vehicleType === filterType);

  if (summaryEl) {
    summaryEl.textContent = `${filtered.length} active vehicle pin${filtered.length === 1 ? '' : 's'} shown`;
  }

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-card">
        <img src="assets/logo-routes-kenya.jpg" alt="Routes Kenya buses" class="empty-brand-img" />
        <h3>No vehicle pins for this filter</h3>
        <p class="muted">Tap the map above or pick a stage to drop the first live vehicle pin.</p>
      </div>
    `;
    return filtered;
  }

  container.innerHTML = filtered
    .map((pin) => {
      const isBoda = pin.vehicleType === 'boda';
      return `
        <article class="pin-card ${isBoda ? 'is-boda' : 'is-matatu'}">
          <div class="pin-card-top">
            <div class="route-card-identity">
              <span class="${isBoda ? 'boda-pill' : 'route-num-badge'}">
                ${isBoda ? 'BODA' : 'MATATU'}
              </span>
              <strong>${escapeHtml(pin.routeLabel)}</strong>
            </div>
            <small class="muted">${formatTimeAgo(pin.timestamp)}</small>
          </div>
          <p class="pin-card-meta">
            <strong>${escapeHtml(pin.stageName)}</strong> · ${escapeHtml(pin.direction)}
          </p>
          <div class="route-card-badges">
            <span class="meta-badge badge-verified">${escapeHtml(pin.status)}</span>
            <span class="meta-badge badge-neutral">${pin.confirmations || 1} spotted</span>
          </div>
          <div class="pin-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-focus-pin="${escapeHtml(pin.id)}">Show on Map</button>
            <button type="button" class="btn btn-primary btn-sm" data-confirm-pin="${escapeHtml(pin.id)}">Confirm Spotted</button>
          </div>
        </article>
      `;
    })
    .join('');

  return filtered;
}

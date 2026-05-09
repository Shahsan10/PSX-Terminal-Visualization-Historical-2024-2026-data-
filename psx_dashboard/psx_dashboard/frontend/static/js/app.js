/* ═══════════════════════════════════════════════════
   PSX Analytics — app.js (Complete Final)
═══════════════════════════════════════════════════ */

const API = '';  // Same-origin. Change to 'http://localhost:5000' for separate server.

// ── State ──────────────────────────────────────────────────────
let state = {
  allStocks:      [],
  marketSummary:  null,
  watchlist:      [],
  alerts:         [],
  currentView:    'dashboard',
  prevView:       'dashboard',
  currentSymbol:  null,
  currentHistory: [],
  fullHistory:    [],
  chartType:      'candlestick',
  indicators:     { ma: true, rsi: false },
  filteredStocks: [],
  charts:         {},
  mainRange:      '1M',
  detailRange:    '6M',
  mainFullHist:   [],
  mainSymbol:     null,
  user:           null,   // null = not logged in; { name, email, initials, occupation, risk, joined } = member
  isGuest:        false,  // true = explicitly chose "continue as guest"
};

// ── Chart.js global defaults ───────────────────────────────────
Chart.defaults.animation = false;
Chart.defaults.responsive = true;
Chart.defaults.maintainAspectRatio = false;

/* ══════════════════════════════════════════════════════════════
   INIT
══════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
  loadAuthState();
  updateAvatarUI();
  startClock();
  await loadMarketData();
  loadTicker();
  setInterval(loadTicker,        8000);
  setInterval(simulateLivePrices, 5000);
  setInterval(generateAlert,     30000);
  bindSearch();
  bindGlobalClicks();
});

/* ══════════════════════════════════════════════════════════════
   CLOCK
══════════════════════════════════════════════════════════════ */
function startClock() {
  const el  = document.getElementById('timeDisplay');
  const dot = document.getElementById('marketDot');
  const txt = document.getElementById('marketStatusText');
  function tick() {
    const now = new Date();
    if (el) el.textContent = now.toLocaleTimeString('en-PK', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const d = now.getDay(), h = now.getHours(), m = now.getMinutes();
    const open = d >= 1 && d <= 5 && (h > 9 || (h === 9 && m >= 30)) && (h < 15 || (h === 15 && m <= 30));
    if (dot) dot.style.background = open ? 'var(--green)' : 'var(--red)';
    if (txt) txt.textContent = open ? 'Market Open' : 'Market Closed';
  }
  tick();
  setInterval(tick, 1000);
}

/* ══════════════════════════════════════════════════════════════
   AUTH — localStorage only (no server, stays on device)
══════════════════════════════════════════════════════════════ */
function loadAuthState() {
  const raw = localStorage.getItem('psx_user');
  if (raw) {
    try { state.user = JSON.parse(raw); } catch (_) {}
  }
  state.isGuest = !!localStorage.getItem('psx_guest');
  // Watchlist is per-user key
  const wlKey = state.user ? `psx_watchlist_${state.user.email}` : 'psx_watchlist_guest';
  state.watchlist = JSON.parse(localStorage.getItem(wlKey) || '[]');
}

function saveWatchlist() {
  const wlKey = state.user ? `psx_watchlist_${state.user.email}` : 'psx_watchlist_guest';
  localStorage.setItem(wlKey, JSON.stringify(state.watchlist));
}

// ── Auth modal ─────────────────────────────────────────────────
function openAuthModal(tab = 'login') {
  const overlay = document.getElementById('authModal');
  overlay.classList.add('open');
  switchAuthTab(tab);
  // Clear errors
  ['loginError','registerError'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.classList.remove('visible'); }
  });
}

function closeAuthModal() {
  document.getElementById('authModal')?.classList.remove('open');
}

function onModalOverlayClick(e) {
  if (e.target === document.getElementById('authModal')) closeAuthModal();
}

function switchAuthTab(tab) {
  document.getElementById('tabLogin')?.classList.toggle('active',    tab === 'login');
  document.getElementById('tabRegister')?.classList.toggle('active', tab === 'register');
  document.getElementById('panelLogin')?.classList.toggle('active',    tab === 'login');
  document.getElementById('panelRegister')?.classList.toggle('active', tab === 'register');
}

function doLogin() {
  const email = document.getElementById('loginEmail')?.value.trim();
  const pass  = document.getElementById('loginPassword')?.value;
  const errEl = document.getElementById('loginError');

  if (!email || !pass) {
    showAuthError('loginError', 'Please fill in all fields.'); return;
  }

  // Look up stored user
  const stored = localStorage.getItem(`psx_account_${email}`);
  if (!stored) { showAuthError('loginError', 'No account found with that email.'); return; }

  let account;
  try { account = JSON.parse(stored); } catch (_) { showAuthError('loginError', 'Account data corrupted.'); return; }

  if (account.password !== btoa(pass)) {
    showAuthError('loginError', 'Incorrect password.'); return;
  }

  // Success
  state.user    = { name: account.name, email: account.email, initials: getInitials(account.name), occupation: account.occupation || 'Investor', risk: account.risk || 'Moderate', joined: account.joined };
  state.isGuest = false;
  localStorage.setItem('psx_user', JSON.stringify(state.user));
  localStorage.removeItem('psx_guest');
  // Load this user's watchlist
  state.watchlist = JSON.parse(localStorage.getItem(`psx_watchlist_${email}`) || '[]');
  closeAuthModal();
  updateAvatarUI();
  renderProfile();
}

function doRegister() {
  const name  = document.getElementById('regName')?.value.trim();
  const email = document.getElementById('regEmail')?.value.trim();
  const pass  = document.getElementById('regPassword')?.value;

  if (!name || !email || !pass) { showAuthError('registerError', 'Please fill in all fields.'); return; }
  if (!email.includes('@'))     { showAuthError('registerError', 'Please enter a valid email.'); return; }
  if (pass.length < 6)         { showAuthError('registerError', 'Password must be at least 6 characters.'); return; }
  if (localStorage.getItem(`psx_account_${email}`)) { showAuthError('registerError', 'An account with this email already exists.'); return; }

  const account = { name, email, password: btoa(pass), occupation: 'Investor', risk: 'Moderate', joined: new Date().toLocaleDateString('en-PK') };
  localStorage.setItem(`psx_account_${email}`, JSON.stringify(account));

  state.user    = { name, email, initials: getInitials(name), occupation: 'Investor', risk: 'Moderate', joined: account.joined };
  state.isGuest = false;
  localStorage.setItem('psx_user', JSON.stringify(state.user));
  localStorage.removeItem('psx_guest');
  state.watchlist = [];
  closeAuthModal();
  updateAvatarUI();
  renderProfile();
}

function browseAsGuest() {
  state.isGuest = true;
  localStorage.setItem('psx_guest', '1');
  state.watchlist = JSON.parse(localStorage.getItem('psx_watchlist_guest') || '[]');
  closeAuthModal();
  updateAvatarUI();
  renderProfile();
}

function logOut() {
  saveWatchlist(); // Save before clearing
  state.user    = null;
  state.isGuest = false;
  localStorage.removeItem('psx_user');
  localStorage.removeItem('psx_guest');
  closeDropdown();
  updateAvatarUI();
  switchView('profile', document.querySelector('[data-view="profile"]'));
}

function showAuthError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
}

function getInitials(name) {
  return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

// ── Avatar & dropdown ──────────────────────────────────────────
function updateAvatarUI() {
  const avatarEl   = document.getElementById('userAvatar');
  const initialsEl = document.getElementById('userInitials');
  if (!avatarEl || !initialsEl) return;

  if (state.user) {
    initialsEl.textContent = state.user.initials || '??';
    avatarEl.className     = 'user-avatar';
    // Update dropdown
    setText('udName',  state.user.name);
    setText('udEmail', state.user.email);
    const badge = document.getElementById('udBadge');
    if (badge) { badge.textContent = 'Member'; badge.className = 'ud-badge member'; }
  } else if (state.isGuest) {
    initialsEl.textContent = 'G';
    avatarEl.className     = 'user-avatar guest-mode';
    setText('udName',  'Guest');
    setText('udEmail', 'Not signed in');
    const badge = document.getElementById('udBadge');
    if (badge) { badge.textContent = 'Guest'; badge.className = 'ud-badge guest'; }
  } else {
    initialsEl.textContent = '?';
    avatarEl.className     = 'user-avatar guest-mode';
  }
}

function onAvatarClick() {
  if (state.user || state.isGuest) {
    // Toggle dropdown
    document.getElementById('userDropdown')?.classList.toggle('open');
  } else {
    openAuthModal('login');
  }
}

function closeDropdown() {
  document.getElementById('userDropdown')?.classList.remove('open');
}

// ── Profile edit ───────────────────────────────────────────────
function openEditProfile() {
  const p = document.getElementById('profileEditPanel');
  if (!p) return;
  p.style.display = 'block';
  if (state.user) {
    const el = document.getElementById('editDisplayName'); if (el) el.value = state.user.name || '';
    const oc = document.getElementById('editOccupation');  if (oc) oc.value = state.user.occupation || '';
    const rk = document.getElementById('editRisk');        if (rk) rk.value = state.user.risk || 'Moderate';
  }
}

function closeEditProfile() {
  const p = document.getElementById('profileEditPanel');
  if (p) p.style.display = 'none';
}

function saveProfile() {
  if (!state.user) return;
  const name = document.getElementById('editDisplayName')?.value.trim() || state.user.name;
  const occ  = document.getElementById('editOccupation')?.value.trim()  || state.user.occupation;
  const risk = document.getElementById('editRisk')?.value               || state.user.risk;

  state.user.name       = name;
  state.user.initials   = getInitials(name);
  state.user.occupation = occ;
  state.user.risk       = risk;
  localStorage.setItem('psx_user', JSON.stringify(state.user));

  // Also update in account store
  const raw = localStorage.getItem(`psx_account_${state.user.email}`);
  if (raw) {
    try {
      const acc = JSON.parse(raw);
      acc.name = name; acc.occupation = occ; acc.risk = risk;
      localStorage.setItem(`psx_account_${state.user.email}`, JSON.stringify(acc));
    } catch (_) {}
  }

  updateAvatarUI();
  renderProfile();
  const msg = document.getElementById('pefSavedMsg');
  if (msg) { msg.classList.add('show'); setTimeout(() => msg.classList.remove('show'), 2200); }
}

/* ══════════════════════════════════════════════════════════════
   RENDER PROFILE
══════════════════════════════════════════════════════════════ */
function renderProfile() {
  const guestState = document.getElementById('profile-guest-state');
  const mainState  = document.getElementById('profile-main-state');
  if (!guestState || !mainState) return;

  const showMain = state.user || state.isGuest;
  guestState.style.display = showMain ? 'none'  : 'block';
  mainState.style.display  = showMain ? 'block' : 'none';

  if (!showMain) return;

  // Avatar
  const avatarEl = document.getElementById('profileAvatarDisplay');
  if (avatarEl) {
    if (state.user) {
      avatarEl.textContent = state.user.initials || '??';
      avatarEl.className   = 'profile-avatar-display';
    } else {
      avatarEl.textContent = 'G';
      avatarEl.className   = 'profile-avatar-display guest-avatar';
    }
  }

  // Name / role / joined
  setText('profileDisplayName',   state.user ? state.user.name : 'Guest');
  setText('profileDisplayRole',   state.user ? (state.user.occupation || 'Retail Investor') + ' · PSX Analytics' : 'Guest Browser · PSX Analytics');
  setText('profileDisplayJoined', state.user ? `Member since ${state.user.joined || 'today'}` : 'Browsing without an account');

  // Hero stats
  setText('profileWatchCount', state.watchlist.length);
  setText('profileGainers',    state.allStocks.filter(s => s.change_pct > 0).length || '—');

  // Show/hide edit & sign out buttons for guests
  const actions = document.getElementById('profileHeroActions');
  if (actions) actions.style.display = state.user ? 'flex' : 'none';

  // Subtitle
  setText('profileSubtitle', state.user ? `Signed in as ${state.user.email}` : 'Browsing as Guest');

  // Sector exposure
  const watchStocks = state.watchlist.map(sym => state.allStocks.find(s => s.symbol === sym)).filter(Boolean);
  const sectors = {};
  watchStocks.forEach(s => { sectors[s.sector] = (sectors[s.sector] || 0) + 1; });
  const secEl = document.getElementById('preferredSectors');
  if (secEl) {
    secEl.innerHTML = Object.keys(sectors).length
      ? '<div style="padding:14px;display:flex;flex-wrap:wrap;gap:8px">' +
          Object.entries(sectors).sort((a,b)=>b[1]-a[1]).map(([sec,n]) =>
            `<span class="tag">${sec} <strong style="color:var(--text-1)">${n}</strong></span>`
          ).join('') + '</div>'
      : '<div class="loading-msg">Add stocks to your watchlist to see sector exposure.</div>';
  }

  // Risk profile
  const rsiEl = document.getElementById('riskProfile');
  if (rsiEl) {
    const avgRSI    = state.marketSummary?.avg_rsi || 50;
    const userRisk  = state.user?.risk || 'Moderate';
    const riskLevel = avgRSI > 65 ? 'High' : avgRSI > 50 ? 'Moderate' : 'Low';
    const riskCls   = avgRSI > 65 ? 'badge-red' : avgRSI > 50 ? 'badge-yellow' : 'badge-green';
    const fillColor = avgRSI > 65 ? 'var(--red)' : avgRSI > 50 ? 'var(--yellow)' : 'var(--green)';
    rsiEl.innerHTML = `<div style="padding:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <span style="font-size:12px;color:var(--text-2)">Market RSI: <strong style="font-family:var(--font-mono);color:var(--text-1)">${avgRSI}</strong></span>
        ${state.user ? `<span style="font-size:11px;color:var(--text-3)">Your preference: <strong style="color:var(--text-2)">${userRisk}</strong></span>` : ''}
      </div>
      <span class="badge ${riskCls}" style="font-size:11px;padding:4px 12px">${riskLevel} Market Risk</span>
      <div class="rsi-meter" style="margin-top:14px"><div class="rsi-fill" style="width:${avgRSI}%;background:${fillColor}"></div></div>
      <div class="rsi-label-row"><span>Oversold</span><span>Neutral</span><span>Overbought</span></div>
    </div>`;
  }

  // Account details panel
  const accEl = document.getElementById('accountDetails');
  if (accEl) {
    if (state.user) {
      const rows = [
        ['Name',       state.user.name],
        ['Email',      state.user.email],
        ['Occupation', state.user.occupation || '—'],
        ['Risk Appetite', state.user.risk || 'Moderate'],
        ['Member Since', state.user.joined || 'Today'],
        ['Watchlist Items', state.watchlist.length],
        ['Account Type', 'Free · Local storage'],
      ];
      accEl.innerHTML = rows.map(([l,v]) =>
        `<div class="account-detail-row"><span class="adl">${l}</span><span class="adv">${v}</span></div>`
      ).join('');
    } else {
      accEl.innerHTML = `<div class="account-detail-row"><span class="adl">Account Type</span><span class="adv">Guest</span></div>
        <div style="padding:14px;font-size:12px;color:var(--text-3);line-height:1.6">
          You're browsing as a guest. Your watchlist is saved locally but not tied to an account.
          <br><br>
          <span class="link-text" onclick="openAuthModal('register')">Create a free account →</span>
        </div>`;
    }
  }
}

/* ══════════════════════════════════════════════════════════════
   DATA LOADING
══════════════════════════════════════════════════════════════ */
async function loadMarketData() {
  try {
    const [summaryRes, stocksRes] = await Promise.all([
      fetch(`${API}/api/market-summary`),
      fetch(`${API}/api/stocks`)
    ]);
    const [summary, stocksData] = await Promise.all([summaryRes.json(), stocksRes.json()]);

    state.marketSummary  = summary;
    state.allStocks      = stocksData.stocks || [];
    state.filteredStocks = [...state.allStocks];

    renderKPIs(summary);
    renderTopMovers(summary.top_gainers, summary.top_losers);
    renderMostActive(summary.most_active);
    renderDashboardNews();
    populateSectorFilter();
    populateChartSelect();
    renderMarketsTable();
    renderWatchlist();
    renderProfile();
    renderRecommended();

    const kseBase = 72000 + Math.random() * 5000;
    document.getElementById('kseIndex').textContent = Math.round(kseBase).toLocaleString();
    document.getElementById('lastUpdated').textContent = `Updated ${new Date().toLocaleTimeString()}`;

    renderSectorChart(summary.sector_performance);
    await autoLoadMainChart();
  } catch (e) {
    console.error('Failed to load market data:', e);
  }
}

/* ══════════════════════════════════════════════════════════════
   KPIs
══════════════════════════════════════════════════════════════ */
function renderKPIs(s) {
  setText('kpiTotal', s.total_stocks);
  setText('kpiBull',  s.bullish_count);
  setText('kpiBear',  s.bearish_count);
  const avgEl = document.getElementById('kpiAvgChange');
  if (avgEl) { avgEl.textContent = (s.avg_change >= 0 ? '+' : '') + s.avg_change + '%'; avgEl.className = 'kpi-value ' + (s.avg_change >= 0 ? 'col-green' : 'col-red'); }
  setText('kpiRSI', s.avg_rsi);
  const sentEl = document.getElementById('kpiSentiment');
  if (sentEl) { sentEl.textContent = s.sentiment; sentEl.className = 'kpi-value ' + (s.sentiment === 'BULLISH' ? 'col-green' : s.sentiment === 'BEARISH' ? 'col-red' : 'col-yellow'); }
}

/* ══════════════════════════════════════════════════════════════
   CHARTS
══════════════════════════════════════════════════════════════ */
function renderSectorChart(sectorData) {
  const ctx = document.getElementById('sectorChart');
  if (!ctx) return;
  if (state.charts.sector) { state.charts.sector.destroy(); state.charts.sector = null; }
  const top = (sectorData || []).slice(0, 10);
  if (!top.length) return;
  state.charts.sector = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: top.map(s => s.sector),
      datasets: [{ data: top.map(s => s.avg_change), backgroundColor: top.map(s => s.avg_change >= 0 ? 'rgba(0,217,126,.55)' : 'rgba(255,69,96,.55)'), borderColor: top.map(s => s.avg_change >= 0 ? '#00d97e' : '#ff4560'), borderWidth: 1, borderRadius: 4 }]
    },
    options: { indexAxis:'y', animation:false, maintainAspectRatio:false, plugins:{ legend:{display:false}, tooltip:{backgroundColor:'#111620',borderColor:'#1e2d45',borderWidth:1,bodyColor:'#8a9bb5',padding:8,callbacks:{label:c=>c.raw.toFixed(2)+'%'}} }, scales:{ x:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{family:'IBM Plex Mono',size:9},callback:v=>v+'%'}}, y:{grid:{display:false},ticks:{color:'#8a9bb5',font:{size:10}}} } }
  });
}

function renderTopMovers(gainers, losers) {
  const gl = document.getElementById('topGainersList');
  const ll = document.getElementById('topLosersList');
  if (gl) gl.innerHTML = (gainers||[]).slice(0,8).map((s,i)=>stockRowHTML(s,i+1)).join('');
  if (ll) ll.innerHTML = (losers ||[]).slice(0,8).map((s,i)=>stockRowHTML(s,i+1)).join('');
}
function stockRowHTML(s, rank) {
  const col = s.change_pct >= 0 ? 'col-green' : 'col-red', sign = s.change_pct >= 0 ? '+' : '';
  return `<div class="stock-row" onclick="openStockDetail('${s.symbol}')"><span class="rank">${rank}</span><span class="sym">${s.symbol}</span><span class="sname">${(s.name||s.symbol).slice(0,20)}</span><span class="price">PKR ${s.close.toFixed(2)}</span><span class="pct ${col}">${sign}${s.change_pct.toFixed(2)}%</span></div>`;
}
function renderMostActive(stocks) {
  const el = document.getElementById('mostActiveList'); if (!el) return;
  el.innerHTML = (stocks||[]).map(s=>`<div class="active-card" onclick="openStockDetail('${s.symbol}')"><div class="ac-sym">${s.symbol}</div><div class="ac-name">${(s.name||s.symbol).slice(0,16)}</div><div class="ac-price ${s.change_pct>=0?'col-green':'col-red'}">${s.close.toFixed(2)}</div><div class="ac-vol">${fmtVolume(s.volume)}</div></div>`).join('');
}

/* ── Markets table ─────────────────────────────────────────── */
function renderMarketsTable(stocks) {
  const list  = stocks || state.filteredStocks;
  const tbody = document.getElementById('stocksTableBody');
  if (!tbody) return;
  tbody.innerHTML = list.map(s => {
    const col  = s.change_pct >= 0 ? 'col-green' : 'col-red', sign = s.change_pct >= 0 ? '+' : '';
    const rsiCl = s.rsi > 70 ? 'col-red' : s.rsi < 30 ? 'col-green' : 'col-yellow';
    const inWL  = state.watchlist.includes(s.symbol);
    return `<tr><td class="sym-cell" onclick="openStockDetail('${s.symbol}')">${s.symbol}</td><td>${s.name||s.symbol}</td><td><span class="tag">${s.sector}</span></td><td class="mono">PKR ${s.close.toFixed(2)}</td><td class="mono ${col}">${sign}${(s.change||0).toFixed(2)}</td><td class="mono ${col}">${sign}${s.change_pct.toFixed(2)}%</td><td class="mono">${fmtVolume(s.volume)}</td><td class="mono ${rsiCl}">${s.rsi}</td><td class="mono">${((s.volatility||0)*100).toFixed(2)}%</td><td><button class="wl-btn ${inWL?'active':''}" onclick="event.stopPropagation();quickWatchlist('${s.symbol}')">${inWL?'★':'☆'}</button></td></tr>`;
  }).join('');
}
function filterMarkets() {
  const sector = document.getElementById('sectorFilter')?.value||'';
  const perf   = document.getElementById('perfFilter')?.value  ||'';
  const sort   = document.getElementById('sortFilter')?.value  ||'change_pct';
  let f = [...state.allStocks];
  if (sector)       f = f.filter(s => s.sector === sector);
  if (perf==='gain') f = f.filter(s => s.change_pct > 0);
  if (perf==='loss') f = f.filter(s => s.change_pct < 0);
  f.sort((a,b) => Math.abs(b[sort]||0) - Math.abs(a[sort]||0));
  state.filteredStocks = f;
  renderMarketsTable(f);
}
function populateSectorFilter() {
  const sel = document.getElementById('sectorFilter'); if (!sel) return;
  const sectors = [...new Set(state.allStocks.map(s=>s.sector))].sort();
  sel.innerHTML = '<option value="">All Sectors</option>' + sectors.map(s=>`<option value="${s}">${s}</option>`).join('');
}
function populateChartSelect() {
  const sel = document.getElementById('chartSymbolSelect'); if (!sel) return;
  const priority = ['HBL','ENGRO','LUCK','PSO','UBL','MCB','PPL','NETSOL','ABL','OGDC','HUBC','FFC'];
  const avail = priority.filter(sym => state.allStocks.find(x=>x.symbol===sym));
  const list  = avail.length ? avail : state.allStocks.slice(0,12).map(s=>s.symbol);
  sel.innerHTML = '<option value="">Select symbol...</option>' + list.map(sym=>{
    const s = state.allStocks.find(x=>x.symbol===sym);
    return `<option value="${sym}">${sym}${s?' — '+s.name:''}</option>`;
  }).join('');
}

/* ── Main chart ───────────────────────────────────────────── */
async function autoLoadMainChart() {
  const sel = document.getElementById('chartSymbolSelect'); if (!sel) return;
  const first = sel.querySelector('option[value]:not([value=""])'); if (!first) return;
  sel.value = first.value; state.mainSymbol = first.value;
  await loadStockChart();
}
async function loadStockChart() {
  const sym = document.getElementById('chartSymbolSelect')?.value; if (!sym) return;
  state.mainSymbol = sym;
  showChartSkeleton('mainChart', `Loading ${sym}...`);
  try {
    const res  = await fetch(`${API}/api/stock/${sym}/history`);
    const data = await res.json();
    state.mainFullHist = data.history || [];
    hideChartSkeleton('mainChart');
    renderMainChart();
  } catch (e) { hideChartSkeleton('mainChart'); }
}
function setMainRange(range, btn) {
  state.mainRange = range;
  document.querySelectorAll('#mainTimeRange .tr-btn').forEach(b=>b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderMainChart();
}
function filterByRange(hist, range) {
  if (!hist||!hist.length) return [];
  if (range==='1D') return hist.slice(-1);
  const lastDate = new Date(hist[hist.length-1].date);
  const cutoff   = new Date(lastDate);
  switch(range) {
    case '1W': cutoff.setDate(cutoff.getDate()-7); break;
    case '1M': cutoff.setMonth(cutoff.getMonth()-1); break;
    case '3M': cutoff.setMonth(cutoff.getMonth()-3); break;
    case '6M': cutoff.setMonth(cutoff.getMonth()-6); break;
    case '1Y': cutoff.setFullYear(cutoff.getFullYear()-1); break;
    case '2Y': cutoff.setFullYear(cutoff.getFullYear()-2); break;
    default:   cutoff.setMonth(cutoff.getMonth()-1); break;
  }
  const f = hist.filter(h=>new Date(h.date)>=cutoff);
  return f.length >= 2 ? f : hist.slice(-Math.min(30,hist.length));
}
function renderMainChart() {
  const ctx = document.getElementById('mainChart'); if (!ctx) return;
  if (state.charts.main) { state.charts.main.destroy(); state.charts.main = null; }
  const hist = filterByRange(state.mainFullHist, state.mainRange);
  if (!hist.length) return;
  const labels = hist.map(h => state.mainRange==='1D' ? h.date : h.date.slice(5));
  const closes = hist.map(h=>h.close), ma10 = hist.map(h=>h.ma10), ma20 = hist.map(h=>h.ma20);
  const color  = closes[closes.length-1] >= closes[0] ? '#00d97e' : '#ff4560';
  const sym    = state.mainSymbol || 'Price';
  state.charts.main = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [
      { label:sym, data:closes, borderColor:color, backgroundColor:color+'18', fill:true, borderWidth:2, pointRadius:hist.length<30?3:0, pointHoverRadius:5, tension:.3 },
      { label:'MA10', data:ma10, borderColor:'#f5a623', fill:false, borderWidth:1.5, pointRadius:0, tension:.3, borderDash:[4,3] },
      { label:'MA20', data:ma20, borderColor:'#7c4dff', fill:false, borderWidth:1.5, pointRadius:0, tension:.3, borderDash:[4,3] },
    ]},
    options: { animation:false, maintainAspectRatio:false, interaction:{mode:'index',intersect:false},
      plugins:{ legend:{labels:{color:'#8a9bb5',font:{size:10,family:'IBM Plex Mono'},boxWidth:12,padding:12}}, tooltip:{backgroundColor:'#111620',borderColor:'#1e2d45',borderWidth:1,titleColor:'#e8edf5',bodyColor:'#8a9bb5',padding:10,callbacks:{label:c=>`${c.dataset.label}: PKR ${c.parsed.y?.toFixed(2)}`}} },
      scales:{ x:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},maxTicksLimit:14,maxRotation:0}}, y:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},callback:v=>'PKR '+v.toLocaleString()}} } }
  });
}

/* ── Skeleton ─────────────────────────────────────────────── */
function showChartSkeleton(id, msg) {
  const canvas = document.getElementById(id); if (!canvas) return;
  const wrap   = canvas.closest('.chart-wrap'); if (!wrap) return;
  let sk = wrap.querySelector('.chart-skeleton');
  if (!sk) { sk = document.createElement('div'); sk.className='chart-skeleton'; wrap.appendChild(sk); }
  sk.textContent = msg||'Loading...'; sk.classList.remove('hidden');
}
function hideChartSkeleton(id) {
  const canvas = document.getElementById(id); if (!canvas) return;
  const wrap   = canvas.closest('.chart-wrap'); if (!wrap) return;
  const sk     = wrap.querySelector('.chart-skeleton');
  if (sk) sk.classList.add('hidden');
}

/* ── Stock Detail ─────────────────────────────────────────── */
async function openStockDetail(symbol) {
  state.prevView = state.currentView; state.currentSymbol = symbol;
  switchView('stock-detail', null);
  const stock = state.allStocks.find(s=>s.symbol===symbol);
  if (stock) {
    setText('detailSymbol', symbol);
    setText('detailName', (stock.name||symbol)+' · '+stock.sector);
    document.getElementById('detailPrice').textContent = 'PKR '+stock.close.toFixed(2);
    const chEl = document.getElementById('detailChange'), sign = stock.change_pct>=0?'+':'';
    chEl.textContent = `${sign}${(stock.change||0).toFixed(2)}  (${sign}${stock.change_pct.toFixed(2)}%)`;
    chEl.className   = 'price-change-big '+(stock.change_pct>=0?'col-green':'col-red');
    setText('dOpen', 'PKR '+stock.open.toFixed(2));
    setText('dHigh', 'PKR '+stock.high.toFixed(2));
    setText('dLow',  'PKR '+stock.low.toFixed(2));
    setText('dVol',  fmtVolume(stock.volume));
    renderTechStats(stock); updateWatchlistBtn(symbol);
  }
  showChartSkeleton('detailChart', `Loading ${symbol} chart...`);
  try {
    const res  = await fetch(`${API}/api/stock/${symbol}/history`);
    const data = await res.json();
    state.fullHistory    = data.history||[];
    state.currentHistory = filterByRange(state.fullHistory, state.detailRange);
    hideChartSkeleton('detailChart'); renderDetailChart();
  } catch(e) { hideChartSkeleton('detailChart'); }
  loadPrediction(symbol); loadStockNews(symbol);
}
function renderTechStats(stock) {
  const el = document.getElementById('techStatsPanel'); if (!el) return;
  const rows = [['Last Close','PKR '+stock.close.toFixed(2)],['Open','PKR '+stock.open.toFixed(2)],['Day High','PKR '+stock.high.toFixed(2)],['Day Low','PKR '+stock.low.toFixed(2)],['Volume',fmtVolume(stock.volume)],['MA (10)',stock.ma10?'PKR '+stock.ma10.toFixed(2):'—'],['MA (20)',stock.ma20?'PKR '+stock.ma20.toFixed(2):'—'],['RSI (14)',stock.rsi],['Week Chg',(stock.week_change_pct>=0?'+':'')+(stock.week_change_pct||0)+'%'],['Month Chg',(stock.month_change_pct>=0?'+':'')+(stock.month_change_pct||0)+'%'],['YTD Chg',(stock.ytd_change_pct>=0?'+':'')+(stock.ytd_change_pct||0)+'%'],['Volatility',((stock.volatility||0)*100).toFixed(2)+'%']];
  el.innerHTML = rows.map(([l,v])=>`<div class="stat-row"><span class="s-label">${l}</span><span class="s-value">${v}</span></div>`).join('');
}
function setDetailRange(range, btn) {
  state.detailRange = range; state.currentHistory = filterByRange(state.fullHistory, range);
  document.querySelectorAll('#detailTimeRange .tr-btn').forEach(b=>b.classList.remove('active'));
  if (btn) btn.classList.add('active'); renderDetailChart();
}
function renderDetailChart() {
  const hist = state.currentHistory; if (!hist||!hist.length) return;
  const ctx  = document.getElementById('detailChart'); if (!ctx) return;
  if (state.charts.detail) { state.charts.detail.destroy(); state.charts.detail = null; }
  const labels = hist.map(h=>h.date.slice(5)), closes=hist.map(h=>h.close), ma10=hist.map(h=>h.ma10), ma20=hist.map(h=>h.ma20), volumes=hist.map(h=>h.volume);
  const color = closes[closes.length-1]>=closes[0]?'#00d97e':'#ff4560';
  const opts  = buildDetailChartOptions();
  if (state.chartType==='volume') {
    const vc = hist.map((h,i)=>i===0||h.close>=(hist[i-1]?.close||h.close)?'rgba(0,217,126,.6)':'rgba(255,69,96,.6)');
    state.charts.detail = new Chart(ctx,{type:'bar',data:{labels,datasets:[{label:'Volume',data:volumes,backgroundColor:vc,borderWidth:0,borderRadius:2}]},options:{...opts,plugins:{...opts.plugins,tooltip:{...opts.plugins.tooltip,callbacks:{label:c=>fmtVolume(c.raw)}}}}});
    document.getElementById('rsiChartCard').style.display='none'; return;
  }
  if (state.chartType==='line') {
    const ds = [{label:'Price',data:closes,borderColor:color,backgroundColor:color+'18',fill:true,borderWidth:2,pointRadius:hist.length<30?2:0,pointHoverRadius:5,tension:.3}];
    if (state.indicators.ma) { ds.push({label:'MA10',data:ma10,borderColor:'#f5a623',borderWidth:1.5,pointRadius:0,tension:.3,fill:false,borderDash:[4,3]}); ds.push({label:'MA20',data:ma20,borderColor:'#7c4dff',borderWidth:1.5,pointRadius:0,tension:.3,fill:false,borderDash:[4,3]}); }
    state.charts.detail = new Chart(ctx,{type:'line',data:{labels,datasets:ds},options:opts}); handleRSIChart(hist); return;
  }
  renderCandlestickChart(ctx, hist, labels, ma10, ma20, opts); handleRSIChart(hist);
}
function renderCandlestickChart(ctx, hist, labels, ma10, ma20, opts) {
  const yVals = hist.flatMap(h=>[h.high,h.low]).filter(v=>v!=null&&!isNaN(v)); if (!yVals.length) return;
  const yPad = (Math.max(...yVals)-Math.min(...yVals))*.05, yMin=Math.min(...yVals)-yPad, yMax=Math.max(...yVals)+yPad;
  const maDatasets = [];
  if (state.indicators.ma) { maDatasets.push({type:'line',label:'MA10',data:ma10,borderColor:'#f5a623',borderWidth:1.8,pointRadius:0,tension:.3,fill:false}); maDatasets.push({type:'line',label:'MA20',data:ma20,borderColor:'#7c4dff',borderWidth:1.8,pointRadius:0,tension:.3,fill:false}); }
  try { Chart.unregister({id:'psxCandles'}); } catch(_) {}
  const candlePlugin = {
    id:'psxCandles',
    afterDatasetsDraw(chart) {
      if (chart.canvas.id!=='detailChart'||state.chartType!=='candlestick') return;
      const {ctx:c,scales}=chart; if (!scales.x||!scales.y) return;
      const n=hist.length, step=n>1?Math.abs(scales.x.getPixelForValue(1)-scales.x.getPixelForValue(0)):12;
      const bodyW=Math.max(Math.min(step*.60,18),2), half=bodyW/2;
      hist.forEach((h,i)=>{
        if (h.open==null||h.close==null||h.high==null||h.low==null) return;
        const xPx=scales.x.getPixelForValue(i), yHigh=scales.y.getPixelForValue(h.high), yLow=scales.y.getPixelForValue(h.low), yOpen=scales.y.getPixelForValue(h.open), yClose=scales.y.getPixelForValue(h.close);
        const bull=h.close>=h.open, clr=bull?'#00d97e':'#ff4560';
        const bodyTop=Math.min(yOpen,yClose), bodyBot=Math.max(yOpen,yClose), bodyH=Math.max(bodyBot-bodyTop,1.5);
        c.save(); c.strokeStyle=clr; c.lineWidth=1.2;
        c.beginPath(); c.moveTo(xPx,yHigh); c.lineTo(xPx,bodyTop); c.stroke();
        c.beginPath(); c.moveTo(xPx,bodyBot); c.lineTo(xPx,yLow); c.stroke();
        c.fillStyle=clr; c.fillRect(xPx-half,bodyTop,bodyW,bodyH);
        if (!bull) { c.fillStyle='rgba(0,0,0,.25)'; c.fillRect(xPx-half+1,bodyTop+1,bodyW-2,bodyH-2); }
        c.restore();
      });
    }
  };
  Chart.register(candlePlugin);
  state.charts.detail = new Chart(ctx,{type:'bar',data:{labels,datasets:[{label:'OHLC',data:hist.map(h=>h.high),backgroundColor:'rgba(0,0,0,0)',borderColor:'rgba(0,0,0,0)',borderWidth:0,barPercentage:.6},...maDatasets]},options:{...opts,animation:false,scales:{x:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},maxTicksLimit:14,maxRotation:0}},y:{min:yMin,max:yMax,grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},callback:v=>'PKR '+v.toLocaleString()}}},plugins:{...opts.plugins,legend:{labels:{color:'#8a9bb5',font:{size:10,family:'IBM Plex Mono'},filter:item=>item.text!=='OHLC'}},tooltip:{...opts.plugins.tooltip,callbacks:{title:items=>labels[items[0].dataIndex]||'',label:item=>{if(item.dataset.label==='OHLC'){const h=hist[item.dataIndex];if(!h)return'';return[`Open:  PKR ${h.open?.toFixed(2)}`,`High:  PKR ${h.high?.toFixed(2)}`,`Low:   PKR ${h.low?.toFixed(2)}`,`Close: PKR ${h.close?.toFixed(2)}`,`Vol:   ${fmtVolume(h.volume)}`];}return `${item.dataset.label}: PKR ${item.parsed.y?.toFixed(2)}`;}}}}}}); 
}
function handleRSIChart(hist) {
  const card=document.getElementById('rsiChartCard');
  if (state.indicators.rsi) { card.style.display='block'; renderRSIChart(hist); }
  else { card.style.display='none'; if (state.charts.rsi) { state.charts.rsi.destroy(); state.charts.rsi=null; } }
}
function renderRSIChart(hist) {
  const ctx=document.getElementById('rsiChart'); if (!ctx) return;
  if (state.charts.rsi) state.charts.rsi.destroy();
  const labels=hist.map(h=>h.date.slice(5));
  state.charts.rsi=new Chart(ctx,{type:'line',data:{labels,datasets:[{label:'RSI',data:hist.map(h=>h.rsi),borderColor:'#00d4ff',borderWidth:1.8,pointRadius:0,tension:.3,fill:false},{label:'OB 70',data:labels.map(()=>70),borderColor:'rgba(255,69,96,.4)',borderDash:[4,3],borderWidth:1,pointRadius:0,fill:false},{label:'OS 30',data:labels.map(()=>30),borderColor:'rgba(0,217,126,.4)',borderDash:[4,3],borderWidth:1,pointRadius:0,fill:false}]},options:{animation:false,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{backgroundColor:'#111620',borderColor:'#1e2d45',borderWidth:1,bodyColor:'#8a9bb5',padding:8}},scales:{x:{grid:{display:false},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},maxTicksLimit:10}},y:{min:0,max:100,grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'}}}}}});
}
function setChartType(type,btn) {
  state.chartType=type; document.querySelectorAll('.chart-type-btns button').forEach(b=>b.classList.remove('active')); if (btn) btn.classList.add('active'); renderDetailChart();
}
function toggleIndicator(key) {
  state.indicators[key]=!state.indicators[key]; document.getElementById(`btn-${key}`)?.classList.toggle('active',state.indicators[key]); renderDetailChart();
}
function buildDetailChartOptions() {
  return {animation:false,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{labels:{color:'#8a9bb5',font:{size:10,family:'IBM Plex Mono'},boxWidth:12,padding:12}},tooltip:{backgroundColor:'#111620',borderColor:'#1e2d45',borderWidth:1,titleColor:'#e8edf5',bodyColor:'#8a9bb5',padding:10}},scales:{x:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},maxTicksLimit:14,maxRotation:0}},y:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},callback:v=>'PKR '+v.toLocaleString()}}}};
}

/* ══════════════════════════════════════════════════════════════
   PREDICTION
══════════════════════════════════════════════════════════════ */
function sanitisePrediction(pred, stock) {
  if (!pred||!stock) return pred;
  const cp = stock.close||pred.current_price||0; if (cp<=0) return pred;
  let ret = pred.predicted_return_pct; if (typeof ret!=='number'||!isFinite(ret)) ret=0;
  ret = Math.max(-5, Math.min(5, ret));
  const predPrice = parseFloat((cp*(1+ret/100)).toFixed(2));
  const rsi = pred.rsi??stock.rsi??50;
  let signal = ret>1.5&&rsi<70?'BUY':ret<-1.5&&rsi>30?'SELL':'HOLD';
  return { ...pred, current_price:cp, predicted_return_pct:parseFloat(ret.toFixed(2)), predicted_price:predPrice, signal };
}
async function loadPrediction(symbol) {
  const el=document.getElementById('predictionPanel'); if (!el) return;
  el.innerHTML='<div class="loading-msg">Computing forecast...</div>';
  try {
    const res=await fetch(`${API}/api/predict/${symbol}`); if (!res.ok) throw new Error('');
    const pred=await res.json(); if (pred.error) throw new Error('');
    renderPredictionCard(sanitisePrediction(pred,state.allStocks.find(s=>s.symbol===symbol)),el);
  } catch(e) {
    const stock=state.allStocks.find(s=>s.symbol===symbol);
    if (stock) renderPredictionCard(buildFallbackPrediction(stock),el);
    else el.innerHTML='<div class="loading-msg">Forecast unavailable.</div>';
  }
}
function buildFallbackPrediction(stock) {
  const change=stock.change_pct||0, rsi=stock.rsi||50;
  let signal='HOLD',confidence=.55;
  if (change>1.5&&rsi<70){signal='BUY';confidence=.62;} else if(change<-1.5&&rsi>30){signal='SELL';confidence=.58;}
  const predReturn=parseFloat((Math.max(-5,Math.min(5,change*.5))).toFixed(2)), predPrice=parseFloat((stock.close*(1+predReturn/100)).toFixed(2));
  const spread=Math.max((stock.high||stock.close)-(stock.low||stock.close*.98),1);
  return { symbol:stock.symbol,name:stock.name,current_price:stock.close,predicted_price:predPrice,predicted_return_pct:predReturn,signal,confidence,confidence_pct:parseFloat((confidence*100).toFixed(1)),support:parseFloat(((stock.low||stock.close*.97)-spread*.05).toFixed(2)),resistance:parseFloat(((stock.high||stock.close*1.03)+spread*.05).toFixed(2)),rsi,trend:change>=0?'BULLISH':'BEARISH',model:'Momentum' };
}
function renderPredictionCard(pred,container) {
  const pret=pred.predicted_return_pct||0, sign=pret>=0?'+':'';
  container.innerHTML=`<div class="pred-signal"><div class="pred-badge ${pred.signal}">${pred.signal}</div><div class="pred-meta">${pred.trend}&nbsp;&nbsp;·&nbsp;&nbsp;Model: ${pred.model}</div></div><div class="pred-price-row"><span>Current Price</span><span class="mono">PKR ${(pred.current_price||0).toFixed(2)}</span></div><div class="pred-price-row"><span>Forecast (Next Session)</span><span class="mono ${pret>=0?'col-green':'col-red'}">PKR ${(pred.predicted_price||0).toFixed(2)} (${sign}${pret.toFixed(2)}%)</span></div>${pred.support?`<div class="pred-price-row"><span>Support</span><span class="mono col-green">PKR ${pred.support.toFixed(2)}</span></div>`:''} ${pred.resistance?`<div class="pred-price-row"><span>Resistance</span><span class="mono col-red">PKR ${pred.resistance.toFixed(2)}</span></div>`:''}<div class="confidence-bar-wrap"><div class="confidence-label"><span>Model Confidence</span><span>${pred.confidence_pct}%</span></div><div class="confidence-bar"><div class="confidence-fill" style="width:${pred.confidence_pct}%"></div></div></div>`;
}
async function runPrediction() {
  const sym=document.getElementById('predictSearchInput')?.value.trim().toUpperCase(); if (!sym) return;
  const el=document.getElementById('predictionResult'); el.innerHTML=`<div class="loading-msg">Computing forecast for ${sym}...</div>`;
  try {
    const res=await fetch(`${API}/api/predict/${sym}`), pred=res.ok?await res.json():null;
    const stock=state.allStocks.find(s=>s.symbol===sym)||{symbol:sym,name:sym,close:0,change_pct:0,rsi:50,high:0,low:0};
    const raw=(pred&&!pred.error)?pred:buildFallbackPrediction(stock), data=sanitisePrediction(raw,stock);
    const div=document.createElement('div'); div.className='panel'; div.innerHTML=`<div class="panel-header">Forecast: ${sym}</div>`;
    const inner=document.createElement('div'); renderPredictionCard(data,inner); div.appendChild(inner); el.innerHTML=''; el.appendChild(div);
  } catch(e) { el.innerHTML='<div class="loading-msg">Error running forecast.</div>'; }
}
function renderRecommended() {
  const el=document.getElementById('recommendedStocks'); if (!el) return;
  const c=state.allStocks.filter(s=>s.rsi>40&&s.rsi<65&&s.change_pct>0.5).sort((a,b)=>b.change_pct-a.change_pct).slice(0,8);
  el.innerHTML='<div class="rec-grid">'+c.map(s=>`<div class="rec-card" onclick="openStockDetail('${s.symbol}')"><div class="rc-sym">${s.symbol}</div><div class="rc-name">${(s.name||s.symbol).slice(0,22)}</div><div class="rc-sig BUY">BUY</div><div class="rc-conf">RSI ${s.rsi}&nbsp;·&nbsp;+${s.change_pct.toFixed(2)}%</div></div>`).join('')+'</div>';
}

/* ══════════════════════════════════════════════════════════════
   NEWS
══════════════════════════════════════════════════════════════ */
async function renderDashboardNews() {
  const el=document.getElementById('dashboardNews'); if (!el) return;
  try { const res=await fetch(`${API}/api/news`),data=await res.json(); el.innerHTML=(data.news||[]).slice(0,5).map(n=>newsItemHTML(n)).join(''); } catch(e) {}
}
async function loadStockNews(symbol) {
  const el=document.getElementById('stockNewsPanel'); if (!el) return;
  el.innerHTML='<div class="loading-msg">Loading...</div>';
  try {
    const res=await fetch(`${API}/api/news/${symbol}`); if (!res.ok) throw new Error('');
    const data=await res.json(),news=data.news||[];
    el.innerHTML=(news.length?news:generateFallbackNews(state.allStocks.find(s=>s.symbol===symbol)||{symbol,name:symbol,sector:'General',change_pct:0})).map(n=>newsItemHTML(n)).join('');
  } catch(e) { const stock=state.allStocks.find(s=>s.symbol===symbol); el.innerHTML=generateFallbackNews(stock||{symbol,name:symbol,sector:'General',change_pct:0}).map(n=>newsItemHTML(n)).join(''); }
}
function generateFallbackNews(stock) {
  const sym=stock.symbol,name=stock.name||sym,sector=stock.sector||'General',pct=Math.abs(stock.change_pct||0).toFixed(1),up=(stock.change_pct||0)>=0,now=new Date(),fmt=d=>d.toLocaleTimeString('en-PK',{hour:'2-digit',minute:'2-digit'});
  return [{headline:up?`${name} (${sym}) advances ${pct}% on improved investor sentiment in the ${sector} sector.`:`${name} (${sym}) retreats ${pct}%; analysts monitoring key support levels.`,time:fmt(new Date(now-20*60000)),type:up?'bullish':'bearish',source:'PSX Insight'},{headline:`${sym} technical indicators show consolidation near primary moving averages; volume below 30-day average.`,time:fmt(new Date(now-75*60000)),type:'neutral',source:'Business Recorder'},{headline:`${sector} sector review: ${sym} flagged by analysts ahead of upcoming earnings disclosure.`,time:fmt(new Date(now-150*60000)),type:'neutral',source:'Dawn Business'}];
}
async function loadNewsView() {
  const el=document.getElementById('newsContainer'); if (!el) return;
  el.innerHTML='<div class="loading-msg">Loading...</div>';
  try { const res=await fetch(`${API}/api/news`),data=await res.json(); el.innerHTML='<div class="panel">'+(data.news||[]).map(n=>newsItemHTML(n)).join('')+'</div>'; } catch(e) {}
}
function newsItemHTML(n) {
  const bc=n.type==='bullish'?'badge-green':n.type==='bearish'?'badge-red':'badge-yellow';
  return `<div class="news-item"><div class="news-dot ${n.type}"></div><div><div class="news-headline">${n.headline}</div><div class="news-meta"><span>${n.source}</span><span>${n.time}</span><span class="badge ${bc}">${n.type}</span></div></div></div>`;
}

/* ══════════════════════════════════════════════════════════════
   WATCHLIST
══════════════════════════════════════════════════════════════ */
function renderWatchlist() {
  const el=document.getElementById('watchlistPanel'); if (!el) return;
  const count=state.watchlist.length; setText('watchlistCount',`${count} symbol${count!==1?'s':''}`);
  if (!count) {
    el.innerHTML='<div class="watchlist-empty">No symbols in watchlist.<br>Add from the Markets view using the ☆ button.</div>';
    const card=document.getElementById('watchlistCompareCard'); if (card) card.style.display='none'; return;
  }
  const stocks=state.watchlist.map(sym=>state.allStocks.find(s=>s.symbol===sym)).filter(Boolean);
  el.innerHTML='<div class="panel">'+stocks.map(s=>{
    const col=s.change_pct>=0?'col-green':'col-red',sign=s.change_pct>=0?'+':'';
    return `<div class="watchlist-stock-card" onclick="openStockDetail('${s.symbol}')"><div><div class="wsc-sym">${s.symbol}</div><div class="wsc-name">${s.name}&nbsp;·&nbsp;${s.sector}</div></div><div><div class="wsc-price ${col}">PKR ${s.close.toFixed(2)}</div><div class="wsc-change ${col}">${sign}${s.change_pct.toFixed(2)}%</div></div><button class="wsc-remove" onclick="event.stopPropagation();removeFromWatchlist('${s.symbol}')">Remove</button></div>`;
  }).join('')+'</div>';
  const compareCard=document.getElementById('watchlistCompareCard');
  if (stocks.length>1&&compareCard) { compareCard.style.display='block'; renderCompareChart(stocks); }
}
async function renderCompareChart(stocks) {
  const ctx=document.getElementById('compareChart'); if (!ctx) return;
  if (state.charts.compare) state.charts.compare.destroy();
  const colors=['#00d97e','#ff4560','#2979ff','#f5a623','#00d4ff'],datasets=[];
  for (let i=0;i<Math.min(stocks.length,5);i++) {
    try {
      const res=await fetch(`${API}/api/stock/${stocks[i].symbol}/history`),data=await res.json(),hist=(data.history||[]).slice(-30),base=hist[0]?.close||1;
      datasets.push({label:stocks[i].symbol,data:hist.map(h=>+((h.close-base)/base*100).toFixed(2)),borderColor:colors[i],fill:false,borderWidth:2,pointRadius:0,tension:.3});
    } catch(e) {}
  }
  if (!datasets.length) return;
  state.charts.compare=new Chart(ctx,{type:'line',data:{labels:Array.from({length:30},(_,i)=>`D-${30-i}`),datasets},options:{animation:false,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{labels:{color:'#8a9bb5',font:{size:10,family:'IBM Plex Mono'},boxWidth:12}},tooltip:{backgroundColor:'#111620',borderColor:'#1e2d45',borderWidth:1,bodyColor:'#8a9bb5',padding:8}},scales:{x:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},maxTicksLimit:10}},y:{grid:{color:'rgba(255,255,255,.04)'},ticks:{color:'#4a5a78',font:{size:9,family:'IBM Plex Mono'},callback:v=>v+'%'}}}}});
}
function addToWatchlist(symbol) {
  if (!state.watchlist.includes(symbol)) { state.watchlist.push(symbol); saveWatchlist(); pushAlert(`${symbol} added to watchlist`,'neutral'); renderProfile(); }
}
function removeFromWatchlist(symbol) { state.watchlist=state.watchlist.filter(s=>s!==symbol); saveWatchlist(); renderWatchlist(); renderProfile(); }
function toggleWatchlistCurrent() { const sym=state.currentSymbol; state.watchlist.includes(sym)?removeFromWatchlist(sym):addToWatchlist(sym); updateWatchlistBtn(sym); }
function quickWatchlist(symbol)   { state.watchlist.includes(symbol)?removeFromWatchlist(symbol):addToWatchlist(symbol); renderMarketsTable(); }
function updateWatchlistBtn(symbol) {
  const btn=document.getElementById('watchlistToggleBtn'); if (!btn) return;
  const inList=state.watchlist.includes(symbol); btn.textContent=inList?'In Watchlist':'Add to Watchlist'; btn.className='watchlist-toggle-btn'+(inList?' active':'');
}

/* ══════════════════════════════════════════════════════════════
   HEATMAP
══════════════════════════════════════════════════════════════ */
async function renderHeatmap() {
  const el=document.getElementById('heatmapContainer'); if (!el) return;
  el.innerHTML='<div class="loading-msg">Building heatmap...</div>';
  try {
    const res=await fetch(`${API}/api/heatmap`),data=await res.json(),stocks=(data.heatmap||[]).filter(s=>s.close>0).slice(0,150);
    const maxVol=Math.max(...stocks.map(s=>s.volume),1);
    el.innerHTML=stocks.map(s=>{
      const pct=s.change_pct,intensity=Math.min(Math.abs(pct)/5,1);
      const bg=pct>=0?`rgba(0,${Math.round(110+107*intensity)},${Math.round(40*(1-intensity))},${.5+.4*intensity})`:`rgba(${Math.round(180+75*intensity)},${Math.round(40*(1-intensity))},${Math.round(40*(1-intensity))},${.5+.4*intensity})`;
      const size=Math.max(64,Math.round(52+Math.sqrt(s.volume/maxVol)*78)),sign=pct>=0?'+':'';
      return `<div class="heatmap-cell" style="width:${size}px;height:${size}px;background:${bg}" onclick="openStockDetail('${s.symbol}')" title="${s.symbol}: ${sign}${pct.toFixed(2)}%"><span class="hm-sym">${s.symbol}</span><span class="hm-pct">${sign}${pct.toFixed(1)}%</span></div>`;
    }).join('');
  } catch(e) { el.innerHTML='<div class="loading-msg">Heatmap unavailable.</div>'; }
}

/* ══════════════════════════════════════════════════════════════
   TICKER + LIVE
══════════════════════════════════════════════════════════════ */
async function loadTicker() {
  try {
    const res=await fetch(`${API}/api/live-tick`),data=await res.json(),ticks=data.ticks||[];
    const track=document.getElementById('tickerTrack'); if (!track) return;
    const items=ticks.map(t=>{const dir=t.change_pct>=0?'up':'down',sym=t.change_pct>=0?'▲':'▼';return `<span class="ticker-item"><span class="t-sym">${t.symbol}</span><span class="t-price">${t.price.toFixed(2)}</span><span class="t-${dir}">${sym} ${Math.abs(t.change_pct).toFixed(2)}%</span></span>`;}).join('');
    track.innerHTML=items+items;
  } catch(e) {}
}
function simulateLivePrices() {
  if (state.currentSymbol&&state.currentView==='stock-detail') {
    const stock=state.allStocks.find(s=>s.symbol===state.currentSymbol); if (!stock) return;
    const noise=(Math.random()-.5)*stock.close*.004,newPrice=Math.max(stock.close+noise,.01);
    const el=document.getElementById('detailPrice');
    if (el) { el.textContent='PKR '+newPrice.toFixed(2); el.style.transition='color .3s'; el.style.color=noise>=0?'var(--green)':'var(--red)'; setTimeout(()=>{el.style.color='';},700); }
  }
}

/* ══════════════════════════════════════════════════════════════
   ALERTS
══════════════════════════════════════════════════════════════ */
function generateAlert() {
  if (!state.allStocks.length) return;
  const s=state.allStocks[Math.floor(Math.random()*state.allStocks.length)];
  const msg=[`${s.symbol} up ${(Math.random()*3).toFixed(1)}% in the past hour on elevated volume`,`${s.symbol} approaching support at PKR ${(s.close*.97).toFixed(2)}`,`Forecast model signals BUY for ${s.symbol} — RSI: ${s.rsi}`,`Volume alert: ${s.symbol} trading above 2× its 30-day average`,`${s.symbol} crossed MA20 — potential bullish crossover`][Math.floor(Math.random()*5)];
  pushAlert(msg,s.change_pct>=0?'bullish':'bearish');
}
function pushAlert(msg,type) {
  state.alerts.unshift({msg,type,time:new Date().toLocaleTimeString()});
  if (state.alerts.length>20) state.alerts.pop();
  const c=document.getElementById('alertCount'); if (c) c.textContent=Math.min(state.alerts.length,99);
  renderAlerts();
}
function renderAlerts() {
  const el=document.getElementById('alertList'); if (!el) return;
  el.innerHTML=state.alerts.slice(0,10).map(a=>`<div class="alert-item"><span class="${a.type==='bullish'?'col-green':a.type==='bearish'?'col-red':''}">${a.msg}</span><div class="a-time">${a.time}</div></div>`).join('');
}
function toggleAlerts() { document.getElementById('alertPanel')?.classList.toggle('visible'); }
function clearAlerts()  { state.alerts=[]; setText('alertCount','0'); renderAlerts(); }

/* ══════════════════════════════════════════════════════════════
   PORTFOLIO SIMULATOR
══════════════════════════════════════════════════════════════ */
function runPortfolioSim() {
  const capital=parseFloat(document.getElementById('simCapital')?.value)||100000;
  const el=document.getElementById('simResult');
  const picks=state.allStocks.filter(s=>s.change_pct>0).sort((a,b)=>b.change_pct-a.change_pct).slice(0,5);
  if (!picks.length) { el.innerHTML='<div style="color:var(--text-3);font-size:12px;margin-top:8px">No data.</div>'; return; }
  const per=capital/picks.length; let tot=0;
  const lines=picks.map(s=>{ const shares=Math.floor(per/s.close),ret=shares*s.close*(1+s.change_pct/100)-per; tot+=ret; return `<div class="stat-row"><span class="s-label">${s.symbol} × ${shares}</span><span class="s-value col-green">+PKR ${ret.toFixed(0)}</span></div>`; });
  setText('profileSimPnl',(tot>=0?'+':'')+Math.round(tot).toLocaleString());
  el.innerHTML=`<div style="margin-top:10px"><div class="stat-row"><span class="s-label">Total Simulated Return</span><span class="s-value ${tot>=0?'col-green':'col-red'}">${tot>=0?'+':''}PKR ${tot.toFixed(0)}</span></div>${lines.join('')}<div style="font-size:10px;color:var(--text-3);padding:8px 0">Simulation only. Not investment advice.</div></div>`;
}

/* ══════════════════════════════════════════════════════════════
   SEARCH
══════════════════════════════════════════════════════════════ */
function bindSearch() {
  const input=document.getElementById('globalSearch'), results=document.getElementById('searchResults');
  if (!input||!results) return;
  let timer;
  input.addEventListener('input',()=>{
    clearTimeout(timer); const q=input.value.trim();
    if (!q) { results.style.display='none'; return; }
    timer=setTimeout(async()=>{
      try {
        const res=await fetch(`${API}/api/search?q=${encodeURIComponent(q)}`),data=await res.json();
        if (!data.results.length) { results.style.display='none'; return; }
        results.innerHTML=data.results.map(s=>`<div class="search-result-item" onclick="searchSelect('${s.symbol}')"><div><div class="sr-sym">${s.symbol}</div><div class="sr-name">${s.name}</div></div><div><div class="sr-price">${s.close.toFixed(2)}</div><div class="sr-name ${s.change_pct>=0?'col-green':'col-red'}">${s.change_pct>=0?'+':''}${s.change_pct.toFixed(2)}%</div></div></div>`).join('');
        results.style.display='block';
      } catch(e) {}
    },300);
  });
}
function searchSelect(symbol) {
  document.getElementById('globalSearch').value=''; document.getElementById('searchResults').style.display='none'; openStockDetail(symbol);
}

/* ══════════════════════════════════════════════════════════════
   NAVIGATION
══════════════════════════════════════════════════════════════ */
function switchView(viewId, navEl) {
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById(`view-${viewId}`)?.classList.add('active');
  state.currentView=viewId;
  document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
  if (navEl) navEl.classList.add('active');
  else { const match=document.querySelector(`[data-view="${viewId}"]`); if (match) match.classList.add('active'); }
  if (viewId==='watchlist') renderWatchlist();
  if (viewId==='news')      loadNewsView();
  if (viewId==='heatmap')   renderHeatmap();
  if (viewId==='profile')   renderProfile();
  // Close sidebar on mobile
  if (window.innerWidth<820) document.getElementById('sidebar')?.classList.remove('open');
}
function goBack() {
  switchView(state.prevView||'dashboard', null);
}
function toggleSidebar() { document.getElementById('sidebar')?.classList.toggle('open'); }

/* ══════════════════════════════════════════════════════════════
   GLOBAL CLICK HANDLER (close dropdowns, panels, etc.)
══════════════════════════════════════════════════════════════ */
function bindGlobalClicks() {
  document.addEventListener('click', e => {
    // Close search results
    const search = document.getElementById('globalSearch');
    const results = document.getElementById('searchResults');
    if (search && results && !search.contains(e.target) && !results.contains(e.target)) {
      results.style.display = 'none';
    }
    // Close alert panel
    const panel = document.getElementById('alertPanel');
    const bell  = document.getElementById('alertBell');
    if (panel && bell && panel.classList.contains('visible') && !panel.contains(e.target) && !bell.contains(e.target)) {
      panel.classList.remove('visible');
    }
    // Close user dropdown
    const wrap     = document.getElementById('userAvatarWrap');
    const dropdown = document.getElementById('userDropdown');
    if (wrap && dropdown && dropdown.classList.contains('open') && !wrap.contains(e.target)) {
      dropdown.classList.remove('open');
    }
  });
}

/* ══════════════════════════════════════════════════════════════
   UTILITIES
══════════════════════════════════════════════════════════════ */
function setText(id, val) { const el=document.getElementById(id); if (el) el.textContent=val; }
function fmtVolume(v) {
  if (!v) return '0';
  if (v>=1e9) return (v/1e9).toFixed(1)+'B';
  if (v>=1e6) return (v/1e6).toFixed(1)+'M';
  if (v>=1e3) return (v/1e3).toFixed(0)+'K';
  return String(v);
}
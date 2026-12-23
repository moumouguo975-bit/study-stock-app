import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { escapeHtml, httpGetJson, httpGetText, safeStorageGet, safeStorageSet, showToast } from './utils.js';
import { getOcrConfig, saveOcrConfig, fileBlobToBase64, extractTextWithOcr, testOcrEngine } from './ocr-web.js';
import { initPandaPet, getPandaConfig, setPandaVisible, openPandaConfigModal } from './panda-pet.js';
import { initSchedulePro, getCurrentTermWeek, getCoursesList, getExamsList, getTodayCoursesSummary, getUpcomingExamSummary, showSmartImportReviewModal, agentAddCourse, agentDeleteCourse, agentAddReminder, agentCompleteReminder, agentDeleteReminder } from './schedule-pro.js';
import { initMusicPro } from './music-pro.js';
import { initDictPro, wrapTappableEnglishWords, agentLookupAndSaveWord } from './dict-pro.js';

const NativeTools = registerPlugin('NativeTools');
const DAYS_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

// 内置股市行情配置（默认纯客户端直连东方财富/Yahoo实时拉取，不依赖公网 GitHub 仓库！）
const DIRECT_INDICES = [
  { symbol: '000001.SS', emSecId: '1.000001', name: '上证指数', region: 'A股' },
  { symbol: '399001.SZ', emSecId: '0.399001', name: '深证成指', region: 'A股' },
  { symbol: '399006.SZ', emSecId: '0.399006', name: '创业板指', region: 'A股' },
  { symbol: '000688.SS', emSecId: '1.000688', name: '科创50', region: 'A股' },
  { symbol: '^HSI', emSecId: '100.HSI', name: '恒生指数', region: '港股' },
  { symbol: '^HSTECH', emSecId: '124.HSTECH', name: '恒生科技', region: '港股' },
  { symbol: '^GSPC', emSecId: '100.SPX', name: '标普500', region: '美股' },
  { symbol: '^IXIC', emSecId: '100.NDX', name: '纳斯达克100', region: '美股' },
  { symbol: '^N225', emSecId: '100.N225', name: '日经225', region: '欧亚' },
  { symbol: '^GDAXI', emSecId: '100.GDAXI', name: '德国DAX', region: '欧亚' }
];
const DIRECT_STOCKS = [
  { symbol: '600519.SS', emSecId: '1.600519', name: '贵州茅台', market: 'A股' },
  { symbol: '300750.SZ', emSecId: '0.300750', name: '宁德时代', market: 'A股' },
  { symbol: '002594.SZ', emSecId: '0.002594', name: '比亚迪', market: 'A股' },
  { symbol: '688981.SS', emSecId: '1.688981', name: '中芯国际', market: 'A股' },
  { symbol: '0700.HK', emSecId: '116.00700', name: '腾讯控股', market: '港股' },
  { symbol: '9988.HK', emSecId: '116.09988', name: '阿里巴巴-W', market: '港股' },
  { symbol: '1810.HK', emSecId: '116.01810', name: '小米集团', market: '港股' },
  { symbol: 'NVDA', emSecId: '105.NVDA', name: '英伟达 NVIDIA', market: '美股' },
  { symbol: 'AAPL', emSecId: '105.AAPL', name: '苹果 Apple', market: '美股' },
  { symbol: 'MSFT', emSecId: '105.MSFT', name: '微软 MSFT', market: '美股' },
  { symbol: 'TSLA', emSecId: '105.TSLA', name: '特斯拉 TSLA', market: '美股' }
];

// ==================== 0. 个性化外观、提醒铃声、小熊猫开关与 OCR 设置 ====================
const FONT_MAP = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif',
  serif: '"Noto Serif SC", "Songti SC", Georgia, serif',
  mono: '"JetBrains Mono", Consolas, "Courier New", monospace',
  rounded: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", ui-rounded, sans-serif'
};

let appPrefs = safeStorageGet('app_prefs_v2', null) || {
  color: '#4f46e5', darkMode: 'system', glass: true, slideDwell: true,
  alarmTone: 'chime', fontFamily: 'system', fontSize: '14px'
};
const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function hexToSoftBg(hex) {
  const c = (hex || '#4f46e5').replace('#', '');
  return `rgba(${parseInt(c.slice(0, 2), 16) || 79}, ${parseInt(c.slice(2, 4), 16) || 70}, ${parseInt(c.slice(4, 6), 16) || 229}, 0.14)`;
}

function toggleOcrModeFields() {
  const mode = document.getElementById('umiEngineModeSelect')?.value || 'web';
  const webBox = document.getElementById('webOcrFields');
  const remBox = document.getElementById('umiRemoteFields');
  if (webBox) webBox.style.display = mode === 'web' ? 'block' : 'none';
  if (remBox) remBox.style.display = mode === 'remote' ? 'block' : 'none';
}

function syncOcrSettingsUI() {
  const cfg = getOcrConfig();
  const setV = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setV('umiEngineModeSelect', cfg.mode || 'web');
  setV('webOcrKeyInput', cfg.webApiKey || '');
  setV('webOcrEngineSelect', cfg.webEngine || '2');
  setV('umiServerUrlInput', cfg.serverUrl || 'http://192.168.1.100:1224');
  setV('umiParserSelect', cfg.parser || 'multi_para');
  setV('umiMaxPagesSelect', String(cfg.maxPages || 3));
  toggleOcrModeFields();
}

function saveOcrSettingsFromUI() {
  const rawUrl = (document.getElementById('umiServerUrlInput')?.value || '').trim().replace(/\/+$/, '');
  return saveOcrConfig({
    mode: document.getElementById('umiEngineModeSelect')?.value || 'web',
    webApiKey: (document.getElementById('webOcrKeyInput')?.value || '').trim(),
    webEngine: document.getElementById('webOcrEngineSelect')?.value || '2',
    serverUrl: rawUrl || 'http://192.168.1.100:1224',
    parser: document.getElementById('umiParserSelect')?.value || 'multi_para',
    maxPages: Number(document.getElementById('umiMaxPagesSelect')?.value || 3)
  });
}

function applyAppearance() {
  const root = document.documentElement;
  root.style.setProperty('--primary', appPrefs.color || '#4f46e5');
  root.style.setProperty('--primary-light', hexToSoftBg(appPrefs.color));
  root.style.setProperty('--app-font', FONT_MAP[appPrefs.fontFamily] || FONT_MAP.system);
  root.style.setProperty('--app-size', appPrefs.fontSize || '14px');

  const isDark = appPrefs.darkMode === 'dark' || (appPrefs.darkMode === 'system' && darkMediaQuery.matches);
  document.body.classList.toggle('dark-mode', isDark);
  document.body.classList.toggle('glass-mode', appPrefs.glass !== false);

  const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setC = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
  setV('customColorPicker', appPrefs.color || '#4f46e5');
  setV('darkModeSelect', appPrefs.darkMode || 'system');
  setC('glassModeToggle', appPrefs.glass !== false);
  setC('slideDwellToggle', appPrefs.slideDwell !== false);
  setV('alarmToneSelect', appPrefs.alarmTone || 'chime');
  setC('pandaVisibleToggle', getPandaConfig().visible !== false);
  setV('fontFamilySelect', appPrefs.fontFamily || 'system');
  setV('fontSizeSelect', appPrefs.fontSize || '14px');
  document.querySelectorAll('#colorSwatches .swatch').forEach(s => {
    s.classList.toggle('active', s.dataset.color.toLowerCase() === (appPrefs.color || '').toLowerCase());
  });
  syncOcrSettingsUI();
}

function savePrefs() {
  safeStorageSet('app_prefs_v2', appPrefs);
  applyAppearance();
}

darkMediaQuery.addEventListener?.('change', applyAppearance);
const settingsModal = document.getElementById('settingsModal');
document.getElementById('openSettingsBtn').addEventListener('click', () => { applyAppearance(); settingsModal.classList.add('open'); });
document.getElementById('closeSettingsBtn').addEventListener('click', () => { saveOcrSettingsFromUI(); settingsModal.classList.remove('open'); });
settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) { saveOcrSettingsFromUI(); settingsModal.classList.remove('open'); } });
document.querySelectorAll('#colorSwatches .swatch').forEach(s => s.addEventListener('click', () => { appPrefs.color = s.dataset.color; savePrefs(); }));
document.getElementById('customColorPicker').addEventListener('input', (e) => { appPrefs.color = e.target.value; savePrefs(); });
document.getElementById('darkModeSelect').addEventListener('change', (e) => { appPrefs.darkMode = e.target.value; savePrefs(); });
document.getElementById('glassModeToggle').addEventListener('change', (e) => { appPrefs.glass = e.target.checked; savePrefs(); });
document.getElementById('slideDwellToggle').addEventListener('change', (e) => { appPrefs.slideDwell = e.target.checked; savePrefs(); });
document.getElementById('alarmToneSelect').addEventListener('change', (e) => { appPrefs.alarmTone = e.target.value; savePrefs(); showToast('🔔 提醒铃声风格已更新'); });
document.getElementById('pandaVisibleToggle').addEventListener('change', (e) => {
  setPandaVisible(e.target.checked);
  showToast(e.target.checked ? '🐼 已显示小熊猫桌宠' : '已隐藏小熊猫桌宠');
});
document.getElementById('openPandaCfgFromSettingsBtn').addEventListener('click', () => {
  settingsModal.classList.remove('open');
  openPandaConfigModal();
});
document.getElementById('fontFamilySelect').addEventListener('change', (e) => { appPrefs.fontFamily = e.target.value; savePrefs(); });
document.getElementById('fontSizeSelect').addEventListener('change', (e) => { appPrefs.fontSize = e.target.value; savePrefs(); });
document.getElementById('umiEngineModeSelect').addEventListener('change', toggleOcrModeFields);

document.getElementById('saveUmiConfigBtn').addEventListener('click', () => {
  const cfg = saveOcrSettingsFromUI();
  const label = cfg.mode === 'web' ? `免费网页 OCR (Engine ${cfg.webEngine})` : (cfg.mode === 'local' ? '本机离线 OCR' : `远程 Umi-OCR (${cfg.serverUrl})`);
  document.getElementById('umiStatusHint').textContent = `✅ 已保存：${label}`;
  showToast('✅ OCR 配置已保存');
});

document.getElementById('testUmiConfigBtn').addEventListener('click', async () => {
  saveOcrSettingsFromUI();
  const hint = document.getElementById('umiStatusHint');
  hint.textContent = '🔌 正在测试当前 OCR 引擎...';
  try {
    const msg = await testOcrEngine({ NativeTools, isNative: Capacitor.isNativePlatform() });
    hint.textContent = msg;
    showToast('✅ OCR 引擎测试通过');
  } catch (e) {
    hint.textContent = `❌ 测试失败：${e.message}`;
    showToast('❌ OCR 测试失败');
  }
});

// ==================== 1. 60fps 1:1 跟手液态底栏导航 + 零掉帧轻量触控反馈 ====================
const bottomNav = document.getElementById('bottomNav');
const navIndicator = document.getElementById('navGlassIndicator');
const navBtns = Array.from(bottomNav.querySelectorAll('button'));
let currentTabIdx = 0;
let navHoverIdx = 0;
let navDragging = false;
let navPointerId = null;
let navDragRaf = 0;
let navPendingClientX = 0;

function updateNavIndicatorPosition(idx) {
  const tabW = bottomNav.clientWidth / navBtns.length;
  navIndicator.style.transform = `translate3d(${(idx * tabW).toFixed(2)}px, 0, 0) scale(1)`;
}

function setNavIndicatorDragX(clientX) {
  const rect = bottomNav.getBoundingClientRect();
  if (!rect.width) return;
  const tabW = rect.width / navBtns.length;
  const clampedX = Math.max(0, Math.min(rect.width - tabW, clientX - rect.left - tabW / 2));
  navIndicator.style.transform = `translate3d(${clampedX.toFixed(2)}px, 0, 0) scale(1.06)`;
  const idx = Math.floor(Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width)) * navBtns.length);
  if (idx !== navHoverIdx) {
    navHoverIdx = idx;
    navBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
    if (appPrefs.slideDwell !== false && navigator.vibrate) navigator.vibrate(8);
  }
}

function switchTabByIndex(idx, withHaptic = false, snapIndicator = true) {
  if (idx < 0 || idx >= navBtns.length) return;
  const changed = idx !== currentTabIdx;
  currentTabIdx = idx;
  navHoverIdx = idx;
  const targetBtn = navBtns[idx];
  navBtns.forEach(b => b.classList.remove('active'));
  targetBtn.classList.add('active');
  document.getElementById('headerTitle').textContent = targetBtn.dataset.title;
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${targetBtn.dataset.tab}`).classList.add('active');
  if (snapIndicator) updateNavIndicatorPosition(idx);
  if (changed && withHaptic && appPrefs.slideDwell !== false && navigator.vibrate) navigator.vibrate(10);
}

window.addEventListener('resize', () => { if (!navDragging) updateNavIndicatorPosition(currentTabIdx); });

// 统一 Pointer Events：拖拽期间只移动 GPU 液态胶囊，松手瞬间切换页面，彻底根治拖动掉帧不跟手！
bottomNav.addEventListener('pointerdown', (e) => {
  navDragging = true;
  navPointerId = e.pointerId;
  navPendingClientX = e.clientX;
  navIndicator.classList.add('dragging');
  try { bottomNav.setPointerCapture(e.pointerId); } catch {}
  setNavIndicatorDragX(e.clientX);
});
bottomNav.addEventListener('pointermove', (e) => {
  if (!navDragging || e.pointerId !== navPointerId) return;
  navPendingClientX = e.clientX;
  if (!navDragRaf) {
    navDragRaf = requestAnimationFrame(() => {
      navDragRaf = 0;
      if (navDragging) setNavIndicatorDragX(navPendingClientX);
    });
  }
});
function finishNavDrag(e) {
  if (!navDragging) return;
  if (e && navPointerId !== null && e.pointerId !== navPointerId) return;
  if (navDragRaf) { cancelAnimationFrame(navDragRaf); navDragRaf = 0; }
  navDragging = false;
  navPointerId = null;
  navIndicator.classList.remove('dragging');
  switchTabByIndex(navHoverIdx, false, true);
}
bottomNav.addEventListener('pointerup', finishNavDrag);
bottomNav.addEventListener('pointercancel', finishNavDrag);

// 轻量 GPU 按压反馈（绝不在 touchmove 同步调用 elementFromPoint 或临时开关 backdrop-filter，保证 60fps 丝滑）
const PRESS_SEL = 'button:not(#bottomNav button), .day-pill, .city-pill, .eq-pill, .ambient-btn, .idx-box, .hour-chip, .day-chip, .phrase-chip, .tt-course-block, .phonetic-btn';
let pressedEl = null;
function clearPressed() {
  if (pressedEl) { pressedEl.classList.remove('glass-touch-active'); pressedEl = null; }
}
document.addEventListener('pointerdown', (e) => {
  if (appPrefs.slideDwell === false) return;
  const el = e.target instanceof Element ? e.target.closest(PRESS_SEL) : null;
  if (!el || el.closest('#bottomNav, #pandaPet')) return;
  clearPressed();
  pressedEl = el;
  pressedEl.classList.add('glass-touch-active');
}, { passive: true });
document.addEventListener('pointerup', clearPressed, { passive: true });
document.addEventListener('pointercancel', clearPressed, { passive: true });
document.addEventListener('scroll', clearPressed, { capture: true, passive: true });

// ==================== 2. 双时区参考 + 双源天气（修复城市删除防误触 + 折叠预报） ====================
const DEVICE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
let savedCities = safeStorageGet('weather_cities_v3', []);
let dismissedAutoIds = safeStorageGet('dismissed_auto_cities_v1', []);
let activeCityId = localStorage.getItem('active_city_id_v3') || '';
let weatherCache = safeStorageGet('weather_cache_v1', {});
let deviceRefInfo = null, networkRefInfo = null;

const BUILTIN_CITIES = {
  '北京': [39.904, 116.407, 'Asia/Shanghai'], '上海': [31.230, 121.474, 'Asia/Shanghai'], '广州': [23.129, 113.264, 'Asia/Shanghai'],
  '深圳': [22.543, 114.058, 'Asia/Shanghai'], '杭州': [30.274, 120.155, 'Asia/Shanghai'], '成都': [30.573, 104.067, 'Asia/Shanghai'],
  '重庆': [29.563, 106.552, 'Asia/Shanghai'], '武汉': [30.593, 114.306, 'Asia/Shanghai'], '南京': [32.060, 118.797, 'Asia/Shanghai'],
  '西安': [34.342, 108.940, 'Asia/Shanghai'], '苏州': [31.299, 120.585, 'Asia/Shanghai'], '天津': [39.084, 117.201, 'Asia/Shanghai'],
  '长沙': [28.228, 112.939, 'Asia/Shanghai'], '郑州': [34.747, 113.625, 'Asia/Shanghai'], '青岛': [36.067, 120.383, 'Asia/Shanghai'],
  '厦门': [24.480, 118.089, 'Asia/Shanghai'], '香港': [22.319, 114.169, 'Asia/Hong_Kong'], '台北': [25.033, 121.565, 'Asia/Taipei'],
  '东京': [35.676, 139.650, 'Asia/Tokyo'], '首尔': [37.567, 126.978, 'Asia/Seoul'], '新加坡': [1.352, 103.820, 'Asia/Singapore'],
  '纽约': [40.713, -74.006, 'America/New_York'], '伦敦': [51.507, -0.128, 'Europe/London'], '悉尼': [-33.869, 151.209, 'Australia/Sydney']
};
const WMO_MAP = {
  0: ['☀️', '晴朗'], 1: ['🌤️', '晴间多云'], 2: ['⛅', '多云'], 3: ['☁️', '阴天'],
  45: ['🌫️', '有雾'], 48: ['🌫️', '冻雾'], 51: ['🌦️', '小毛雨'], 53: ['🌦️', '毛毛雨'], 55: ['🌧️', '浓毛雨'],
  61: ['🌧️', '小雨'], 63: ['🌧️', '中雨'], 65: ['🌧️', '大雨'], 71: ['❄️', '小雪'], 73: ['❄️', '中雪'], 75: ['❄️', '大雪'],
  80: ['🌦️', '阵雨'], 81: ['🌧️', '中阵雨'], 82: ['⛈️', '强阵雨'], 95: ['⛈️', '雷阵雨'], 96: ['⛈️', '雷暴'], 99: ['⛈️', '强雷暴']
};
function wmoDesc(code) { return WMO_MAP[code] || ['🌤️', '多云']; }
function wttrCodeToWmo(wc) {
  const c = Number(wc);
  if (c === 113) return 0; if (c === 116) return 2; if (c === 119 || c === 122) return 3;
  if (c === 143 || c === 248 || c === 260) return 45; if (c >= 176 && c <= 299) return 61;
  if (c >= 302 && c <= 314) return 63; if (c >= 317 && c <= 338) return 71;
  if (c >= 353 && c <= 359) return 80; if (c >= 386) return 95;
  return 2;
}
function saveCitiesState() {
  safeStorageSet('weather_cities_v3', savedCities);
  safeStorageSet('dismissed_auto_cities_v1', dismissedAutoIds);
  localStorage.setItem('active_city_id_v3', activeCityId);
}
function getActiveCity() { return savedCities.find(c => c.id === activeCityId) || savedCities[0]; }
function formatClockInTz(now, tz) {
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now); }
  catch { return now.toTimeString().slice(0, 8); }
}
function getCityLocalHour(tz) {
  try { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || DEVICE_TZ, hour12: false, hour: '2-digit' }).format(new Date())) % 24; }
  catch { return new Date().getHours(); }
}
function updateLiveClock() {
  const now = new Date(), city = getActiveCity(), tz = city?.timezone || DEVICE_TZ;
  try {
    const tStr = formatClockInTz(now, tz);
    document.getElementById('liveClock').textContent = tStr;
    const rc = document.getElementById('ringClock');
    if (rc) rc.textContent = tStr.slice(0, 5);
    document.getElementById('liveDate').textContent = new Intl.DateTimeFormat('zh-CN', { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(now);
    const tag = city?.kind === 'device' ? '📱 设备时区' : (city?.kind === 'network' ? '🌐 网络时区' : (city?.kind === 'synced' ? '📍 本地时区' : '🌍 自选地区'));
    document.getElementById('liveTzLabel').textContent = `${tag} · ${tz}`;
  } catch { document.getElementById('liveClock').textContent = now.toTimeString().slice(0, 8); }
  const dualBar = document.getElementById('dualTzBar');
  if (deviceRefInfo && networkRefInfo && deviceRefInfo.timezone !== networkRefInfo.timezone) {
    dualBar.classList.add('show');
    dualBar.innerHTML = `<span>📱 设备(${escapeHtml(deviceRefInfo.name)}): <strong>${formatClockInTz(now, deviceRefInfo.timezone)}</strong></span><span>🌐 网络(${escapeHtml(networkRefInfo.name)}): <strong>${formatClockInTz(now, networkRefInfo.timezone)}</strong></span>`;
  } else dualBar.classList.remove('show');
}
async function geocodeCitySmart(rawName) {
  const trimmed = (rawName || '').trim(), clean = trimmed.replace(/(省|市|特别行政区|自治区)$/, '');
  if (BUILTIN_CITIES[clean]) { const [lat, lon, timezone] = BUILTIN_CITIES[clean]; return { name: clean, lat, lon, timezone }; }
  try { const geo = await httpGetJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=1&language=zh&format=json`); const loc = geo?.results?.[0]; if (loc) return { name: loc.name || clean, lat: loc.latitude, lon: loc.longitude, timezone: loc.timezone || DEVICE_TZ }; } catch {}
  try { const nom = await httpGetJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&limit=1&accept-language=zh`); if (nom?.[0]?.lat) return { name: clean || trimmed, lat: Number(nom[0].lat), lon: Number(nom[0].lon), timezone: DEVICE_TZ }; } catch {}
  return null;
}
function renderCityTabs() {
  const bar = document.getElementById('cityTabs');
  if (!bar) return;
  bar.innerHTML = '';
  savedCities.forEach(c => {
    const pill = document.createElement('button');
    pill.className = 'city-pill' + (c.id === activeCityId ? ' active' : '');
    const icon = c.kind === 'device' ? '📱' : (c.kind === 'network' ? '🌐' : (c.kind === 'synced' ? '📍' : '🌍'));
    pill.innerHTML = `<span>${icon} ${escapeHtml(c.name)}</span>${savedCities.length > 1 && c.id === activeCityId ? '<span class="city-del-x" title="删除地区">×</span>' : ''}`;
    pill.onclick = (e) => {
      if (e.target.closest('.city-del-x')) {
        e.stopPropagation();
        if (confirm(`确定删除地区【${c.name}】吗？`)) {
          if ((c.id === 'auto_device' || c.id === 'auto_network') && !dismissedAutoIds.includes(c.id)) dismissedAutoIds.push(c.id);
          savedCities = savedCities.filter(x => x.id !== c.id);
          activeCityId = savedCities[0]?.id || '';
          saveCitiesState(); renderCityTabs(); updateLiveClock(); loadActiveCityWeather();
        }
        return;
      }
      if (c.id !== activeCityId) {
        activeCityId = c.id; saveCitiesState(); renderCityTabs(); updateLiveClock(); loadActiveCityWeather();
      }
    };
    bar.appendChild(pill);
  });
  const addBtn = document.createElement('button');
  addBtn.className = 'city-pill';
  addBtn.textContent = '+ 城市';
  addBtn.onclick = addNewCityDialog;
  bar.appendChild(addBtn);
}
async function addNewCityDialog() {
  const val = prompt('输入城市或地区名（如 成都、杭州、上海、东京、纽约）：');
  if (!val || !val.trim()) return;
  showToast(`🔍 正在查找「${val.trim()}」...`);
  const loc = await geocodeCitySmart(val.trim());
  if (!loc) return showToast('❌ 未找到该地区，请尝试城市简称');
  const newCity = { id: 'custom_' + Date.now(), kind: 'custom', ...loc };
  savedCities.push(newCity); activeCityId = newCity.id;
  saveCitiesState(); renderCityTabs(); updateLiveClock(); loadActiveCityWeather();
}
function buildSmartAdvice(cityObj, overrideLabel, temp, precip, code) {
  const city = cityObj || getActiveCity(); if (!city) return;
  const tips = [], label = overrideLabel || `${city.name}当前`, localHr = getCityLocalHour(city.timezone);
  if (temp != null && !isNaN(temp)) {
    if (precip >= 40 || (code >= 51 && code <= 99)) tips.push(`☔ ${label}降水概率 ${precip}%，外出记得带伞！`);
    if (temp <= 8) tips.push(`🧥 ${label}气温偏低 (${temp}°C)，注意穿厚外套防寒。`);
    else if (temp >= 29) tips.push(`🕶️ ${label}气温较高 (${temp}°C)，注意防晒补水。`);
    else tips.push(`🌤️ ${label}约 ${temp}°C，体感舒适，适合学习出行。`);
  } else tips.push(`🕒 ${city.name}当前约 ${localHr} 点，正在同步气象...`);

  if ((city.kind === 'device' || city.kind === 'synced') && !overrideLabel) {
    const now = new Date();
    const { currentWeek, todayCourses } = getTodayCoursesSummary();
    if (todayCourses.length) {
      const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const nextC = todayCourses.find(c => c.start >= hm);
      tips.push(nextC ? `📚 第${currentWeek}周今日 ${todayCourses.length} 节课，下节《${nextC.name}》(${nextC.start} ${nextC.room || ''})。` : `✅ 第${currentWeek}周今日 ${todayCourses.length} 节课已结束！`);
    }
    const upcoming = getUpcomingExamSummary()[0];
    if (upcoming) {
      const days = Math.ceil((new Date(upcoming.datetime).getTime() - Date.now()) / 86400000);
      if (days <= 7) tips.push(`🎯 距【${upcoming.name}】仅剩 ${days} 天，记得安排冲刺复习！`);
    }
  }
  document.getElementById('smartAdviceBox').innerHTML = `<strong>💡 ${escapeHtml(city.name)} · 智能建议</strong><br/>${tips.slice(0, 3).map(escapeHtml).join('<br/>')}`;
}
async function fetchWeatherFromOpenMeteo(city) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=8`;
  const w = await httpGetJson(url); if (!w?.current) throw new Error('Open-Meteo 无数据');
  const cur = w.current, hourly = w.hourly || {}, daily = w.daily || {};
  let startIdx = (hourly.time || []).findIndex(t => t.startsWith((cur.time || '').slice(0, 13))); if (startIdx < 0) startIdx = 0;
  const hours = [], days = [];
  for (let i = startIdx; i < Math.min(startIdx + 24, (hourly.time || []).length); i++) hours.push({ label: i === startIdx ? '现在' : hourly.time[i].slice(11, 16), temp: Math.round(hourly.temperature_2m[i]), code: hourly.weather_code[i], precip: hourly.precipitation_probability?.[i] ?? 0 });
  for (let i = 0; i < Math.min(8, (daily.time || []).length); i++) { const df = daily.time[i], dObj = new Date(df + 'T12:00:00'); days.push({ dateShort: df.slice(5), wk: i === 0 ? '今天' : (i === 1 ? '明天' : DAYS_LABEL[dObj.getDay()]), code: daily.weather_code[i], min: Math.round(daily.temperature_2m_min[i]), max: Math.round(daily.temperature_2m_max[i]), precip: daily.precipitation_probability_max?.[i] ?? 0 }); }
  return { timezone: w.timezone || city.timezone, temp: Math.round(cur.temperature_2m), feels: Math.round(cur.apparent_temperature), humidity: cur.relative_humidity_2m, code: cur.weather_code, precip: days[0]?.precip ?? 0, hours, days };
}
async function fetchWeatherFromWttr(city) {
  const w = await httpGetJson(`https://wttr.in/${city.lat},${city.lon}?format=j1&lang=zh`), cc = w?.current_condition?.[0];
  if (!cc) throw new Error('wttr.in 无数据');
  const hours = [], days = [];
  (w.weather || []).forEach((d, idx) => {
    const dObj = new Date(d.date + 'T12:00:00'), maxRain = Math.max(...(d.hourly || []).map(h => Number(h.chanceofrain || 0)), 0);
    days.push({ dateShort: (d.date || '').slice(5), wk: idx === 0 ? '今天' : (idx === 1 ? '明天' : DAYS_LABEL[dObj.getDay()]), code: wttrCodeToWmo(d.hourly?.[4]?.weatherCode || cc.weatherCode), min: Number(d.mintempC || 0), max: Number(d.maxtempC || 0), precip: maxRain });
    if (idx < 2) (d.hourly || []).forEach(h => hours.push({ label: `${String(Math.floor(Number(h.time || 0) / 100)).padStart(2, '0')}:00`, temp: Number(h.tempC || cc.temp_C), code: wttrCodeToWmo(h.weatherCode), precip: Number(h.chanceofrain || 0) }));
  });
  return { timezone: city.timezone, temp: Number(cc.temp_C), feels: Number(cc.FeelsLikeC || cc.temp_C), humidity: Number(cc.humidity || 50), code: wttrCodeToWmo(cc.weatherCode), precip: days[0]?.precip ?? 0, hours: hours.slice(0, 16), days };
}
function renderWeatherDataToUI(city, data) {
  const [ico, txt] = wmoDesc(data.code);
  document.getElementById('weatherTemp').textContent = `${ico} ${data.temp}°C`;
  document.getElementById('weatherDesc').textContent = `${city.name} · ${txt}`;
  document.getElementById('weatherDetail').textContent = `体感 ${data.feels}°C · 湿度 ${data.humidity}% · 降水 ${data.precip}%`;
  const hStrip = document.getElementById('hourlyStrip'); hStrip.innerHTML = '';
  (data.hours || []).forEach((h, i) => {
    const [hIco, hTxt] = wmoDesc(h.code), chip = document.createElement('div');
    chip.className = 'hour-chip' + (i === 0 ? ' selected' : '');
    chip.innerHTML = `<div style="opacity:0.85;">${h.label}</div><div style="font-size:16px; margin:2px 0;">${hIco}</div><div style="font-weight:700;">${h.temp}°</div><div style="opacity:0.8;">💧${h.precip}%</div>`;
    chip.onclick = () => { hStrip.querySelectorAll('.hour-chip').forEach(x => x.classList.remove('selected')); chip.classList.add('selected'); buildSmartAdvice(city, `${city.name} ${h.label} (${hTxt})`, h.temp, h.precip, h.code); };
    hStrip.appendChild(chip);
  });
  const dStrip = document.getElementById('dailyStrip'); dStrip.innerHTML = '';
  (data.days || []).forEach((d, i) => {
    const [dIco, dTxt] = wmoDesc(d.code), chip = document.createElement('div');
    chip.className = 'day-chip' + (i === 0 ? ' selected' : '');
    chip.innerHTML = `<div style="font-weight:600;">${d.wk} ${d.dateShort}</div><div style="font-size:17px; margin:2px 0;">${dIco}</div><div>${dTxt}</div><div style="font-weight:700; margin-top:2px;">${d.min}°~${d.max}°</div><div style="opacity:0.8;">💧${d.precip}%</div>`;
    chip.onclick = () => { dStrip.querySelectorAll('.day-chip').forEach(x => x.classList.remove('selected')); chip.classList.add('selected'); buildSmartAdvice(city, `${city.name} ${d.wk} (${d.dateShort} ${dTxt})`, Math.round((d.min + d.max) / 2), d.precip, d.code); };
    dStrip.appendChild(chip);
  });
  buildSmartAdvice(city, null, data.temp, data.precip, data.code);
}
async function loadActiveCityWeather() {
  const city = getActiveCity(); if (!city) return;
  const reqId = city.id;
  if (weatherCache[city.id]) renderWeatherDataToUI(city, weatherCache[city.id]);
  else { document.getElementById('weatherDesc').textContent = `同步 ${city.name} 天气...`; buildSmartAdvice(city, null, null, 0, 0); }
  let data = null;
  try { data = await fetchWeatherFromOpenMeteo(city); } catch { try { data = await fetchWeatherFromWttr(city); } catch {} }
  if (getActiveCity()?.id !== reqId) return;
  if (data) {
    if (data.timezone && city.kind === 'custom') { city.timezone = data.timezone; saveCitiesState(); updateLiveClock(); }
    weatherCache[city.id] = data; safeStorageSet('weather_cache_v1', weatherCache); renderWeatherDataToUI(city, data);
  } else if (!weatherCache[city.id]) { document.getElementById('weatherDesc').textContent = `${city.name} · 暂未联网`; buildSmartAdvice(city, null, null, 0, 0); }
}
async function detectDeviceAndNetworkZones(resetDismissed = false) {
  if (resetDismissed) dismissedAutoIds = [];
  let netLoc = null;
  try { const ip = await httpGetJson('https://get.geojs.io/v1/ip/geo.json'); if (ip?.latitude && ip?.longitude) netLoc = { name: ip.city || ip.region || '网络地区', lat: Number(ip.latitude), lon: Number(ip.longitude), timezone: ip.timezone || DEVICE_TZ }; } catch {}
  if (!netLoc) { try { const ip2 = await httpGetJson('https://ipwho.is/'); if (ip2?.success) netLoc = { name: ip2.city || ip2.region || '网络地区', lat: Number(ip2.latitude), lon: Number(ip2.longitude), timezone: ip2.timezone?.id || DEVICE_TZ }; } catch {} }
  networkRefInfo = netLoc;
  let devLoc = null;
  if (Capacitor.isNativePlatform()) {
    try {
      const gps = await NativeTools.getDeviceLocation();
      if (gps && gps.lat != null && gps.lon != null) {
        let cname = DEVICE_TZ.split('/').pop().replace(/_/g, ' ');
        try { const rev = await httpGetJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${gps.lat}&longitude=${gps.lon}&localityLanguage=zh`); const f = rev?.city || rev?.locality || rev?.principalSubdivision; if (f) cname = f.replace(/市$/, ''); } catch {}
        devLoc = { name: cname, lat: gps.lat, lon: gps.lon, timezone: DEVICE_TZ };
      }
    } catch {}
  }
  if (!devLoc) {
    if (netLoc && netLoc.timezone === DEVICE_TZ) devLoc = { ...netLoc };
    else if (/Shanghai|Chongqing|Beijing/i.test(DEVICE_TZ)) devLoc = { name: '北京', lat: 39.904, lon: 116.407, timezone: DEVICE_TZ };
    else { const found = await geocodeCitySmart(DEVICE_TZ.split('/').pop().replace(/_/g, ' ')); if (found) devLoc = { ...found, timezone: DEVICE_TZ }; }
  }
  if (!devLoc) devLoc = { name: '北京', lat: 39.904, lon: 116.407, timezone: DEVICE_TZ };
  deviceRefInfo = devLoc;
  const isMismatch = !!(networkRefInfo && networkRefInfo.timezone !== deviceRefInfo.timezone);
  const upsert = (id, data) => { if (dismissedAutoIds.includes(id)) return; const idx = savedCities.findIndex(c => c.id === id); if (idx >= 0) savedCities[idx] = { ...savedCities[idx], ...data, id }; else savedCities.unshift({ id, ...data }); };
  if (isMismatch) { upsert('auto_network', { kind: 'network', ...networkRefInfo }); upsert('auto_device', { kind: 'device', ...deviceRefInfo }); }
  else { savedCities = savedCities.filter(c => c.id !== 'auto_network'); upsert('auto_device', { kind: 'synced', ...deviceRefInfo }); }
  if (!savedCities.length) savedCities.push({ id: 'auto_device', kind: 'device', ...deviceRefInfo });
  if (!savedCities.some(c => c.id === activeCityId)) activeCityId = savedCities[0].id;
  saveCitiesState(); renderCityTabs(); updateLiveClock(); await loadActiveCityWeather();
}
document.getElementById('refreshWeatherBtn').addEventListener('click', async () => {
  showToast('🔄 正在双源刷新天气与时区...'); await detectDeviceAndNetworkZones(true); showToast('✅ 天气与建议已更新');
});
document.getElementById('toggleWeatherDetailBtn').addEventListener('click', (e) => {
  const wrap = document.getElementById('weatherDetailsWrap');
  if (!wrap) return;
  const collapsed = wrap.classList.toggle('collapsed');
  e.currentTarget.textContent = collapsed ? '▼ 预报' : '▲ 收起';
});

// ==================== 3. 现代化提醒与多铃声渐强响铃 + 贪睡引擎 ====================
let ringInterval = null, ringAudioCtx = null, currentRingMeta = { title: '', body: '' };
function startRingingOverlay(title, body) {
  currentRingMeta = { title: title || '智能提醒中', body: body || '设定的时间到了！' };
  document.getElementById('ringTitle').textContent = currentRingMeta.title;
  document.getElementById('ringBody').textContent = currentRingMeta.body;
  document.getElementById('ringingOverlay').classList.add('active');
  stopRingingSoundOnly();

  const tone = appPrefs.alarmTone || 'chime';
  if (tone === 'vibrate_only') {
    const vib = () => { if (navigator.vibrate) navigator.vibrate([400, 200, 400]); };
    vib(); ringInterval = setInterval(vib, 1400);
    return;
  }

  try {
    ringAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (ringAudioCtx.state === 'suspended') ringAudioCtx.resume();
    let step = 0;
    const playPattern = () => {
      if (!ringAudioCtx) return;
      step++;
      const vol = Math.min(0.65, 0.18 + step * 0.08); // 柔和渐强
      const notes = tone === 'piano'
        ? [523.25, 659.25, 783.99, 1046.5]
        : (tone === 'classic' ? [880, 1174.66, 880, 1318.5] : [659.25, 783.99, 987.77, 1318.5]);
      const wave = tone === 'classic' ? 'triangle' : 'sine';
      notes.forEach((freq, i) => {
        const osc = ringAudioCtx.createOscillator(), gain = ringAudioCtx.createGain();
        osc.type = wave; osc.frequency.value = freq;
        const t = ringAudioCtx.currentTime + i * 0.18;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(vol, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
        osc.connect(gain); gain.connect(ringAudioCtx.destination);
        osc.start(t); osc.stop(t + 0.34);
      });
      if (navigator.vibrate) navigator.vibrate([260, 140, 260]);
    };
    playPattern();
    ringInterval = setInterval(playPattern, 1500);
  } catch {}
}
function stopRingingSoundOnly() {
  if (ringInterval) { clearInterval(ringInterval); ringInterval = null; }
  if (ringAudioCtx) { try { ringAudioCtx.close(); } catch {} ringAudioCtx = null; }
  if (navigator.vibrate) navigator.vibrate(0);
}
function dismissRingOverlay() {
  stopRingingSoundOnly();
  document.getElementById('ringingOverlay').classList.remove('active');
}
async function snoozeRinging(mins) {
  const { title, body } = currentRingMeta;
  dismissRingOverlay();
  const atDate = new Date(Date.now() + mins * 60000);
  await scheduleAppReminder({ id: makeSafeNotifId(), title: `[贪睡] ${title}`, body, atDate, mode: 'alarm' });
  showToast(`💤 已设置 ${mins} 分钟后再次提醒`, 2400);
}
document.getElementById('stopRingBtn').addEventListener('click', dismissRingOverlay);
document.getElementById('snooze5Btn').addEventListener('click', () => snoozeRinging(5));
document.getElementById('snooze10Btn').addEventListener('click', () => snoozeRinging(10));

function makeSafeNotifId() { return Math.floor(Math.random() * 2000000000) + 1; }

async function initNotificationChannels() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.requestPermissions();
    await LocalNotifications.createChannel({ id: 'alarm_ring_v3', name: '课表与日程响铃闹钟', description: '响铃与震动', importance: 5, visibility: 1, vibration: true, sound: 'alarm_ring.wav' });
    await LocalNotifications.createChannel({ id: 'vibrate_channel_v3', name: '震动横幅提醒', description: '震动提醒', importance: 4, vibration: true });
    await LocalNotifications.createChannel({ id: 'normal_channel_v3', name: '普通通知', description: '常规通知', importance: 3, vibration: false });
    LocalNotifications.addListener('localNotificationReceived', (n) => { if (n.channelId === 'alarm_ring_v3') startRingingOverlay(n.title, n.body); });
    LocalNotifications.addListener('localNotificationActionPerformed', (a) => { if (a.notification?.channelId === 'alarm_ring_v3') startRingingOverlay(a.notification.title, a.notification.body); });
  } catch {}
}
async function syncToDeviceAlarm({ hour, minute, message, days }) {
  if (!Capacitor.isNativePlatform()) return showToast(`📱 系统闹钟（安卓端生效）：${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${message}`);
  try { await NativeTools.setSystemAlarm({ hour: Number(hour), minute: Number(minute), message: message || '学财助手闹钟', days: days || [], skipUi: false }); }
  catch (e) { showToast('❌ 写入系统闹钟失败：' + e.message); }
}
async function syncToDeviceCalendar({ title, location, description, startTimeMs, endTimeMs, rrule }) {
  if (!Capacitor.isNativePlatform()) return showToast(`📅 系统日历（安卓端生效）：${title}`);
  try { await NativeTools.addCalendarEvent({ title: title || '学习日程', location: location || '', description: description || '', startTimeMs, endTimeMs: endTimeMs || (startTimeMs + 3600000), rrule: rrule || '' }); }
  catch (e) { showToast('❌ 写入系统日历失败：' + e.message); }
}
async function scheduleAppReminder({ id, title, body, atDate, weeklyWeekday, hour, minute, mode }) {
  const isAlarm = mode === 'alarm' || mode === 'sys_alarm';
  const channelId = isAlarm ? 'alarm_ring_v3' : (mode === 'vibrate' ? 'vibrate_channel_v3' : 'normal_channel_v3');
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.requestPermissions(); if (perm.display !== 'granted') return;
      const schedule = weeklyWeekday !== undefined ? { on: { weekday: weeklyWeekday, hour, minute }, allowWhileIdle: true } : { at: atDate, allowWhileIdle: true };
      await LocalNotifications.schedule({ notifications: [{ id, title: (isAlarm ? '⏰ ' : '🔔 ') + title, body, channelId, schedule, sound: isAlarm ? 'alarm_ring.wav' : 'default' }] });
    } catch {}
  } else if (atDate) {
    const delay = atDate.getTime() - Date.now();
    if (delay > 0 && delay < 86400000) setTimeout(() => isAlarm ? startRingingOverlay(title, body) : showToast(`🔔 ${title}: ${body}`, 3500), delay);
  }
}
async function cancelReminder(id) { if (id && Capacitor.isNativePlatform()) { try { await LocalNotifications.cancel({ notifications: [{ id }] }); } catch {} } }

document.getElementById('testAlarmBtn').addEventListener('click', () => {
  const box = document.createElement('div');
  box.innerHTML = `
    <p class="sub-text" style="margin-bottom:10px;">支持现代渐强响铃 + 5/10分钟贪睡、手机系统底层闹钟与日历同步（杀后台不漏响）：</p>
    <button class="btn" id="tNow" style="width:100%; margin-bottom:8px;">🔔 立即预览现代毛玻璃响铃 & 贪睡</button>
    <button class="btn btn-outline" id="t5s" style="width:100%; margin-bottom:8px;">⏱️ 5 秒后延时提醒测试</button>
    <button class="btn btn-warn" id="tSys" style="width:100%; margin-bottom:8px;">📱 写入【系统时钟闹钟】(1分钟后)</button>
    <button class="btn btn-green" id="tCal" style="width:100%;">📅 写入【系统日历日程】(10分钟后)</button>
  `;
  box.querySelector('#tNow').onclick = () => { closeModal(); startRingingOverlay('🔔 现代智能提醒预览', '柔和渐强风铃 + 支持 5/10 分钟贪睡再响！'); };
  box.querySelector('#t5s').onclick = async () => { closeModal(); await scheduleAppReminder({ id: makeSafeNotifId(), title: '定时响铃测试', body: '5秒延时提醒正常触发！', atDate: new Date(Date.now() + 5000), mode: 'alarm' }); showToast('⏰ 5 秒后将触发响铃！'); };
  box.querySelector('#tSys').onclick = async () => { closeModal(); const d = new Date(Date.now() + 65000); await syncToDeviceAlarm({ hour: d.getHours(), minute: d.getMinutes(), message: '学财助手系统闹钟测试' }); };
  box.querySelector('#tCal').onclick = async () => { closeModal(); const s = Date.now() + 600000; await syncToDeviceCalendar({ title: '学财助手日程提醒测试', location: '自习室', description: '关App依然有效', startTimeMs: s, endTimeMs: s + 1800000 }); };
  openModal('⏰ 现代提醒体验与设备同步', box);
});

// ==================== 4. 通用弹窗 & 网页 OCR 识别桥接 ====================
const modal = document.getElementById('modal');
const modalTitle = document.getElementById('modalTitle');
const modalContent = document.getElementById('modalContent');
function openModal(title, htmlOrNode) {
  modalTitle.textContent = title;
  modalContent.innerHTML = '';
  if (typeof htmlOrNode === 'string') modalContent.innerHTML = htmlOrNode;
  else modalContent.appendChild(htmlOrNode);
  modal.classList.add('open');
}
function closeModal() { modal.classList.remove('open'); }
document.getElementById('closeModalBtn').addEventListener('click', closeModal);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

function showOcrErrorModal(errMsg) {
  const box = document.createElement('div');
  box.innerHTML = `<p class="sub-text" style="color:#dc2626; font-size:13px; margin-bottom:10px;">OCR 识别失败：${escapeHtml(errMsg)}</p><div class="sub-text" style="padding:10px; background:var(--card-sub); border-radius:8px; border:1px solid var(--border); margin-bottom:10px;">如免费公共 Key 偶尔繁忙，可在设置里免费领取个人专属 Key（2.5万次/月，仅存本地），或切换 Engine 3 / 本机离线模式。</div><button class="btn" id="openOcrCfgErr" style="width:100%;">⚙️ 打开 OCR 设置</button>`;
  box.querySelector('#openOcrCfgErr').onclick = () => { closeModal(); applyAppearance(); settingsModal.classList.add('open'); };
  openModal('🧠 OCR 识别提示', box);
}

async function runSmartRecognizeFromLocalFile(fileRecord) {
  openModal('🧠 网页 OCR 识别中...', '<div id="ocrProgTip" style="text-align:center; padding:24px;">🌐 正在识别图片/文档中的课表与日程...</div>');
  try {
    const text = await extractTextWithOcr(fileRecord, {
      NativeTools, isNative: Capacitor.isNativePlatform(),
      onProgress: (m) => { const el = document.getElementById('ocrProgTip'); if (el) el.textContent = m; }
    });
    showSmartImportReviewModal(text, 'OCR 识别结果批量导入');
  } catch (e) { showOcrErrorModal(e.message); }
}

let pendingWebOcrCallback = null;
document.getElementById('fallbackOcrFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file || !pendingWebOcrCallback) return;
  const cb = pendingWebOcrCallback; pendingWebOcrCallback = null;
  if (file.type.startsWith('text/')) cb({ textContent: await file.text() });
  else cb({ rawBase64: await fileBlobToBase64(file) });
});
async function triggerWebOcrPick(onFileReady) {
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await NativeTools.pickFiles({ accept: '*/*', multiple: false });
      if (res.files?.[0]) await onFileReady(res.files[0]);
    } else {
      pendingWebOcrCallback = onFileReady;
      document.getElementById('fallbackOcrFileInput').click();
    }
  } catch (e) { if (!String(e.message).includes('取消')) showToast('❌ 选择失败：' + e.message); }
}
async function pickAndSmartRecognize() {
  await triggerWebOcrPick(runSmartRecognizeFromLocalFile);
}
document.getElementById('quickConfigUmiBtn').addEventListener('click', () => { applyAppearance(); settingsModal.classList.add('open'); });

// ==================== 5. 图文资料库（修复缩略图存储溢出 + 笔记英文单击查词） ====================
let localFiles = safeStorageGet('files_meta_v3', []);
function saveFilesMeta() {
  if (!safeStorageSet('files_meta_v3', localFiles)) {
    showToast('⚠️ 浏览器本地存储空间不足，请清理旧图片或使用安卓客户端', 3000);
  }
  renderFiles();
}
function compressImageFileToThumb(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 720 / Math.max(img.width, img.height, 1));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}
function renderFiles() {
  const filter = document.getElementById('fileFilter').value;
  const items = localFiles.filter(f => filter === 'all' || f.category === filter);
  const list = document.getElementById('fileList');
  if (!items.length) { list.innerHTML = '<div class="sub-text" style="text-align:center; padding:16px;">暂无资料 📂</div>'; return; }
  list.innerHTML = '';
  items.forEach(f => {
    const srcUrl = f.localPath ? Capacitor.convertFileSrc(f.localPath) : (f.dataUrl || '');
    const div = document.createElement('div');
    div.className = 'item-row';
    const leftHtml = f.category === 'image' && srcUrl ? `<img src="${srcUrl}" class="thumb" />` : `<div style="font-size:26px; width:46px; text-align:center;">${f.category === 'text' ? '📝' : '📄'}</div>`;
    div.innerHTML = `<div style="display:flex; gap:10px; align-items:center; flex:1; cursor:pointer; min-width:0;" class="open-trigger">${leftHtml}<div style="min-width:0;"><div style="font-weight:600; word-break:break-all;">${escapeHtml(f.name)}</div><div class="sub-text"><span class="badge badge-fmt">${escapeHtml(f.format || 'FILE')}</span> ${(f.size / 1024).toFixed(1)} KB</div></div></div><div style="display:flex; flex-direction:column; gap:4px; flex-shrink:0;"><button class="btn btn-xs btn-green ocr-btn">🧠 OCR</button><button class="btn btn-xs btn-danger del-btn">删除</button></div>`;
    div.querySelector('.open-trigger').onclick = () => {
      if (f.category === 'image') {
        openModal(f.name, `<img src="${srcUrl}" style="width:100%; border-radius:10px; margin-bottom:10px;" /><button class="btn btn-green" style="width:100%;" id="mOcr">🧠 OCR 识别图中课表/日程</button>`);
        document.getElementById('mOcr').onclick = () => runSmartRecognizeFromLocalFile(f);
      } else if (f.textContent !== undefined) {
        // 文字笔记内嵌全局点词查词！
        openModal(f.name, `<div class="sub-text" style="margin-bottom:6px;">💡 单击笔记中任意英文单词可弹出悬浮释义卡</div><div style="white-space:pre-wrap; font-size:13.5px; line-height:1.8;">${wrapTappableEnglishWords(f.textContent)}</div>`);
      } else {
        openModal(f.name, `<p class="sub-text">格式：${escapeHtml(f.format)} ｜ ${(f.size / 1024).toFixed(1)} KB</p><button class="btn btn-green" style="width:100%;" id="mDocOcr">🧠 提取文字并解析</button>`);
        document.getElementById('mDocOcr').onclick = () => runSmartRecognizeFromLocalFile(f);
      }
    };
    div.querySelector('.ocr-btn').onclick = () => runSmartRecognizeFromLocalFile(f);
    div.querySelector('.del-btn').onclick = async () => {
      if (Capacitor.isNativePlatform() && f.localPath) { try { await NativeTools.deleteLocalFile({ localPath: f.localPath }); } catch {} }
      localFiles = localFiles.filter(x => x.id !== f.id); saveFilesMeta();
    };
    list.appendChild(div);
  });
}
document.getElementById('nativeImportFileBtn').addEventListener('click', async () => {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeTools.pickFiles({ accept: '*/*', multiple: true });
      for (const f of (res.files || [])) {
        let category = 'doc';
        if ((f.mime || '').startsWith('image/') || /^(JPG|JPEG|PNG|WEBP|GIF|BMP)$/i.test(f.format)) category = 'image';
        else if ((f.mime || '').startsWith('text/') || /^(TXT|MD|CSV)$/i.test(f.format)) category = 'text';
        localFiles.unshift({ id: Date.now() + Math.random(), ...f, category, createdAt: Date.now() });
      }
      saveFilesMeta();
    } catch (e) { if (!String(e.message).includes('取消')) showToast('❌ 导入失败：' + e.message); }
  } else document.getElementById('fallbackFileInput').click();
});
document.getElementById('fallbackFileInput').addEventListener('change', async (e) => {
  for (const file of e.target.files) {
    const ext = (file.name.split('.').pop() || 'FILE').toUpperCase();
    const isImg = file.type.startsWith('image/');
    const isTxt = file.type.startsWith('text/') || /^(TXT|MD|CSV)$/.test(ext);
    const dataUrl = isImg ? await compressImageFileToThumb(file) : undefined;
    localFiles.unshift({ id: Date.now() + Math.random(), name: file.name, format: ext, size: file.size, category: isImg ? 'image' : (isTxt ? 'text' : 'doc'), textContent: isTxt ? await file.text() : undefined, dataUrl, createdAt: Date.now() });
  }
  e.target.value = ''; saveFilesMeta();
});
document.getElementById('openNoteModalBtn').addEventListener('click', () => {
  const box = document.createElement('div');
  box.innerHTML = `<input id="noteTitle" placeholder="笔记标题" style="margin-bottom:8px;" /><textarea id="noteBody" style="min-height:150px;" placeholder="输入学习笔记或英文阅读摘录..."></textarea><button class="btn" style="width:100%; margin-top:10px;" id="saveNoteBtn">保存</button>`;
  box.querySelector('#saveNoteBtn').onclick = () => {
    const title = box.querySelector('#noteTitle').value.trim() || '未命名笔记', body = box.querySelector('#noteBody').value;
    localFiles.unshift({ id: Date.now(), name: title + '.txt', format: 'TXT', size: new Blob([body]).size, category: 'text', textContent: body, createdAt: Date.now() });
    closeModal(); saveFilesMeta();
  };
  openModal('📝 新建文字笔记', box);
});
document.getElementById('fileFilter').addEventListener('change', renderFiles);

// ==================== 6. A股 & 全球股市（纯客户端直连实时抓取，隐私安全无需公开仓库） ====================
let marketData = safeStorageGet('cached_market_v3', null) || { updatedAt: '准备同步...', globalNews: [], indices: [], stocks: [] };
let activeRegion = 'all', activeStockMkt = 'all';
let customWatchlist = safeStorageGet('custom_watchlist_v1', []);

function renderMiniSparkline(history, isUp, height = 40) {
  if (!history || history.length < 2) return `<div class="sub-text" style="height:${height}px;">暂无走势</div>`;
  const min = Math.min(...history), max = Math.max(...history), span = max - min || 1, w = 240, pad = 3;
  const pts = history.map((v, i) => [(pad + (i / (history.length - 1)) * (w - pad * 2)).toFixed(1), (height - pad - ((v - min) / span) * (height - pad * 2)).toFixed(1)]);
  const line = pts.map(p => p.join(',')).join(' '), area = `${pts[0][0]},${height} ${line} ${pts[pts.length - 1][0]},${height}`;
  return `<svg viewBox="0 0 ${w} ${height}" preserveAspectRatio="none" style="width:100%; height:${height}px; display:block;"><polygon points="${area}" fill="${isUp ? 'rgba(239,68,68,0.14)' : 'rgba(16,185,129,0.14)'}" /><polyline points="${line}" fill="none" stroke="${isUp ? '#ef4444' : '#10b981'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
}
function mountInteractiveChart(container, history, dates, isUp) {
  container.innerHTML = '';
  if (!history || history.length < 2) { container.innerHTML = '<div class="sub-text" style="padding:20px; text-align:center;">暂无走势</div>'; return; }
  const scrubBar = document.createElement('div'); scrubBar.className = 'scrub-bar';
  const lastIdx = history.length - 1, firstVal = history[0] || 1;
  const updateReadout = (idx) => { const val = history[idx], dt = dates?.[idx] || `点${idx + 1}`, dp = (((val - firstVal) / firstVal) * 100).toFixed(2); scrubBar.innerHTML = `<span>🕒 ${escapeHtml(dt)}</span><span>💰 <strong>${val}</strong></span><span class="${Number(dp) >= 0 ? 'up' : 'down'}">${Number(dp) >= 0 ? '+' : ''}${dp}%</span>`; };
  updateReadout(lastIdx);
  const chartBox = document.createElement('div'); chartBox.className = 'chart-interactive';
  const w = 320, h = 155, pad = 10, min = Math.min(...history), max = Math.max(...history), span = max - min || 1;
  const coords = history.map((v, i) => ({ x: pad + (i / (history.length - 1)) * (w - pad * 2), y: h - pad - ((v - min) / span) * (h - pad * 2) }));
  const line = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '), area = `${coords[0].x.toFixed(1)},${h - pad} ${line} ${coords[lastIdx].x.toFixed(1)},${h - pad}`;
  const color = isUp ? '#ef4444' : '#10b981';
  chartBox.innerHTML = `<svg id="scrubSvg" viewBox="0 0 ${w} ${h}" style="width:100%; height:160px; display:block;"><polygon points="${area}" fill="${isUp ? 'rgba(239,68,68,0.16)' : 'rgba(16,185,129,0.16)'}" /><polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.4" /><line id="crossLine" x1="${coords[lastIdx].x}" y1="${pad}" x2="${coords[lastIdx].x}" y2="${h - pad}" stroke="#6366f1" stroke-width="1.4" stroke-dasharray="4 3" /><circle id="crossDot" cx="${coords[lastIdx].x}" cy="${coords[lastIdx].y}" r="5" fill="${color}" stroke="#fff" stroke-width="2" /></svg><div class="time-row"><span>低: ${min.toFixed(2)}</span><span>👆 左右滑动看价格与时间</span><span>高: ${max.toFixed(2)}</span></div>`;
  const svg = chartBox.querySelector('#scrubSvg'), cl = chartBox.querySelector('#crossLine'), cd = chartBox.querySelector('#crossDot');
  const handleMove = (cx) => { const rect = svg.getBoundingClientRect(), idx = Math.round(Math.max(0, Math.min(1, (cx - rect.left) / rect.width)) * (history.length - 1)), pt = coords[idx]; cl.setAttribute('x1', pt.x); cl.setAttribute('x2', pt.x); cd.setAttribute('cx', pt.x); cd.setAttribute('cy', pt.y); updateReadout(idx); };
  svg.addEventListener('touchstart', (e) => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
  svg.addEventListener('touchmove', (e) => { if (e.touches[0]) { e.preventDefault(); handleMove(e.touches[0].clientX); } }, { passive: false });
  svg.addEventListener('pointerdown', (e) => handleMove(e.clientX));
  svg.addEventListener('pointermove', (e) => { if (e.buttons > 0 || e.pointerType === 'mouse') handleMove(e.clientX); });
  container.appendChild(scrubBar); container.appendChild(chartBox);
}
async function fetchEastMoneyChart(emSecId, range = '1mo') {
  const klt = range === '5d' ? 30 : (range === '1y' ? 102 : 101);
  const lmt = range === '5d' ? 40 : (range === '3mo' ? 65 : (range === '1y' ? 52 : 22));
  const res = await httpGetJson(`https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(emSecId)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=${klt}&fqt=1&end=20500101&lmt=${lmt}`, {}, 7000);
  const klines = res?.data?.klines; if (!klines?.length) throw new Error('东财暂无走势');
  const history = [], dates = []; let lo = 0, lh = 0, ll = 0, lv = 0;
  klines.forEach(line => { const [dt, op, cl, hi, l, vol] = line.split(','); dates.push(dt); history.push(Number(Number(cl).toFixed(2))); lo = Number(op); lh = Number(hi); ll = Number(l); lv = Number(vol); });
  const price = history[history.length - 1], prev = history.length >= 2 ? history[history.length - 2] : (Number(res?.data?.preKPrice) || price);
  const change = Number((price - prev).toFixed(2));
  return { price, change, changePct: prev ? Number(((change / prev) * 100).toFixed(2)) : 0, history, dates, open: lo, high: lh, low: ll, volume: lv };
}
async function fetchYahooChart(symbol, range = '1mo', interval = '1d') {
  const cData = await httpGetJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`, {}, 7000);
  const r = cData?.chart?.result?.[0]; if (!r) throw new Error('Yahoo 无数据');
  const meta = r.meta || {}, q = r.indicators?.quote?.[0] || {}, rawCloses = q.close || [], ts = r.timestamp || [], history = [], dates = [];
  for (let i = 0; i < rawCloses.length; i++) { if (rawCloses[i] != null) { history.push(Number(rawCloses[i].toFixed(2))); const d = new Date((ts[i] || 0) * 1000); dates.push(range === '5d' ? `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); } }
  const price = Number((meta.regularMarketPrice || history[history.length - 1] || 0).toFixed(2)), prev = Number((meta.chartPreviousClose || history[0] || price).toFixed(2));
  const change = Number((price - prev).toFixed(2));
  return { price, change, changePct: prev ? Number(((change / prev) * 100).toFixed(2)) : 0, history, dates, open: Number((q.open?.filter(v => v != null).slice(-1)[0] || 0).toFixed(2)), high: Number((q.high?.filter(v => v != null).slice(-1)[0] || 0).toFixed(2)), low: Number((q.low?.filter(v => v != null).slice(-1)[0] || 0).toFixed(2)), volume: q.volume?.filter(v => v != null).slice(-1)[0] || 0 };
}
async function fetchSmartChart(item, range = '1mo', interval = '1d') {
  if (item.emSecId) { try { return await fetchEastMoneyChart(item.emSecId, range); } catch {} }
  try { return await fetchYahooChart(item.symbol, range, interval); } catch (e) {
    const s = item.symbol || '', g = s.endsWith('.SS') ? `1.${s.replace('.SS', '')}` : (s.endsWith('.SZ') ? `0.${s.replace('.SZ', '')}` : (s.endsWith('.HK') ? `116.${s.replace('.HK', '').padStart(5, '0')}` : ''));
    if (g) return await fetchEastMoneyChart(g, range); throw e;
  }
}
function openStockDetailModal(item) {
  const isUp = (item.changePct || 0) >= 0, sign = isUp ? '+' : '', box = document.createElement('div');
  const newsHtml = (item.news || []).length ? item.news.map(n => `<a class="news-link" href="${escapeHtml(n.link || '#')}" target="_blank" rel="noopener"><div style="font-weight:500;">${escapeHtml(n.title)}</div><div class="sub-text">${escapeHtml(n.source || '财经')} · ${escapeHtml(n.time || '')}</div></a>`).join('') : '<div class="sub-text">暂无快讯</div>';
  box.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;"><span style="font-size:26px; font-weight:700;">${item.price ?? '--'}</span><span class="${isUp ? 'up' : 'down'}" style="font-size:15px;">${sign}${item.change ?? 0} (${sign}${item.changePct ?? 0}%)</span></div><div class="day-tabs" id="rangeTabs" style="margin-bottom:6px;"><button class="day-pill" data-r="5d" data-i="30m">5日分时</button><button class="day-pill active" data-r="1mo" data-i="1d">1月</button><button class="day-pill" data-r="3mo" data-i="1d">3月</button><button class="day-pill" data-r="1y" data-i="1wk">1年</button></div><div id="interactiveChartHost" style="margin-bottom:10px;"></div>${item.open ? `<div class="form-grid" style="font-size:12px; background:var(--card-sub); padding:10px; border-radius:8px; margin-bottom:10px;"><div>今开：<strong>${item.open}</strong></div><div>成交量：<strong>${item.volume ? (item.volume / 10000).toFixed(1) + '万' : '--'}</strong></div><div>最高：<strong class="up">${item.high}</strong></div><div>最低：<strong class="down">${item.low}</strong></div></div>` : ''}<div style="font-weight:600; margin-bottom:6px;">📰 相关消息</div><div class="news-box">${newsHtml}</div>`;
  const host = box.querySelector('#interactiveChartHost'); mountInteractiveChart(host, item.history, item.dates, isUp);
  box.querySelectorAll('#rangeTabs .day-pill').forEach(btn => btn.addEventListener('click', async () => {
    box.querySelectorAll('#rangeTabs .day-pill').forEach(b => b.classList.remove('active')); btn.classList.add('active');
    host.innerHTML = '<div class="sub-text" style="padding:30px; text-align:center;">加载走势中...</div>';
    try { const res = await fetchSmartChart(item, btn.dataset.r, btn.dataset.i); mountInteractiveChart(host, res.history, res.dates, res.changePct >= 0); }
    catch (e) { host.innerHTML = `<div class="sub-text" style="color:#dc2626; padding:12px;">加载失败：${escapeHtml(e.message)}</div>`; }
  }));
  openModal(`${item.name} (${item.symbol})`, box);
}
function renderStocks(keyword = '') {
  document.getElementById('stockUpdated').textContent = '更新时间：' + (marketData.updatedAt || '--');
  const indices = (marketData.indices || []).filter(i => activeRegion === 'all' || i.region === activeRegion);
  const idxGrid = document.getElementById('indicesGrid'); idxGrid.innerHTML = '';
  indices.forEach(i => {
    const isUp = (i.changePct || 0) >= 0, box = document.createElement('div'); box.className = 'idx-box';
    box.innerHTML = `<div style="font-size:12px; color:var(--sub);">${escapeHtml(i.region)} · ${escapeHtml(i.name)}</div><div style="display:flex; justify-content:space-between; align-items:baseline; margin:2px 0;"><span style="font-size:15px; font-weight:700;">${i.price}</span><span class="${isUp ? 'up' : 'down'}" style="font-size:12px;">${isUp ? '+' : ''}${i.changePct}%</span></div>${renderMiniSparkline(i.history, isUp, 36)}`;
    box.onclick = () => openStockDetailModal(i); idxGrid.appendChild(box);
  });
  const gnList = document.getElementById('globalNewsList'), gNews = marketData.globalNews || [];
  gnList.innerHTML = gNews.length ? gNews.map(n => `<a class="news-link" href="${escapeHtml(n.link || '#')}" target="_blank" rel="noopener"><div style="font-size:13px;">${escapeHtml(n.title)}</div><div class="sub-text">${escapeHtml(n.source)} · ${escapeHtml(n.time)}</div></a>`).join('') : '<div class="sub-text">点击“实时刷新”获取全球行情与头条</div>';
  const allStocks = [...customWatchlist, ...(marketData.stocks || [])], kw = keyword.trim().toLowerCase();
  const filtered = allStocks.filter(s => (activeStockMkt === 'all' || s.market === activeStockMkt) && (!kw || (s.name || '').toLowerCase().includes(kw) || (s.symbol || '').toLowerCase().includes(kw) || (s.market || '').toLowerCase().includes(kw)));
  const list = document.getElementById('stocksList'); list.innerHTML = '';
  if (!filtered.length) { list.innerHTML = '<div class="sub-text" style="text-align:center; padding:12px;">本地未匹配，请点上方 <strong>🔍 全网搜</strong>！</div>'; return; }
  filtered.forEach(s => {
    const isUp = (s.changePct || 0) >= 0, div = document.createElement('div'); div.className = 'item-row'; div.style.flexDirection = 'column';
    const newsItems = (s.news || []).slice(0, 3).map(n => `<a class="news-link" href="${escapeHtml(n.link || '#')}" target="_blank" rel="noopener"><div>${escapeHtml(n.title)}</div><div class="sub-text">${escapeHtml(n.source || '')} · ${escapeHtml(n.time || '')}</div></a>`).join('');
    div.innerHTML = `<div style="display:flex; justify-content:space-between; width:100%; align-items:center; cursor:pointer;" class="st-head"><div><strong>${escapeHtml(s.name)}</strong> <span class="badge">${escapeHtml(s.market || '全球')}</span><div class="sub-text">${escapeHtml(s.symbol)} · 点开看交互大图</div></div><div style="text-align:right;"><div style="font-size:16px; font-weight:700;">${s.price}</div><div class="${isUp ? 'up' : 'down'}" style="font-size:12px;">${isUp ? '+' : ''}${s.changePct}%</div></div></div><div style="width:100%; cursor:pointer;" class="st-chart">${renderMiniSparkline(s.history, isUp, 44)}</div>${newsItems ? `<div class="news-box" style="width:100%;"><div style="font-weight:600; margin-bottom:4px;">📰 快讯</div>${newsItems}</div>` : ''}`;
    div.querySelector('.st-head').onclick = () => openStockDetailModal(s);
    div.querySelector('.st-chart').onclick = () => openStockDetailModal(s);
    list.appendChild(div);
  });
}
function mapEastMoneyToSymbol(item) {
  const code = String(item.Code || ''), mkt = String(item.MktNum || '');
  if (mkt === '1') return `${code}.SS`; if (mkt === '0') return `${code}.SZ`;
  if (mkt === '116') return `${(code.length === 5 && code.startsWith('0') ? code.slice(1) : code.padStart(4, '0'))}.HK`;
  return code;
}
async function liveSearchGlobalStock(query) {
  const q = query.trim(), resBox = document.getElementById('liveSearchResult');
  if (!q) { resBox.innerHTML = ''; return; }
  resBox.innerHTML = '<div class="card" style="background:var(--primary-light);">🔍 正在全网检索 A股 / 港股 / 美股 / 全球个股...</div>';
  const candidates = [], seen = new Set();
  const pushCand = (c) => { if (c.symbol && !seen.has(c.symbol.toUpperCase())) { seen.add(c.symbol.toUpperCase()); candidates.push(c); } };
  try {
    const emData = await httpGetJson(`https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(q)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=12`);
    const rows = emData?.QuotationCodeTable?.Data || [];
    rows.sort((a, b) => (String(a.MktNum) === '90' ? 1 : 0) - (String(b.MktNum) === '90' ? 1 : 0));
    rows.forEach(r => pushCand({ symbol: mapEastMoneyToSymbol(r), emSecId: r.QuoteID || `${r.MktNum}.${r.Code}`, name: r.Name || r.Code, market: r.SecurityTypeName || 'A股' }));
  } catch {}
  try {
    const yfData = await httpGetJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=6&newsCount=2`);
    (yfData.quotes || []).forEach(qt => { if (qt.symbol) pushCand({ symbol: qt.symbol, emSecId: '', name: qt.shortname || qt.longname || qt.symbol, market: qt.exchDisp || qt.exchange || '全球' }); });
  } catch {}
  if (!candidates.length) { resBox.innerHTML = '<div class="sub-text" style="padding:8px;">未找到匹配股票。</div>'; return; }
  resBox.innerHTML = '<div class="sub-text" style="margin-bottom:6px;">🌐 全网检索结果：</div>';
  candidates.slice(0, 10).forEach(cand => {
    const row = document.createElement('div'); row.className = 'card';
    row.style.cssText = 'padding:10px; margin-bottom:8px; border:1px solid var(--border); background:var(--card-sub); cursor:pointer;';
    row.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center;"><div><strong>${escapeHtml(cand.name)}</strong><div class="sub-text">${escapeHtml(cand.symbol)} · ${escapeHtml(cand.market)}</div></div><button class="btn btn-sm">看态势图</button></div>`;
    row.onclick = async () => {
      row.querySelector('button').textContent = '加载中...';
      try {
        const chartInfo = await fetchSmartChart(cand, '1mo', '1d'); let newsList = [];
        try {
          const doc = new DOMParser().parseFromString(await httpGetText(`https://news.google.com/rss/search?q=${encodeURIComponent(cand.name + ' 股价 新闻')}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`), 'text/xml');
          newsList = Array.from(doc.querySelectorAll('item')).slice(0, 5).map(it => ({ title: it.querySelector('title')?.textContent || '', source: it.querySelector('source')?.textContent || '财经', time: (it.querySelector('pubDate')?.textContent || '').slice(0, 22), link: it.querySelector('link')?.textContent || '#' }));
        } catch {}
        const fullStock = { ...cand, ...chartInfo, news: newsList }; openStockDetailModal(fullStock);
        customWatchlist = [fullStock, ...customWatchlist.filter(x => x.symbol !== fullStock.symbol)].slice(0, 12);
        safeStorageSet('custom_watchlist_v1', customWatchlist); renderStocks('');
      } catch (err) { showToast('❌ 拉取走势失败：' + err.message); }
      finally { row.querySelector('button').textContent = '看态势图'; }
    };
    resBox.appendChild(row);
  });
}

// 纯客户端实时行情抓取（不依赖任何公网 GitHub 仓库，仓库设私有也能 100% 正常工作！）
async function fetchMarketDataDirect(withToast = false) {
  document.getElementById('stockUpdated').textContent = '🌐 正在直连东方财富/Yahoo 实时刷新行情...';
  const indices = [];
  const stocks = [];
  await Promise.allSettled(DIRECT_INDICES.map(async (idx) => {
    try { const q = await fetchSmartChart(idx, '1mo', '1d'); indices.push({ ...idx, ...q }); } catch {}
  }));
  await Promise.allSettled(DIRECT_STOCKS.map(async (st) => {
    try { const q = await fetchSmartChart(st, '1mo', '1d'); stocks.push({ ...st, ...q, news: [] }); } catch {}
  }));
  let globalNews = marketData.globalNews || [];
  try {
    const rss = await httpGetText('https://news.google.com/rss/search?q=' + encodeURIComponent('A股 美股 港股 财经头条') + '&hl=zh-CN&gl=CN&ceid=CN:zh-Hans', {}, 6000);
    const doc = new DOMParser().parseFromString(rss, 'text/xml');
    const items = Array.from(doc.querySelectorAll('item')).slice(0, 8).map(it => ({
      title: it.querySelector('title')?.textContent || '',
      source: it.querySelector('source')?.textContent || '财经头条',
      time: (it.querySelector('pubDate')?.textContent || '').slice(0, 22),
      link: it.querySelector('link')?.textContent || '#'
    })).filter(x => x.title);
    if (items.length) globalNews = items;
  } catch {}

  if (indices.length || stocks.length) {
    // 保持原始配置顺序
    const idxOrder = new Map(DIRECT_INDICES.map((x, i) => [x.symbol, i]));
    const stOrder = new Map(DIRECT_STOCKS.map((x, i) => [x.symbol, i]));
    indices.sort((a, b) => (idxOrder.get(a.symbol) ?? 99) - (idxOrder.get(b.symbol) ?? 99));
    stocks.sort((a, b) => (stOrder.get(a.symbol) ?? 99) - (stOrder.get(b.symbol) ?? 99));
    marketData = {
      updatedAt: `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} (客户端直连实时)`,
      globalNews,
      indices,
      stocks
    };
    safeStorageSet('cached_market_v3', marketData);
    if (withToast) showToast(`✅ 已实时更新 ${indices.length} 个指数、${stocks.length} 只龙头股`);
  } else {
    document.getElementById('stockUpdated').textContent = '实时同步暂不可用，显示本地缓存';
  }
  renderStocks(document.getElementById('stockSearch').value);
}

async function fetchMarketData(withToast = false) {
  const customRepo = (localStorage.getItem('github_stock_repo') || '').trim();
  const customToken = (localStorage.getItem('github_stock_token') || '').trim();
  if (customRepo) {
    document.getElementById('stockUpdated').textContent = `正在同步 ${customRepo}...`;
    try {
      const hdrs = customToken ? { Authorization: `token ${customToken}` } : {};
      marketData = await httpGetJson(`https://raw.githubusercontent.com/${customRepo}/main/data/market_data.json?t=${Date.now()}`, hdrs, 8000);
      safeStorageSet('cached_market_v3', marketData);
      if (withToast) showToast('✅ 股市与头条已同步');
      renderStocks(document.getElementById('stockSearch').value);
      return;
    } catch {}
  }
  // 默认或仓库设为私有时，自动走客户端直连实时拉取，保护个人隐私不暴露公网！
  await fetchMarketDataDirect(withToast);
}

document.querySelectorAll('#regionTabs .day-pill').forEach(btn => btn.addEventListener('click', () => { document.querySelectorAll('#regionTabs .day-pill').forEach(b => b.classList.remove('active')); btn.classList.add('active'); activeRegion = btn.dataset.region; renderStocks(document.getElementById('stockSearch').value); }));
document.querySelectorAll('#stockMarketTabs .day-pill').forEach(btn => btn.addEventListener('click', () => { document.querySelectorAll('#stockMarketTabs .day-pill').forEach(b => b.classList.remove('active')); btn.classList.add('active'); activeStockMkt = btn.dataset.mkt; renderStocks(document.getElementById('stockSearch').value); }));
document.getElementById('refreshStocksBtn').addEventListener('click', () => fetchMarketData(true));
document.getElementById('stockSearch').addEventListener('input', (e) => renderStocks(e.target.value));
document.getElementById('stockSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') liveSearchGlobalStock(e.target.value); });
document.getElementById('liveSearchBtn').addEventListener('click', () => liveSearchGlobalStock(document.getElementById('stockSearch').value));
document.getElementById('configRepoBtn').addEventListener('click', () => {
  const box = document.createElement('div');
  box.innerHTML = `
    <div class="sub-text" style="margin-bottom:10px;">
      🔒 <strong>隐私模式默认开启</strong>：留空即由手机直接实时拉取公开股市接口，<strong>无需公开 GitHub 仓库</strong>，你的仓库可放心设为 <strong>Private（私有）</strong>。
    </div>
    <div style="margin-bottom:8px;">
      <div style="font-size:12px; font-weight:600; margin-bottom:4px;">可选：自定义 GitHub 仓库（留空走客户端直连）</div>
      <input id="stkRepoInp" placeholder="留空推荐（或填 用户名/仓库名）" value="${escapeHtml(localStorage.getItem('github_stock_repo') || '')}" />
    </div>
    <div style="margin-bottom:12px;">
      <div style="font-size:12px; font-weight:600; margin-bottom:4px;">可选：私有仓库只读 Token（仅存本机）</div>
      <input id="stkTokInp" type="password" placeholder="如仓库为 Private 且需同步 Actions 数据可填" value="${escapeHtml(localStorage.getItem('github_stock_token') || '')}" />
    </div>
    <button class="btn" id="saveStkCfgBtn" style="width:100%;">💾 保存并刷新行情</button>
  `;
  box.querySelector('#saveStkCfgBtn').onclick = () => {
    localStorage.setItem('github_stock_repo', box.querySelector('#stkRepoInp').value.trim());
    localStorage.setItem('github_stock_token', box.querySelector('#stkTokInp').value.trim());
    closeModal();
    fetchMarketData(true);
  };
  openModal('⚙️ 股市数据源与隐私模式', box);
});

// ==================== 7. 启动初始化 & 全模块联动 ====================
function buildPandaContextSummary() {
  const lines = [];
  const { currentWeek, todayCourses } = getTodayCoursesSummary();
  lines.push(`当前学期第 ${currentWeek} 周，今日(${DAYS_LABEL[new Date().getDay()]})排课：${todayCourses.length ? todayCourses.map(c => `${c.start}-${c.end}《${c.name}》${c.room || ''}`).join('；') : '无课'}`);
  const up = getUpcomingExamSummary().slice(0, 5);
  if (up.length) lines.push(`近期考试/提醒：${up.map(e => `${e.type}《${e.name}》(${e.datetime.replace('T', ' ')})`).join('；')}`);
  const desc = document.getElementById('weatherDesc')?.textContent || '';
  const temp = document.getElementById('weatherTemp')?.textContent || '';
  if (desc && temp && temp !== '--°C') lines.push(`当前天气：${desc} ${temp}`);
  return lines.join('\n');
}

let lastAutoSyncTime = 0;
async function autoSyncOnAppEnter() {
  lastAutoSyncTime = Date.now();
  await Promise.allSettled([detectDeviceAndNetworkZones(false), fetchMarketData(false)]);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastAutoSyncTime > 45000) autoSyncOnAppEnter();
});

(async function bootstrap() {
  initSchedulePro({
    showToast, openModal, closeModal,
    scheduleAppReminder, cancelReminder,
    syncToDeviceAlarm, syncToDeviceCalendar,
    triggerRinging: startRingingOverlay,
    makeSafeNotifId, pickAndSmartRecognize,
    onDataChanged: () => {
      const c = getActiveCity();
      const w = c && weatherCache[c.id];
      if (c && w) buildSmartAdvice(c, null, w.temp, w.precip, w.code);
    }
  });
  initMusicPro({ NativeTools, showToast, openModal, closeModal });
  initDictPro({
    NativeTools, showToast, openModal, closeModal,
    switchToTranslateTab: () => switchTabByIndex(5, false, true),
    extractTextWithOcr, showOcrErrorModal, triggerWebOcrPick
  });
  initPandaPet({
    NativeTools,
    getContextSummary: buildPandaContextSummary,
    getScheduleData: () => ({ currentWeek: getCurrentTermWeek(), courses: getCoursesList() }),
    getRemindersData: () => getExamsList(),
    getWeatherSummary: () => {
      const desc = document.getElementById('weatherDesc')?.textContent || '';
      const temp = document.getElementById('weatherTemp')?.textContent || '';
      const detail = document.getElementById('weatherDetail')?.textContent || '';
      return (desc && temp && temp !== '--°C') ? `${desc} ${temp} (${detail})` : '';
    },
    getLibraryFiles: () => localFiles,
    readLibraryFileText: async (nameOrId) => {
      const kw = String(nameOrId || '').trim().toLowerCase();
      const f = localFiles.find(x => String(x.id) === String(nameOrId) || x.name.toLowerCase().includes(kw));
      if (!f) throw new Error(`资料库中未找到「${nameOrId}」`);
      if (f.textContent !== undefined && f.textContent !== '') return f.textContent;
      const txt = await extractTextWithOcr(f, { NativeTools, isNative: Capacitor.isNativePlatform(), onProgress: () => {} });
      if (txt) { f.textContent = txt; saveFilesMeta(); }
      return txt || '';
    },
    saveNoteToLibrary: (title, content) => {
      const safeT = String(title || 'AI整理笔记').trim();
      const body = String(content || '');
      const rec = {
        id: Date.now() + Math.random(),
        name: safeT.endsWith('.txt') || safeT.endsWith('.md') ? safeT : `${safeT}.md`,
        format: 'MD',
        size: new Blob([body]).size,
        category: 'text',
        textContent: body,
        createdAt: Date.now()
      };
      localFiles.unshift(rec);
      saveFilesMeta();
      return { ok: true, id: rec.id, name: rec.name };
    },
    agentAddCourse,
    agentDeleteCourse,
    agentAddReminder,
    agentCompleteReminder,
    agentDeleteReminder,
    agentLookupAndSaveWord,
    showToast, openModal, closeModal
  });

  applyAppearance();
  updateNavIndicatorPosition(0);
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  await initNotificationChannels();
  renderFiles();
  renderStocks('');
  await autoSyncOnAppEnter();
})();

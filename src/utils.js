import { Capacitor, CapacitorHttp } from '@capacitor/core';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function safeStorageGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('localStorage write failed:', key, e);
    return false;
  }
}

let toastTimer = null;
export function showToast(msg, duration = 2200) {
  const el = document.getElementById('toastTip');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), duration);
}

function isLocalPreviewHost() {
  try {
    return !Capacitor.isNativePlatform() && typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');
  } catch { return false; }
}

const NEED_LOCAL_PROXY_RE = /^https?:\/\/(dict\.youdao\.com|fanyi\.youdao\.com|api\.bilibili\.com|music\.163\.com|search\.5sing\.kugou\.com|mobileapi\.5sing\.kugou\.com|news\.google\.com|push2his\.eastmoney\.com|searchapi\.eastmoney\.com|query1\.finance\.yahoo\.com)/i;

export function buildLocalProxyUrl(url, headers = {}) {
  const h = Object.keys(headers || {}).length ? `&h=${encodeURIComponent(JSON.stringify(headers))}` : '';
  return `/__local_proxy?url=${encodeURIComponent(url)}${h}`;
}

async function browserFetchWithProxyFallback(url, headers = {}, timeoutMs = 12000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    if (isLocalPreviewHost() && NEED_LOCAL_PROXY_RE.test(url)) {
      const resp = await fetch(buildLocalProxyUrl(url, headers), { signal: ctrl?.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp;
    }
    try {
      const resp = await fetch(url, { signal: ctrl?.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp;
    } catch (err) {
      if (isLocalPreviewHost()) {
        const resp2 = await fetch(buildLocalProxyUrl(url, headers), { signal: ctrl?.signal });
        if (!resp2.ok) throw new Error(`HTTP ${resp2.status}`);
        return resp2;
      }
      throw err;
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function httpGetJson(url, extraHeaders = {}, timeoutMs = 12000) {
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    ...extraHeaders
  };
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, headers, connectTimeout: timeoutMs, readTimeout: timeoutMs });
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const resp = await browserFetchWithProxyFallback(url, extraHeaders, timeoutMs);
  return await resp.json();
}

export async function httpGetText(url, extraHeaders = {}, timeoutMs = 12000) {
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    ...extraHeaders
  };
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, headers, connectTimeout: timeoutMs, readTimeout: timeoutMs });
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  }
  const resp = await browserFetchWithProxyFallback(url, extraHeaders, timeoutMs);
  return await resp.text();
}

export function triggerDownloadFile(filename, content, mime = 'application/json;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

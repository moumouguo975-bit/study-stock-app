import { Capacitor, CapacitorHttp } from '@capacitor/core';
import CryptoJS from 'crypto-js';
import dayjs from 'dayjs';
import he from 'he';
import qs from 'qs';
import { buildLocalProxyUrl, escapeHtml, httpGetJson, httpGetText, safeStorageGet, safeStorageSet } from './utils.js';

// 精选 GitHub/Gitee 开源免费 MusicFree 插件订阅源（全部仅在用户手动点击后拉取并保存在本地）
const CURATED_MF_HUBS = [
  {
    name: '⚡ 社区全平台聚合源 (30+ 音源)',
    desc: 'GitHub/Gitee 社区维护：含 B站/5sing/猫耳/轻音乐/歌单等',
    url: 'https://musicfreepluginshub.2020818.xyz/plugins.json'
  },
  {
    name: '🎵 GitHub 开源精选源 (Huibq)',
    desc: 'jsDelivr 加速：多平台中文流行全曲库解析插件',
    url: 'https://fastly.jsdelivr.net/gh/Huibq/keep-alive@HEAD/Music_Free/myPlugins.json'
  },
  {
    name: '🧩 MusicFree 官方示例合集',
    desc: 'maotoumao 官方开源仓库（GitCode 镜像）',
    url: 'https://raw.gitcode.com/maotoumao/MusicFreePlugins/raw/master/plugins.json'
  }
];

const BufferShim = {
  from(input, encoding = 'utf8') {
    let bytes;
    if (input instanceof Uint8Array) bytes = input;
    else if (Array.isArray(input)) bytes = new Uint8Array(input);
    else if (encoding === 'base64') {
      const bin = atob(String(input));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else if (encoding === 'hex') {
      const s = String(input).replace(/\s+/g, '');
      bytes = new Uint8Array(s.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(s.substr(i * 2, 2), 16);
    } else {
      bytes = new TextEncoder().encode(String(input));
    }
    return wrapBytes(bytes);
  },
  alloc(size, fill = 0) {
    const bytes = new Uint8Array(size);
    if (fill) bytes.fill(typeof fill === 'number' ? fill : String(fill).charCodeAt(0));
    return wrapBytes(bytes);
  },
  concat(list) {
    const arrs = (list || []).map(x => x?._bytes || (x instanceof Uint8Array ? x : new Uint8Array(0)));
    const total = arrs.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    arrs.forEach(a => { out.set(a, offset); offset += a.length; });
    return wrapBytes(out);
  },
  isBuffer(obj) { return !!(obj && obj._bytes instanceof Uint8Array); }
};

function wrapBytes(bytes) {
  return {
    _bytes: bytes,
    length: bytes.length,
    toString(enc = 'utf8') {
      if (enc === 'base64') {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
      }
      if (enc === 'hex') return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
      return new TextDecoder().decode(bytes);
    }
  };
}

function createCheerioShim() {
  function wrapNodes(nodes) {
    const arr = Array.from(nodes || []).filter(Boolean);
    const obj = {
      length: arr.length,
      get(i) { return i === undefined ? arr : arr[i]; },
      eq(i) { return wrapNodes(arr[i] ? [arr[i]] : []); },
      first() { return wrapNodes(arr.slice(0, 1)); },
      last() { return wrapNodes(arr.slice(-1)); },
      find(sel) {
        const res = [];
        arr.forEach(n => { if (n.querySelectorAll) res.push(...n.querySelectorAll(sel)); });
        return wrapNodes(res);
      },
      children(sel) {
        const res = [];
        arr.forEach(n => Array.from(n.children || []).forEach(c => { if (!sel || c.matches(sel)) res.push(c); }));
        return wrapNodes(res);
      },
      parent() { return wrapNodes(arr.map(n => n.parentElement).filter(Boolean)); },
      next() { return wrapNodes(arr.map(n => n.nextElementSibling).filter(Boolean)); },
      prev() { return wrapNodes(arr.map(n => n.previousElementSibling).filter(Boolean)); },
      each(fn) { arr.forEach((n, i) => fn.call(n, i, n)); return obj; },
      map(fn) {
        const mapped = arr.map((n, i) => fn.call(n, i, n));
        return { get: () => mapped, toArray: () => mapped };
      },
      text() { return arr.map(n => n.textContent || '').join(''); },
      html() { return arr[0]?.innerHTML || ''; },
      attr(name) { return arr[0]?.getAttribute?.(name) ?? undefined; },
      data(name) { return arr[0]?.getAttribute?.('data-' + name) ?? undefined; }
    };
    arr.forEach((n, i) => { obj[i] = n; });
    return obj;
  }
  return {
    load(html) {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      const $ = (sel, ctx) => {
        if (!sel) return wrapNodes([]);
        if (typeof sel !== 'string') return wrapNodes(sel.nodeType ? [sel] : (sel.length ? Array.from(sel) : []));
        const root = ctx ? (ctx[0] || ctx) : doc;
        try { return wrapNodes(root.querySelectorAll ? root.querySelectorAll(sel) : []); } catch { return wrapNodes([]); }
      };
      $.html = () => doc.documentElement?.outerHTML || '';
      $.text = () => doc.body?.textContent || '';
      return $;
    }
  };
}

function createAxiosShim(defaults = {}) {
  async function request(cfgOrUrl, maybeCfg) {
    const cfg = typeof cfgOrUrl === 'string' ? { ...(maybeCfg || {}), url: cfgOrUrl } : { ...(cfgOrUrl || {}) };
    const method = (cfg.method || 'GET').toUpperCase();
    let url = cfg.url || '';
    const base = cfg.baseURL || defaults.baseURL || '';
    if (base && !/^https?:\/\//i.test(url)) url = base.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
    if (cfg.params && typeof cfg.params === 'object') {
      const q = qs.stringify(cfg.params);
      if (q) url += (url.includes('?') ? '&' : '?') + q;
    }
    const headers = { ...(defaults.headers || {}), ...(cfg.headers || {}) };
    if (!headers['User-Agent'] && !headers['user-agent']) {
      headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    }
    const timeout = cfg.timeout || 12000;
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.request({
        url, method, headers, data: cfg.data,
        connectTimeout: timeout, readTimeout: timeout,
        responseType: cfg.responseType === 'text' ? 'text' : undefined
      });
      let data = res.data;
      if (typeof data === 'string' && cfg.responseType !== 'text') {
        const tr = data.trim();
        if ((tr.startsWith('{') && tr.endsWith('}')) || (tr.startsWith('[') && tr.endsWith(']'))) {
          try { data = JSON.parse(tr); } catch {}
        }
      }
      return { data, status: res.status, headers: res.headers || {}, config: cfg };
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
    try {
      const isLocal = typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');
      const useProxy = isLocal && method === 'GET' && /^https?:\/\//i.test(url);
      const targetUrl = useProxy ? buildLocalProxyUrl(url, headers) : url;
      const fetchOpts = useProxy ? { method: 'GET', signal: ctrl?.signal } : { method, headers, signal: ctrl?.signal };
      if (!useProxy && cfg.data !== undefined && method !== 'GET' && method !== 'HEAD') {
        fetchOpts.body = typeof cfg.data === 'string' ? cfg.data : JSON.stringify(cfg.data);
      }
      const resp = await fetch(targetUrl, fetchOpts);
      const txt = await resp.text();
      let data = txt;
      if (cfg.responseType !== 'text') {
        try { data = JSON.parse(txt); } catch {}
      }
      const respHeaders = {};
      resp.headers.forEach((v, k) => { respHeaders[k] = v; });
      return { data, status: resp.status, headers: respHeaders, config: cfg };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  request.request = request;
  request.get = (u, c) => request({ ...(c || {}), url: u, method: 'GET' });
  request.delete = (u, c) => request({ ...(c || {}), url: u, method: 'DELETE' });
  request.head = (u, c) => request({ ...(c || {}), url: u, method: 'HEAD' });
  request.post = (u, d, c) => request({ ...(c || {}), url: u, data: d, method: 'POST' });
  request.put = (u, d, c) => request({ ...(c || {}), url: u, data: d, method: 'PUT' });
  request.create = (sub) => createAxiosShim({ ...defaults, ...(sub || {}) });
  request.defaults = defaults;
  request.interceptors = { request: { use: () => 0 }, response: { use: () => 0 } };
  request.default = request;
  return request;
}

const mfAxios = createAxiosShim();
const mfCheerio = createCheerioShim();

// 内置全曲库完整版免费音源（v2 升级：新增 B站全曲库完整音频 + 5sing 完整 MP3）
const BUILTIN_MF_PLUGINS = [
  {
    id: 'builtin_bilibili_full',
    enabled: true,
    builtin: true,
    builtinVer: 3,
    srcUrl: '',
    code: `
      const axios = require("axios");
      const he = require("he");
      function parseDur(str) {
        if (!str) return 0;
        const p = String(str).split(":").map(Number);
        if (p.length === 2) return (p[0] || 0) * 60 + (p[1] || 0);
        if (p.length === 3) return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0);
        return Number(str) || 0;
      }
      const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
      // 注意：搜索接口需要 buvid3 Cookie，但 playurl/pagelist 带假 buvid3 会触发 B 站 412 风控，必须拆分请求头！
      const SEARCH_HDRS = { Referer: "https://www.bilibili.com/", "User-Agent": UA, Cookie: "buvid3=infoc;" };
      const PLAY_HDRS = { Referer: "https://www.bilibili.com/", "User-Agent": UA };
      module.exports = {
        platform: "B站全曲库(完整)",
        version: "3.0.0",
        author: "StudyHub",
        supportedSearchType: ["music"],
        async search(query, page, type) {
          if (type !== "music") return { isEnd: true, data: [] };
          const res = await axios.get("https://api.bilibili.com/x/web-interface/search/type", {
            params: { search_type: "video", keyword: query, page: page || 1, page_size: 12 },
            headers: SEARCH_HDRS
          });
          const rows = (res.data && res.data.data && res.data.data.result) || [];
          return {
            isEnd: rows.length < 12,
            data: rows.filter(r => r.bvid).map(r => {
              const pic = r.pic ? (r.pic.startsWith("//") ? "https:" + r.pic : r.pic) : "";
              return {
                id: r.bvid,
                bvid: r.bvid,
                aid: r.aid,
                title: he.decode(String(r.title || "").replace(/<[^>]+>/g, "")).trim(),
                artist: r.author || "Bilibili",
                album: "B站完整音频",
                artwork: pic,
                duration: parseDur(r.duration),
                isFull: true
              };
            })
          };
        },
        async getMediaSource(item, quality) {
          const bvid = item.bvid || item.id;
          let cid = item.cid;
          if (!cid) {
            try {
              const pRes = await axios.get("https://api.bilibili.com/x/player/pagelist", {
                params: { bvid },
                headers: PLAY_HDRS
              });
              cid = pRes.data && pRes.data.data && pRes.data.data[0] && pRes.data.data[0].cid;
            } catch {}
          }
          if (!cid) {
            const vRes = await axios.get("https://api.bilibili.com/x/web-interface/view", {
              params: { bvid },
              headers: PLAY_HDRS
            });
            cid = vRes.data && vRes.data.data && vRes.data.data.cid;
          }
          if (!cid) throw new Error("未获取到 B站音频 CID");

          let url = "";
          try {
            const playRes = await axios.get("https://api.bilibili.com/x/player/playurl", {
              params: { bvid, cid, fnval: 16 },
              headers: PLAY_HDRS
            });
            const dash = playRes.data && playRes.data.data && playRes.data.data.dash;
            const audios = (dash && dash.audio) || [];
            if (audios.length) {
              const sorted = [...audios].sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
              const picked = quality === "low" ? sorted[sorted.length - 1] : (quality === "standard" && sorted.length > 1 ? sorted[1] : sorted[0]);
              url = picked.baseUrl || picked.base_url || (picked.backupUrl && picked.backupUrl[0]) || (picked.backup_url && picked.backup_url[0]) || "";
            }
          } catch {}

          if (!url) {
            try {
              const html5Res = await axios.get("https://api.bilibili.com/x/player/playurl", {
                params: { bvid, cid, qn: 64, fnval: 1, platform: "html5", high_quality: 1 },
                headers: PLAY_HDRS
              });
              const durl = html5Res.data && html5Res.data.data && html5Res.data.data.durl;
              url = (durl && durl[0] && (durl[0].url || (durl[0].backup_url && durl[0].backup_url[0]))) || "";
            } catch {}
          }

          if (!url) throw new Error("B站未返回音频流");
          return {
            url,
            headers: {
              Referer: "https://www.bilibili.com/",
              "User-Agent": UA
            }
          };
        }
      };
    `
  },
  {
    id: 'builtin_5sing_full',
    enabled: true,
    builtin: true,
    builtinVer: 2,
    srcUrl: '',
    code: `
      const axios = require("axios");
      const he = require("he");
      module.exports = {
        platform: "5sing完整曲库",
        version: "2.0.0",
        author: "StudyHub",
        supportedSearchType: ["music"],
        async search(query, page, type) {
          if (type !== "music") return { isEnd: true, data: [] };
          const res = await axios.get("http://search.5sing.kugou.com/home/json", {
            params: { keyword: query, sort: 1, page: page || 1, filter: 0, type: 0 }
          });
          const rows = (res.data && res.data.list) || [];
          return {
            isEnd: rows.length < 10,
            data: rows.slice(0, 12).map(s => ({
              id: String(s.songId),
              songType: s.typeEname || "yc",
              title: he.decode(String(s.songName || "").replace(/<[^>]+>/g, "")).trim(),
              artist: he.decode(String(s.singer || "5sing歌手").replace(/<[^>]+>/g, "")).trim(),
              album: s.typeName || "5sing音乐",
              artwork: "",
              duration: 0,
              isFull: true
            }))
          };
        },
        async getMediaSource(item, quality) {
          const res = await axios.get("http://mobileapi.5sing.kugou.com/song/getSongUrl", {
            params: { songid: item.id, songtype: item.songType || "yc" }
          });
          const d = (res.data && res.data.data) || {};
          const url = quality === "super" || quality === "high"
            ? (d.squrl || d.hqurl || d.lqurl || "")
            : (d.hqurl || d.lqurl || d.squrl || "");
          if (!url) throw new Error("5sing 未返回直链");
          return { url: url.replace(/^http:\\/\\//i, "https://") };
        }
      };
    `
  },
  {
    id: 'builtin_netease_pub',
    enabled: true,
    builtin: true,
    builtinVer: 2,
    srcUrl: '',
    code: `
      const axios = require("axios");
      module.exports = {
        platform: "网易公开",
        version: "1.2.0",
        author: "StudyHub",
        supportedSearchType: ["music"],
        async search(query, page, type) {
          if (type !== "music") return { isEnd: true, data: [] };
          const res = await axios.get("https://music.163.com/api/search/get/web", {
            params: { s: query, type: 1, offset: ((page || 1) - 1) * 12, limit: 12 },
            headers: { Referer: "https://music.163.com/" }
          });
          const songs = (res.data && res.data.result && res.data.result.songs) || [];
          return {
            isEnd: songs.length < 12,
            data: songs.map(s => ({
              id: String(s.id),
              title: s.name,
              artist: (s.artists || []).map(a => a.name).join("/") || "未知歌手",
              album: (s.album && s.album.name) || "",
              artwork: (s.album && s.album.picUrl) || "",
              duration: Math.floor((s.duration || 0) / 1000),
              fee: s.fee
            }))
          };
        },
        async getMediaSource(item) {
          return {
            url: "https://music.163.com/song/media/outer/url?id=" + item.id + ".mp3",
            headers: { Referer: "https://music.163.com/" }
          };
        },
        async getLyric(item) {
          try {
            const res = await axios.get("https://music.163.com/api/song/lyric", {
              params: { id: item.id, lv: 1, tv: -1 },
              headers: { Referer: "https://music.163.com/" }
            });
            return { rawLrc: (res.data && res.data.lrc && res.data.lrc.lyric) || "" };
          } catch { return { rawLrc: "" }; }
        }
      };
    `
  },
  {
    id: 'builtin_audius_free',
    enabled: true,
    builtin: true,
    builtinVer: 2,
    srcUrl: '',
    code: `
      const axios = require("axios");
      module.exports = {
        platform: "Audius欧美完整",
        version: "1.1.0",
        author: "StudyHub",
        supportedSearchType: ["music"],
        async search(query, page, type) {
          if (type !== "music") return { isEnd: true, data: [] };
          const res = await axios.get("https://discoveryprovider.audius.co/v1/tracks/search", {
            params: { query, app_name: "studyhub" }
          });
          const rows = (res.data && res.data.data) || [];
          return {
            isEnd: true,
            data: rows.slice(0, 10).map(t => ({
              id: String(t.id),
              title: t.title,
              artist: (t.user && t.user.name) || "Audius",
              artwork: (t.artwork && t.artwork["150x150"]) || "",
              duration: t.duration || 0,
              isFull: true
            }))
          };
        },
        async getMediaSource(item) {
          return { url: "https://discoveryprovider.audius.co/v1/tracks/" + item.id + "/stream?app_name=studyhub" };
        }
      };
    `
  },
  {
    id: 'builtin_apple_hk',
    enabled: false, // 默认关闭 30 秒试听源，避免影响完整版搜索体验（用户可随时在插件管理手动开启）
    builtin: true,
    builtinVer: 2,
    srcUrl: '',
    code: `
      const axios = require("axios");
      module.exports = {
        platform: "Apple试听(30s)",
        version: "1.0.0",
        author: "StudyHub",
        supportedSearchType: ["music"],
        async search(query, page, type) {
          if (type !== "music") return { isEnd: true, data: [] };
          const res = await axios.get("https://itunes.apple.com/search", {
            params: { term: query, entity: "song", limit: 8, country: "HK" }
          });
          const rows = (res.data && res.data.results) || [];
          return {
            isEnd: true,
            data: rows.filter(r => r.previewUrl).map(r => ({
              id: String(r.trackId),
              title: r.trackName,
              artist: r.artistName || "歌手",
              album: r.collectionName || "",
              artwork: r.artworkUrl100 || "",
              duration: 30,
              url: r.previewUrl,
              isPreview: true
            }))
          };
        },
        async getMediaSource(item) { return { url: item.url }; }
      };
    `
  }
];

function loadAndUpgradePlugins() {
  let stored = safeStorageGet('mf_plugins_v1', null);
  if (!Array.isArray(stored) || !stored.length) {
    stored = BUILTIN_MF_PLUGINS.map(p => ({ ...p }));
  } else {
    // 升级旧内置插件并补齐新内置全曲库插件，保留用户自装外部插件
    const byId = new Map(stored.map(p => [p.id, p]));
    BUILTIN_MF_PLUGINS.forEach(bp => {
      const ex = byId.get(bp.id);
      if (!ex) {
        stored.unshift({ ...bp });
      } else if ((ex.builtinVer || 1) < (bp.builtinVer || 2)) {
        const idx = stored.findIndex(p => p.id === bp.id);
        if (idx >= 0) stored[idx] = { ...bp, enabled: bp.id === 'builtin_apple_hk' ? false : ex.enabled };
      }
    });
  }
  safeStorageSet('mf_plugins_v1', stored);
  return stored;
}

let mfStoredPlugins = loadAndUpgradePlugins();
let mfUserVars = safeStorageGet('mf_user_vars_v1', {});
let mfActivePlatform = 'all';
const mfCompiledCache = new Map();

let tracks = safeStorageGet('tracks_v4', []);
let onlineMusicHist = safeStorageGet('online_music_hist_v1', []);
let onlinePlayHist = safeStorageGet('online_play_hist_v1', []);
let currentTrackIdx = -1;
let isPlayingOnlineStream = false;
let loopMode = 'list';
let activeEqPreset = 'flat';
let nativeDurationMs = 0;
let isUserSeeking = false;
let parsedLyrics = [];
let activeLyricIndex = -1;
let currentSongMeta = null; // { title, artist, platform, artwork }

let ambCtx = null, ambNodes = [], ambGain = null, sleepTimeout = null;
const EQ_PRESETS = {
  flat: { b: 0, m: 0, t: 0 },
  bass: { b: 9, m: 1, t: -1 },
  vocal: { b: -2, m: 6, t: 4 },
  sleep: { b: 2, m: -2, t: -7 },
  hall: { b: 5, m: 2, t: 6 }
};

let deps = {
  NativeTools: null,
  showToast: () => {},
  openModal: () => {},
  closeModal: () => {}
};

function fmtSec(sec) {
  if (!isFinite(sec) || sec <= 0) return '00:00';
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

function compileMfPlugin(record) {
  const cacheKey = `${record.id}_${record.code?.length || 0}`;
  if (mfCompiledCache.has(cacheKey)) return mfCompiledCache.get(cacheKey);
  const mod = { exports: {} };
  const pluginVars = mfUserVars[record.id] || {};
  const envObj = {
    getUserVariables: () => ({ ...pluginVars }),
    os: Capacitor.isNativePlatform() ? 'android' : 'web',
    appVersion: '2.5.0'
  };
  const customRequire = (name) => ({
    axios: mfAxios,
    cheerio: mfCheerio,
    'crypto-js': CryptoJS,
    dayjs,
    he,
    qs,
    buffer: { Buffer: BufferShim }
  }[name] || {});
  new Function('require', 'module', 'exports', 'env', 'Buffer', 'console', record.code)(
    customRequire, mod, mod.exports, envObj, BufferShim, console
  );
  const inst = mod.exports?.default || mod.exports;
  if (!inst || !inst.platform) throw new Error('非标准 MusicFree 插件');
  mfCompiledCache.set(cacheKey, inst);
  return inst;
}

function getAllLoadedMfPlugins() {
  return mfStoredPlugins.map(rec => {
    try { return { rec, inst: compileMfPlugin(rec) }; }
    catch (e) { return { rec, inst: null, error: e.message }; }
  });
}

function saveMfPlugins() {
  safeStorageSet('mf_plugins_v1', mfStoredPlugins);
  mfCompiledCache.clear();
  renderMfSourceTabs();
}

async function installSingleMfPluginFromCode(code, srcUrl = '') {
  const tempRec = { id: 'mf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), enabled: true, builtin: false, srcUrl, code };
  const inst = compileMfPlugin(tempRec);
  const finalSrc = srcUrl || inst.srcUrl || '';
  const existIdx = mfStoredPlugins.findIndex(p => {
    try { return compileMfPlugin(p).platform === inst.platform; } catch { return false; }
  });
  const record = { id: existIdx >= 0 ? mfStoredPlugins[existIdx].id : tempRec.id, enabled: true, builtin: false, srcUrl: finalSrc, code };
  if (existIdx >= 0) mfStoredPlugins[existIdx] = record;
  else mfStoredPlugins.unshift(record);
  saveMfPlugins();
  return inst.platform;
}

async function installMfFromUrl(url) {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) throw new Error('请输入有效链接');
  const txt = await httpGetText(cleanUrl);
  const trimmed = txt.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed) ? parsed : (parsed.plugins || []);
    if (!items.length) throw new Error('订阅 JSON 中未找到 plugins');
    let ok = 0, fail = 0;
    for (const item of items) {
      if (!item?.url) continue;
      try {
        const code = await httpGetText(item.url, {}, 9000);
        await installSingleMfPluginFromCode(code, item.url);
        ok++;
      } catch { fail++; }
    }
    return `订阅安装完成：成功 ${ok} 个${fail ? `，跳过不可达 ${fail} 个` : ''}`;
  }
  return `已安装 MusicFree 插件【${await installSingleMfPluginFromCode(txt, cleanUrl)}】`;
}

// ==================== 跨源智能 LRC 歌词匹配 ====================
function cleanSongKeyword(title, artist = '') {
  const cleanT = String(title || '')
    .replace(/【[^】]*】|\[[^\]]*\]|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/Hi-?Res|FLAC|无损|音质|完整版|高清|MV|Live|原唱|翻唱/gi, ' ')
    .replace(/[《》"'|｜\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanA = String(artist || '').replace(/未知歌手|Bilibili|5sing歌手/gi, '').trim();
  return (cleanT + (cleanA ? ' ' + cleanA : '')).trim().slice(0, 48);
}

async function fetchAutoCrossSourceLyric(title, artist = '') {
  const kw = cleanSongKeyword(title, artist);
  if (!kw) return '';
  try {
    const sr = await httpGetJson(
      `https://music.163.com/api/search/get/web?s=${encodeURIComponent(kw)}&type=1&offset=0&limit=3`,
      { Referer: 'https://music.163.com/' },
      6000
    );
    const songId = sr?.result?.songs?.[0]?.id;
    if (!songId) return '';
    const lr = await httpGetJson(
      `https://music.163.com/api/song/lyric?id=${songId}&lv=1&tv=-1`,
      { Referer: 'https://music.163.com/' },
      6000
    );
    return lr?.lrc?.lyric || '';
  } catch {
    return '';
  }
}

function parseLrc(rawLrc) {
  const lines = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  String(rawLrc || '').split(/\r?\n/).forEach(row => {
    const times = [];
    let m;
    while ((m = regex.exec(row)) !== null) {
      times.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + (m[3] ? Number(m[3].padEnd(3, '0')) : 0));
    }
    const text = row.replace(regex, '').trim();
    if (text && times.length) times.forEach(t => lines.push({ timeMs: t, text }));
  });
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

function renderLyricsBox(rawLrc, fallbackMsg = '暂无同步歌词') {
  const box = document.getElementById('lyricBox');
  if (!box) return;
  parsedLyrics = parseLrc(rawLrc);
  activeLyricIndex = -1;
  if (!parsedLyrics.length) {
    box.innerHTML = `<div class="sub-text">${escapeHtml(fallbackMsg)}</div>`;
    return;
  }
  box.innerHTML = parsedLyrics
    .map((l, i) => `<div class="lyric-line" data-lidx="${i}" data-ms="${l.timeMs}">${escapeHtml(l.text)}</div>`)
    .join('');
  box.querySelectorAll('.lyric-line').forEach(el => {
    el.onclick = async () => {
      const ms = Number(el.dataset.ms || 0);
      const audioPlayer = document.getElementById('audioPlayer');
      if (Capacitor.isNativePlatform()) await deps.NativeTools.audioSeek({ positionMs: ms }).catch(() => {});
      else if (audioPlayer && isFinite(audioPlayer.duration)) audioPlayer.currentTime = ms / 1000;
      updateActiveLyric(ms);
    };
  });
}

function updateActiveLyric(currentMs) {
  if (!parsedLyrics.length) return;
  let idx = -1;
  for (let i = 0; i < parsedLyrics.length; i++) {
    if (parsedLyrics[i].timeMs <= currentMs + 260) idx = i;
    else break;
  }
  if (idx === activeLyricIndex) return;
  activeLyricIndex = idx;
  const box = document.getElementById('lyricBox');
  if (!box) return;
  box.querySelectorAll('.lyric-line.active').forEach(el => el.classList.remove('active'));
  if (idx >= 0) {
    const el = box.querySelector(`.lyric-line[data-lidx="${idx}"]`);
    if (el) {
      el.classList.add('active');
      box.scrollTo({ top: Math.max(0, el.offsetTop - box.clientHeight / 2 + 14), behavior: 'smooth' });
    }
  }
}

// ==================== 插件管理 UI ====================
function renderMfSourceTabs() {
  const enabledList = getAllLoadedMfPlugins().filter(x => x.rec.enabled && x.inst);
  const cntEl = document.getElementById('mfPluginCount');
  if (cntEl) cntEl.textContent = String(enabledList.length);
  const tabs = document.getElementById('mfSourceTabs');
  if (!tabs) return;
  tabs.innerHTML = '';
  const allBtn = document.createElement('button');
  allBtn.className = 'day-pill' + (mfActivePlatform === 'all' ? ' active' : '');
  allBtn.textContent = `全部源(${enabledList.length})`;
  allBtn.onclick = () => { mfActivePlatform = 'all'; renderMfSourceTabs(); };
  tabs.appendChild(allBtn);
  enabledList.forEach(({ inst }) => {
    const b = document.createElement('button');
    b.className = 'day-pill' + (mfActivePlatform === inst.platform ? ' active' : '');
    b.textContent = inst.platform;
    b.onclick = () => { mfActivePlatform = inst.platform; renderMfSourceTabs(); };
    tabs.appendChild(b);
  });
}

function openMfPluginManagerModal() {
  const box = document.createElement('div');
  box.innerHTML = `
    <div class="sub-text" style="margin-bottom:8px;">
      已内置 <strong>B站全曲库(完整版)</strong> + <strong>5sing完整曲库</strong> + <strong>网易公开</strong> + <strong>Audius</strong>；所有插件与订阅均只保存在本机，绝不上传公网。
    </div>
    <div style="margin-bottom:10px; padding:10px; border-radius:12px; background:var(--card-sub); border:1px solid var(--border);">
      <div style="font-size:12.5px; font-weight:700; margin-bottom:6px;">🌐 GitHub 开源免费 MusicFree 精选订阅源（一键装入）</div>
      ${CURATED_MF_HUBS.map((h, i) => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 0; border-bottom:1px dashed var(--border);">
          <div style="min-width:0; flex:1;">
            <div style="font-size:12.5px; font-weight:600;">${escapeHtml(h.name)}</div>
            <div class="sub-text" style="margin-top:1px;">${escapeHtml(h.desc)}</div>
          </div>
          <button class="btn btn-xs btn-green hub-install-btn" data-hidx="${i}">一键安装</button>
        </div>
      `).join('')}
    </div>
    <div class="search-row" style="margin-bottom:8px;">
      <input id="mfUrlInput" placeholder="或粘贴自定义 MusicFree 订阅 .json / .js 链接..." />
      <button class="btn btn-sm" id="mfInstallUrlBtn" style="white-space:nowrap;">安装</button>
    </div>
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" id="mfImportLocalBtn">📁 本地 .js</button>
      <button class="btn btn-sm btn-outline" id="mfUpdateAllBtn">🔄 更新外部插件</button>
      <button class="btn btn-sm btn-warn" id="mfResetBuiltinBtn">↺ 恢复内置全曲库</button>
    </div>
    <div id="mfPluginListHost"></div>
  `;

  const renderList = () => {
    const host = box.querySelector('#mfPluginListHost');
    const items = getAllLoadedMfPlugins();
    if (!items.length) { host.innerHTML = '<div class="sub-text">暂无插件</div>'; return; }
    host.innerHTML = '';
    items.forEach(({ rec, inst, error }) => {
      const row = document.createElement('div');
      row.className = 'item-row';
      const title = inst ? inst.platform : (rec.id + ' (异常)');
      const meta = inst ? `v${inst.version || '1.0'} · ${inst.author || '社区'}${rec.builtin ? ' · 内置' : ''}` : `错误: ${error}`;
      row.innerHTML = `
        <div style="flex:1; min-width:0;">
          <div style="font-weight:600; font-size:13px;">${escapeHtml(title)} ${rec.enabled ? '<span class="badge badge-green">启用</span>' : '<span class="badge badge-alarm">停用</span>'}</div>
          <div class="sub-text" style="word-break:break-all;">${escapeHtml(meta)}</div>
        </div>
        <div style="display:flex; gap:4px; flex-shrink:0;">
          <button class="btn btn-xs btn-outline toggle-btn">${rec.enabled ? '停用' : '启用'}</button>
          ${rec.srcUrl ? '<button class="btn btn-xs btn-green upd-btn">更新</button>' : ''}
          ${!rec.builtin ? '<button class="btn btn-xs btn-danger rm-btn">卸载</button>' : ''}
        </div>
      `;
      row.querySelector('.toggle-btn').onclick = () => { rec.enabled = !rec.enabled; saveMfPlugins(); renderList(); };
      row.querySelector('.upd-btn')?.addEventListener('click', async () => {
        deps.showToast(`🔄 更新 ${title}...`);
        try { deps.showToast('✅ ' + await installMfFromUrl(rec.srcUrl)); renderList(); }
        catch (e) { deps.showToast('❌ 更新失败：' + e.message); }
      });
      row.querySelector('.rm-btn')?.addEventListener('click', () => {
        if (!confirm(`卸载插件【${title}】？`)) return;
        mfStoredPlugins = mfStoredPlugins.filter(x => x.id !== rec.id);
        if (mfActivePlatform === title) mfActivePlatform = 'all';
        saveMfPlugins();
        renderList();
      });
      host.appendChild(row);
    });
  };
  renderList();

  box.querySelectorAll('.hub-install-btn').forEach(btn => {
    btn.onclick = async () => {
      const hub = CURATED_MF_HUBS[Number(btn.dataset.hidx)];
      btn.disabled = true; btn.textContent = '拉取中...';
      try {
        const msg = await installMfFromUrl(hub.url);
        deps.showToast('✅ ' + msg, 3000);
        renderList();
      } catch (e) {
        deps.showToast('❌ 拉取失败：' + e.message, 3000);
      } finally {
        btn.disabled = false; btn.textContent = '一键安装';
      }
    };
  });

  box.querySelector('#mfInstallUrlBtn').onclick = async () => {
    const u = box.querySelector('#mfUrlInput').value.trim();
    if (!u) return deps.showToast('⚠️ 请先粘贴链接');
    deps.showToast('🔌 正在安装 MusicFree 插件...');
    try {
      const msg = await installMfFromUrl(u);
      box.querySelector('#mfUrlInput').value = '';
      deps.showToast('✅ ' + msg, 2800);
      renderList();
    } catch (e) { deps.showToast('❌ 安装失败：' + e.message, 3000); }
  };

  box.querySelector('#mfImportLocalBtn').onclick = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await deps.NativeTools.pickFiles({ accept: '*/*', multiple: true });
        let ok = 0;
        for (const f of (res.files || [])) {
          const ex = await deps.NativeTools.extractText({ localPath: f.localPath, mode: 'local' });
          if (ex?.text) { await installSingleMfPluginFromCode(ex.text, ''); ok++; }
        }
        deps.showToast(`✅ 本地导入 ${ok} 个插件`);
        renderList();
      } catch (e) { if (!String(e.message).includes('取消')) deps.showToast('❌ 导入失败：' + e.message); }
    } else {
      document.getElementById('fallbackPluginFileInput')?.click();
    }
  };

  box.querySelector('#mfUpdateAllBtn').onclick = async () => {
    const targets = mfStoredPlugins.filter(p => p.srcUrl);
    if (!targets.length) return deps.showToast('暂无可更新的外部插件');
    let ok = 0;
    for (const p of targets) { try { await installMfFromUrl(p.srcUrl); ok++; } catch {} }
    deps.showToast(`✅ 已更新 ${ok}/${targets.length} 个插件`);
    renderList();
  };

  box.querySelector('#mfResetBuiltinBtn').onclick = () => {
    const customs = mfStoredPlugins.filter(p => !p.builtin);
    mfStoredPlugins = [...BUILTIN_MF_PLUGINS.map(p => ({ ...p })), ...customs];
    saveMfPlugins();
    renderList();
    deps.showToast('✅ 已恢复最新内置全曲库音源');
  };

  deps.openModal('🧩 MusicFree 音源插件中心', box);
}

// ==================== 播放器核心与智能换完整源 ====================
function updateTrackUiHeader(title, format, artwork = '', subStatus = '') {
  const np = document.getElementById('nowPlaying');
  const badge = document.getElementById('nowFormatBadge');
  const cover = document.getElementById('nowCoverImg');
  const sub = document.getElementById('nowSubStatus');
  if (np) np.textContent = title || '未选择曲目';
  if (badge) {
    badge.textContent = format || 'AUDIO';
    badge.style.display = title ? 'inline-block' : 'none';
  }
  if (cover) {
    if (artwork) { cover.src = artwork; cover.style.display = 'block'; }
    else cover.style.display = 'none';
  }
  if (sub && subStatus) sub.textContent = subStatus;
}

function setCoverSpinning(spinning) {
  document.getElementById('nowCoverImg')?.classList.toggle('spinning', !!spinning);
}

function showSwitchFullBtn(visible) {
  const btn = document.getElementById('switchFullSourceBtn');
  if (btn) btn.style.display = visible ? 'inline-flex' : 'none';
}

function saveTracks() {
  safeStorageSet('tracks_v4', tracks);
  renderTracks();
}

function getTrackSource(t) { return t.uri || t.localPath || t.onlineUrl || t.webUrl || ''; }
function getTrackHeadersJson(t) { return JSON.stringify(t.headers || {}); }

function renderOnlineHistoryBox() {
  const box = document.getElementById('onlineMusicHistoryBox');
  if (!box) return;
  box.innerHTML = '';

  const searchHdr = document.createElement('div');
  searchHdr.className = 'sub-text';
  searchHdr.style.cssText = 'display:flex; justify-content:space-between; margin-bottom:4px; margin-top:0;';
  searchHdr.innerHTML = `<span>🕒 搜歌历史 (${onlineMusicHist.length})</span>${onlineMusicHist.length ? '<button class="btn btn-xs btn-danger" id="clrSearchHistBtn">清空</button>' : ''}`;
  box.appendChild(searchHdr);

  if (onlineMusicHist.length) {
    const pills = document.createElement('div');
    pills.className = 'day-tabs';
    pills.style.paddingBottom = '4px';
    onlineMusicHist.forEach(kw => {
      const p = document.createElement('button');
      p.className = 'day-pill';
      p.textContent = kw;
      p.onclick = () => {
        document.getElementById('onlineMusicQuery').value = kw;
        searchOnlineMusic(kw);
      };
      pills.appendChild(p);
    });
    box.appendChild(pills);
    searchHdr.querySelector('#clrSearchHistBtn').onclick = () => {
      onlineMusicHist = [];
      safeStorageSet('online_music_hist_v1', []);
      renderOnlineHistoryBox();
    };
  } else {
    const empty = document.createElement('div');
    empty.className = 'sub-text';
    empty.textContent = '试试搜索「晴天」「青花瓷」「夜曲」或任意歌手，默认优先全曲库完整版';
    box.appendChild(empty);
  }

  if (onlinePlayHist.length) {
    const playHdr = document.createElement('div');
    playHdr.className = 'sub-text';
    playHdr.style.cssText = 'display:flex; justify-content:space-between; margin:6px 0 4px; padding-top:6px; border-top:1px dashed var(--border);';
    playHdr.innerHTML = `<span>🎧 最近听过 (${onlinePlayHist.length})</span><button class="btn btn-xs btn-danger" id="clrPlayHistBtn">清空</button>`;
    box.appendChild(playHdr);
    playHdr.querySelector('#clrPlayHistBtn').onclick = () => {
      onlinePlayHist = [];
      safeStorageSet('online_play_hist_v1', []);
      renderOnlineHistoryBox();
    };
    const pRow = document.createElement('div');
    pRow.className = 'day-tabs';
    pRow.style.paddingBottom = '2px';
    onlinePlayHist.forEach(item => {
      const b = document.createElement('button');
      b.className = 'day-pill';
      b.textContent = `▶️ ${item.title}`;
      b.onclick = () => playSingleOnlineUrl(item.url, item.title, item.format, item.headers || {}, '', item.artwork || '');
      pRow.appendChild(b);
    });
    box.appendChild(pRow);
  }
}

async function playSingleOnlineUrl(url, title, format, headers = {}, rawLrc = '', artwork = '', meta = null) {
  const audioPlayer = document.getElementById('audioPlayer');
  const playPauseBtn = document.getElementById('playPauseBtn');
  isPlayingOnlineStream = true;
  currentTrackIdx = -1;
  currentSongMeta = meta || { title, artist: '', platform: format, artwork };
  renderTracks();
  updateTrackUiHeader(title, format, artwork, `正在通过 ${format} 播放...`);
  showSwitchFullBtn(true);

  if (rawLrc) {
    renderLyricsBox(rawLrc);
  } else {
    renderLyricsBox('', '🔍 正在自动跨源匹配同步歌词...');
    fetchAutoCrossSourceLyric(currentSongMeta.title, currentSongMeta.artist).then(autoLrc => {
      if (currentSongMeta?.title === (meta?.title || title)) {
        renderLyricsBox(autoLrc, autoLrc ? '' : '🎵 正在播放（暂未匹配到同步歌词）');
      }
    });
  }

  onlinePlayHist = [{ url, title, format, headers, artwork }, ...onlinePlayHist.filter(x => x.url !== url)].slice(0, 12);
  safeStorageSet('online_play_hist_v1', onlinePlayHist);
  renderOnlineHistoryBox();

  if (Capacitor.isNativePlatform()) {
    try {
      await deps.NativeTools.audioPlayList({
        paths: [url], titles: [title], formats: [format || 'STREAM'],
        headers: [JSON.stringify(headers || {})],
        index: 0, loopMode: 'single',
        speed: Number(document.getElementById('playSpeed').value),
        bass: Number(document.getElementById('eqBass').value),
        mid: Number(document.getElementById('eqMid').value),
        treble: Number(document.getElementById('eqTreble').value)
      });
      if (playPauseBtn) playPauseBtn.textContent = '⏸ 暂停';
      setCoverSpinning(true);
      applySleepTimer();
    } catch (e) {
      deps.showToast('❌ 播放失败，可点「🔁 换完整源」切换', 2600);
      setCoverSpinning(false);
    }
  } else {
    const isLocal = typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');
    const playUrl = (isLocal && Object.keys(headers || {}).length) ? buildLocalProxyUrl(url, headers) : url;
    audioPlayer.src = playUrl;
    audioPlayer.play().then(() => {
      if (playPauseBtn) playPauseBtn.textContent = '⏸ 暂停';
      setCoverSpinning(true);
    }).catch(() => {
      deps.showToast('⚠️ 当前源暂无法播放，点「🔁 换完整源」切换其他音源', 3000);
      setCoverSpinning(false);
    });
  }
}

async function playMusicFreeSong(pluginInst, songItem) {
  const quality = document.getElementById('mfQualitySelect')?.value || 'high';
  deps.showToast(`🎵 正在通过【${pluginInst.platform}】解析音频...`, 1800);
  const mediaRes = typeof pluginInst.getMediaSource === 'function'
    ? await pluginInst.getMediaSource(songItem, quality)
    : { url: songItem.url };
  if (!mediaRes?.url) throw new Error('该音源未返回可播放地址');
  const headers = { ...(mediaRes.headers || {}) };
  if (mediaRes.userAgent && !headers['User-Agent']) headers['User-Agent'] = mediaRes.userAgent;
  const fullTitle = `${songItem.title || '未知歌曲'} - ${songItem.artist || '未知歌手'}`;
  const fmt = /\.flac/i.test(mediaRes.url) ? 'FLAC' : (/\.m4[as]/i.test(mediaRes.url) ? 'M4A' : 'MP3');
  let rawLrc = '';
  if (typeof pluginInst.getLyric === 'function') {
    try {
      const l = await pluginInst.getLyric(songItem);
      rawLrc = l?.rawLrc || (l?.lrc ? await httpGetText(l.lrc) : '');
    } catch {}
  }
  await playSingleOnlineUrl(mediaRes.url, fullTitle, `${pluginInst.platform}·${fmt}`, headers, rawLrc, songItem.artwork || '', {
    title: songItem.title || fullTitle,
    artist: songItem.artist || '',
    platform: pluginInst.platform,
    artwork: songItem.artwork || ''
  });
}

async function trySwitchToFullSource() {
  if (!currentSongMeta?.title) return;
  const kw = cleanSongKeyword(currentSongMeta.title, currentSongMeta.artist) || currentSongMeta.title;
  deps.showToast(`🔁 正在其他完整音源检索「${kw}」...`, 2200);
  const candidates = getAllLoadedMfPlugins().filter(
    x => x.rec.enabled && x.inst && typeof x.inst.search === 'function' && x.inst.platform !== currentSongMeta.platform && !x.inst.platform.includes('试听')
  );
  // 优先：5sing (桌面&安卓通吃) -> B站全曲库 -> 其他已启用完整源
  candidates.sort((a, b) => {
    const score = (p) => p.includes('5sing') ? 0 : (p.includes('B站') ? 1 : 2);
    return score(a.inst.platform) - score(b.inst.platform);
  });
  for (const { inst } of candidates) {
    try {
      const res = await inst.search(kw, 1, 'music');
      const first = (res?.data || [])[0];
      if (first) {
        await playMusicFreeSong(inst, first);
        deps.showToast(`✅ 已切换至【${inst.platform}】完整版！`, 2400);
        return;
      }
    } catch {}
  }
  deps.showToast('未在其他音源找到同名曲目，可在插件管理安装更多聚合源', 2800);
}

async function playTrackAt(idx) {
  if (!tracks.length) return;
  const audioPlayer = document.getElementById('audioPlayer');
  const playPauseBtn = document.getElementById('playPauseBtn');
  isPlayingOnlineStream = false;
  currentTrackIdx = (idx + tracks.length) % tracks.length;
  const t = tracks[currentTrackIdx];
  currentSongMeta = { title: t.name, artist: '', platform: t.format || '本地', artwork: t.artwork || '' };
  updateTrackUiHeader(t.name, t.format, t.artwork || '', t.isOnlineRef ? '收藏在线流' : '本地原路径直读');
  showSwitchFullBtn(!!t.isOnlineRef);
  renderTracks();

  renderLyricsBox('', '🔍 正在自动匹配歌词...');
  fetchAutoCrossSourceLyric(t.name).then(lrc => {
    if (!isPlayingOnlineStream && currentTrackIdx >= 0 && tracks[currentTrackIdx]?.id === t.id) {
      renderLyricsBox(lrc, lrc ? '' : '🎵 正在播放歌单曲目');
    }
  });

  if (Capacitor.isNativePlatform()) {
    try {
      await deps.NativeTools.audioPlayList({
        paths: tracks.map(getTrackSource),
        titles: tracks.map(x => x.name || '音乐'),
        formats: tracks.map(x => x.format || 'AUDIO'),
        headers: tracks.map(getTrackHeadersJson),
        index: currentTrackIdx, loopMode,
        speed: Number(document.getElementById('playSpeed').value),
        bass: Number(document.getElementById('eqBass').value),
        mid: Number(document.getElementById('eqMid').value),
        treble: Number(document.getElementById('eqTreble').value)
      });
      if (playPauseBtn) playPauseBtn.textContent = '⏸ 暂停';
      setCoverSpinning(true);
      applySleepTimer();
    } catch (err) {
      if (playPauseBtn) playPauseBtn.textContent = '▶️ 播放';
      setCoverSpinning(false);
      deps.showToast('❌ 播放失败：' + err.message);
    }
  } else {
    audioPlayer.src = getTrackSource(t);
    audioPlayer.play().then(() => {
      if (playPauseBtn) playPauseBtn.textContent = '⏸ 暂停';
      setCoverSpinning(true);
    }).catch(() => {});
  }
}

async function searchOnlineMusic(query) {
  const q = query.trim();
  const resBox = document.getElementById('onlineMusicResults');
  if (!resBox) return;
  resBox.innerHTML = '';
  if (!q) return;

  onlineMusicHist = [q, ...onlineMusicHist.filter(x => x !== q)].slice(0, 12);
  safeStorageSet('online_music_hist_v1', onlineMusicHist);
  renderOnlineHistoryBox();

  const plugins = getAllLoadedMfPlugins().filter(
    x => x.rec.enabled && x.inst && typeof x.inst.search === 'function' && (mfActivePlatform === 'all' || x.inst.platform === mfActivePlatform)
  );
  if (!plugins.length) {
    resBox.innerHTML = '<div class="sub-text" style="padding:8px;">请先点上方「🔌 插件/源」启用或安装 MusicFree 音源！</div>';
    return;
  }

  resBox.innerHTML = `<div class="sub-text" style="padding:10px; text-align:center;">🔍 正在 ${plugins.length} 个音源并行搜索「${escapeHtml(q)}」...</div>`;
  const results = [];
  await Promise.allSettled(plugins.map(async ({ inst }) => {
    try {
      const r = await inst.search(q, 1, 'music');
      (r?.data || []).slice(0, 8).forEach(item => results.push({ plugin: inst, item }));
    } catch {}
  }));

  resBox.innerHTML = '';
  if (!results.length) {
    resBox.innerHTML = '<div class="sub-text" style="padding:10px; text-align:center;">未搜到结果，可点「🔌 插件/源」一键安装社区全平台聚合源~</div>';
    return;
  }

  // 完整版优先排序（排在 30s 试听之前）
  results.sort((a, b) => (a.item.isPreview ? 1 : 0) - (b.item.isPreview ? 1 : 0));

  results.slice(0, 28).forEach(({ plugin, item }) => {
    const row = document.createElement('div');
    row.className = 'item-row';
    const title = item.title || '未知歌曲';
    const artist = item.artist || '未知歌手';
    const durBadge = item.duration > 0 ? `<span class="badge">${fmtSec(item.duration)}</span>` : '';
    const fullBadge = item.isPreview
      ? '<span class="badge badge-urgent">30s试听</span>'
      : (item.isFull ? '<span class="badge badge-green">完整版</span>' : '');
    row.innerHTML = `
      <div style="display:flex; gap:10px; align-items:center; flex:1; min-width:0;">
        ${item.artwork ? `<img src="${escapeHtml(item.artwork)}" class="cover-img" loading="lazy" onerror="this.onerror=null;this.style.display='none';" />` : `<div class="cover-img" style="display:flex;align-items:center;justify-content:center;font-size:20px;">🎵</div>`}
        <div style="min-width:0; flex:1;">
          <div style="font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(title)}</div>
          <div class="sub-text" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
            <span class="badge badge-alarm">${escapeHtml(plugin.platform)}</span>${fullBadge}${durBadge}${escapeHtml(artist)}
          </div>
        </div>
      </div>
      <div style="display:flex; gap:4px; flex-shrink:0;">
        <button class="btn btn-sm play-online">▶️</button>
        <button class="btn btn-sm btn-outline fav-online">⭐</button>
      </div>
    `;
    row.querySelector('.play-online').onclick = async () => {
      try { await playMusicFreeSong(plugin, item); }
      catch (e) { deps.showToast(`❌ ${plugin.platform} 播放失败：${e.message}，试试点其他源`, 2800); }
    };
    row.querySelector('.fav-online').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.textContent = '...';
      try {
        const m = typeof plugin.getMediaSource === 'function'
          ? await plugin.getMediaSource(item, document.getElementById('mfQualitySelect')?.value || 'high')
          : { url: item.url };
        if (!m?.url) throw new Error('无法获取音频链接');
        const hdrs = { ...(m.headers || {}) };
        if (m.userAgent && !hdrs['User-Agent']) hdrs['User-Agent'] = m.userAgent;
        tracks.push({
          id: Date.now() + Math.random(),
          name: `${title} - ${artist}`,
          format: plugin.platform,
          artwork: item.artwork || '',
          size: 0, onlineUrl: m.url, headers: hdrs, isOnlineRef: true
        });
        saveTracks();
        await syncPlaylistWithoutInterrupt();
        btn.textContent = '✅';
        btn.disabled = true;
      } catch (err) {
        btn.textContent = '⭐';
        deps.showToast('❌ 收藏失败：' + err.message);
      }
    };
    resBox.appendChild(row);
  });
}

async function syncPlaylistWithoutInterrupt() {
  if (!Capacitor.isNativePlatform() || isPlayingOnlineStream) return;
  try {
    await deps.NativeTools.audioUpdatePlaylist({
      paths: tracks.map(getTrackSource),
      titles: tracks.map(x => x.name || '音乐'),
      formats: tracks.map(x => x.format || 'AUDIO'),
      headers: tracks.map(getTrackHeadersJson)
    });
  } catch {}
}

function renderTracks() {
  const list = document.getElementById('trackList');
  if (!list) return;
  if (!tracks.length) {
    list.innerHTML = '<div class="sub-text" style="text-align:center; padding:10px;">收藏在线曲目或导入本地 MP3/FLAC/WAV/M4A（原路径直读 0MB 占用）🎶</div>';
    return;
  }
  list.innerHTML = '';
  tracks.forEach((t, i) => {
    const isActive = !isPlayingOnlineStream && i === currentTrackIdx;
    const div = document.createElement('div');
    div.className = 'item-row' + (isActive ? ' playing-row' : '');
    const sizeText = t.isOnlineRef ? '在线流 · 0MB占用' : `${((t.size || 0) / 1048576).toFixed(2)} MB · 原路径直读`;
    div.innerHTML = `
      <div style="flex:1; cursor:pointer; min-width:0;" class="play-track">
        <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${isActive ? '🔊 ' : ''}<span class="badge badge-fmt">${escapeHtml(t.format || 'AUDIO')}</span> ${escapeHtml(t.name)}</div>
        <div class="sub-text">${sizeText}</div>
      </div>
      <div style="display:flex; gap:4px; flex-shrink:0;">
        <button class="btn btn-xs btn-outline ren-btn">改名</button>
        <button class="btn btn-xs btn-danger del-btn">移除</button>
      </div>
    `;
    div.querySelector('.play-track').onclick = () => playTrackAt(i);
    div.querySelector('.ren-btn').onclick = async () => {
      const nn = prompt('新歌名：', t.name);
      if (nn && nn.trim()) {
        t.name = nn.trim();
        saveTracks();
        if (i === currentTrackIdx) updateTrackUiHeader(t.name, t.format, t.artwork || '');
        await syncPlaylistWithoutInterrupt();
      }
    };
    div.querySelector('.del-btn').onclick = async () => {
      tracks = tracks.filter(x => x.id !== t.id);
      if (i < currentTrackIdx) currentTrackIdx--;
      else if (i === currentTrackIdx) currentTrackIdx = -1;
      saveTracks();
      await syncPlaylistWithoutInterrupt();
    };
    list.appendChild(div);
  });
}

// ==================== 白噪音 & 定时关闭 ====================
function stopAmbient() {
  ambNodes.forEach(n => { try { n.stop?.(); n.disconnect?.(); } catch {} });
  ambNodes = [];
  document.querySelectorAll('.ambient-btn').forEach(b => b.classList.remove('playing'));
  if (Capacitor.isNativePlatform()) { try { deps.NativeTools.setKeepAlive({ active: false }); } catch {} }
}

function applySleepTimer() {
  if (sleepTimeout) { clearTimeout(sleepTimeout); sleepTimeout = null; }
  const mins = Number(document.getElementById('sleepTimer')?.value || 0);
  const st = document.getElementById('timerStatus');
  if (mins > 0) {
    if (st) st.textContent = `⏱️ 将在 ${mins} 分钟后自动停止播放`;
    sleepTimeout = setTimeout(async () => {
      stopAmbient();
      if (Capacitor.isNativePlatform()) { try { await deps.NativeTools.audioStop(); } catch {} }
      else document.getElementById('audioPlayer')?.pause();
      const btn = document.getElementById('playPauseBtn');
      if (btn) btn.textContent = '▶️ 播放';
      setCoverSpinning(false);
    }, mins * 60000);
  } else if (st) {
    st.textContent = '';
  }
}

function playAmbient(type, btnEl) {
  stopAmbient();
  ambCtx = ambCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (ambCtx.state === 'suspended') ambCtx.resume();
  ambGain = ambCtx.createGain();
  ambGain.gain.value = Number(document.getElementById('ambientVol')?.value || 0.5);
  ambGain.connect(ambCtx.destination);
  if (type === 'alpha') {
    [261.63, 329.63, 392.0, 493.88].forEach(freq => {
      const osc = ambCtx.createOscillator(), g = ambCtx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq; g.gain.value = 0.09;
      osc.connect(g); g.connect(ambGain); osc.start(); ambNodes.push(osc, g);
    });
  } else {
    const bs = ambCtx.sampleRate * 3, buf = ambCtx.createBuffer(1, bs, ambCtx.sampleRate), d = buf.getChannelData(0);
    let lo = 0;
    for (let i = 0; i < bs; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'fire' || type === 'ocean') { d[i] = (lo + 0.02 * w) / 1.02; lo = d[i]; d[i] *= 3.5; }
      else d[i] = w * 0.45;
    }
    const noise = ambCtx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const filter = ambCtx.createBiquadFilter();
    filter.type = type === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = type === 'rain' ? 1100 : (type === 'ocean' ? 420 : 260);
    noise.connect(filter);
    if (type === 'ocean') {
      const lfo = ambCtx.createOscillator(), lg = ambCtx.createGain(), wg = ambCtx.createGain();
      lfo.frequency.value = 0.12; lg.gain.value = 0.35; wg.gain.value = 0.65;
      lfo.connect(lg); lg.connect(wg.gain); filter.connect(wg); wg.connect(ambGain);
      lfo.start(); ambNodes.push(lfo, lg, wg);
    } else filter.connect(ambGain);
    noise.start(); ambNodes.push(noise, filter);
  }
  btnEl.classList.add('playing');
  if (Capacitor.isNativePlatform()) { try { deps.NativeTools.setKeepAlive({ active: true, title: btnEl.textContent }); } catch {} }
  applySleepTimer();
}

// ==================== 初始化入口 ====================
export function initMusicPro(hooks) {
  deps = { ...deps, ...(hooks || {}) };
  const audioPlayer = document.getElementById('audioPlayer');
  const musicSeek = document.getElementById('musicSeek');
  const curTimeEl = document.getElementById('curTime');
  const durTimeEl = document.getElementById('durTime');
  const playPauseBtn = document.getElementById('playPauseBtn');
  const loopModeBtn = document.getElementById('loopModeBtn');

  document.getElementById('openMfPluginModalBtn')?.addEventListener('click', openMfPluginManagerModal);
  document.getElementById('switchFullSourceBtn')?.addEventListener('click', trySwitchToFullSource);
  document.getElementById('searchOnlineMusicBtn')?.addEventListener('click', () => searchOnlineMusic(document.getElementById('onlineMusicQuery').value));
  document.getElementById('onlineMusicQuery')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') searchOnlineMusic(e.target.value); });
  document.getElementById('refreshOnlineMusicBtn')?.addEventListener('click', () => {
    const cur = document.getElementById('onlineMusicQuery').value.trim() || onlineMusicHist[0] || '华语经典';
    document.getElementById('onlineMusicQuery').value = cur;
    searchOnlineMusic(cur);
    deps.showToast('🔄 已刷新搜索');
  });

  document.getElementById('fallbackPluginFileInput')?.addEventListener('change', async (e) => {
    for (const f of e.target.files) {
      try { await installSingleMfPluginFromCode(await f.text(), ''); deps.showToast(`✅ 已导入 ${f.name}`); }
      catch (err) { deps.showToast(`❌ 插件无效：${err.message}`); }
    }
    e.target.value = '';
  });

  const syncEqToEngine = () => {
    const b = Number(document.getElementById('eqBass').value);
    const m = Number(document.getElementById('eqMid').value);
    const t = Number(document.getElementById('eqTreble').value);
    document.getElementById('eqBassVal').textContent = `${b > 0 ? '+' : ''}${b}dB`;
    document.getElementById('eqMidVal').textContent = `${m > 0 ? '+' : ''}${m}dB`;
    document.getElementById('eqTrebleVal').textContent = `${t > 0 ? '+' : ''}${t}dB`;
    if (Capacitor.isNativePlatform()) deps.NativeTools.audioSetEq({ bass: b, mid: m, treble: t, preset: activeEqPreset }).catch(() => {});
  };

  document.querySelectorAll('#eqPresets .eq-pill').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('#eqPresets .eq-pill').forEach(x => x.classList.remove('active'));
    btn.classList.add('active');
    activeEqPreset = btn.dataset.eq;
    const p = EQ_PRESETS[activeEqPreset] || EQ_PRESETS.flat;
    document.getElementById('eqBass').value = p.b;
    document.getElementById('eqMid').value = p.m;
    document.getElementById('eqTreble').value = p.t;
    syncEqToEngine();
  }));
  ['eqBass', 'eqMid', 'eqTreble'].forEach(id => document.getElementById(id)?.addEventListener('input', syncEqToEngine));

  document.getElementById('playSpeed')?.addEventListener('change', (e) => {
    const sp = Number(e.target.value);
    if (Capacitor.isNativePlatform()) deps.NativeTools.audioSetSpeed({ speed: sp }).catch(() => {});
    else if (audioPlayer) audioPlayer.playbackRate = sp;
  });

  loopModeBtn?.addEventListener('click', () => {
    if (loopMode === 'list') { loopMode = 'single'; loopModeBtn.textContent = '🔂 单曲'; }
    else if (loopMode === 'single') { loopMode = 'shuffle'; loopModeBtn.textContent = '🔀 随机'; }
    else { loopMode = 'list'; loopModeBtn.textContent = '🔁 列表'; }
    if (Capacitor.isNativePlatform()) deps.NativeTools.audioSetLoopMode({ loopMode }).catch(() => {});
  });

  audioPlayer?.addEventListener('timeupdate', () => {
    if (!Capacitor.isNativePlatform() && !isUserSeeking && audioPlayer.duration) {
      curTimeEl.textContent = fmtSec(audioPlayer.currentTime);
      durTimeEl.textContent = fmtSec(audioPlayer.duration);
      musicSeek.value = (audioPlayer.currentTime / audioPlayer.duration) * 100;
      updateActiveLyric(audioPlayer.currentTime * 1000);
    }
  });
  audioPlayer?.addEventListener('loadedmetadata', () => {
    if (!Capacitor.isNativePlatform() && audioPlayer.duration > 0 && audioPlayer.duration <= 35 && isPlayingOnlineStream) {
      const sub = document.getElementById('nowSubStatus');
      if (sub) sub.textContent = '⚠️ 检测到当前源仅约 30 秒试听，点右侧「🔁 换完整源」切完整版';
      showSwitchFullBtn(true);
    }
  });
  audioPlayer?.addEventListener('pause', () => { if (!Capacitor.isNativePlatform()) { playPauseBtn.textContent = '▶️ 播放'; setCoverSpinning(false); } });
  audioPlayer?.addEventListener('play', () => { if (!Capacitor.isNativePlatform()) { playPauseBtn.textContent = '⏸ 暂停'; setCoverSpinning(true); } });
  audioPlayer?.addEventListener('ended', () => {
    if (!Capacitor.isNativePlatform() && !isPlayingOnlineStream && tracks.length) {
      if (loopMode === 'single') playTrackAt(currentTrackIdx);
      else if (loopMode === 'shuffle') playTrackAt(Math.floor(Math.random() * tracks.length));
      else playTrackAt(currentTrackIdx + 1);
    }
  });

  let lastNativeErr = '';
  setInterval(async () => {
    if (!Capacitor.isNativePlatform() || document.visibilityState !== 'visible') return;
    try {
      const st = await deps.NativeTools.audioGetStatus();
      if (!st) return;
      nativeDurationMs = st.durationMs || 0;
      playPauseBtn.textContent = st.playing ? '⏸ 暂停' : '▶️ 播放';
      setCoverSpinning(!!st.playing);
      if (st.lastError && st.lastError !== lastNativeErr) {
        lastNativeErr = st.lastError;
        const sub = document.getElementById('nowSubStatus');
        if (sub) sub.textContent = `⚠️ 当前音源暂不可播，点右侧「🔁 换完整源」自动切换`;
        showSwitchFullBtn(true);
      }
      if (nativeDurationMs > 0 && nativeDurationMs <= 35000 && isPlayingOnlineStream) {
        const sub = document.getElementById('nowSubStatus');
        if (sub) sub.textContent = '⚠️ 当前源疑似 30 秒试听，可点右侧「🔁 换完整源」';
        showSwitchFullBtn(true);
      }
      if (!isPlayingOnlineStream && st.index >= 0 && st.index < tracks.length && st.index !== currentTrackIdx) {
        currentTrackIdx = st.index;
        updateTrackUiHeader(tracks[currentTrackIdx].name, tracks[currentTrackIdx].format, tracks[currentTrackIdx].artwork || '');
        renderTracks();
      } else if (st.title && document.getElementById('nowPlaying').textContent !== st.title && st.durationMs > 0) {
        updateTrackUiHeader(st.title, st.format || 'AUDIO');
      }
      if (!isUserSeeking && nativeDurationMs > 0) {
        curTimeEl.textContent = fmtSec((st.currentMs || 0) / 1000);
        durTimeEl.textContent = fmtSec(nativeDurationMs / 1000);
        musicSeek.value = ((st.currentMs || 0) / nativeDurationMs) * 100;
        updateActiveLyric(st.currentMs || 0);
      }
    } catch {}
  }, 450);

  musicSeek?.addEventListener('pointerdown', () => { isUserSeeking = true; });
  musicSeek?.addEventListener('touchstart', () => { isUserSeeking = true; }, { passive: true });
  musicSeek?.addEventListener('change', async () => {
    const pct = Number(musicSeek.value) / 100;
    if (Capacitor.isNativePlatform() && nativeDurationMs > 0) {
      await deps.NativeTools.audioSeek({ positionMs: Math.floor(pct * nativeDurationMs) }).catch(() => {});
    } else if (audioPlayer?.duration) {
      audioPlayer.currentTime = pct * audioPlayer.duration;
    }
    isUserSeeking = false;
  });

  playPauseBtn?.addEventListener('click', async () => {
    if (Capacitor.isNativePlatform()) {
      const st = await deps.NativeTools.audioGetStatus().catch(() => ({ playing: false }));
      if (st.playing) { await deps.NativeTools.audioPause(); playPauseBtn.textContent = '▶️ 播放'; setCoverSpinning(false); }
      else if (st.durationMs > 0) { await deps.NativeTools.audioResume(); playPauseBtn.textContent = '⏸ 暂停'; setCoverSpinning(true); }
      else if (tracks.length) playTrackAt(0);
    } else if (audioPlayer) {
      if (audioPlayer.paused) {
        if (audioPlayer.src) audioPlayer.play().catch(() => {});
        else if (tracks.length) playTrackAt(0);
      } else audioPlayer.pause();
    }
  });

  document.getElementById('prevTrackBtn')?.addEventListener('click', () => playTrackAt(currentTrackIdx - 1));
  document.getElementById('nextTrackBtn')?.addEventListener('click', () => playTrackAt(currentTrackIdx + 1));

  document.getElementById('nativeImportMusicBtn')?.addEventListener('click', async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await deps.NativeTools.pickAudioRefs({ multiple: true });
        const added = res.files || [];
        if (!added.length) return;
        added.forEach(f => tracks.push({ id: Date.now() + Math.random(), ...f }));
        saveTracks();
        await syncPlaylistWithoutInterrupt();
        deps.showToast(`✅ 已关联 ${added.length} 首本地音乐`);
      } catch (e) { if (!String(e.message).includes('取消')) deps.showToast('❌ 导入失败：' + e.message); }
    } else {
      document.getElementById('fallbackMusicInput')?.click();
    }
  });

  document.getElementById('fallbackMusicInput')?.addEventListener('change', (e) => {
    for (const file of e.target.files) {
      tracks.push({
        id: Date.now() + Math.random(),
        name: file.name,
        format: (file.name.split('.').pop() || 'AUDIO').toUpperCase(),
        size: file.size,
        webUrl: URL.createObjectURL(file)
      });
    }
    e.target.value = '';
    saveTracks();
  });

  document.getElementById('sleepTimer')?.addEventListener('change', applySleepTimer);
  document.querySelectorAll('.ambient-btn').forEach(btn => btn.addEventListener('click', () => playAmbient(btn.dataset.sound, btn)));
  document.getElementById('stopAmbientBtn')?.addEventListener('click', stopAmbient);
  document.getElementById('ambientVol')?.addEventListener('input', (e) => { if (ambGain) ambGain.gain.value = Number(e.target.value); });

  renderMfSourceTabs();
  renderTracks();
  renderOnlineHistoryBox();
}

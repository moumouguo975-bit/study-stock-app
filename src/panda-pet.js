import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { escapeHtml, safeStorageGet, safeStorageSet } from './utils.js';
import { exportAndSaveFile } from './doc-exporter.js';

const PANDA_CFG_KEY = 'panda_pet_cfg_v2';
const PANDA_OLD_CFG_KEY = 'panda_pet_cfg_v1';
const PANDA_CHAT_KEY = 'panda_pet_chat_v2';

export const PROVIDER_TEMPLATES = {
  ccswitch: {
    label: '🔌 CC-Switch / OneAPI / NewAPI 中转站',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:8000/v1',
    model: 'claude-3-7-sonnet-20250219',
    models: ['claude-3-7-sonnet-20250219', 'gpt-4o', 'gemini-2.5-pro', 'deepseek-chat', 'deepseek-reasoner']
  },
  workbuddy: {
    label: '🛠️ WorkBuddy / 第三方自定义中转网关',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:3000/v1',
    model: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'gpt-4o', 'gemini-2.5-flash', 'deepseek-chat']
  },
  anthropic: {
    label: '🟠 Anthropic Claude 原生/中转协议',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-7-sonnet-20250219',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022']
  },
  gemini: {
    label: '🔵 Google Gemini 原生协议',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash']
  },
  deepseek: {
    label: '🐋 DeepSeek 官方',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  siliconflow: {
    label: '⚡ 硅基流动 SiliconFlow (含免费模型)',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1']
  },
  openrouter: {
    label: '🌐 OpenRouter 多厂商聚合',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-3.7-sonnet',
    models: ['anthropic/claude-3.7-sonnet', 'google/gemini-2.5-pro-preview', 'openai/gpt-4o', 'deepseek/deepseek-chat-v3-0324']
  },
  qwen: {
    label: '☁️ 通义千问 DashScope',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    models: ['qwen-max', 'qwen-plus', 'qwen-vl-max', 'qwen-turbo']
  },
  zhipu: {
    label: '🧠 智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    models: ['glm-4-plus', 'glm-4v-plus', 'glm-4-flash']
  },
  ollama: {
    label: '🏠 本地 Ollama / LM Studio',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    models: ['qwen2.5:7b', 'deepseek-r1:8b', 'llama3.2-vision']
  }
};

export const PANDA_MODES = {
  agent: {
    label: '🤖 Agent操控',
    desc: '可自动读取/修改课表、提醒、分析资料、查词并直接导出 PDF / Excel',
    enableTools: true,
    extraPrompt: '你处于【Agent 智能操控模式】，可以主动调用 App 工具为用户查询或修改课表、添加/完成提醒、读取资料库文档（含 OCR）、整理笔记并导出真实 PDF 或 Excel 文件。请优先通过工具完成用户请求，执行后再清晰汇报结果。'
  },
  study: {
    label: '📚 资料精析',
    desc: '深度分析资料/题图，提炼考点、解答疑问，支持一键导出笔记/PDF/Excel',
    enableTools: true,
    extraPrompt: '你处于【学习辅导与资料精析模式】，请结构化拆解用户提供的资料或题目图片，给出核心知识点、解题步骤、易错点与复习表格（可用 Markdown 表格以便一键导出 Excel/PDF）；若用户要求导出文件或保存笔记，请直接调用对应工具。'
  },
  reasoning: {
    label: '🧠 深度思考',
    desc: '严谨推理、分步验证，适合高数/考研/代码/财经深度分析',
    enableTools: true,
    extraPrompt: '你处于【深度思考推理模式】，请先进行系统、严密的逐步逻辑推演，再给出精准结论和可执行方案。'
  },
  chat: {
    label: '💬 轻松对话',
    desc: '纯陪伴聊天，不调用外部操作工具，响应更快',
    enableTools: false,
    extraPrompt: '你处于【轻松对话模式】，无需调用工具，用简洁温暖的语气直接回复即可。'
  }
};

// ==================== 配置迁移与多档案管理 ====================
function createDefaultConfig() {
  const old = safeStorageGet(PANDA_OLD_CFG_KEY, null);
  const firstProfile = {
    id: 'prof_default',
    name: old?.preset && PROVIDER_TEMPLATES[old.preset] ? PROVIDER_TEMPLATES[old.preset].label.replace(/^[^\s]+\s/, '') : '默认配置',
    template: old?.preset || 'ccswitch',
    protocol: 'openai',
    baseUrl: old?.baseUrl || 'https://api.deepseek.com/v1',
    apiKey: old?.apiKey || '',
    model: old?.model || 'deepseek-chat',
    models: [old?.model || 'deepseek-chat', 'claude-3-7-sonnet-20250219', 'gemini-2.5-flash', 'gpt-4o'].filter((v, i, a) => v && a.indexOf(v) === i),
    customHeaders: ''
  };
  return {
    visible: old ? old.visible !== false : true,
    activeProfileId: firstProfile.id,
    profiles: [firstProfile],
    mode: 'agent',
    historyTurns: 10,
    temperature: 0.7,
    systemPrompt: '',
    ctxFlags: {
      schedule: old ? old.useAppContext !== false : true,
      reminders: old ? old.useAppContext !== false : true,
      weather: true
    },
    attachedFileIds: [],
    dockSide: old?.dockSide || 'right',
    docked: old ? !!old.docked : true,
    topPct: old?.topPct || 68
  };
}

let pandaCfg = safeStorageGet(PANDA_CFG_KEY, null) || createDefaultConfig();
if (!Array.isArray(pandaCfg.profiles) || !pandaCfg.profiles.length) {
  pandaCfg = createDefaultConfig();
}
if (!pandaCfg.ctxFlags) pandaCfg.ctxFlags = { schedule: true, reminders: true, weather: true };
if (!Array.isArray(pandaCfg.attachedFileIds)) pandaCfg.attachedFileIds = [];

let pandaHistory = safeStorageGet(PANDA_CHAT_KEY, []);
let pendingImages = []; // Array<{ name, dataUrl, base64, mime }>

let ctxHooks = {
  NativeTools: null,
  getContextSummary: () => '',
  getScheduleData: () => ({ currentWeek: 1, courses: [] }),
  getRemindersData: () => [],
  getWeatherSummary: () => '',
  getLibraryFiles: () => [],
  readLibraryFileText: async () => '',
  saveNoteToLibrary: () => ({ ok: true }),
  agentAddCourse: async () => ({ ok: false }),
  agentDeleteCourse: async () => ({ ok: false }),
  agentAddReminder: async () => ({ ok: false }),
  agentCompleteReminder: async () => ({ ok: false }),
  agentDeleteReminder: async () => ({ ok: false }),
  agentLookupAndSaveWord: async () => ({ ok: false }),
  showToast: () => {},
  openModal: () => {},
  closeModal: () => {}
};

export function getPandaConfig() { return pandaCfg; }
export function getActiveProfile() {
  return pandaCfg.profiles.find(p => p.id === pandaCfg.activeProfileId) || pandaCfg.profiles[0];
}
export function savePandaConfig(patch) {
  pandaCfg = { ...pandaCfg, ...(patch || {}) };
  safeStorageSet(PANDA_CFG_KEY, pandaCfg);
  applyPandaPositionAndState();
  return pandaCfg;
}
export function setPandaVisible(visible) { savePandaConfig({ visible: !!visible }); }

// ==================== 跨平台 HTTP 请求（支持 Android CapacitorHttp + 桌面/本机 CORS 代理转发） ====================
function isLocalPreviewHost() {
  try {
    return !Capacitor.isNativePlatform() && typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');
  } catch { return false; }
}

async function relayHttpRequest({ url, method = 'GET', headers = {}, body = undefined, timeoutMs = 60000 }) {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: body,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs
    });
    const parsed = typeof res.data === 'string' ? (() => { try { return JSON.parse(res.data); } catch { return res.data; } })() : res.data;
    if (res.status >= 400) {
      const msg = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
      throw new Error(`HTTP ${res.status}: ${msg.slice(0, 220)}`);
    }
    return parsed;
  }

  const doFetch = async (targetUrl, fetchHeaders, fetchBody) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const opts = { method, headers: fetchHeaders, signal: ctrl?.signal };
      if (fetchBody !== undefined && method !== 'GET' && method !== 'HEAD') {
        opts.body = typeof fetchBody === 'string' ? fetchBody : JSON.stringify(fetchBody);
      }
      const resp = await fetch(targetUrl, opts);
      const txt = await resp.text();
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 220)}`);
      try { return JSON.parse(txt); } catch { return txt; }
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    return await doFetch(url, headers, body);
  } catch (err) {
    // 浏览器/Electron 遇到第三方中转站无 CORS 头时，自动切走本机 /__local_proxy 转发！
    if (isLocalPreviewHost() && !String(err.message || '').startsWith('HTTP ')) {
      const proxyUrl = `/__local_proxy?url=${encodeURIComponent(url)}&h=${encodeURIComponent(JSON.stringify(headers))}`;
      return await doFetch(proxyUrl, { 'Content-Type': headers['Content-Type'] || 'application/json' }, body);
    }
    throw err;
  }
}

function parseCustomHeaders(raw) {
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const obj = JSON.parse(s);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    const out = {};
    s.split(/\r?\n/).forEach(line => {
      const idx = line.indexOf(':');
      if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    });
    return out;
  }
}

// ==================== 自动拉取第三方中转站模型列表 ====================
export async function fetchModelsForProfile(profile) {
  const baseUrl = String(profile.baseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('请先填写接口地址 Base URL');
  const key = String(profile.apiKey || '').trim();
  const extra = parseCustomHeaders(profile.customHeaders);
  const proto = profile.protocol || 'openai';

  if (proto === 'gemini') {
    const sep = baseUrl.includes('?') ? '&' : '?';
    const url = `${baseUrl}/models${key ? `${sep}key=${encodeURIComponent(key)}` : ''}`;
    const data = await relayHttpRequest({ url, method: 'GET', headers: { ...extra }, timeoutMs: 15000 });
    const list = (data?.models || []).map(m => String(m.name || '').replace(/^models\//, '')).filter(Boolean);
    if (!list.length) throw new Error('未返回可用 Gemini 模型');
    return [...new Set(list)];
  }

  if (proto === 'anthropic') {
    const url = baseUrl.endsWith('/models') ? baseUrl : `${baseUrl}/models`;
    const headers = { 'anthropic-version': '2023-06-01', ...extra };
    if (key) headers['x-api-key'] = key;
    const data = await relayHttpRequest({ url, method: 'GET', headers, timeoutMs: 15000 });
    const list = (data?.data || data?.models || []).map(m => m.id || m.name).filter(Boolean);
    if (!list.length) throw new Error('未返回可用 Anthropic 模型');
    return [...new Set(list)];
  }

  // OpenAI 兼容协议（CC-Switch / WorkBuddy / OneAPI / DeepSeek / Ollama 等）
  const cleanBase = baseUrl.replace(/\/chat\/completions$/i, '');
  const url = cleanBase.endsWith('/models') ? cleanBase : `${cleanBase}/models`;
  const headers = { ...extra };
  if (key) headers.Authorization = `Bearer ${key}`;
  const data = await relayHttpRequest({ url, method: 'GET', headers, timeoutMs: 15000 });
  const rawArr = Array.isArray(data) ? data : (data?.data || data?.models || []);
  const list = rawArr.map(m => (typeof m === 'string' ? m : (m.id || m.name))).filter(Boolean);
  if (!list.length) throw new Error('该中转站未返回模型列表，请手动填写模型名');
  return [...new Set(list)];
}

// ==================== App 内真实可执行的 Agent 工具集 ====================
export const AGENT_TOOL_DEFS = [
  {
    name: 'get_schedule',
    description: '读取用户当前学期周次及全部课程表信息',
    parameters: { type: 'object', properties: { day: { type: 'number', description: '可选：0=周日, 1-6=周一到周六，不传返回全周' } } }
  },
  {
    name: 'add_course',
    description: '向用户的课程表中直接添加一门新课程并自动启用课前提醒',
    parameters: {
      type: 'object',
      required: ['name', 'day', 'startPeriod', 'endPeriod'],
      properties: {
        name: { type: 'string', description: '课程名称' },
        day: { type: 'number', description: '星期几：1=周一..6=周六，0或7=周日' },
        startPeriod: { type: 'number', description: '开始节次 1-12' },
        endPeriod: { type: 'number', description: '结束节次 1-12' },
        room: { type: 'string', description: '教室地点' },
        teacher: { type: 'string', description: '任课教师' },
        weekStart: { type: 'number', description: '起始周，默认1' },
        weekEnd: { type: 'number', description: '结束周，默认16' },
        weekType: { type: 'string', enum: ['all', 'odd', 'even', 'custom'], description: '周次类型' },
        advance: { type: 'number', description: '课前提前提醒分钟数，默认15' }
      }
    }
  },
  {
    name: 'delete_course',
    description: '按课程名删除用户课表中的课程',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: '课程名称关键词' },
        day: { type: 'number', description: '可选星期过滤' }
      }
    }
  },
  {
    name: 'get_reminders',
    description: '读取用户的全部考试、日程、待办与闹钟提醒清单',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'add_reminder',
    description: '为用户直接新建一条考试、日程、待办或闹钟提醒',
    parameters: {
      type: 'object',
      required: ['name', 'datetime'],
      properties: {
        type: { type: 'string', enum: ['考试', '日程', '待办', '闹钟'], description: '类型' },
        name: { type: 'string', description: '标题' },
        datetime: { type: 'string', description: '日期时间 YYYY-MM-DD HH:mm' },
        room: { type: 'string', description: '地点或考场' },
        priority: { type: 'string', enum: ['high', 'mid', 'low'], description: '优先级' },
        advance: { type: 'number', description: '提前提醒分钟数，如 15/30/60/1440' },
        secondAdvance: { type: 'number', description: '可选二次提前预警分钟数，如 1440 表示额外提前1天' },
        note: { type: 'string', description: '备注或携带物品' }
      }
    }
  },
  {
    name: 'complete_reminder',
    description: '将指定提醒或待办标记为已完成',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', description: '提醒标题关键词' }, done: { type: 'boolean' } }
    }
  },
  {
    name: 'delete_reminder',
    description: '删除指定提醒或日程',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', description: '提醒标题关键词' } }
    }
  },
  {
    name: 'list_files',
    description: '列出用户本地资料库中导入的所有文档、图片和文字笔记',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'read_file_content',
    description: '读取资料库中指定文件的完整文字内容（如果是图片或PDF会自动触发OCR识别）以便分析、总结或解答',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', description: '文件名或关键词' } }
    }
  },
  {
    name: 'save_note_to_library',
    description: '将整理好的学习笔记、错题集、分析报告直接保存到本地资料库',
    parameters: {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        title: { type: 'string', description: '笔记标题' },
        content: { type: 'string', description: '完整正文内容' }
      }
    }
  },
  {
    name: 'lookup_word',
    description: '查询四六级/考研/柯林斯权威英语词典，并可将该单词加入生词本',
    parameters: {
      type: 'object',
      required: ['word'],
      properties: {
        word: { type: 'string', description: '英文单词' },
        saveToWordbook: { type: 'boolean', description: '是否加入生词本' }
      }
    }
  },
  {
    name: 'export_document',
    description: '生成并导出真实可打开的 PDF、Excel(.xlsx)、CSV 或 Markdown 文件到用户设备',
    parameters: {
      type: 'object',
      required: ['format', 'title'],
      properties: {
        format: { type: 'string', enum: ['pdf', 'xlsx', 'csv', 'md'], description: '导出文件格式' },
        filename: { type: 'string', description: '文件名（可不含扩展名）' },
        title: { type: 'string', description: '文档或表格标题' },
        content: { type: 'string', description: 'PDF/Markdown 正文内容（支持标题、列表与 Markdown 表格）' },
        sheets: {
          type: 'array',
          description: 'Excel 专用多工作表数组 [{name, columns, rows}]',
          items: { type: 'object' }
        },
        rows: {
          type: 'array',
          description: 'Excel/CSV 二维数组行数据 [[表头1, 表头2], [值1, 值2]]',
          items: { type: 'array' }
        }
      }
    }
  }
];

export async function executeAgentTool(toolName, rawArgs = {}) {
  const args = typeof rawArgs === 'string' ? (() => { try { return JSON.parse(rawArgs); } catch { return {}; } })() : (rawArgs || {});
  switch (toolName) {
    case 'get_schedule': {
      const data = ctxHooks.getScheduleData();
      const list = (data.courses || []).filter(c => args.day === undefined || args.day === null || Number(c.day) === Number(args.day === 7 ? 0 : args.day));
      return { currentWeek: data.currentWeek, totalCourses: list.length, courses: list.map(c => ({ name: c.name, day: c.day, start: c.start, end: c.end, startPeriod: c.startPeriod, endPeriod: c.endPeriod, room: c.room, teacher: c.teacher, weekStart: c.weekStart, weekEnd: c.weekEnd, weekType: c.weekType })) };
    }
    case 'add_course':
      return await ctxHooks.agentAddCourse(args);
    case 'delete_course':
      return await ctxHooks.agentDeleteCourse(args);
    case 'get_reminders': {
      const list = ctxHooks.getRemindersData() || [];
      return { total: list.length, reminders: list.map(e => ({ type: e.type, name: e.name, datetime: e.datetime, room: e.room, priority: e.priority, done: !!e.done, note: e.note })) };
    }
    case 'add_reminder':
      return await ctxHooks.agentAddReminder(args);
    case 'complete_reminder':
      return await ctxHooks.agentCompleteReminder(args);
    case 'delete_reminder':
      return await ctxHooks.agentDeleteReminder(args);
    case 'list_files': {
      const files = ctxHooks.getLibraryFiles() || [];
      return { total: files.length, files: files.map(f => ({ id: f.id, name: f.name, format: f.format, category: f.category, sizeKB: Number(((f.size || 0) / 1024).toFixed(1)), hasText: !!f.textContent })) };
    }
    case 'read_file_content': {
      const text = await ctxHooks.readLibraryFileText(args.name || args.id || '');
      return { ok: true, name: args.name || args.id, length: text.length, content: text.slice(0, 8000) };
    }
    case 'save_note_to_library':
      return ctxHooks.saveNoteToLibrary(args.title || 'AI 整理笔记', args.content || '');
    case 'lookup_word':
      return await ctxHooks.agentLookupAndSaveWord(args);
    case 'export_document': {
      const out = await exportAndSaveFile({
        format: args.format || 'pdf',
        filename: args.filename || args.title || '学财助手导出',
        title: args.title || '学财助手报告',
        content: args.content || '',
        sheets: args.sheets || null,
        rows: args.rows || null,
        NativeTools: ctxHooks.NativeTools
      });
      return { ok: true, ...out };
    }
    default:
      return { ok: false, error: `未知工具: ${toolName}` };
  }
}

// 解析通用文本指令 <panda_action>{"tool":"...","args":{...}}</panda_action>（兼容不支持原生 tools 的第三方中转/模型）
export function parseInlineActionBlocks(text) {
  const actions = [];
  const cleanText = String(text || '').replace(/<panda_action>\s*([\s\S]*?)\s*<\/panda_action>/gi, (_, inner) => {
    try {
      const parsed = JSON.parse(inner.trim());
      if (parsed?.tool) actions.push({ name: parsed.tool, args: parsed.args || parsed.arguments || {} });
    } catch {}
    return '';
  }).trim();
  return { cleanText, actions };
}

function extractThinkAndContent(rawText, reasoningField = '') {
  let reasoning = String(reasoningField || '').trim();
  let content = String(rawText || '');
  content = content.replace(/<think>([\s\S]*?)<\/think>/gi, (_, th) => {
    reasoning = (reasoning ? reasoning + '\n' : '') + th.trim();
    return '';
  }).trim();
  return { content, reasoning };
}

// ==================== 构建系统提示词与勾选上下文 ====================
async function buildSystemInstruction(modeKey) {
  const mode = PANDA_MODES[modeKey] || PANDA_MODES.agent;
  const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });
  const parts = [
    `你是“学财助手 Pro”内置的高智能 AI 小熊猫 Agent 助手。当前本地时间：${nowStr}。`,
    mode.extraPrompt
  ];
  if (pandaCfg.systemPrompt && pandaCfg.systemPrompt.trim()) {
    parts.push(`用户自定义指令：\n${pandaCfg.systemPrompt.trim()}`);
  }

  const ctxLines = [];
  if (pandaCfg.ctxFlags?.schedule) {
    const sc = ctxHooks.getScheduleData();
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const summary = (sc.courses || []).slice(0, 30).map(c => `${days[c.day]} 第${c.startPeriod}-${c.endPeriod}节(${c.start}-${c.end})《${c.name}》${c.room || ''}`).join('；');
    ctxLines.push(`【课表】(当前第${sc.currentWeek}周，共${sc.courses?.length || 0}门)：${summary || '暂无排课'}`);
  }
  if (pandaCfg.ctxFlags?.reminders) {
    const rms = (ctxHooks.getRemindersData() || []).filter(e => !e.done).slice(0, 20);
    const summary = rms.map(e => `[${e.type}/${e.priority || 'mid'}]《${e.name}》${e.datetime.replace('T', ' ')} ${e.room || ''}`).join('；');
    ctxLines.push(`【未完成提醒/考试/日程】：${summary || '暂无'}`);
  }
  if (pandaCfg.ctxFlags?.weather) {
    const w = ctxHooks.getWeatherSummary();
    if (w) ctxLines.push(`【当前天气】：${w}`);
  }

  // 读取用户手动勾选挂载的资料库文件
  if (Array.isArray(pandaCfg.attachedFileIds) && pandaCfg.attachedFileIds.length) {
    const files = ctxHooks.getLibraryFiles() || [];
    for (const fid of pandaCfg.attachedFileIds) {
      const f = files.find(x => String(x.id) === String(fid));
      if (!f) continue;
      try {
        const txt = await ctxHooks.readLibraryFileText(f.name);
        if (txt) ctxLines.push(`【已挂载资料：${f.name}】\n${txt.slice(0, 4500)}`);
      } catch {}
    }
  }

  if (ctxLines.length) parts.push('以下是用户授权提供的 App 实时上下文：\n' + ctxLines.join('\n'));

  if (mode.enableTools) {
    const toolListText = AGENT_TOOL_DEFS.map(t => `- ${t.name}: ${t.description}`).join('\n');
    parts.push(
      `你拥有以下可直接操作 App 的工具：\n${toolListText}\n` +
      `若底层接口支持原生 tool calling 请直接调用；若不支持，也可在回复中输出 <panda_action>{"tool":"工具名","args":{...}}</panda_action> 指令块，App 会立即执行并反馈结果。`
    );
  }
  return parts.join('\n\n');
}

// ==================== 3 大协议统一调用器（OpenAI / Anthropic / Gemini） ====================
async function invokeSingleTurnLLM({ profile, systemPrompt, messages, enableTools, temperature }) {
  const key = String(profile.apiKey || '').trim();
  const baseUrl = String(profile.baseUrl || '').trim().replace(/\/+$/, '');
  const model = String(profile.model || '').trim();
  const proto = profile.protocol || 'openai';
  const extra = parseCustomHeaders(profile.customHeaders);

  if (!baseUrl) throw new Error('请先配置接口地址 Base URL');
  if (!model) throw new Error('请先选择或填写模型名称');
  if (!key && !/127\.0\.0\.1|localhost|ollama/i.test(baseUrl)) {
    throw new Error('请先在设置中填写 API Key（本地 Ollama 除外）');
  }

  // ---- 协议 1: Anthropic Claude (/v1/messages) ----
  if (proto === 'anthropic') {
    const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
    const headers = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      ...extra
    };
    if (key) headers['x-api-key'] = key;

    const anthMsgs = messages.map(m => {
      if (m.role === 'tool') {
        return { role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id || 't1', content: String(m.content || '') }] };
      }
      if (m.role === 'assistant' && m.tool_calls?.length) {
        const blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        m.tool_calls.forEach(tc => {
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
        });
        return { role: 'assistant', content: blocks };
      }
      if (Array.isArray(m.images) && m.images.length) {
        const blocks = m.images.map(img => ({
          type: 'image',
          source: { type: 'base64', media_type: img.mime || 'image/jpeg', data: img.base64 }
        }));
        if (m.content) blocks.push({ type: 'text', text: m.content });
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: blocks };
      }
      return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
    });

    const payload = {
      model,
      max_tokens: 4096,
      temperature,
      system: systemPrompt,
      messages: anthMsgs
    };
    if (enableTools) {
      payload.tools = AGENT_TOOL_DEFS.map(t => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters
      }));
    }

    const data = await relayHttpRequest({ url: endpoint, method: 'POST', headers, body: payload });
    const blocks = Array.isArray(data?.content) ? data.content : [];
    let text = '', reasoning = '';
    const toolCalls = [];
    blocks.forEach(b => {
      if (b.type === 'text') text += b.text || '';
      else if (b.type === 'thinking') reasoning += (b.thinking || '') + '\n';
      else if (b.type === 'tool_use') toolCalls.push({ id: b.id || 'tu_' + Math.random(), name: b.name, args: b.input || {} });
    });
    const parsed = extractThinkAndContent(text, reasoning);
    return { content: parsed.content, reasoning: parsed.reasoning, toolCalls };
  }

  // ---- 协议 2: Google Gemini 原生 (/v1beta/models/{model}:generateContent) ----
  if (proto === 'gemini') {
    const cleanBase = baseUrl.replace(/\/models\/.*$/, '');
    const sep = cleanBase.includes('?') ? '&' : '?';
    const endpoint = `${cleanBase}/models/${encodeURIComponent(model)}:generateContent${key ? `${sep}key=${encodeURIComponent(key)}` : ''}`;
    const headers = { 'Content-Type': 'application/json', ...extra };

    const contents = messages.map(m => {
      if (m.role === 'tool') {
        return { role: 'user', parts: [{ functionResponse: { name: m.name || 'tool', response: { result: m.content } } }] };
      }
      if (m.role === 'assistant' && m.tool_calls?.length) {
        const parts = [];
        if (m.content) parts.push({ text: m.content });
        m.tool_calls.forEach(tc => parts.push({ functionCall: { name: tc.name, args: tc.args || {} } }));
        return { role: 'model', parts };
      }
      const parts = [];
      if (Array.isArray(m.images)) {
        m.images.forEach(img => parts.push({ inline_data: { mime_type: img.mime || 'image/jpeg', data: img.base64 } }));
      }
      if (m.content) parts.push({ text: String(m.content) });
      return { role: m.role === 'assistant' ? 'model' : 'user', parts: parts.length ? parts : [{ text: ' ' }] };
    });

    const payload = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature }
    };
    if (enableTools) {
      payload.tools = [{
        functionDeclarations: AGENT_TOOL_DEFS.map(t => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters
        }))
      }];
    }

    const data = await relayHttpRequest({ url: endpoint, method: 'POST', headers, body: payload });
    const parts = data?.candidates?.[0]?.content?.parts || [];
    let text = '', reasoning = '';
    const toolCalls = [];
    parts.forEach(p => {
      if (p.thought && p.text) reasoning += p.text + '\n';
      else if (p.text) text += p.text;
      else if (p.functionCall) toolCalls.push({ id: 'gf_' + Math.random(), name: p.functionCall.name, args: p.functionCall.args || {} });
    });
    const parsed = extractThinkAndContent(text, reasoning);
    return { content: parsed.content, reasoning: parsed.reasoning, toolCalls };
  }

  // ---- 协议 3: OpenAI 兼容协议（CC-Switch / WorkBuddy / OneAPI / NewAPI / DeepSeek / OpenRouter / Ollama 等） ----
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json', ...extra };
  if (key) headers.Authorization = `Bearer ${key}`;

  const oaiMsgs = [{ role: 'system', content: systemPrompt }];
  messages.forEach(m => {
    if (m.role === 'tool') {
      oaiMsgs.push({ role: 'tool', tool_call_id: m.tool_call_id || 'tc_1', content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) });
    } else if (m.role === 'assistant' && m.tool_calls?.length) {
      oaiMsgs.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.tool_calls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args || {}) }
        }))
      });
    } else if (Array.isArray(m.images) && m.images.length) {
      const contentArr = [];
      if (m.content) contentArr.push({ type: 'text', text: m.content });
      m.images.forEach(img => {
        contentArr.push({ type: 'image_url', image_url: { url: `data:${img.mime || 'image/jpeg'};base64,${img.base64}` } });
      });
      oaiMsgs.push({ role: m.role, content: contentArr });
    } else {
      oaiMsgs.push({ role: m.role, content: String(m.content || '') });
    }
  });

  const payload = { model, messages: oaiMsgs, temperature };
  if (enableTools) {
    payload.tools = AGENT_TOOL_DEFS.map(t => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters }
    }));
    payload.tool_choice = 'auto';
  }

  let data;
  try {
    data = await relayHttpRequest({ url: endpoint, method: 'POST', headers, body: payload });
  } catch (err) {
    // 某些第三方中转或小模型不支持原生 tools 参数时，自动降级为不带 tools 字段（靠 <panda_action> 协议仍可操作 App！）
    if (enableTools && /tool|function|400|422|unsupported/i.test(err.message)) {
      delete payload.tools;
      delete payload.tool_choice;
      data = await relayHttpRequest({ url: endpoint, method: 'POST', headers, body: payload });
    } else {
      throw err;
    }
  }

  const msg = data?.choices?.[0]?.message || {};
  const rawContent = Array.isArray(msg.content) ? msg.content.map(c => c.text || '').join('') : (msg.content || '');
  const rawReason = msg.reasoning_content || msg.reasoning || '';
  const toolCalls = (msg.tool_calls || []).map(tc => ({
    id: tc.id || 'tc_' + Math.random(),
    name: tc.function?.name || '',
    args: (() => { try { return JSON.parse(tc.function?.arguments || '{}'); } catch { return {}; } })()
  })).filter(tc => tc.name);

  const parsed = extractThinkAndContent(rawContent, rawReason);
  return { content: parsed.content, reasoning: parsed.reasoning, toolCalls };
}

// ==================== 多步自主 Agent 对话循环 ====================
export async function runPandaAgentTurn({ userText, images = [], onStepUpdate = () => {} }) {
  const profile = getActiveProfile();
  const modeKey = pandaCfg.mode || 'agent';
  const mode = PANDA_MODES[modeKey] || PANDA_MODES.agent;
  const systemPrompt = await buildSystemInstruction(modeKey);
  const maxHist = Math.max(0, Number(pandaCfg.historyTurns ?? 10)) * 2;
  const temp = Number(pandaCfg.temperature ?? 0.7);

  // 组装本轮对话消息
  const convo = [
    ...pandaHistory.slice(-maxHist).map(m => ({ role: m.role, content: m.content })),
    { role: 'user', content: userText, images }
  ];

  const executedActions = [];
  let finalText = '';
  let allReasoning = '';

  for (let round = 0; round < 4; round++) {
    onStepUpdate(round === 0 ? `🤔 ${profile.model} 思考中...` : `⚡ 第 ${round + 1} 轮整理结果中...`);
    const res = await invokeSingleTurnLLM({
      profile,
      systemPrompt,
      messages: convo,
      enableTools: mode.enableTools,
      temperature: temp
    });

    if (res.reasoning) allReasoning += (allReasoning ? '\n' : '') + res.reasoning;

    // 1) 原生 tool_calls
    let calls = res.toolCalls || [];
    let visibleText = res.content || '';

    // 2) 兼容通用 <panda_action> 指令块
    if (!calls.length && mode.enableTools && visibleText.includes('<panda_action>')) {
      const inline = parseInlineActionBlocks(visibleText);
      visibleText = inline.cleanText;
      calls = inline.actions.map((a, i) => ({ id: `inline_${round}_${i}`, name: a.name, args: a.args }));
    }

    if (!calls.length) {
      finalText = visibleText;
      break;
    }

    // 执行全部工具调用
    convo.push({ role: 'assistant', content: visibleText, tool_calls: calls });
    for (const tc of calls) {
      onStepUpdate(`⚡ 正在执行 App 操作：${tc.name}...`);
      let result;
      try {
        result = await executeAgentTool(tc.name, tc.args);
      } catch (e) {
        result = { ok: false, error: e.message };
      }
      executedActions.push({ tool: tc.name, args: tc.args, result });
      convo.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: JSON.stringify(result) });
    }
    finalText = visibleText;
  }

  return {
    reply: finalText || (executedActions.length ? '✅ 已完成全部 App 操作！' : '（模型未返回正文）'),
    reasoning: allReasoning.trim(),
    actions: executedActions,
    model: profile.model,
    profileName: profile.name
  };
}

// ==================== 图片压缩转 Base64（多模态发图） ====================
function compressImageFileToPayload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL('image/jpeg', 0.8);
        resolve({
          name: file.name || 'image.jpg',
          mime: 'image/jpeg',
          dataUrl,
          base64: dataUrl.replace(/^data:[^;]+;base64,/, '')
        });
      };
      img.onerror = () => reject(new Error('图片解析失败'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

// ==================== 多厂商 / 第三方中转配置中心弹窗 ====================
export function openPandaConfigModal() {
  let editingId = pandaCfg.activeProfileId;
  const box = document.createElement('div');

  const renderForm = () => {
    const prof = pandaCfg.profiles.find(p => p.id === editingId) || pandaCfg.profiles[0];
    editingId = prof.id;

    const profTabs = pandaCfg.profiles.map(p =>
      `<button class="day-pill ${p.id === prof.id ? 'active' : ''}" data-pid="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`
    ).join('');

    const tmplOpts = Object.entries(PROVIDER_TEMPLATES)
      .map(([k, v]) => `<option value="${k}" ${prof.template === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`)
      .join('');

    const savedModelsHtml = (prof.models || []).slice(0, 40).map(m =>
      `<span class="phrase-chip m-pick" data-m="${escapeHtml(m)}" style="${m === prof.model ? 'border-color:var(--primary); background:var(--primary-light); color:var(--primary); font-weight:700;' : ''}">${escapeHtml(m)}</span>`
    ).join('');

    box.innerHTML = `
      <div class="sub-text" style="margin-bottom:8px;">
        支持 <strong>CC-Switch / WorkBuddy / OneAPI / OpenRouter / Claude / Gemini / DeepSeek / 本地 Ollama</strong> 等多厂商中转，支持多档案随时切换（所有密钥仅存本机）。
      </div>
      <div style="display:flex; gap:6px; align-items:center; margin-bottom:10px;">
        <div class="day-tabs" id="pProfTabs" style="flex:1; padding-bottom:0;">${profTabs}</div>
        <button class="btn btn-xs btn-green" id="pAddProfBtn" style="flex-shrink:0;">+ 新建渠道</button>
      </div>

      <div class="form-grid" style="margin-bottom:8px;">
        <div>
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">渠道备注名</div>
          <input id="pNameInp" value="${escapeHtml(prof.name)}" placeholder="如 CC-Switch / WorkBuddy" />
        </div>
        <div>
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">快速套用模板</div>
          <select id="pTmplSel">${tmplOpts}</select>
        </div>
        <div class="form-full">
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">接口协议（支持三大主流协议）</div>
          <select id="pProtoSel">
            <option value="openai" ${prof.protocol === 'openai' ? 'selected' : ''}>OpenAI 兼容 (/chat/completions — CC-Switch/WorkBuddy/OneAPI/DeepSeek等)</option>
            <option value="anthropic" ${prof.protocol === 'anthropic' ? 'selected' : ''}>Anthropic Claude 原生/中转 (/v1/messages + x-api-key)</option>
            <option value="gemini" ${prof.protocol === 'gemini' ? 'selected' : ''}>Google Gemini 原生 (/v1beta/models/:generateContent)</option>
          </select>
        </div>
        <div class="form-full">
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">接口地址 Base URL（填第三方中转 / 代理地址）</div>
          <input id="pBaseUrlInp" value="${escapeHtml(prof.baseUrl)}" placeholder="如 http://127.0.0.1:8000/v1 或 https://relay.example.com/v1" />
        </div>
        <div class="form-full">
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">API Key（中转站生成的令牌，仅存本机）</div>
          <input id="pApiKeyInp" type="password" value="${escapeHtml(prof.apiKey)}" placeholder="粘贴 sk-... 或中转 Token（本机 Ollama 可留空）" />
        </div>
        <div class="form-full">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px;">
            <span style="font-size:11.5px; font-weight:600;">当前模型（可手填或一键从中转站拉取多厂商模型）</span>
            <button class="btn btn-xs btn-green" id="pFetchModelsBtn">🔄 拉取模型列表</button>
          </div>
          <input id="pModelInp" value="${escapeHtml(prof.model)}" placeholder="如 claude-3-7-sonnet-20250219 / gemini-2.5-pro / gpt-4o" />
        </div>
      </div>

      ${savedModelsHtml ? `<div style="margin-bottom:8px;"><div class="sub-text" style="margin-bottom:4px;">可选模型（点击秒选）：</div><div style="max-height:92px; overflow-y:auto;">${savedModelsHtml}</div></div>` : ''}

      <details style="margin-bottom:10px; padding:8px; border-radius:10px; background:var(--card-sub); border:1px solid var(--border);">
        <summary style="font-size:12px; font-weight:600; cursor:pointer;">⚙️ 高级选项：自定义 Headers / 系统提示词 / 温度</summary>
        <div style="margin-top:8px;">
          <div style="font-size:11.5px; font-weight:600; margin-bottom:3px;">自定义 HTTP Headers（选填，JSON 或每行 Key: Value）</div>
          <textarea id="pHdrsInp" style="min-height:48px; font-size:11.5px;" placeholder='例如 {"X-Workspace":"workbuddy"}'>${escapeHtml(prof.customHeaders || '')}</textarea>
          <div style="font-size:11.5px; font-weight:600; margin:6px 0 3px;">全局自定义 System Prompt（选填）</div>
          <textarea id="pSysInp" style="min-height:48px; font-size:11.5px;" placeholder="例如：回答尽量精炼，优先给考研真题考点和表格...">${escapeHtml(pandaCfg.systemPrompt || '')}</textarea>
        </div>
      </details>

      <div style="display:flex; gap:6px;">
        <button class="btn" id="pSaveProfBtn" style="flex:1;">💾 保存并进入对话</button>
        ${pandaCfg.profiles.length > 1 ? '<button class="btn btn-danger" id="pDelProfBtn">删除渠道</button>' : ''}
      </div>
    `;

    const collectIntoProfile = () => {
      prof.name = box.querySelector('#pNameInp').value.trim() || '未命名渠道';
      prof.template = box.querySelector('#pTmplSel').value;
      prof.protocol = box.querySelector('#pProtoSel').value;
      prof.baseUrl = box.querySelector('#pBaseUrlInp').value.trim();
      prof.apiKey = box.querySelector('#pApiKeyInp').value.trim();
      prof.model = box.querySelector('#pModelInp').value.trim();
      prof.customHeaders = box.querySelector('#pHdrsInp').value.trim();
      if (prof.model && !prof.models.includes(prof.model)) prof.models.unshift(prof.model);
      pandaCfg.systemPrompt = box.querySelector('#pSysInp').value.trim();
      pandaCfg.activeProfileId = prof.id;
    };

    box.querySelectorAll('#pProfTabs .day-pill').forEach(btn => {
      btn.onclick = () => { collectIntoProfile(); editingId = btn.dataset.pid; renderForm(); };
    });

    box.querySelector('#pAddProfBtn').onclick = () => {
      collectIntoProfile();
      const newProf = {
        id: 'prof_' + Date.now(),
        name: `中转渠道 ${pandaCfg.profiles.length + 1}`,
        template: 'ccswitch',
        protocol: 'openai',
        baseUrl: 'http://127.0.0.1:8000/v1',
        apiKey: '',
        model: 'claude-3-7-sonnet-20250219',
        models: ['claude-3-7-sonnet-20250219', 'gemini-2.5-pro', 'gpt-4o', 'deepseek-chat'],
        customHeaders: ''
      };
      pandaCfg.profiles.push(newProf);
      editingId = newProf.id;
      savePandaConfig({ activeProfileId: newProf.id });
      renderForm();
    };

    box.querySelector('#pTmplSel').onchange = (e) => {
      const t = PROVIDER_TEMPLATES[e.target.value];
      if (!t) return;
      prof.template = e.target.value;
      prof.protocol = t.protocol;
      prof.baseUrl = t.baseUrl;
      prof.model = t.model;
      prof.models = [...t.models];
      if (!prof.name || prof.name.startsWith('默认') || prof.name.startsWith('中转渠道')) {
        prof.name = t.label.replace(/^[^\s]+\s/, '').slice(0, 14);
      }
      renderForm();
    };

    box.querySelectorAll('.m-pick').forEach(el => {
      el.onclick = () => {
        prof.model = el.dataset.m;
        box.querySelector('#pModelInp').value = prof.model;
        renderForm();
      };
    });

    box.querySelector('#pFetchModelsBtn').onclick = async (e) => {
      collectIntoProfile();
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '拉取中...';
      try {
        const list = await fetchModelsForProfile(prof);
        prof.models = list;
        if (!list.includes(prof.model) && list[0]) prof.model = list[0];
        savePandaConfig({});
        ctxHooks.showToast(`✅ 成功拉取 ${list.length} 个模型！`, 2400);
        renderForm();
      } catch (err) {
        ctxHooks.showToast('❌ 拉取失败：' + err.message, 3200);
      } finally {
        btn.disabled = false; btn.textContent = '🔄 拉取模型列表';
      }
    };

    box.querySelector('#pDelProfBtn')?.addEventListener('click', () => {
      if (pandaCfg.profiles.length <= 1) return;
      if (!confirm(`删除渠道【${prof.name}】？`)) return;
      pandaCfg.profiles = pandaCfg.profiles.filter(x => x.id !== prof.id);
      editingId = pandaCfg.profiles[0].id;
      savePandaConfig({ activeProfileId: editingId });
      renderForm();
    });

    box.querySelector('#pSaveProfBtn').onclick = () => {
      collectIntoProfile();
      savePandaConfig({ activeProfileId: prof.id });
      ctxHooks.showToast(`🐼 已保存并切换至【${prof.name} · ${prof.model}】`);
      openPandaChatModal();
    };
  };

  renderForm();
  ctxHooks.openModal('🐼 AI 小熊猫 · 多中转/多模型配置中心', box);
}

// ==================== 全功能 Agent 对话工作台弹窗 ====================
export function openPandaChatModal() {
  const box = document.createElement('div');
  const prof = getActiveProfile();
  const libFiles = ctxHooks.getLibraryFiles() || [];

  const profOpts = pandaCfg.profiles.map(p =>
    `<option value="${escapeHtml(p.id)}" ${p.id === prof.id ? 'selected' : ''}>${escapeHtml(p.name)} (${p.protocol})</option>`
  ).join('');
  const modelList = [...new Set([prof.model, ...(prof.models || [])].filter(Boolean))];
  const modelOpts = modelList.map(m =>
    `<option value="${escapeHtml(m)}" ${m === prof.model ? 'selected' : ''}>${escapeHtml(m)}</option>`
  ).join('');
  const modeOpts = Object.entries(PANDA_MODES).map(([k, v]) =>
    `<option value="${k}" ${pandaCfg.mode === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`
  ).join('');

  box.innerHTML = `
    <!-- 顶栏：快捷切渠道 / 切模型 / 切模式 / 设API -->
    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:6px;">
      <select id="pcProfSel" style="padding:5px 7px; font-size:12px;">${profOpts}</select>
      <select id="pcModelSel" style="padding:5px 7px; font-size:12px;">${modelOpts}</select>
    </div>
    <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin-bottom:6px;">
      <select id="pcModeSel" style="width:auto; flex:1; padding:5px 7px; font-size:12px;">${modeOpts}</select>
      <button class="btn btn-xs btn-outline" id="pcCtxToggleBtn">🧩 上下文/资料(${pandaCfg.attachedFileIds.length})</button>
      <button class="btn btn-xs btn-outline" id="pcOpenCfgBtn">⚙️ 渠道</button>
      <button class="btn btn-xs btn-danger" id="pcClearBtn">清空</button>
    </div>

    <!-- 可折叠上下文与资料挂载抽屉 -->
    <div id="pcCtxPanel" style="display:none; padding:9px; border-radius:10px; background:var(--card-sub); border:1px solid var(--border); margin-bottom:8px; font-size:12px;">
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:6px;">
        <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" id="ctxChkSched" style="width:15px;height:15px;" ${pandaCfg.ctxFlags.schedule ? 'checked' : ''} /> 📅 课表</label>
        <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" id="ctxChkRem" style="width:15px;height:15px;" ${pandaCfg.ctxFlags.reminders ? 'checked' : ''} /> ⏰ 提醒/考试</label>
        <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" id="ctxChkWeath" style="width:15px;height:15px;" ${pandaCfg.ctxFlags.weather ? 'checked' : ''} /> 🌤️ 天气</label>
      </div>
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:6px;">
        <div>
          <span class="sub-text">携带历史轮数：</span>
          <select id="pcHistTurns" style="padding:3px 6px; font-size:11.5px;">
            ${[0, 4, 10, 20, 30].map(n => `<option value="${n}" ${Number(pandaCfg.historyTurns) === n ? 'selected' : ''}>${n === 0 ? '单轮(0)' : `近 ${n} 轮`}</option>`).join('')}
          </select>
        </div>
        <div>
          <span class="sub-text">生成温度：</span>
          <select id="pcTempSel" style="padding:3px 6px; font-size:11.5px;">
            <option value="0.2" ${Number(pandaCfg.temperature) <= 0.3 ? 'selected' : ''}>0.2 严谨精准</option>
            <option value="0.7" ${Number(pandaCfg.temperature) > 0.3 && Number(pandaCfg.temperature) < 0.9 ? 'selected' : ''}>0.7 均衡</option>
            <option value="1.0" ${Number(pandaCfg.temperature) >= 0.9 ? 'selected' : ''}>1.0 创意发散</option>
          </select>
        </div>
      </div>
      <div style="font-weight:600; margin-bottom:4px;">📁 勾选挂载资料库文件（AI 直接阅读分析/整理/导出）：</div>
      <div id="pcFilePickList" style="max-height:84px; overflow-y:auto;">
        ${libFiles.length ? libFiles.map(f => `
          <label style="display:flex; align-items:center; gap:6px; padding:2px 0;">
            <input type="checkbox" class="pc-file-chk" value="${escapeHtml(String(f.id))}" style="width:15px;height:15px;" ${pandaCfg.attachedFileIds.includes(String(f.id)) ? 'checked' : ''} />
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(f.name)} <span class="sub-text">(${escapeHtml(f.format)})</span></span>
          </label>
        `).join('') : '<div class="sub-text">资料库暂无文件，可先到「📁 资料」页导入文档或笔记</div>'}
      </div>
    </div>

    <!-- 快捷 Agent 能力按钮 -->
    <div class="day-tabs" style="margin-bottom:6px;">
      <button class="day-pill p-quick" data-q="查看我本周的课表和即将到来的考试/提醒，帮我制定一个带时间表的复习计划，并导出成 Excel 文件。">📊 复习计划转Excel</button>
      <button class="day-pill p-quick" data-q="查看我资料库里导入的所有资料，帮我整理一份结构化复习提纲并导出为 PDF。">📄 资料整理转PDF</button>
      <button class="day-pill p-quick" data-q="帮我添加一个提醒：明天上午 09:00 复习英语考研真题（高优先级，提前30分钟提醒）">⏰ 自动建提醒</button>
      <button class="day-pill p-quick" data-q="查一下单词 substantial 的考研/四六级释义并帮我加入生词本">📖 查词存生词本</button>
    </div>

    <!-- 聊天记录区 -->
    <div id="pandaChatLog" style="min-height:220px; max-height:44vh; overflow-y:auto; padding:8px; border-radius:12px; background:var(--card-sub); border:1px solid var(--border); margin-bottom:6px;"></div>

    <!-- 待发送多模态图片预览条 -->
    <div id="pcImgPreviewBar" style="display:none; gap:6px; flex-wrap:wrap; margin-bottom:6px;"></div>

    <!-- 输入与发图栏 -->
    <div style="display:flex; gap:5px; align-items:center;">
      <button class="btn btn-sm btn-outline" id="pcAttachImgBtn" title="发送图片(多模态看图分析/解题)">🖼️</button>
      <input type="file" id="pcImgFileInp" accept="image/*" multiple style="display:none;" />
      <input id="pandaPromptInp" placeholder="让小熊猫查课表、建提醒、分析资料、发图解题或导出 PDF/Excel..." style="flex:1;" />
      <button class="btn btn-sm" id="pandaSendBtn" style="white-space:nowrap;">发送</button>
    </div>
  `;

  const logEl = box.querySelector('#pandaChatLog');
  const inpEl = box.querySelector('#pandaPromptInp');
  const sendBtn = box.querySelector('#pandaSendBtn');
  const imgBar = box.querySelector('#pcImgPreviewBar');

  const renderImgBar = () => {
    if (!pendingImages.length) { imgBar.style.display = 'none'; imgBar.innerHTML = ''; return; }
    imgBar.style.display = 'flex';
    imgBar.innerHTML = pendingImages.map((img, i) => `
      <div style="position:relative; display:inline-block;">
        <img src="${img.dataUrl}" style="width:48px; height:48px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />
        <button class="rm-pimg" data-i="${i}" style="position:absolute; top:-5px; right:-5px; width:18px; height:18px; border-radius:50%; border:none; background:#ef4444; color:#fff; font-size:11px; cursor:pointer; padding:0;">×</button>
      </div>
    `).join('');
    imgBar.querySelectorAll('.rm-pimg').forEach(b => {
      b.onclick = () => { pendingImages.splice(Number(b.dataset.i), 1); renderImgBar(); };
    });
  };

  const renderChat = (statusLine = '') => {
    if (!pandaHistory.length && !statusLine) {
      const curP = getActiveProfile();
      logEl.innerHTML = `<div class="sub-text" style="text-align:center; padding:22px 8px;">
        🐼 <strong>AI 小熊猫 Agent 工作台已就绪！</strong><br/>
        当前渠道：<strong>${escapeHtml(curP.name)}</strong> · <code>${escapeHtml(curP.model)}</code> (${curP.protocol})<br/>
        ${curP.apiKey || /127\.0\.0\.1|localhost|ollama/i.test(curP.baseUrl) ? '支持直接操控课表/提醒、读取资料分析、发图解题，并可输出真实 PDF / Excel！' : '请先点上方 <strong>⚙️ 渠道</strong> 配置你的中转地址与 API Key。'}
      </div>`;
      return;
    }
    logEl.innerHTML = pandaHistory.map((m, idx) => {
      const isUser = m.role === 'user';
      const imgsHtml = (m.images || []).length
        ? `<div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:5px;">${m.images.map(u => `<img src="${u}" style="max-width:96px; max-height:96px; border-radius:8px;" />`).join('')}</div>`
        : '';
      const actionsHtml = (m.actions || []).length
        ? `<div style="margin-bottom:6px; display:flex; gap:4px; flex-wrap:wrap;">${m.actions.map(a => `<span class="badge ${a.result?.ok === false ? 'badge-urgent' : 'badge-green'}">⚡ ${escapeHtml(a.tool)}</span>`).join('')}</div>`
        : '';
      const reasonHtml = m.reasoning
        ? `<details style="margin-bottom:6px; font-size:11.5px; opacity:0.85;"><summary style="cursor:pointer; color:var(--primary);">🧠 展开深度思考过程</summary><div style="white-space:pre-wrap; padding:5px 7px; margin-top:4px; border-left:2px solid var(--primary);">${escapeHtml(m.reasoning)}</div></details>`
        : '';
      const exportBar = !isUser && m.content
        ? `<div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:7px; padding-top:6px; border-top:1px dashed var(--border);">
            <button class="btn btn-xs btn-outline msg-exp-pdf" data-midx="${idx}">📄 导出PDF</button>
            <button class="btn btn-xs btn-green msg-exp-xlsx" data-midx="${idx}">📊 导出Excel</button>
            <button class="btn btn-xs btn-outline msg-save-lib" data-midx="${idx}">💾 存资料库</button>
            <button class="btn btn-xs btn-outline msg-copy" data-midx="${idx}">📋 复制</button>
          </div>`
        : '';

      return `<div style="display:flex; justify-content:${isUser ? 'flex-end' : 'flex-start'}; margin-bottom:9px;">
        <div style="max-width:90%; padding:9px 11px; border-radius:13px; font-size:13px; line-height:1.58; word-break:break-word; background:${isUser ? 'var(--primary)' : 'var(--card)'}; color:${isUser ? '#fff' : 'var(--text)'}; border:1px solid var(--border);">
          ${imgsHtml}${actionsHtml}${reasonHtml}
          <div style="white-space:pre-wrap;">${escapeHtml(m.content || '')}</div>
          ${exportBar}
        </div>
      </div>`;
    }).join('') + (statusLine ? `<div class="sub-text" style="text-align:center; padding:6px; color:var(--primary); font-weight:600;">${escapeHtml(statusLine)}</div>` : '');

    logEl.querySelectorAll('.msg-exp-pdf').forEach(b => {
      b.onclick = async () => {
        const msg = pandaHistory[Number(b.dataset.midx)];
        const out = await exportAndSaveFile({ format: 'pdf', title: '小熊猫AI整理报告', content: msg.content, NativeTools: ctxHooks.NativeTools });
        ctxHooks.showToast(`📄 已导出 PDF：${out.savedPath}`, 2600);
      };
    });
    logEl.querySelectorAll('.msg-exp-xlsx').forEach(b => {
      b.onclick = async () => {
        const msg = pandaHistory[Number(b.dataset.midx)];
        const out = await exportAndSaveFile({ format: 'xlsx', title: '小熊猫AI整理表格', content: msg.content, NativeTools: ctxHooks.NativeTools });
        ctxHooks.showToast(`📊 已导出 Excel：${out.savedPath}`, 2600);
      };
    });
    logEl.querySelectorAll('.msg-save-lib').forEach(b => {
      b.onclick = () => {
        const msg = pandaHistory[Number(b.dataset.midx)];
        ctxHooks.saveNoteToLibrary(`AI整理_${new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '')}`, msg.content);
        ctxHooks.showToast('💾 已保存到「📁 资料库」');
      };
    });
    logEl.querySelectorAll('.msg-copy').forEach(b => {
      b.onclick = async () => {
        const msg = pandaHistory[Number(b.dataset.midx)];
        try { await navigator.clipboard.writeText(msg.content); ctxHooks.showToast('📋 已复制回复'); } catch {}
      };
    });

    logEl.scrollTop = logEl.scrollHeight;
  };

  renderChat();
  renderImgBar();

  // 顶部选择器联动
  box.querySelector('#pcProfSel').onchange = (e) => {
    savePandaConfig({ activeProfileId: e.target.value });
    openPandaChatModal();
  };
  box.querySelector('#pcModelSel').onchange = (e) => {
    const p = getActiveProfile();
    p.model = e.target.value;
    savePandaConfig({});
    ctxHooks.showToast(`🤖 已切换模型：${p.model}`, 1500);
  };
  box.querySelector('#pcModeSel').onchange = (e) => {
    savePandaConfig({ mode: e.target.value });
    ctxHooks.showToast(`${PANDA_MODES[e.target.value].label}：${PANDA_MODES[e.target.value].desc}`, 2200);
  };

  // 上下文/资料抽屉联动
  const ctxPanel = box.querySelector('#pcCtxPanel');
  const ctxToggleBtn = box.querySelector('#pcCtxToggleBtn');
  ctxToggleBtn.onclick = () => {
    ctxPanel.style.display = ctxPanel.style.display === 'none' ? 'block' : 'none';
  };
  const syncCtxFlags = () => {
    const fileIds = Array.from(box.querySelectorAll('.pc-file-chk:checked')).map(c => c.value);
    savePandaConfig({
      ctxFlags: {
        schedule: box.querySelector('#ctxChkSched').checked,
        reminders: box.querySelector('#ctxChkRem').checked,
        weather: box.querySelector('#ctxChkWeath').checked
      },
      historyTurns: Number(box.querySelector('#pcHistTurns').value),
      temperature: Number(box.querySelector('#pcTempSel').value),
      attachedFileIds: fileIds
    });
    ctxToggleBtn.textContent = `🧩 上下文/资料(${fileIds.length})`;
  };
  ['#ctxChkSched', '#ctxChkRem', '#ctxChkWeath', '#pcHistTurns', '#pcTempSel'].forEach(sel => {
    box.querySelector(sel)?.addEventListener('change', syncCtxFlags);
  });
  box.querySelectorAll('.pc-file-chk').forEach(chk => chk.addEventListener('change', syncCtxFlags));

  // 多模态图片选择
  const imgInp = box.querySelector('#pcImgFileInp');
  box.querySelector('#pcAttachImgBtn').onclick = () => imgInp.click();
  imgInp.onchange = async (e) => {
    for (const f of Array.from(e.target.files || []).slice(0, 4)) {
      try { pendingImages.push(await compressImageFileToPayload(f)); } catch {}
    }
    e.target.value = '';
    renderImgBar();
  };

  // 发送消息
  const sendMessage = async (textRaw) => {
    const q = (textRaw ?? inpEl.value).trim();
    if (!q && !pendingImages.length) return;
    const curP = getActiveProfile();
    if (!curP.apiKey && !/127\.0\.0\.1|localhost|ollama/i.test(curP.baseUrl)) {
      ctxHooks.showToast('🔑 请先配置中转地址或 API Key');
      openPandaConfigModal();
      return;
    }
    const imgsToSend = [...pendingImages];
    pendingImages = [];
    renderImgBar();
    inpEl.value = '';

    pandaHistory.push({
      role: 'user',
      content: q || '（请分析我发送的图片）',
      images: imgsToSend.map(x => x.dataUrl)
    });
    renderChat('🤔 正在连接模型...');
    sendBtn.disabled = true;
    sendBtn.textContent = '执行中...';

    try {
      const res = await runPandaAgentTurn({
        userText: q || '请详细分析我发送的图片内容并给出解答或整理。',
        images: imgsToSend,
        onStepUpdate: (st) => renderChat(st)
      });
      pandaHistory.push({
        role: 'assistant',
        content: res.reply,
        reasoning: res.reasoning,
        actions: res.actions
      });
      pandaHistory = pandaHistory.slice(-40);
      // 持久化历史时去掉大图 dataUrl 防撑爆 localStorage
      safeStorageSet(PANDA_CHAT_KEY, pandaHistory.map(m => ({ ...m, images: undefined })));
      renderChat();
    } catch (e) {
      pandaHistory.push({ role: 'assistant', content: `❌ 请求失败：${e.message}` });
      renderChat();
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = '发送';
    }
  };

  sendBtn.onclick = () => sendMessage();
  inpEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });
  box.querySelectorAll('.p-quick').forEach(b => b.addEventListener('click', () => sendMessage(b.dataset.q)));
  box.querySelector('#pcOpenCfgBtn').onclick = openPandaConfigModal;
  box.querySelector('#pcClearBtn').onclick = () => {
    pandaHistory = [];
    safeStorageSet(PANDA_CHAT_KEY, []);
    renderChat();
  };

  ctxHooks.openModal('🐼 AI 小熊猫 · Agent 工作台', box);
}

// ==================== 桌宠悬浮吸附交互 ====================
function getPandaEl() { return document.getElementById('pandaPet'); }

function applyPandaPositionAndState() {
  const el = getPandaEl();
  if (!el) return;
  el.style.display = pandaCfg.visible ? 'flex' : 'none';
  if (!pandaCfg.visible) return;

  const vh = window.innerHeight || 720;
  const vw = window.innerWidth || 360;
  const topPx = Math.max(72, Math.min(vh - 140, (pandaCfg.topPct / 100) * vh));
  el.style.top = `${topPx.toFixed(0)}px`;

  el.classList.remove('dock-left', 'dock-right', 'dock-hidden');
  if (pandaCfg.dockSide === 'left') {
    el.style.left = '8px';
    el.style.right = 'auto';
    el.classList.add('dock-left');
  } else {
    el.style.left = `${Math.max(8, vw - 64)}px`;
    el.style.right = 'auto';
    el.classList.add('dock-right');
  }
  if (pandaCfg.docked) el.classList.add('dock-hidden');
}

export function initPandaPet(hooks) {
  ctxHooks = { ...ctxHooks, ...(hooks || {}) };
  const el = getPandaEl();
  if (!el) return;

  applyPandaPositionAndState();
  window.addEventListener('resize', applyPandaPositionAndState);

  let dragging = false, moved = false;
  let startX = 0, startY = 0, origLeft = 0, origTop = 0;

  const onStart = (cx, cy) => {
    const r = el.getBoundingClientRect();
    dragging = true; moved = false;
    startX = cx; startY = cy;
    origLeft = r.left; origTop = r.top;
    el.classList.add('dragging');
    el.classList.remove('dock-hidden');
  };

  const onMove = (cx, cy) => {
    if (!dragging) return;
    const dx = cx - startX, dy = cy - startY;
    if (Math.hypot(dx, dy) > 8) moved = true;
    if (!moved) return;
    const vw = window.innerWidth || 360, vh = window.innerHeight || 720;
    el.style.left = `${Math.max(-10, Math.min(vw - 46, origLeft + dx))}px`;
    el.style.top = `${Math.max(66, Math.min(vh - 126, origTop + dy))}px`;
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    const vw = window.innerWidth || 360, vh = window.innerHeight || 720;
    const r = el.getBoundingClientRect();

    if (!moved) {
      if (pandaCfg.docked) {
        savePandaConfig({ docked: false });
        ctxHooks.showToast('🐼 点我打开 AI Agent 工作台，拖到边缘吸附隐藏', 1600);
      } else {
        openPandaChatModal();
      }
      return;
    }

    const centerX = r.left + r.width / 2;
    const shouldHide = r.left <= 48 || (vw - r.right) <= 48;
    const dockSide = centerX < vw / 2 ? 'left' : 'right';
    const topPct = Math.round((Math.max(72, Math.min(vh - 140, r.top)) / vh) * 100);
    savePandaConfig({ dockSide, docked: shouldHide, topPct });
    if (shouldHide) ctxHooks.showToast('🐼 已贴边隐藏，轻点唤出', 1400);
  };

  el.addEventListener('touchstart', (e) => { e.stopPropagation(); if (e.touches[0]) onStart(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (!dragging) return; e.stopPropagation(); e.preventDefault(); if (e.touches[0]) onMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.stopPropagation(); onEnd(); }, { passive: true });
  el.addEventListener('touchcancel', () => { dragging = false; applyPandaPositionAndState(); }, { passive: true });

  el.addEventListener('mousedown', (e) => { e.stopPropagation(); onStart(e.clientX, e.clientY); });
  window.addEventListener('mousemove', (e) => { if (dragging) onMove(e.clientX, e.clientY); });
  window.addEventListener('mouseup', () => { if (dragging) onEnd(); });
}

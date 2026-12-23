import { escapeHtml, safeStorageGet, safeStorageSet, triggerDownloadFile } from './utils.js';

const DAYS_LABEL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 周一到周日
const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const DEFAULT_PERIODS = {
  1: ['08:00', '08:45'], 2: ['08:55', '09:40'],
  3: ['10:00', '10:45'], 4: ['10:55', '11:40'],
  5: ['14:00', '14:45'], 6: ['14:55', '15:40'],
  7: ['16:00', '16:45'], 8: ['16:55', '17:40'],
  9: ['19:00', '19:45'], 10: ['19:55', '20:40'],
  11: ['20:50', '21:35'], 12: ['21:40', '22:25']
};

const COURSE_PALETTE = [
  'linear-gradient(135deg, #6366f1, #4f46e5)',
  'linear-gradient(135deg, #0ea5e9, #2563eb)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f59e0b, #d97706)',
  'linear-gradient(135deg, #ec4899, #db2777)',
  'linear-gradient(135deg, #8b5cf6, #7c3aed)',
  'linear-gradient(135deg, #14b8a6, #0d9488)',
  'linear-gradient(135deg, #f97316, #ea580c)',
  'linear-gradient(135deg, #ef4444, #dc2626)',
  'linear-gradient(135deg, #06b6d4, #0284c7)'
];

function getMondayDateStr(date = new Date()) {
  const d = new Date(date);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hashColorIdx(name) {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % COURSE_PALETTE.length;
}

let termConfig = safeStorageGet('term_cfg_v1', null) || {
  totalWeeks: 20,
  startDate: getMondayDateStr(),
  periods: DEFAULT_PERIODS
};
if (!termConfig.periods) termConfig.periods = { ...DEFAULT_PERIODS };

let courses = safeStorageGet('courses_v1', []);
let exams = safeStorageGet('exams_v1', []);
let scheduleViewMode = localStorage.getItem('schedule_view_v1') || 'grid'; // 'grid' | 'list'
let selectedDay = new Date().getDay();
let selectedWeek = 0;
let activeExamFilter = 'all';

// Pomodoro State
let pomoTotalSec = 25 * 60;
let pomoRemainSec = 25 * 60;
let pomoTimer = null;
let pomoCompleted = Number(localStorage.getItem('pomo_done_count_v1') || '0');

let deps = {
  showToast: () => {},
  openModal: () => {},
  closeModal: () => {},
  scheduleAppReminder: async () => {},
  cancelReminder: async () => {},
  syncToDeviceAlarm: async () => {},
  syncToDeviceCalendar: async () => {},
  triggerRinging: () => {},
  makeSafeNotifId: () => Math.floor(Math.random() * 2000000000) + 1,
  pickAndSmartRecognize: () => {},
  onDataChanged: () => {}
};

function getPeriodMap() {
  return termConfig.periods || DEFAULT_PERIODS;
}

function timeToMin(t) {
  const [h, m] = String(t || '08:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function inferPeriodRange(course) {
  if (course.startPeriod && course.endPeriod) {
    return { p1: Math.max(1, Math.min(12, Number(course.startPeriod))), p2: Math.max(1, Math.min(12, Number(course.endPeriod))) };
  }
  const pm = getPeriodMap();
  const sMin = timeToMin(course.start);
  const eMin = timeToMin(course.end);
  let p1 = 1, p2 = 2, bestS = 9999, bestE = 9999;
  for (let p = 1; p <= 12; p++) {
    const ps = timeToMin(pm[p][0]);
    const pe = timeToMin(pm[p][1]);
    if (Math.abs(ps - sMin) < bestS) { bestS = Math.abs(ps - sMin); p1 = p; }
    if (Math.abs(pe - eMin) < bestE) { bestE = Math.abs(pe - eMin); p2 = p; }
  }
  if (p2 < p1) p2 = p1;
  return { p1, p2 };
}

// ==================== 周次计算与日期推算 ====================
export function getCurrentTermWeek() {
  const start = new Date(`${termConfig.startDate || getMondayDateStr()}T00:00:00`);
  if (isNaN(start.getTime())) return 1;
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const wk = Math.floor(diffDays / 7) + 1;
  return Math.max(1, Math.min(Number(termConfig.totalWeeks || 20), wk));
}

function getDateForWeekAndDay(weekNum, jsDay) {
  const wk = weekNum > 0 ? weekNum : getCurrentTermWeek();
  const base = new Date(`${termConfig.startDate || getMondayDateStr()}T00:00:00`);
  if (isNaN(base.getTime())) return null;
  const offsetInWeek = jsDay === 0 ? 6 : jsDay - 1;
  const d = new Date(base);
  d.setDate(base.getDate() + (wk - 1) * 7 + offsetInWeek);
  return d;
}

function parseCustomWeeksSet(str) {
  const set = new Set();
  String(str || '').split(/[,，、\s]+/).forEach(tok => {
    const t = tok.trim();
    if (!t) return;
    const rm = t.match(/^(\d+)\s*[-~至到]\s*(\d+)$/);
    if (rm) {
      const a = Math.min(Number(rm[1]), Number(rm[2]));
      const b = Math.max(Number(rm[1]), Number(rm[2]));
      for (let i = a; i <= Math.min(b, 40); i++) set.add(i);
    } else if (/^\d+$/.test(t)) {
      set.add(Number(t));
    }
  });
  return set;
}

export function isCourseInWeek(course, weekNum) {
  if (!weekNum || weekNum <= 0) return true;
  const wType = course.weekType || 'all';
  if (wType === 'custom' && course.customWeeks) {
    return parseCustomWeeksSet(course.customWeeks).has(weekNum);
  }
  const ws = Number(course.weekStart || 1);
  const we = Number(course.weekEnd || termConfig.totalWeeks || 20);
  if (weekNum < ws || weekNum > we) return false;
  if (wType === 'odd') return weekNum % 2 === 1;
  if (wType === 'even') return weekNum % 2 === 0;
  return true;
}

function formatWeekBadge(course) {
  const wType = course.weekType || 'all';
  if (wType === 'custom' && course.customWeeks) return `第${course.customWeeks}周`;
  const ws = Number(course.weekStart || 1);
  const we = Number(course.weekEnd || termConfig.totalWeeks || 20);
  const suffix = wType === 'odd' ? '(单)' : (wType === 'even' ? '(双)' : '');
  return `${ws}-${we}周${suffix}`;
}

function saveTermConfig() { safeStorageSet('term_cfg_v1', termConfig); }
function saveCourses() {
  safeStorageSet('courses_v1', courses);
  renderScheduleViews();
  renderNextUpHero();
  deps.onDataChanged?.();
}
function saveExams() {
  safeStorageSet('exams_v1', exams);
  renderExams();
  renderNextUpHero();
  deps.onDataChanged?.();
}

export function getCoursesList() { return courses; }
export function getExamsList() { return exams; }

// ==================== AI 小熊猫 Agent 可调用的真实课表与提醒操作 API ====================
export async function agentAddCourse(params = {}) {
  const pm = getPeriodMap();
  const name = String(params.name || '').trim();
  if (!name) throw new Error('缺少课程名称 name');
  const dayRaw = Number(params.day ?? 1);
  const day = dayRaw === 7 ? 0 : Math.max(0, Math.min(6, dayRaw));
  const p1 = Math.max(1, Math.min(12, Number(params.startPeriod || 1)));
  const p2 = Math.max(p1, Math.min(12, Number(params.endPeriod || Math.min(12, p1 + 1))));
  const item = {
    name,
    day,
    startPeriod: p1,
    endPeriod: p2,
    start: params.start || pm[p1][0],
    end: params.end || pm[p2][1],
    room: String(params.room || '').trim(),
    teacher: String(params.teacher || '').trim(),
    weekStart: Math.max(1, Number(params.weekStart || 1)),
    weekEnd: Math.max(1, Number(params.weekEnd || termConfig.totalWeeks || 16)),
    weekType: ['all', 'odd', 'even', 'custom'].includes(params.weekType) ? params.weekType : 'all',
    customWeeks: String(params.customWeeks || '').trim(),
    advance: params.advance !== undefined ? Number(params.advance) : 15,
    mode: params.mode || 'alarm'
  };
  await addCourseItem(item, true);
  return { ok: true, course: { name: item.name, day: DAYS_LABEL[item.day], period: `第${p1}-${p2}节`, time: `${item.start}-${item.end}`, room: item.room, weeks: formatWeekBadge(item) } };
}

export async function agentDeleteCourse({ name = '', day = null } = {}) {
  const kw = String(name || '').trim().toLowerCase();
  if (!kw) throw new Error('请提供要删除的课程名称');
  const matched = courses.filter(c => c.name.toLowerCase().includes(kw) && (day === null || day === undefined || Number(c.day) === Number(day === 7 ? 0 : day)));
  if (!matched.length) return { ok: false, message: `未找到包含「${name}」的课程` };
  for (const c of matched) await deps.cancelReminder(c.notifId);
  const ids = new Set(matched.map(c => c.id));
  courses = courses.filter(c => !ids.has(c.id));
  saveCourses();
  return { ok: true, removedCount: matched.length, removed: matched.map(c => `${c.name}(${DAYS_LABEL[c.day]})`) };
}

export async function agentAddReminder(params = {}) {
  const name = String(params.name || params.title || '').trim();
  if (!name) throw new Error('缺少提醒标题 name');
  let datetime = String(params.datetime || '').trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(datetime)) {
    const d = new Date(Date.now() + 3600000);
    datetime = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } else {
    datetime = datetime.slice(0, 16);
  }
  const item = {
    type: ['考试', '日程', '待办', '闹钟'].includes(params.type) ? params.type : '日程',
    priority: ['high', 'mid', 'low'].includes(params.priority) ? params.priority : 'mid',
    name,
    datetime,
    room: String(params.room || params.location || '').trim(),
    repeat: ['once', 'daily', 'weekdays', 'weekly'].includes(params.repeat) ? params.repeat : 'once',
    advance: params.advance !== undefined ? Number(params.advance) : 30,
    secondAdvance: params.secondAdvance !== undefined ? Number(params.secondAdvance) : -1,
    mode: params.mode || 'alarm',
    note: String(params.note || 'AI 小熊猫创建').trim(),
    done: false
  };
  await addExamOrScheduleItem(item, true);
  return { ok: true, reminder: { type: item.type, name: item.name, datetime: item.datetime.replace('T', ' '), room: item.room, priority: item.priority, advance: item.advance } };
}

export async function agentCompleteReminder({ name = '', done = true } = {}) {
  const kw = String(name || '').trim().toLowerCase();
  const target = exams.find(e => e.name.toLowerCase().includes(kw));
  if (!target) return { ok: false, message: `未找到包含「${name}」的提醒/日程` };
  target.done = !!done;
  if (target.done) {
    await deps.cancelReminder(target.notifId);
    await deps.cancelReminder(target.notifId2);
  }
  saveExams();
  return { ok: true, name: target.name, done: target.done };
}

export async function agentDeleteReminder({ name = '' } = {}) {
  const kw = String(name || '').trim().toLowerCase();
  const matched = exams.filter(e => e.name.toLowerCase().includes(kw));
  if (!matched.length) return { ok: false, message: `未找到包含「${name}」的提醒/日程` };
  for (const e of matched) {
    await deps.cancelReminder(e.notifId);
    await deps.cancelReminder(e.notifId2);
  }
  const ids = new Set(matched.map(e => e.id));
  exams = exams.filter(e => !ids.has(e.id));
  saveExams();
  return { ok: true, removedCount: matched.length, removed: matched.map(e => e.name) };
}

export function getTodayCoursesSummary() {
  const now = new Date();
  const curWk = getCurrentTermWeek();
  const todayList = courses
    .filter(c => Number(c.day) === now.getDay() && isCourseInWeek(c, curWk))
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  return { currentWeek: curWk, todayCourses: todayList };
}

export function getUpcomingExamSummary() {
  return exams
    .filter(e => !e.done && new Date(e.datetime).getTime() > Date.now())
    .sort((a, b) => new Date(a.datetime) - new Date(b.datetime));
}

// ==================== 闹钟时间换算 ====================
function calcCourseAlarmTime(item) {
  const [h, m] = (item.start || '08:00').split(':').map(Number);
  let totalMin = h * 60 + m - Number(item.advance ?? 15);
  let dayIndex = Number(item.day);
  if (totalMin < 0) { totalMin += 1440; dayIndex = (dayIndex + 6) % 7; }
  return { hour: Math.floor(totalMin / 60), minute: totalMin % 60, capWeekday: dayIndex + 1 };
}

function getNextWeekdayDate(jsDay, timeStr) {
  const [h, m] = (timeStr || '08:00').split(':').map(Number);
  const now = new Date(), d = new Date(now);
  d.setDate(now.getDate() + ((jsDay - now.getDay() + 7) % 7));
  d.setHours(h, m, 0, 0);
  if (d.getTime() < now.getTime()) d.setDate(d.getDate() + 7);
  return d;
}

// ==================== 增强多格式智能解析（OCR表格 + 教务文本 + WakeUp JSON + ICS + CSV） ====================
export function parseSmartText(rawText) {
  const text = String(rawText || '').trim();
  const parsedCourses = [];
  const parsedEvents = [];
  const pm = getPeriodMap();

  if (!text) return { parsedCourses, parsedEvents };

  // 1. JSON / WakeUp 导出格式
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const data = JSON.parse(text);
      const arr = Array.isArray(data) ? data : (data.courses || data.courseList || data.data || []);
      if (Array.isArray(arr) && arr.length) {
        arr.forEach(item => {
          const name = item.name || item.courseName || item.title;
          if (!name) return;
          const p1 = Number(item.startPeriod || item.startNode || item.node || 1);
          const step = Number(item.step || 2);
          const p2 = Number(item.endPeriod || (p1 + step - 1));
          const dayRaw = Number(item.day ?? item.weekDay ?? 1);
          const day = dayRaw === 7 ? 0 : dayRaw;
          parsedCourses.push({
            name: String(name).slice(0, 28),
            day,
            startPeriod: Math.max(1, Math.min(12, p1)),
            endPeriod: Math.max(1, Math.min(12, p2)),
            start: item.start || pm[p1]?.[0] || '08:00',
            end: item.end || pm[p2]?.[1] || '09:40',
            room: item.room || item.location || '',
            teacher: item.teacher || '',
            weekStart: Number(item.weekStart || item.startWeek || 1),
            weekEnd: Number(item.weekEnd || item.endWeek || termConfig.totalWeeks || 16),
            weekType: item.weekType || (item.type === 1 ? 'odd' : (item.type === 2 ? 'even' : 'all')),
            customWeeks: item.customWeeks || ''
          });
        });
        if (parsedCourses.length) return { parsedCourses, parsedEvents };
      }
    } catch {}
  }

  // 2. ICS 日历文件解析
  if (text.includes('BEGIN:VEVENT')) {
    const blocks = text.split('BEGIN:VEVENT').slice(1);
    blocks.forEach(blk => {
      const getVal = (k) => (blk.match(new RegExp(`^${k}[^:]*:(.+)$`, 'm'))?.[1] || '').trim();
      const summary = getVal('SUMMARY');
      const loc = getVal('LOCATION');
      const dtstart = getVal('DTSTART');
      const dtend = getVal('DTEND');
      const rrule = getVal('RRULE');
      if (!summary || !dtstart) return;
      const m = dtstart.match(/(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/);
      if (!m) return;
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 9), Number(m[5] || 0));
      const startStr = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
      let endStr = `${String(Math.min(23, dt.getHours() + 1)).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
      const me = dtend.match(/T(\d{2})(\d{2})/);
      if (me) endStr = `${me[1]}:${me[2]}`;
      if (rrule.includes('FREQ=WEEKLY')) {
        const range = inferPeriodRange({ start: startStr, end: endStr });
        parsedCourses.push({
          name: summary.replace(/^上课[：:]/, '').slice(0, 28),
          day: dt.getDay(),
          startPeriod: range.p1, endPeriod: range.p2,
          start: startStr, end: endStr,
          room: loc, teacher: '',
          weekStart: 1, weekEnd: Number(termConfig.totalWeeks || 16),
          weekType: rrule.includes('INTERVAL=2') ? (getCurrentTermWeek() % 2 === 1 ? 'odd' : 'even') : 'all',
          customWeeks: ''
        });
      } else {
        parsedEvents.push({
          type: /考|测验|答辩/.test(summary) ? '考试' : '日程',
          name: summary.slice(0, 32),
          datetime: `${m[1]}-${m[2]}-${m[3]}T${startStr}`,
          room: loc,
          priority: /考|期末/.test(summary) ? 'high' : 'mid',
          note: 'ICS日历导入'
        });
      }
    });
    if (parsedCourses.length || parsedEvents.length) return { parsedCourses, parsedEvents };
  }

  // 3. 强化文本 / OCR 多行块级解析（兼容教务系统复制粘贴与 OCR 课表截图换行）
  const rawLines = text.split(/\r?\n/).map(s => s.replace(/\t+/g, ' ').trim()).filter(Boolean);
  const dayRegex = /(?:星期|周)([一二三四五六日天1-7])/;
  const dayMap = { '一': 1, '1': 1, '二': 2, '2': 2, '三': 3, '3': 3, '四': 4, '4': 4, '五': 5, '5': 5, '六': 6, '6': 6, '日': 0, '天': 0, '7': 0 };
  const timeRangeRegex = /(\d{1,2})[:：](\d{2})\s*[-~至到]\s*(\d{1,2})[:：](\d{2})/;
  const singleTimeRegex = /(\d{1,2})[:：](\d{2})/;
  const periodRegex = /第?\s*(\d{1,2})\s*[-~至到,，]?\s*(\d{1,2})?\s*节/;
  const dateRegex = /(?:(\d{4})[-/.年])?\s*(\d{1,2})[-/.月](\d{1,2})日?/;
  const roomRegex = /((?:@|地点[：:]?|教室[：:]?)?(?:[\u4e00-\u9fa5A-Za-z]{1,6}(?:楼|馆|厅|院|区|栋|教|中心)|[教实图综理文工医经法体主南北东西])?[A-Za-z]?-?\d{3,4}[室]?)/;
  const weekRangeRegex = /第?\s*(\d{1,2})\s*[-~至到]\s*(\d{1,2})\s*周(?:\s*[（(]?(单|双)周?[）)]?)?/;
  const customWeeksRegex = /第?\s*((?:\d{1,2}\s*[,，、]\s*)+\d{1,2})\s*周/;
  const oddEvenOnlyRegex = /[（(]?(单周|双周)[）)]?/;
  const teacherRegex = /(?:教师|老师|主讲)[：:]?\s*([\u4e00-\u9fa5A-Za-z]{2,8})/;
  const yearNow = new Date().getFullYear();

  // 将 OCR 拆成多行的“课程名 + 下一行时间/周次/教室”合并预处理
  const mergedLines = [];
  let ctxDay = null;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    // 如果整行只是“周一”或“星期三”标题，设为上下文星期
    const onlyDay = line.match(/^(?:星期|周)([一二三四五六日天1-7])$/);
    if (onlyDay) {
      ctxDay = dayMap[onlyDay[1]] ?? 1;
      continue;
    }
    const hasTimeOrPeriodOrWeek = dayRegex.test(line) || timeRangeRegex.test(line) || periodRegex.test(line) || weekRangeRegex.test(line) || dateRegex.test(line);
    if (!hasTimeOrPeriodOrWeek && i + 1 < rawLines.length) {
      const next = rawLines[i + 1];
      if (dayRegex.test(next) || timeRangeRegex.test(next) || periodRegex.test(next) || weekRangeRegex.test(next)) {
        mergedLines.push(`${line} ${next}`);
        i++;
        continue;
      }
    }
    mergedLines.push(ctxDay !== null && !dayRegex.test(line) && (periodRegex.test(line) || timeRangeRegex.test(line))
      ? `${DAYS_LABEL[ctxDay]} ${line}`
      : line);
  }

  mergedLines.forEach(line => {
    const dm = line.match(dateRegex);
    if (dm && !dayRegex.test(line) && !periodRegex.test(line)) {
      const y = dm[1] ? Number(dm[1]) : yearNow;
      const mo = String(Number(dm[2])).padStart(2, '0');
      const da = String(Number(dm[3])).padStart(2, '0');
      const tm = line.match(singleTimeRegex);
      const hh = tm ? String(Number(tm[1])).padStart(2, '0') : '09';
      const mm = tm ? tm[2] : '00';
      const rm = line.match(roomRegex);
      const title = line
        .replace(dateRegex, '')
        .replace(timeRangeRegex, '')
        .replace(singleTimeRegex, '')
        .replace(rm ? rm[0] : '', '')
        .replace(/[,，|]/g, ' ')
        .trim() || '批量导入日程';
      parsedEvents.push({
        type: /考|测验|答辩|四级|六级|期末|期中|考研/.test(line) ? '考试' : (/闹钟|起床|提醒/.test(line) ? '闹钟' : (/交|作业|截止|完成/.test(line) ? '待办' : '日程')),
        name: title.slice(0, 32),
        datetime: `${y}-${mo}-${da}T${hh}:${mm}`,
        room: rm ? rm[1].replace(/^@|^(?:地点|教室)[：:]?/, '').trim() : '',
        priority: /考|答辩|截止|期末/.test(line) ? 'high' : 'mid',
        note: '智能导入'
      });
      return;
    }

    const dw = line.match(dayRegex);
    const tr = line.match(timeRangeRegex);
    const pr = line.match(periodRegex);
    if (dw || tr || pr) {
      const day = dw ? (dayMap[dw[1]] ?? 1) : (ctxDay ?? 1);
      let start = '08:00', end = '09:40', p1 = 1, p2 = 2;
      if (pr) {
        p1 = Math.max(1, Math.min(12, Number(pr[1])));
        p2 = Math.max(p1, Math.min(12, Number(pr[2] || pr[1])));
        start = pm[p1]?.[0] || '08:00';
        end = pm[p2]?.[1] || '09:40';
      }
      if (tr) {
        start = `${String(Number(tr[1])).padStart(2, '0')}:${tr[2]}`;
        end = `${String(Number(tr[3])).padStart(2, '0')}:${tr[4]}`;
        if (!pr) {
          const inf = inferPeriodRange({ start, end });
          p1 = inf.p1; p2 = inf.p2;
        }
      }

      let weekStart = 1;
      let weekEnd = Number(termConfig.totalWeeks || 16);
      let weekType = 'all';
      let customWeeks = '';

      let rest = line;
      const cw = rest.match(customWeeksRegex);
      const wr = rest.match(weekRangeRegex);
      if (cw) {
        weekType = 'custom';
        customWeeks = cw[1].replace(/[，、\s]+/g, ',');
        rest = rest.replace(cw[0], ' ');
      } else if (wr) {
        weekStart = Number(wr[1]);
        weekEnd = Number(wr[2]);
        if (wr[3] === '单') weekType = 'odd';
        else if (wr[3] === '双') weekType = 'even';
        rest = rest.replace(wr[0], ' ');
      }
      const oe = rest.match(oddEvenOnlyRegex);
      if (oe && weekType === 'all') {
        weekType = oe[1].includes('单') ? 'odd' : 'even';
        rest = rest.replace(oe[0], ' ');
      }
      const tmMatch = rest.match(teacherRegex);
      const teacher = tmMatch ? tmMatch[1] : '';
      if (tmMatch) rest = rest.replace(tmMatch[0], ' ');

      const cleanForRoom = rest
        .replace(dayRegex, ' ')
        .replace(timeRangeRegex, ' ')
        .replace(periodRegex, ' ')
        .replace(singleTimeRegex, ' ');
      const rm = cleanForRoom.match(roomRegex);
      const room = rm ? rm[1].replace(/^@|^(?:地点|教室)[：:]?/, '').trim() : '';
      const cname = cleanForRoom
        .replace(rm ? rm[0] : '', ' ')
        .replace(/[,，|[\]()（）@]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (cname.length >= 1) {
        parsedCourses.push({
          name: cname.slice(0, 28),
          day, startPeriod: p1, endPeriod: p2, start, end,
          room, teacher,
          weekStart, weekEnd, weekType, customWeeks
        });
      }
    }
  });
  return { parsedCourses, parsedEvents };
}

// ==================== 一键导入中心弹窗 ====================
function openImportHubModal() {
  const box = document.createElement('div');
  box.innerHTML = `
    <div class="sub-text" style="margin-bottom:10px;">
      参照主流课表 App，支持多种极速导入与本地备份方式（所有数据仅存本机，不上传公网）：
    </div>
    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px; margin-bottom:12px;">
      <button class="btn btn-green" id="hubOcrBtn" style="padding:12px 8px; flex-direction:column;">
        <span style="font-size:20px;">📷</span>
        <span>截图/拍照 OCR 导入</span>
      </button>
      <button class="btn btn-outline" id="hubPasteBtn" style="padding:12px 8px; flex-direction:column;">
        <span style="font-size:20px;">📋</span>
        <span>教务文本/批量粘贴</span>
      </button>
      <button class="btn btn-outline" id="hubFileBtn" style="padding:12px 8px; flex-direction:column;">
        <span style="font-size:20px;">📁</span>
        <span>导入 ICS/JSON/CSV</span>
      </button>
      <button class="btn btn-warn" id="hubDemoBtn" style="padding:12px 8px; flex-direction:column;">
        <span style="font-size:20px;">✨</span>
        <span>载入演示课表体验</span>
      </button>
    </div>
    <div style="padding-top:10px; border-top:1px dashed var(--border); display:flex; gap:6px; flex-wrap:wrap;">
      <button class="btn btn-sm btn-outline" id="hubExportJsonBtn" style="flex:1;">📤 导出 JSON 备份</button>
      <button class="btn btn-sm btn-outline" id="hubExportIcsBtn" style="flex:1;">📅 导出 ICS 日历</button>
      <button class="btn btn-sm btn-danger" id="hubClearAllBtn">🗑️ 清空课表</button>
    </div>
  `;

  box.querySelector('#hubOcrBtn').onclick = () => { deps.closeModal(); deps.pickAndSmartRecognize(); };
  box.querySelector('#hubPasteBtn').onclick = () => {
    showSmartImportReviewModal(
      '高等数学 周一 第1-2节 1-16周 教A201 教师:张教授\n' +
      '大学英语 周二 第3-4节 1-16周 语音楼305\n' +
      '数据结构 周三 第5-6节 1-16周(单) 实验楼402\n' +
      '机器学习实践 周三 第5-6节 2-16周(双) 信息楼508\n' +
      '大学体育 周四 第7-8节 1-14周 体育馆101\n' +
      '学术研讨 周五 14:00-15:40 1,3,5,9周 综B205',
      '教务文本 / 批量智能导入'
    );
  };
  box.querySelector('#hubFileBtn').onclick = () => {
    deps.closeModal();
    document.getElementById('scheduleFileInput')?.click();
  };
  box.querySelector('#hubDemoBtn').onclick = async () => {
    const demo = [
      { name: '高等数学', day: 1, startPeriod: 1, endPeriod: 2, start: '08:00', end: '09:40', room: '教A201', teacher: '张老师', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' },
      { name: '大学英语(四六级)', day: 1, startPeriod: 5, endPeriod: 6, start: '14:00', end: '15:40', room: '外语楼302', teacher: 'Li', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' },
      { name: '线性代数', day: 2, startPeriod: 3, endPeriod: 4, start: '10:00', end: '11:40', room: '理教108', teacher: '王老师', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' },
      { name: '数据结构与算法', day: 3, startPeriod: 1, endPeriod: 2, start: '08:00', end: '09:40', room: '信息楼405', teacher: '陈老师', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' },
      { name: '物理实验(单周)', day: 3, startPeriod: 7, endPeriod: 8, start: '16:00', end: '17:40', room: '实验楼204', teacher: '赵老师', weekStart: 1, weekEnd: 16, weekType: 'odd', advance: 15, mode: 'alarm' },
      { name: '计算机网络', day: 4, startPeriod: 3, endPeriod: 4, start: '10:00', end: '11:40', room: '教B310', teacher: '刘老师', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' },
      { name: '金融投资导论', day: 5, startPeriod: 5, endPeriod: 6, start: '14:00', end: '15:40', room: '经管楼502', teacher: '周老师', weekStart: 1, weekEnd: 16, weekType: 'all', advance: 15, mode: 'alarm' }
    ];
    for (const c of demo) await addCourseItem(c, false);
    saveCourses();
    deps.closeModal();
    deps.showToast('✅ 已载入 7 门示例课程，点击任意课程块可编辑！', 2600);
  };
  box.querySelector('#hubExportJsonBtn').onclick = () => {
    triggerDownloadFile(`课表备份_${getMondayDateStr()}.json`, JSON.stringify({ termConfig, courses, exams }, null, 2));
    deps.showToast('📤 已导出本地 JSON 备份');
  };
  box.querySelector('#hubExportIcsBtn').onclick = () => {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StudyHub//Schedule//CN'];
    courses.forEach(c => {
      const sD = getNextWeekdayDate(Number(c.day), c.start);
      const eD = getNextWeekdayDate(Number(c.day), c.end);
      const fmt = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
      const interval = (c.weekType === 'odd' || c.weekType === 'even') ? ';INTERVAL=2' : '';
      lines.push('BEGIN:VEVENT', `SUMMARY:${c.name}`, `LOCATION:${c.room || ''}`, `DTSTART:${fmt(sD)}`, `DTEND:${fmt(eD)}`, `RRULE:FREQ=WEEKLY${interval};BYDAY=${RRULE_DAYS[Number(c.day)]}`, 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    triggerDownloadFile(`课表_${getMondayDateStr()}.ics`, lines.join('\r\n'), 'text/calendar;charset=utf-8');
    deps.showToast('📅 已导出 ICS 日历文件');
  };
  box.querySelector('#hubClearAllBtn').onclick = async () => {
    if (!courses.length) return deps.showToast('课表本来就是空的');
    if (!confirm(`确定清空全部 ${courses.length} 门课程吗？`)) return;
    for (const c of courses) await deps.cancelReminder(c.notifId);
    courses = [];
    saveCourses();
    deps.closeModal();
    deps.showToast('🗑️ 已清空所有课程');
  };

  deps.openModal('📥 课表一键导入与本地备份', box);
}

// ==================== 批量导入审核弹窗 ====================
export function showSmartImportReviewModal(rawText, modeTitle = '批量导入与识别确认') {
  const { parsedCourses, parsedEvents } = parseSmartText(rawText);
  const box = document.createElement('div');
  box.innerHTML = `
    <div style="font-size:12px; font-weight:600; margin-bottom:4px;">📄 支持教务文本、OCR 识别文本、WakeUp JSON 或 ICS（可自由编辑后重解析）：</div>
    <textarea id="ocrRawEdit" style="min-height:115px; font-size:12px;">${escapeHtml(rawText || '')}</textarea>
    <div style="display:flex; gap:6px; margin:6px 0 10px; flex-wrap:wrap; align-items:center;">
      <button class="btn btn-sm btn-outline" id="reparseBtn">🔄 重新解析</button>
      <button class="btn btn-sm btn-outline" id="toggleAllChkBtn">☑️ 全选/反选</button>
      <select id="batchRemMode" style="width:auto; padding:4px 6px; font-size:11px; flex:1;">
        <option value="alarm" selected>导入提醒：现代响铃提醒</option>
        <option value="vibrate">导入提醒：震动横幅</option>
        <option value="normal">导入提醒：静默通知</option>
      </select>
    </div>
    <div id="parsedPreviewArea"></div>
  `;

  let currentC = parsedCourses;
  let currentE = parsedEvents;

  const renderPreview = (cList, eList) => {
    currentC = cList; currentE = eList;
    const area = box.querySelector('#parsedPreviewArea');
    if (!cList.length && !eList.length) {
      area.innerHTML = `
        <div class="sub-text" style="color:#b45309; padding:9px; background:rgba(245,158,11,0.14); border-radius:10px;">
          <strong>支持以下常见格式（直接粘贴或拍照识别）：</strong><br/>
          <code>高等数学 周一 第1-2节 1-16周 教A201</code><br/>
          <code>物理实验 周三 14:00-15:40 1-16周(单) 实验楼302</code><br/>
          <code>英语六级考试 2026-12-20 09:00 教C301</code>
        </div>
      `;
      return;
    }
    let html = '';
    if (cList.length) {
      html += `<div style="font-weight:700; font-size:13px; margin:6px 0;">📅 已解析 ${cList.length} 门课程：</div>`;
      cList.forEach((c, i) => {
        html += `<label style="display:flex; gap:6px; align-items:flex-start; padding:6px 0; font-size:12px; border-bottom:1px solid var(--border);">
          <input type="checkbox" class="chk-course batch-chk" data-idx="${i}" checked style="width:auto; margin-top:2px;" />
          <span><strong>${escapeHtml(c.name)}</strong> <span class="badge">${escapeHtml(formatWeekBadge(c))}</span><br/>
          <span class="sub-text">${DAYS_LABEL[c.day]} 第${c.startPeriod || '?'}-${c.endPeriod || '?'}节 (${c.start}-${c.end}) ${escapeHtml(c.room || '')} ${escapeHtml(c.teacher || '')}</span></span>
        </label>`;
      });
    }
    if (eList.length) {
      html += `<div style="font-weight:700; font-size:13px; margin:10px 0 6px;">📝 已解析 ${eList.length} 条提醒/日程：</div>`;
      eList.forEach((ev, i) => {
        html += `<label style="display:flex; gap:6px; align-items:flex-start; padding:6px 0; font-size:12px; border-bottom:1px solid var(--border);">
          <input type="checkbox" class="chk-event batch-chk" data-idx="${i}" checked style="width:auto; margin-top:2px;" />
          <span><span class="badge">${escapeHtml(ev.type)}</span><strong>${escapeHtml(ev.name)}</strong><br/>
          <span class="sub-text">${escapeHtml(ev.datetime.replace('T', ' '))} ${escapeHtml(ev.room || '')}</span></span>
        </label>`;
      });
    }
    html += `<button class="btn" id="doSmartImportBtn" style="width:100%; margin-top:12px;">✅ 一键导入选中项</button>`;
    area.innerHTML = html;

    area.querySelector('#doSmartImportBtn').onclick = async () => {
      const remMode = box.querySelector('#batchRemMode').value || 'alarm';
      let cc = 0, ec = 0;
      for (const chk of area.querySelectorAll('.chk-course:checked')) {
        await addCourseItem({ ...currentC[Number(chk.dataset.idx)], advance: 15, mode: remMode }, false);
        cc++;
      }
      for (const chk of area.querySelectorAll('.chk-event:checked')) {
        await addExamOrScheduleItem({ ...currentE[Number(chk.dataset.idx)], advance: 30, mode: remMode }, false);
        ec++;
      }
      if (cc) saveCourses();
      if (ec) saveExams();
      deps.closeModal();
      deps.showToast(`✅ 导入完成：${cc} 门课程、${ec} 条提醒`, 2600);
    };
  };

  renderPreview(parsedCourses, parsedEvents);
  box.querySelector('#reparseBtn').onclick = () => {
    const r = parseSmartText(box.querySelector('#ocrRawEdit').value);
    renderPreview(r.parsedCourses, r.parsedEvents);
  };
  box.querySelector('#toggleAllChkBtn').onclick = () => {
    const all = Array.from(box.querySelectorAll('.batch-chk'));
    const shouldCheck = all.some(c => !c.checked);
    all.forEach(c => { c.checked = shouldCheck; });
  };
  deps.openModal(`🧠 ${modeTitle}`, box);
}

// ==================== 添加 / 编辑课程弹窗（支持点击空格子直填） ====================
function openCourseFormModal(existing = null, prefill = {}) {
  const pm = getPeriodMap();
  const isEdit = !!existing;
  const initRange = existing ? inferPeriodRange(existing) : { p1: prefill.p1 || 1, p2: prefill.p2 || Math.min(12, (prefill.p1 || 1) + 1) };
  const initDay = existing ? Number(existing.day) : Number(prefill.day ?? 1);
  const initColorIdx = existing?.colorIdx ?? hashColorIdx(existing?.name || '');

  const periodOpts = (sel) => Array.from({ length: 12 }, (_, i) => {
    const p = i + 1;
    return `<option value="${p}" ${sel === p ? 'selected' : ''}>第 ${p} 节 (${pm[p][0]}-${pm[p][1]})</option>`;
  }).join('');

  const box = document.createElement('div');
  box.innerHTML = `
    <div class="form-grid">
      <input id="mcName" class="form-full" placeholder="课程名称（如：高等数学）" value="${escapeHtml(existing?.name || '')}" />
      <select id="mcDay">
        ${WEEK_ORDER.map(d => `<option value="${d}" ${initDay === d ? 'selected' : ''}>${DAYS_LABEL[d]}</option>`).join('')}
      </select>
      <input id="mcRoom" placeholder="教室/地点（如：教A201）" value="${escapeHtml(existing?.room || '')}" />
      <select id="mcP1">${periodOpts(initRange.p1)}</select>
      <select id="mcP2">${periodOpts(initRange.p2)}</select>
      <input id="mcStart" type="time" value="${escapeHtml(existing?.start || pm[initRange.p1][0])}" />
      <input id="mcEnd" type="time" value="${escapeHtml(existing?.end || pm[initRange.p2][1])}" />
      <input id="mcTeacher" placeholder="任课教师（选填）" value="${escapeHtml(existing?.teacher || '')}" />
      <select id="mcAdvance">
        <option value="15" ${(existing?.advance ?? 15) === 15 ? 'selected' : ''}>提前15分钟提醒</option>
        <option value="30" ${existing?.advance === 30 ? 'selected' : ''}>提前30分钟提醒</option>
        <option value="10" ${existing?.advance === 10 ? 'selected' : ''}>提前10分钟提醒</option>
        <option value="5" ${existing?.advance === 5 ? 'selected' : ''}>提前5分钟提醒</option>
        <option value="0" ${existing?.advance === 0 ? 'selected' : ''}>准点提醒</option>
        <option value="-1" ${existing?.advance === -1 ? 'selected' : ''}>🔕 不开启提醒</option>
      </select>
      <input id="mcWStart" type="number" min="1" max="30" value="${existing?.weekStart || 1}" placeholder="起始周" />
      <input id="mcWEnd" type="number" min="1" max="30" value="${existing?.weekEnd || termConfig.totalWeeks || 16}" placeholder="结束周" />
      <select id="mcWType" class="form-full">
        <option value="all" ${(existing?.weekType || 'all') === 'all' ? 'selected' : ''}>📅 每周都上</option>
        <option value="odd" ${existing?.weekType === 'odd' ? 'selected' : ''}>1️⃣ 仅单周上课</option>
        <option value="even" ${existing?.weekType === 'even' ? 'selected' : ''}>2️⃣ 仅双周上课</option>
        <option value="custom" ${existing?.weekType === 'custom' ? 'selected' : ''}>✏️ 自定义周次（如 1,3,5,8-12）</option>
      </select>
      <input id="mcCustomW" class="form-full" style="display:${existing?.weekType === 'custom' ? 'block' : 'none'};" placeholder="自定义周次，如 1,3,5,8-12" value="${escapeHtml(existing?.customWeeks || '')}" />
      <select id="mcMode" class="form-full">
        <option value="alarm" ${(existing?.mode || 'alarm') === 'alarm' ? 'selected' : ''}>🔔 现代全屏响铃 + 贪睡提醒</option>
        <option value="sys_alarm" ${existing?.mode === 'sys_alarm' ? 'selected' : ''}>📱 同步手机系统闹钟（杀后台有效）</option>
        <option value="sys_cal" ${existing?.mode === 'sys_cal' ? 'selected' : ''}>📅 同步手机系统日历（杀后台有效）</option>
        <option value="vibrate" ${existing?.mode === 'vibrate' ? 'selected' : ''}>📳 仅震动横幅</option>
        <option value="normal" ${existing?.mode === 'normal' ? 'selected' : ''}>💬 普通静默通知</option>
      </select>
      <div class="form-full">
        <div class="sub-text" style="margin-bottom:5px;">课程色块主题：</div>
        <div class="swatch-row" id="mcColorRow">
          ${COURSE_PALETTE.map((bg, idx) => `<div class="swatch ${idx === initColorIdx ? 'active' : ''}" data-cidx="${idx}" style="background:${bg}; width:24px; height:24px;"></div>`).join('')}
        </div>
      </div>
      <button class="btn form-full" id="mcSaveBtn" style="margin-top:4px;">${isEdit ? '💾 保存修改' : '✅ 添加到课表'}</button>
    </div>
  `;

  let chosenColorIdx = initColorIdx;
  box.querySelectorAll('#mcColorRow .swatch').forEach(sw => {
    sw.onclick = () => {
      box.querySelectorAll('#mcColorRow .swatch').forEach(x => x.classList.remove('active'));
      sw.classList.add('active');
      chosenColorIdx = Number(sw.dataset.cidx);
    };
  });

  const p1El = box.querySelector('#mcP1');
  const p2El = box.querySelector('#mcP2');
  const startEl = box.querySelector('#mcStart');
  const endEl = box.querySelector('#mcEnd');
  const syncPeriodTimes = () => {
    const a = Number(p1El.value), b = Math.max(a, Number(p2El.value));
    p2El.value = String(b);
    startEl.value = pm[a][0];
    endEl.value = pm[b][1];
  };
  p1El.addEventListener('change', syncPeriodTimes);
  p2El.addEventListener('change', syncPeriodTimes);

  const wTypeEl = box.querySelector('#mcWType');
  const customEl = box.querySelector('#mcCustomW');
  wTypeEl.addEventListener('change', () => { customEl.style.display = wTypeEl.value === 'custom' ? 'block' : 'none'; });

  box.querySelector('#mcSaveBtn').onclick = async () => {
    const name = box.querySelector('#mcName').value.trim();
    if (!name) return deps.showToast('⚠️ 请输入课程名称');
    const ws = Math.max(1, Number(box.querySelector('#mcWStart').value || 1));
    const we = Math.max(ws, Number(box.querySelector('#mcWEnd').value || 16));
    const weekType = wTypeEl.value;
    const customWeeks = customEl.value.trim();
    if (weekType === 'custom' && !customWeeks) return deps.showToast('⚠️ 请填写自定义周次');

    const payload = {
      name,
      day: Number(box.querySelector('#mcDay').value),
      room: box.querySelector('#mcRoom').value.trim(),
      teacher: box.querySelector('#mcTeacher').value.trim(),
      startPeriod: Number(p1El.value),
      endPeriod: Math.max(Number(p1El.value), Number(p2El.value)),
      start: startEl.value,
      end: endEl.value,
      weekStart: ws, weekEnd: we, weekType, customWeeks,
      advance: Number(box.querySelector('#mcAdvance').value),
      mode: box.querySelector('#mcMode').value,
      colorIdx: chosenColorIdx
    };

    if (isEdit) {
      await deps.cancelReminder(existing.notifId);
      courses = courses.filter(x => x.id !== existing.id);
    }
    const t = await addCourseItem(payload, true);
    deps.closeModal();
    if (payload.advance >= 0 && payload.mode === 'sys_alarm') {
      await deps.syncToDeviceAlarm({ hour: t.hour, minute: t.minute, message: `上课：${payload.name}`, days: [t.capWeekday] });
    } else if (payload.advance >= 0 && payload.mode === 'sys_cal') {
      const sD = getNextWeekdayDate(payload.day, payload.start);
      const eD = getNextWeekdayDate(payload.day, payload.end);
      await deps.syncToDeviceCalendar({
        title: `上课：${payload.name}`, location: payload.room,
        description: `${formatWeekBadge(payload)} ${DAYS_LABEL[payload.day]}`,
        startTimeMs: sD.getTime(), endTimeMs: Math.max(eD.getTime(), sD.getTime() + 3600000),
        rrule: `FREQ=WEEKLY;BYDAY=${RRULE_DAYS[payload.day]}`
      });
    } else {
      deps.showToast(isEdit ? `✅ 已更新《${payload.name}》` : `✅ 已添加《${payload.name}》`);
    }
  };

  deps.openModal(isEdit ? `✏️ 编辑课程 · ${existing.name}` : '➕ 添加课程', box);
}

function openCourseDetailModal(course, conflictGroup = []) {
  const box = document.createElement('div');
  const list = conflictGroup.length > 1 ? conflictGroup : [course];

  box.innerHTML = list.map((c, idx) => {
    const r = inferPeriodRange(c);
    const bg = COURSE_PALETTE[c.colorIdx ?? hashColorIdx(c.name)];
    return `
      <div style="border-radius:14px; padding:12px; margin-bottom:10px; background:var(--card-sub); border:1px solid var(--border); border-left:5px solid transparent; background-image:linear-gradient(var(--card-sub),var(--card-sub)), ${bg}; background-origin:border-box; background-clip:padding-box, border-box;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
          <div>
            <div style="font-size:16px; font-weight:700;">${escapeHtml(c.name)}</div>
            <div style="margin-top:4px;">
              <span class="badge">${escapeHtml(formatWeekBadge(c))}</span>
              <span class="badge badge-alarm">${c.advance >= 0 ? `提前${c.advance}分提醒` : '未开提醒'}</span>
            </div>
          </div>
          <button class="btn btn-sm btn-outline c-edit-btn" data-idx="${idx}">✏️ 编辑</button>
        </div>
        <div class="sub-text" style="margin-top:8px; font-size:13px;">
          🕒 ${DAYS_LABEL[c.day]} 第${r.p1}-${r.p2}节 (${c.start} - ${c.end})<br/>
          📍 教室：${escapeHtml(c.room || '未填写')}<br/>
          ${c.teacher ? `👤 教师：${escapeHtml(c.teacher)}<br/>` : ''}
        </div>
        <div style="display:flex; gap:6px; margin-top:10px; flex-wrap:wrap;">
          <button class="btn btn-sm btn-warn c-alarm-btn" data-idx="${idx}">⏰ 写系统闹钟</button>
          <button class="btn btn-sm btn-green c-cal-btn" data-idx="${idx}">📅 写系统日历</button>
          <button class="btn btn-sm btn-danger c-del-btn" data-idx="${idx}">🗑️ 删除</button>
        </div>
      </div>
    `;
  }).join('');

  box.querySelectorAll('.c-edit-btn').forEach(btn => {
    btn.onclick = () => openCourseFormModal(list[Number(btn.dataset.idx)]);
  });
  box.querySelectorAll('.c-alarm-btn').forEach(btn => {
    btn.onclick = () => {
      const c = list[Number(btn.dataset.idx)];
      const t = calcCourseAlarmTime(c);
      deps.syncToDeviceAlarm({ hour: t.hour, minute: t.minute, message: `上课：${c.name} (${c.room || ''})`, days: [t.capWeekday] });
    };
  });
  box.querySelectorAll('.c-cal-btn').forEach(btn => {
    btn.onclick = () => {
      const c = list[Number(btn.dataset.idx)];
      const sD = getNextWeekdayDate(Number(c.day), c.start);
      const eD = getNextWeekdayDate(Number(c.day), c.end);
      const interval = (c.weekType === 'odd' || c.weekType === 'even') ? ';INTERVAL=2' : '';
      deps.syncToDeviceCalendar({
        title: `上课：${c.name}`, location: c.room || '',
        description: `${formatWeekBadge(c)} · ${DAYS_LABEL[c.day]}`,
        startTimeMs: sD.getTime(), endTimeMs: Math.max(eD.getTime(), sD.getTime() + 3600000),
        rrule: `FREQ=WEEKLY${interval};BYDAY=${RRULE_DAYS[Number(c.day)]}`
      });
    };
  });
  box.querySelectorAll('.c-del-btn').forEach(btn => {
    btn.onclick = async () => {
      const c = list[Number(btn.dataset.idx)];
      if (!confirm(`删除课程《${c.name}》？`)) return;
      await deps.cancelReminder(c.notifId);
      courses = courses.filter(x => x.id !== c.id);
      saveCourses();
      deps.closeModal();
      deps.showToast(`🗑️ 已删除《${c.name}》`);
    };
  });

  deps.openModal(list.length > 1 ? `📚 同时间段课程 (${list.length}门)` : `📘 课程详情`, box);
}

// ==================== 学期与作息时间设置 ====================
function openTermConfigModal() {
  const pm = getPeriodMap();
  const box = document.createElement('div');
  box.innerHTML = `
    <div style="margin-bottom:10px;">
      <div style="font-size:12px; font-weight:600; margin-bottom:4px;">第 1 周开课日期（建议选周一）</div>
      <input id="termStartInp" type="date" value="${termConfig.startDate || getMondayDateStr()}" />
    </div>
    <div style="margin-bottom:12px;">
      <div style="font-size:12px; font-weight:600; margin-bottom:4px;">本学期总周数</div>
      <input id="termTotalInp" type="number" min="1" max="30" value="${termConfig.totalWeeks || 20}" />
    </div>
    <div style="font-size:12px; font-weight:700; margin:10px 0 6px;">🕒 自定义节次作息时间（1-12节）</div>
    <div style="max-height:200px; overflow-y:auto; padding:6px; border-radius:10px; background:var(--card-sub); border:1px solid var(--border); margin-bottom:12px;">
      ${Array.from({ length: 12 }, (_, i) => {
        const p = i + 1;
        return `<div style="display:grid; grid-template-columns:46px 1fr 16px 1fr; align-items:center; gap:4px; margin-bottom:5px; font-size:12px;">
          <strong>第${p}节</strong>
          <input type="time" class="p-start" data-p="${p}" value="${pm[p][0]}" style="padding:4px 6px; font-size:12px;" />
          <span style="text-align:center;">-</span>
          <input type="time" class="p-end" data-p="${p}" value="${pm[p][1]}" style="padding:4px 6px; font-size:12px;" />
        </div>`;
      }).join('')}
    </div>
    <button class="btn" id="saveTermBtn" style="width:100%;">💾 保存学期与作息表</button>
  `;
  box.querySelector('#saveTermBtn').onclick = () => {
    const sd = box.querySelector('#termStartInp').value || getMondayDateStr();
    const tw = Math.max(1, Math.min(30, Number(box.querySelector('#termTotalInp').value || 20)));
    const nextPeriods = { ...DEFAULT_PERIODS };
    for (let p = 1; p <= 12; p++) {
      const s = box.querySelector(`.p-start[data-p="${p}"]`)?.value || DEFAULT_PERIODS[p][0];
      const e = box.querySelector(`.p-end[data-p="${p}"]`)?.value || DEFAULT_PERIODS[p][1];
      nextPeriods[p] = [s, e];
    }
    termConfig = { startDate: sd, totalWeeks: tw, periods: nextPeriods };
    saveTermConfig();
    selectedWeek = getCurrentTermWeek();
    renderWeekSwitcher();
    renderScheduleViews();
    deps.closeModal();
    deps.showToast(`✅ 学期已更新：共 ${tw} 周，当前第 ${selectedWeek} 周`);
    deps.onDataChanged?.();
  };
  deps.openModal('📅 学期周次与作息时间', box);
}

// ==================== 周网格课表渲染（WakeUp 风格） ====================
function renderWeekSwitcher() {
  const sel = document.getElementById('viewWeekSelect');
  if (!sel) return;
  const total = Number(termConfig.totalWeeks || 20);
  const curWk = getCurrentTermWeek();
  let html = `<option value="0" ${selectedWeek === 0 ? 'selected' : ''}>全部周 (1-${total}周)</option>`;
  for (let w = 1; w <= total; w++) {
    html += `<option value="${w}" ${selectedWeek === w ? 'selected' : ''}>第 ${w} 周${w === curWk ? ' (本周)' : ''}</option>`;
  }
  sel.innerHTML = html;
}

function renderTimetableGrid() {
  const host = document.getElementById('timetableGridHost');
  if (!host) return;
  const pm = getPeriodMap();
  const todayJsDay = new Date().getDay();
  const curWk = getCurrentTermWeek();
  const isViewingCurWeek = selectedWeek === 0 || selectedWeek === curWk;

  const weekCourses = courses.filter(c => isCourseInWeek(c, selectedWeek));
  const rowH = 46;

  // 头部：月份 + 周一~周日及对应日期
  const firstMon = getDateForWeekAndDay(selectedWeek, 1);
  const monthLabel = firstMon ? `${firstMon.getMonth() + 1}月` : '节次';

  const headerCells = WEEK_ORDER.map(jsDay => {
    const dt = getDateForWeekAndDay(selectedWeek, jsDay);
    const dateStr = dt ? `${dt.getMonth() + 1}/${dt.getDate()}` : '';
    const isToday = isViewingCurWeek && jsDay === todayJsDay;
    return `<div class="tt-head-cell ${isToday ? 'is-today' : ''}">
      <div>${DAYS_LABEL[jsDay].replace('周', '')}</div>
      <div class="tt-head-date">${dateStr}</div>
    </div>`;
  }).join('');

  // 左侧 1-12 节时间轴
  const timeCells = Array.from({ length: 12 }, (_, i) => {
    const p = i + 1;
    return `<div class="tt-period-cell">
      <span class="tt-period-num">${p}</span>
      <span>${pm[p][0]}</span>
    </div>`;
  }).join('');

  // 计算当前时间指示线位置
  let nowLineHtml = '';
  if (isViewingCurWeek) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    for (let p = 1; p <= 12; p++) {
      const s = timeToMin(pm[p][0]), e = timeToMin(pm[p][1]);
      if (nowMin >= s && nowMin <= e) {
        const topPx = (p - 1) * rowH + ((nowMin - s) / Math.max(1, e - s)) * rowH;
        nowLineHtml = `<div class="tt-now-line" style="top:${topPx.toFixed(1)}px;"></div>`;
        break;
      }
    }
  }

  // 构建 7 天列
  const dayColsHtml = WEEK_ORDER.map(jsDay => {
    const isToday = isViewingCurWeek && jsDay === todayJsDay;
    const slots = Array.from({ length: 12 }, (_, i) => `<div class="tt-slot" data-day="${jsDay}" data-p="${i + 1}"></div>`).join('');
    return `<div class="tt-day-col ${isToday ? 'is-today' : ''}" data-daycol="${jsDay}">${slots}</div>`;
  }).join('');

  host.innerHTML = `
    <div class="tt-grid-wrap" id="ttGridSwipe">
      <div class="tt-header">
        <div class="tt-head-cell">${monthLabel}</div>
        ${headerCells}
      </div>
      <div class="tt-body">
        <div class="tt-time-col">${timeCells}</div>
        ${dayColsHtml}
        ${nowLineHtml}
      </div>
    </div>
    ${!courses.length ? `<div class="sub-text" style="text-align:center; padding:10px 4px 2px;">👆 点击任意空格子即可排课，或点上方 <strong>📥 一键导入</strong> 批量导入/载入演示课表</div>` : ''}
  `;

  // 挂载课程块（支持冲突合并角标）
  WEEK_ORDER.forEach(jsDay => {
    const col = host.querySelector(`.tt-day-col[data-daycol="${jsDay}"]`);
    if (!col) return;
    const dayItems = weekCourses
      .filter(c => Number(c.day) === jsDay)
      .map(c => ({ c, ...inferPeriodRange(c) }))
      .sort((a, b) => a.p1 - b.p1);

    const renderedKeys = new Set();
    dayItems.forEach(entry => {
      const key = `${entry.p1}`;
      if (renderedKeys.has(key)) return;
      const overlaps = dayItems.filter(o => o.p1 <= entry.p2 && o.p2 >= entry.p1);
      overlaps.forEach(o => renderedKeys.add(`${o.p1}`));

      const primary = entry.c;
      const top = (entry.p1 - 1) * rowH + 2;
      const span = Math.max(1, entry.p2 - entry.p1 + 1);
      const height = span * rowH - 4;
      const bg = COURSE_PALETTE[primary.colorIdx ?? hashColorIdx(primary.name)];

      const block = document.createElement('div');
      block.className = 'tt-course-block';
      block.style.cssText = `top:${top}px; height:${height}px; background:${bg};`;
      block.innerHTML = `
        <div class="tt-course-name">${escapeHtml(primary.name)}</div>
        ${primary.room ? `<div class="tt-course-room">@${escapeHtml(primary.room)}</div>` : ''}
        ${overlaps.length > 1 ? `<span class="tt-course-conflict">+${overlaps.length - 1}</span>` : ''}
      `;
      block.onclick = (e) => {
        e.stopPropagation();
        openCourseDetailModal(primary, overlaps.map(o => o.c));
      };
      col.appendChild(block);
    });
  });

  // 点击空格子快速添加课程
  host.querySelectorAll('.tt-slot').forEach(slot => {
    slot.onclick = () => {
      openCourseFormModal(null, { day: Number(slot.dataset.day), p1: Number(slot.dataset.p) });
    };
  });

  // 左右滑动切换周次
  const swipeEl = host.querySelector('#ttGridSwipe');
  if (swipeEl) {
    let sx = 0, sy = 0;
    swipeEl.addEventListener('touchstart', (e) => {
      if (e.touches[0]) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: true });
    swipeEl.addEventListener('touchend', (e) => {
      if (!e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        const total = Number(termConfig.totalWeeks || 20);
        if (dx < 0) selectedWeek = selectedWeek >= total ? 1 : selectedWeek + 1;
        else selectedWeek = selectedWeek <= 1 ? total : selectedWeek - 1;
        renderWeekSwitcher();
        renderScheduleViews();
        deps.showToast(`📅 已切换至第 ${selectedWeek} 周`, 1200);
      }
    }, { passive: true });
  }
}

function renderDayTabs() {
  const wrap = document.getElementById('dayTabs');
  if (!wrap) return;
  wrap.innerHTML = '';
  WEEK_ORDER.forEach(d => {
    const b = document.createElement('button');
    b.className = 'day-pill' + (d === selectedDay ? ' active' : '');
    b.textContent = DAYS_LABEL[d];
    b.onclick = () => { selectedDay = d; renderDayTabs(); renderCoursesList(); };
    wrap.appendChild(b);
  });
}

function renderCoursesList() {
  const list = document.getElementById('courseList');
  if (!list) return;
  const filtered = courses
    .filter(c => Number(c.day) === Number(selectedDay) && isCourseInWeek(c, selectedWeek))
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''));

  if (!filtered.length) {
    const wkLabel = selectedWeek === 0 ? '全学期' : `第 ${selectedWeek} 周`;
    list.innerHTML = `<div class="sub-text" style="text-align:center; padding:18px;">${wkLabel} · ${DAYS_LABEL[selectedDay]} 暂无排课 ✨</div>`;
    return;
  }
  list.innerHTML = '';
  filtered.forEach(c => {
    const r = inferPeriodRange(c);
    const div = document.createElement('div');
    div.className = 'item-row';
    div.style.cursor = 'pointer';
    div.innerHTML = `
      <div style="flex:1;">
        <div><strong>${escapeHtml(c.name)}</strong> <span class="badge">${escapeHtml(formatWeekBadge(c))}</span><span class="badge badge-alarm">第${r.p1}-${r.p2}节</span></div>
        <div class="sub-text">🕒 ${c.start}-${c.end} ｜ 📍 ${escapeHtml(c.room || '未填教室')}${c.teacher ? ` ｜ 👤 ${escapeHtml(c.teacher)}` : ''}</div>
      </div>
      <div style="display:flex; gap:4px;">
        <button class="btn btn-sm btn-outline edit-btn">编辑</button>
        <button class="btn btn-sm btn-danger del-btn">删除</button>
      </div>
    `;
    div.onclick = (e) => { if (!e.target.closest('button')) openCourseDetailModal(c); };
    div.querySelector('.edit-btn').onclick = () => openCourseFormModal(c);
    div.querySelector('.del-btn').onclick = async () => {
      await deps.cancelReminder(c.notifId);
      courses = courses.filter(x => x.id !== c.id);
      saveCourses();
    };
    list.appendChild(div);
  });
}

function renderScheduleViews() {
  const gridHost = document.getElementById('timetableGridHost');
  const listHost = document.getElementById('timetableListHost');
  const toggleBtn = document.getElementById('toggleScheduleViewBtn');
  if (scheduleViewMode === 'grid') {
    if (gridHost) gridHost.style.display = 'block';
    if (listHost) listHost.style.display = 'none';
    if (toggleBtn) toggleBtn.textContent = '📋 列表视图';
    renderTimetableGrid();
  } else {
    if (gridHost) gridHost.style.display = 'none';
    if (listHost) listHost.style.display = 'block';
    if (toggleBtn) toggleBtn.textContent = '🗓️ 网格课表';
    renderDayTabs();
    renderCoursesList();
  }
}

async function addCourseItem(item, shouldSave = true) {
  const t = calcCourseAlarmTime(item);
  const notifId = deps.makeSafeNotifId();
  if (Number(item.advance ?? 15) >= 0) {
    await deps.scheduleAppReminder({
      id: notifId,
      title: `即将上课：${item.name}`,
      body: `${formatWeekBadge(item)} ${item.start}-${item.end} ${item.room || ''}`,
      weeklyWeekday: t.capWeekday, hour: t.hour, minute: t.minute,
      mode: item.mode || 'alarm'
    });
  }
  const range = inferPeriodRange(item);
  courses.push({
    weekStart: 1, weekEnd: Number(termConfig.totalWeeks || 16), weekType: 'all', customWeeks: '',
    startPeriod: range.p1, endPeriod: range.p2,
    teacher: '', colorIdx: hashColorIdx(item.name),
    ...item,
    id: Date.now() + Math.random(),
    notifId
  });
  if (shouldSave) saveCourses();
  return t;
}

// ==================== 现代化提醒中心：实时倒计时 Hero + 新建/编辑提醒 + 番茄钟 ====================
function renderNextUpHero() {
  const el = document.getElementById('nextUpHeroCard');
  if (!el) return;
  const now = new Date();
  const candidates = [];

  // 1) 今日接下来的课程
  const { currentWeek, todayCourses } = getTodayCoursesSummary();
  todayCourses.forEach(c => {
    const [h, m] = (c.start || '08:00').split(':').map(Number);
    const dt = new Date(now);
    dt.setHours(h, m, 0, 0);
    if (dt.getTime() > now.getTime()) {
      candidates.push({ kind: '课程', title: c.name, sub: `第${currentWeek}周 · ${c.start}-${c.end} ${c.room || ''}`, at: dt.getTime() });
    }
  });

  // 2) 未完成的未来考试/日程/待办
  getUpcomingExamSummary().forEach(ex => {
    const t = new Date(ex.datetime).getTime();
    if (!isNaN(t) && t > now.getTime()) {
      candidates.push({ kind: ex.type || '提醒', title: ex.name, sub: `${ex.datetime.replace('T', ' ')} ${ex.room || ''}`, at: t });
    }
  });

  candidates.sort((a, b) => a.at - b.at);
  const next = candidates[0];

  if (!next) {
    el.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <div style="font-size:12px; font-weight:700; color:var(--primary);">✨ 智能提醒中心 · 当前空闲</div>
          <div style="font-size:15px; font-weight:700; margin-top:4px;">暂无即将到来的日程或考试</div>
          <div class="sub-text">点下方「+ 新建提醒」或开启番茄钟进入专注学习状态</div>
        </div>
        <span style="font-size:32px;">🎯</span>
      </div>
    `;
    return;
  }

  const diffSec = Math.max(0, Math.floor((next.at - Date.now()) / 1000));
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const cdStr = d > 0
    ? `${d}天 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
      <div style="min-width:0; flex:1;">
        <div style="font-size:11.5px; font-weight:700; color:var(--primary);">⏳ 下一项 · ${escapeHtml(next.kind)}</div>
        <div style="font-size:16px; font-weight:800; margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(next.title)}</div>
        <div class="sub-text">${escapeHtml(next.sub)}</div>
      </div>
      <div style="text-align:right; flex-shrink:0;">
        <div class="countdown-digits">${cdStr}</div>
        <div class="sub-text" style="margin-top:0;">实时倒计时</div>
      </div>
    </div>
  `;
}

function openExamFormModal(existing = null) {
  const isEdit = !!existing;
  const defDt = (() => {
    if (existing?.datetime) return existing.datetime;
    const d = new Date(Date.now() + 3600000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`;
  })();

  const box = document.createElement('div');
  box.innerHTML = `
    <div class="form-grid">
      <select id="meType">
        <option value="考试" ${(existing?.type || '考试') === '考试' ? 'selected' : ''}>📝 考试计划</option>
        <option value="日程" ${existing?.type === '日程' ? 'selected' : ''}>📅 重要日程</option>
        <option value="待办" ${existing?.type === '待办' ? 'selected' : ''}>✅ 学习待办</option>
        <option value="闹钟" ${existing?.type === '闹钟' ? 'selected' : ''}>⏰ 专属闹钟</option>
      </select>
      <select id="mePriority">
        <option value="high" ${existing?.priority === 'high' ? 'selected' : ''}>🔴 高优先级</option>
        <option value="mid" ${(existing?.priority || 'mid') === 'mid' ? 'selected' : ''}>🟡 中优先级</option>
        <option value="low" ${existing?.priority === 'low' ? 'selected' : ''}>🟢 普通</option>
      </select>
      <input id="meName" class="form-full" placeholder="提醒标题（如：英语六级考试 / 交作业）" value="${escapeHtml(existing?.name || '')}" />
      <input id="meDateTime" type="datetime-local" class="form-full" value="${escapeHtml(defDt)}" />
      <input id="meRoom" placeholder="地点 / 考场（选填）" value="${escapeHtml(existing?.room || '')}" />
      <select id="meRepeat">
        <option value="once" ${(existing?.repeat || 'once') === 'once' ? 'selected' : ''}>仅提醒一次</option>
        <option value="daily" ${existing?.repeat === 'daily' ? 'selected' : ''}>每天重复</option>
        <option value="weekdays" ${existing?.repeat === 'weekdays' ? 'selected' : ''}>工作日重复</option>
        <option value="weekly" ${existing?.repeat === 'weekly' ? 'selected' : ''}>每周重复</option>
      </select>
      <select id="meAdvance">
        <option value="0" ${existing?.advance === 0 ? 'selected' : ''}>准点提醒</option>
        <option value="15" ${existing?.advance === 15 ? 'selected' : ''}>提前15分钟</option>
        <option value="30" ${(existing?.advance ?? 30) === 30 ? 'selected' : ''}>提前30分钟</option>
        <option value="60" ${existing?.advance === 60 ? 'selected' : ''}>提前1小时</option>
        <option value="1440" ${existing?.advance === 1440 ? 'selected' : ''}>提前1天</option>
      </select>
      <select id="meSecondAdvance">
        <option value="-1" ${(existing?.secondAdvance ?? -1) === -1 ? 'selected' : ''}>无二次提前提醒</option>
        <option value="1440" ${existing?.secondAdvance === 1440 ? 'selected' : ''}>+ 额外提前1天预警</option>
        <option value="60" ${existing?.secondAdvance === 60 ? 'selected' : ''}>+ 额外提前1小时预警</option>
        <option value="15" ${existing?.secondAdvance === 15 ? 'selected' : ''}>+ 额外提前15分钟预警</option>
      </select>
      <select id="meMode" class="form-full">
        <option value="alarm" ${(existing?.mode || 'alarm') === 'alarm' ? 'selected' : ''}>🔔 现代全屏响铃 + 贪睡提醒</option>
        <option value="sys_alarm" ${existing?.mode === 'sys_alarm' ? 'selected' : ''}>📱 同步手机系统闹钟（关App有效）</option>
        <option value="sys_cal" ${existing?.mode === 'sys_cal' ? 'selected' : ''}>📅 同步手机系统日历（关App有效）</option>
        <option value="vibrate" ${existing?.mode === 'vibrate' ? 'selected' : ''}>📳 震动横幅提醒</option>
        <option value="normal" ${existing?.mode === 'normal' ? 'selected' : ''}>💬 普通静默通知</option>
      </select>
      <input id="meNote" class="form-full" placeholder="备注 / 需携带物品（如准考证、2B铅笔）" value="${escapeHtml(existing?.note || '')}" />
      <button class="btn form-full" id="meSaveBtn">${isEdit ? '💾 保存修改' : '✅ 保存并开启智能提醒'}</button>
    </div>
  `;

  box.querySelector('#meSaveBtn').onclick = async () => {
    const name = box.querySelector('#meName').value.trim();
    const datetime = box.querySelector('#meDateTime').value;
    if (!name || !datetime) return deps.showToast('⚠️ 请填写标题与时间');
    const item = {
      type: box.querySelector('#meType').value,
      priority: box.querySelector('#mePriority').value,
      name, datetime,
      room: box.querySelector('#meRoom').value.trim(),
      repeat: box.querySelector('#meRepeat').value,
      advance: Number(box.querySelector('#meAdvance').value),
      secondAdvance: Number(box.querySelector('#meSecondAdvance').value),
      mode: box.querySelector('#meMode').value,
      note: box.querySelector('#meNote').value.trim(),
      done: existing?.done || false
    };
    if (isEdit) {
      await deps.cancelReminder(existing.notifId);
      await deps.cancelReminder(existing.notifId2);
      exams = exams.filter(x => x.id !== existing.id);
    }
    const targetMs = await addExamOrScheduleItem(item, true);
    deps.closeModal();
    if (item.mode === 'sys_alarm') {
      const t = new Date(targetMs);
      await deps.syncToDeviceAlarm({ hour: t.getHours(), minute: t.getMinutes(), message: `${item.type}：${item.name}` });
    } else if (item.mode === 'sys_cal') {
      const st = new Date(datetime).getTime();
      await deps.syncToDeviceCalendar({ title: `[${item.type}] ${item.name}`, location: item.room, description: item.note, startTimeMs: st, endTimeMs: st + 7200000 });
    } else {
      deps.showToast(isEdit ? '✅ 提醒已更新' : '✅ 智能提醒已创建');
    }
  };

  deps.openModal(isEdit ? '✏️ 编辑提醒' : '⏰ 新建智能提醒 / 考试 / 待办', box);
}

async function addExamOrScheduleItem(item, shouldSave = true) {
  const baseMs = new Date(item.datetime).getTime();
  const targetMs = baseMs - Number(item.advance || 0) * 60000;
  const notifId = deps.makeSafeNotifId();
  let notifId2 = null;

  if (targetMs > Date.now()) {
    await deps.scheduleAppReminder({
      id: notifId,
      title: `${item.type || '日程'}：${item.name}`,
      body: `${item.datetime.replace('T', ' ')} ${item.room || ''} ${item.note || ''}`.trim(),
      atDate: new Date(targetMs),
      mode: item.mode || 'alarm'
    });
  }
  if (Number(item.secondAdvance ?? -1) >= 0) {
    const t2 = baseMs - Number(item.secondAdvance) * 60000;
    if (t2 > Date.now() && t2 !== targetMs) {
      notifId2 = deps.makeSafeNotifId();
      await deps.scheduleAppReminder({
        id: notifId2,
        title: `预警 · ${item.name}`,
        body: `距开始还有 ${item.secondAdvance >= 1440 ? '1天' : `${item.secondAdvance}分钟`} · ${item.room || ''}`,
        atDate: new Date(t2),
        mode: 'vibrate'
      });
    }
  }
  exams.push({
    priority: 'mid', repeat: 'once', secondAdvance: -1, done: false,
    ...item,
    type: item.type || '考试',
    id: Date.now() + Math.random(),
    notifId, notifId2
  });
  if (shouldSave) saveExams();
  return targetMs;
}

function renderExams() {
  const list = document.getElementById('examList');
  if (!list) return;
  const filtered = exams
    .filter(ex => {
      if (activeExamFilter === 'done') return !!ex.done;
      if (activeExamFilter === 'all') return !ex.done;
      return !ex.done && (ex.type || '考试') === activeExamFilter;
    })
    .sort((a, b) => new Date(a.datetime) - new Date(b.datetime));

  if (!filtered.length) {
    list.innerHTML = `<div class="sub-text" style="text-align:center; padding:20px;">${activeExamFilter === 'done' ? '暂无已完成项' : '当前分类暂无提醒，点上方「+ 新建提醒」创建 🎯'}</div>`;
    return;
  }
  list.innerHTML = '';
  const now = Date.now();
  const repeatText = { daily: '每天', weekdays: '工作日', weekly: '每周' };

  filtered.forEach(ex => {
    const diffMs = new Date(ex.datetime).getTime() - now;
    let cd = '已过时', uc = '';
    if (ex.done) {
      cd = '已完成'; uc = 'badge-green';
    } else if (diffMs > 0) {
      const d = Math.floor(diffMs / 86400000);
      const h = Math.floor((diffMs % 86400000) / 3600000);
      const m = Math.floor((diffMs % 3600000) / 60000);
      cd = d > 0 ? `剩 ${d}天${h}时` : (h > 0 ? `剩 ${h}时${m}分` : `剩 ${m}分钟`);
      if (d <= 2) uc = 'badge-urgent';
    }
    const prioCls = ex.priority === 'high' ? 'prio-high' : (ex.priority === 'low' ? 'prio-low' : 'prio-mid');
    const div = document.createElement('div');
    div.className = 'item-row' + (ex.done ? ' done-row' : '');
    div.innerHTML = `
      <input type="checkbox" class="ex-done-chk" ${ex.done ? 'checked' : ''} style="width:18px; height:18px; margin-top:3px; flex-shrink:0;" title="标记完成" />
      <div style="flex:1; min-width:0; cursor:pointer;" class="ex-body">
        <div class="item-title">
          <span class="priority-dot ${prioCls}"></span>
          <span class="badge">${escapeHtml(ex.type || '考试')}</span>
          <strong>${escapeHtml(ex.name)}</strong>
          <span class="badge ${uc}">${cd}</span>
          ${repeatText[ex.repeat] ? `<span class="badge badge-purple">🔁 ${repeatText[ex.repeat]}</span>` : ''}
        </div>
        <div class="sub-text">📅 ${escapeHtml(ex.datetime.replace('T', ' '))}${ex.room ? ` ｜ 📍 ${escapeHtml(ex.room)}` : ''}</div>
        ${ex.note ? `<div class="sub-text">📌 ${escapeHtml(ex.note)}</div>` : ''}
      </div>
      <div style="display:flex; flex-direction:column; gap:4px; flex-shrink:0;">
        <button class="btn btn-xs btn-outline edit-btn">编辑</button>
        <button class="btn btn-xs btn-warn sys-alarm-btn">⏰闹钟</button>
        <button class="btn btn-xs btn-danger del-btn">删除</button>
      </div>
    `;
    div.querySelector('.ex-done-chk').onchange = async (e) => {
      ex.done = e.target.checked;
      if (ex.done) {
        await deps.cancelReminder(ex.notifId);
        await deps.cancelReminder(ex.notifId2);
        deps.showToast(`✅ 已完成「${ex.name}」`);
      }
      saveExams();
    };
    div.querySelector('.ex-body').onclick = () => openExamFormModal(ex);
    div.querySelector('.edit-btn').onclick = () => openExamFormModal(ex);
    div.querySelector('.sys-alarm-btn').onclick = () => {
      const t = new Date(new Date(ex.datetime).getTime() - Number(ex.advance || 0) * 60000);
      deps.syncToDeviceAlarm({ hour: t.getHours(), minute: t.getMinutes(), message: `${ex.type}：${ex.name}` });
    };
    div.querySelector('.del-btn').onclick = async () => {
      await deps.cancelReminder(ex.notifId);
      await deps.cancelReminder(ex.notifId2);
      exams = exams.filter(x => x.id !== ex.id);
      saveExams();
    };
    list.appendChild(div);
  });
}

// ==================== 番茄钟专注倒计时 ====================
function updatePomoUI() {
  const clk = document.getElementById('pomoClock');
  const st = document.getElementById('pomoStatusText');
  const btn = document.getElementById('pomoStartPauseBtn');
  if (clk) {
    const mm = String(Math.floor(pomoRemainSec / 60)).padStart(2, '0');
    const ss = String(pomoRemainSec % 60).padStart(2, '0');
    clk.textContent = `${mm}:${ss}`;
  }
  if (st) st.textContent = pomoTimer ? `🔥 正在专注中 · 累计已完成 ${pomoCompleted} 个番茄` : `专注学习，结束自动响铃 · 累计完成 ${pomoCompleted} 个`;
  if (btn) btn.textContent = pomoTimer ? '⏸ 暂停' : '▶ 开始';
}

function initPomodoro() {
  const sel = document.getElementById('pomoMinutesSel');
  const startBtn = document.getElementById('pomoStartPauseBtn');
  const resetBtn = document.getElementById('pomoResetBtn');
  sel?.addEventListener('change', () => {
    if (pomoTimer) { clearInterval(pomoTimer); pomoTimer = null; }
    pomoTotalSec = Number(sel.value) * 60;
    pomoRemainSec = pomoTotalSec;
    updatePomoUI();
  });
  startBtn?.addEventListener('click', () => {
    if (pomoTimer) {
      clearInterval(pomoTimer);
      pomoTimer = null;
      updatePomoUI();
      return;
    }
    pomoTimer = setInterval(() => {
      pomoRemainSec--;
      if (pomoRemainSec <= 0) {
        clearInterval(pomoTimer);
        pomoTimer = null;
        pomoCompleted++;
        localStorage.setItem('pomo_done_count_v1', String(pomoCompleted));
        pomoRemainSec = pomoTotalSec;
        updatePomoUI();
        deps.triggerRinging('🍅 专注番茄钟完成！', `太棒了！你已完成本轮 ${Math.round(pomoTotalSec / 60)} 分钟专注（累计 ${pomoCompleted} 次），休息一下吧～`);
        return;
      }
      updatePomoUI();
    }, 1000);
    updatePomoUI();
  });
  resetBtn?.addEventListener('click', () => {
    if (pomoTimer) { clearInterval(pomoTimer); pomoTimer = null; }
    pomoRemainSec = pomoTotalSec;
    updatePomoUI();
  });
  updatePomoUI();
}

// ==================== 初始化入口 ====================
export function initSchedulePro(hooks) {
  deps = { ...deps, ...(hooks || {}) };
  selectedWeek = getCurrentTermWeek();

  document.getElementById('openAddCourseModalBtn')?.addEventListener('click', () => openCourseFormModal(null));
  document.getElementById('openImportHubBtn')?.addEventListener('click', openImportHubModal);
  document.getElementById('openTermCfgBtn')?.addEventListener('click', openTermConfigModal);
  document.getElementById('jumpTodayWeekBtn')?.addEventListener('click', () => {
    selectedWeek = getCurrentTermWeek();
    selectedDay = new Date().getDay();
    renderWeekSwitcher();
    renderScheduleViews();
    deps.showToast(`📅 已定位到本周（第 ${selectedWeek} 周）`, 1400);
  });
  document.getElementById('toggleScheduleViewBtn')?.addEventListener('click', () => {
    scheduleViewMode = scheduleViewMode === 'grid' ? 'list' : 'grid';
    localStorage.setItem('schedule_view_v1', scheduleViewMode);
    renderScheduleViews();
  });

  document.getElementById('prevWeekBtn')?.addEventListener('click', () => {
    const total = Number(termConfig.totalWeeks || 20);
    selectedWeek = selectedWeek <= 1 ? total : selectedWeek - 1;
    renderWeekSwitcher(); renderScheduleViews();
  });
  document.getElementById('nextWeekBtn')?.addEventListener('click', () => {
    const total = Number(termConfig.totalWeeks || 20);
    selectedWeek = selectedWeek >= total ? 1 : selectedWeek + 1;
    renderWeekSwitcher(); renderScheduleViews();
  });
  document.getElementById('viewWeekSelect')?.addEventListener('change', (e) => {
    selectedWeek = Number(e.target.value); renderScheduleViews();
  });

  // 导入本地课表文件 (.json / .ics / .csv / .txt)
  document.getElementById('scheduleFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      showSmartImportReviewModal(content, `文件导入：${file.name}`);
    } catch (err) {
      deps.showToast('❌ 文件读取失败：' + err.message);
    }
  });

  // 提醒中心绑定
  document.getElementById('openAddExamModalBtn')?.addEventListener('click', () => openExamFormModal(null));
  document.getElementById('smartImportExamBtn')?.addEventListener('click', deps.pickAndSmartRecognize);
  document.getElementById('openBatchExamBtn')?.addEventListener('click', () => {
    const y = new Date().getFullYear();
    showSmartImportReviewModal(
      `高等数学期末考 ${y}-12-20 09:00 教A201\n` +
      `英语六级考试 ${y}-12-22 15:00 教B305\n` +
      `提交课程论文作业 ${y}-12-28 22:00\n` +
      `早起背单词闹钟 ${y}-12-15 07:00`,
      '批量导入考试 / 日程 / 待办'
    );
  });

  document.querySelectorAll('#examFilterTabs .day-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#examFilterTabs .day-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeExamFilter = btn.dataset.efilter || 'all';
      renderExams();
    });
  });

  initPomodoro();
  renderWeekSwitcher();
  renderScheduleViews();
  renderExams();
  renderNextUpHero();
  setInterval(renderNextUpHero, 1000);
}

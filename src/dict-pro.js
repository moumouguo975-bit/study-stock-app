import { Capacitor } from '@capacitor/core';
import { decodeHtmlEntities, escapeHtml, httpGetJson, safeStorageGet, safeStorageSet, triggerDownloadFile } from './utils.js';

let transHistory = safeStorageGet('trans_hist_v1', []);
let wordbook = safeStorageGet('dict_wordbook_v1', []);
let defaultAccent = localStorage.getItem('dict_accent_v1') || 'us'; // 'us' | 'uk'

let lastSrcText = '';
let lastSrcLang = 'en';
let lastTransResult = '';
let lastDstLang = 'zh-CN';
let lastRichData = null;
let translateReqSeq = 0;
let activeDictTab = 'basic';
let activeAudioEl = null;

let deps = {
  NativeTools: null,
  showToast: () => {},
  openModal: () => {},
  closeModal: () => {},
  switchToTranslateTab: () => {},
  extractTextWithOcr: null,
  showOcrErrorModal: () => {},
  triggerWebOcrPick: () => {}
};

// ==================== 英美双真人发音引擎（有道 dictvoice + 原生 TTS en-US / en-GB 兜底） ====================
export async function speakEnglishWord(text, accent = defaultAccent) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const isUk = accent === 'uk';
  const langTag = isUk ? 'en-GB' : 'en-US';

  // 单词或短语优先使用免费真人标准英音 (type=1) / 美音 (type=2)
  if (clean.length <= 60 && /[A-Za-z]/.test(clean)) {
    const type = isUk ? 1 : 2;
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=${type}`;
    try {
      if (activeAudioEl) { try { activeAudioEl.pause(); } catch {} }
      const audio = new Audio(url);
      activeAudioEl = audio;
      await audio.play();
      return;
    } catch {
      // 回退到原生 / 浏览器 TTS
    }
  }
  await speakSingle(clean, langTag);
}

export async function speakSingle(text, lang = 'en-US') {
  const clean = String(text || '').trim();
  if (!clean) return;
  const normalizedLang = lang === 'en' ? (defaultAccent === 'uk' ? 'en-GB' : 'en-US') : lang;
  if (Capacitor.isNativePlatform()) {
    try {
      await deps.NativeTools.speakText({ text: clean, lang: normalizedLang });
      return;
    } catch {}
  }
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = normalizedLang;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const exact = voices.find(v => v.lang?.toLowerCase() === normalizedLang.toLowerCase());
      if (exact) u.voice = exact;
      window.speechSynthesis.speak(u);
    } catch {}
  }
}

export function wrapTappableEnglishWords(sentence) {
  const decoded = decodeHtmlEntities(sentence);
  return decoded.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g).map((part, idx) => {
    if (idx % 2 === 1 && part.length >= 2) {
      const cleanWord = part.replace(/’/g, "'");
      return `<span class="tap-word" data-word="${escapeHtml(cleanWord)}">${escapeHtml(part)}</span>`;
    }
    return escapeHtml(part);
  }).join('');
}

function detectSimpleLang(text, selectedFrom) {
  if (selectedFrom && selectedFrom !== 'auto') return selectedFrom;
  if (/[\u4e00-\u9fa5]/.test(text)) return 'zh-CN';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  return 'en';
}

function stripTags(s) {
  return decodeHtmlEntities(String(s || '').replace(/<[^>]+>/g, '').trim());
}

// ==================== 权威多维词典聚合（有道 jsonapi_s + 四六级/考研真题/柯林斯/英英/网络流行短语 + FreeDictionary） ====================
export async function fetchRichDictionary(query, leLang = 'en') {
  const q = String(query || '').trim();
  const rich = {
    word: q,
    fanyiTran: '',
    ukPhone: '',
    usPhone: '',
    examTags: [],
    collinsStar: 0,
    meanings: [],
    wfs: [],
    expandMeanings: [],
    pastExamSents: [],
    highExpressions: [],
    collinsEntries: [],
    eeDefs: [],
    discriminate: '',
    mnemonic: '',
    etym: [],
    phrases: [],
    idiomatics: [],
    webMeanings: [],
    webPhrases: [],
    synos: [],
    relWords: [],
    examples: []
  };
  if (!q) return rich;

  const ydLe = ['en', 'ja', 'ko', 'fr', 'de', 'es', 'ru'].includes(leLang) ? leLang : 'en';

  // 1) 有道权威全量接口 jsonapi_s（含整句翻译 fanyi.tran + CET4/6、考研、真题例句、柯林斯、英英、网络热词、词源、辨析）
  let yd = null;
  try {
    yd = await httpGetJson(
      `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(q)}&le=${encodeURIComponent(ydLe)}&t=1&client=web`,
      {},
      8000
    );
  } catch {
    try {
      yd = await httpGetJson(`https://dict.youdao.com/jsonapi?q=${encodeURIComponent(q)}`, {}, 7000);
    } catch {}
  }

  if (yd) {
    if (yd.fanyi?.tran) rich.fanyiTran = stripTags(yd.fanyi.tran);
    // 考试大纲标签
    if (Array.isArray(yd.ec?.exam_type)) {
      rich.examTags = [...new Set(yd.ec.exam_type.map(String))];
    }

    // ec 基本释义 + 音标 + 词形变化（兼容 array 与 object 两种返回形态）
    const ecWord = Array.isArray(yd.ec?.word) ? yd.ec.word[0] : yd.ec?.word;
    if (ecWord) {
      rich.ukPhone = ecWord.ukphone || yd.simple?.word?.[0]?.ukphone || '';
      rich.usPhone = ecWord.usphone || yd.simple?.word?.[0]?.usphone || '';
      if (Array.isArray(ecWord.trs)) {
        ecWord.trs.forEach(tr => {
          const line = tr?.tr?.[0]?.l?.i?.[0] || (tr?.pos ? `${tr.pos} ${tr.tran || ''}`.trim() : tr?.tran);
          if (line) rich.meanings.push(stripTags(line));
        });
      }
      if (Array.isArray(ecWord.wfs)) {
        ecWord.wfs.forEach(w => {
          const name = w?.wf?.name, val = w?.wf?.value;
          if (name && val) rich.wfs.push({ name, value: val });
        });
      }
    }
    if (!rich.ukPhone && yd.simple?.word?.[0]?.ukphone) rich.ukPhone = yd.simple.word[0].ukphone;
    if (!rich.usPhone && yd.simple?.word?.[0]?.usphone) rich.usPhone = yd.simple.word[0].usphone;

    // 汉英释义兜底
    const ceWord = Array.isArray(yd.ce?.word) ? yd.ce.word[0] : yd.ce?.word;
    if (ceWord && !rich.meanings.length) {
      if (ceWord.phone && !rich.usPhone) rich.usPhone = ceWord.phone;
      (ceWord.trs || []).forEach(tr => {
        const parts = tr?.tr?.[0]?.l?.i;
        const txt = Array.isArray(parts)
          ? parts.map(p => (typeof p === 'string' ? p : (p['#text'] || ''))).join('').trim()
          : (tr?.['#text'] || '');
        if (txt) rich.meanings.push(stripTags(txt));
      });
    }

    // expand_ec：按考纲分义项（带 CET4/CET6/考研标注与权威词典例句）
    const expWord = Array.isArray(yd.expand_ec?.word) ? yd.expand_ec.word[0] : yd.expand_ec?.word;
    if (expWord?.transList) {
      expWord.transList.slice(0, 6).forEach(t => {
        const trans = stripTags(t.trans);
        const pos = t.pos || t.content?.detailPos || '';
        const tags = (t.content?.examType || []).map(x => x.en || x.zh).filter(Boolean);
        const sents = (t.content?.sents || []).slice(0, 2).map(s => ({
          en: stripTags(s.sentOrig),
          zh: stripTags(s.sentTrans),
          source: stripTags(s.source || s.sourceType || '')
        })).filter(s => s.en);
        if (trans) rich.expandMeanings.push({ pos, trans, tags, sents });
      });
    }

    // individual：历年真题例句、写作高分表达、惯用搭配、助记法、近义词辨析
    const ind = yd.individual;
    if (ind) {
      if (Array.isArray(ind.pastExamSents)) {
        ind.pastExamSents.slice(0, 8).forEach(s => {
          if (s?.en) rich.pastExamSents.push({ en: stripTags(s.en), zh: stripTags(s.zh), source: stripTags(s.source || '历年真题') });
        });
      }
      if (Array.isArray(ind.highExpression)) {
        ind.highExpression.slice(0, 5).forEach(h => {
          if (h?.expression?.en) {
            rich.highExpressions.push({
              en: stripTags(h.expression.en),
              zh: stripTags(h.expression.zh),
              sents: (h.sents || []).slice(0, 2).map(s => ({ en: stripTags(s.en), zh: stripTags(s.zh), category: s.category || '' }))
            });
          }
        });
      }
      if (Array.isArray(ind.idiomatic)) {
        ind.idiomatic.slice(0, 8).forEach(id => {
          if (id?.colloc?.en) {
            rich.idiomatics.push({
              en: stripTags(id.colloc.en),
              zh: stripTags(id.colloc.zh),
              sent: id.sents?.[0] ? { en: stripTags(id.sents[0].en), zh: stripTags(id.sents[0].zh) } : null
            });
          }
        });
      }
      if (ind.mnemonic?.method) rich.mnemonic = stripTags(ind.mnemonic.method);
      if (ind.discriminate?.content) rich.discriminate = stripTags(ind.discriminate.content);
    }

    // Collins 柯林斯高阶双解 + 星级
    const colRoot = yd.collins?.collins_entries?.[0];
    if (colRoot) {
      rich.collinsStar = Number(colRoot.star || 0);
      const entries = colRoot.entries?.entry || [];
      entries.slice(0, 6).forEach(ent => {
        const te = ent?.tran_entry?.[0];
        if (!te?.tran) return;
        const pos = te.pos_entry?.pos || '';
        const posTips = te.pos_entry?.pos_tips || '';
        const reg = te.registr || '';
        const sent = te.exam_sents?.sent?.[0];
        rich.collinsEntries.push({
          pos, posTips, reg,
          tran: stripTags(te.tran),
          example: sent ? { en: stripTags(sent.eng_sent), zh: stripTags(sent.chn_sent) } : null
        });
      });
    }
    // collins_primary 补充
    if (!rich.collinsEntries.length && Array.isArray(yd.collins_primary?.gramcat)) {
      yd.collins_primary.gramcat.forEach(gc => {
        (gc.senses || []).slice(0, 3).forEach(s => {
          const ex = s.examples?.[0];
          rich.collinsEntries.push({
            pos: gc.partofspeech || '',
            posTips: s.label || '',
            reg: '',
            tran: `${stripTags(s.definition)} ${stripTags(s.word)}`.trim(),
            example: ex ? { en: stripTags(ex.example), zh: stripTags(ex.sense?.word) } : null
          });
        });
      });
    }

    // 英英权威释义 (ee)
    const eeTrs = yd.ee?.word?.trs;
    if (Array.isArray(eeTrs)) {
      eeTrs.slice(0, 4).forEach(group => {
        const pos = group.pos || '';
        (group.tr || []).slice(0, 3).forEach(item => {
          const def = stripTags(item.tran || item?.l?.i);
          if (def) {
            rich.eeDefs.push({
              pos,
              def,
              example: stripTags(item.examples?.[0] || ''),
              similar: (item['similar-words'] || []).slice(0, 4)
            });
          }
        });
      });
    }

    // 常用短语 (phrs)
    (yd.phrs?.phrs || []).slice(0, 14).forEach(p => {
      const en = stripTags(p?.headword || p?.phr?.headword?.l?.i);
      const zh = stripTags(p?.translation || p?.phr?.trs?.[0]?.tr?.l?.i);
      if (en && zh) rich.phrases.push({ en, zh });
    });

    // 网络流行释义与流行短语搭配 (web_trans)
    const wtList = yd.web_trans?.['web-translation'] || [];
    if (wtList.length) {
      (wtList[0]?.trans || []).slice(0, 6).forEach(t => {
        if (t?.value) rich.webMeanings.push(stripTags(t.value));
      });
      wtList.slice(1, 10).forEach(w => {
        const en = stripTags(w.key);
        const zh = (w.trans || []).slice(0, 2).map(x => stripTags(x.value)).filter(Boolean).join('；');
        if (en && zh) rich.webPhrases.push({ en, zh });
      });
    }

    // 同近义词 (syno) & 同根词 (rel_word)
    (yd.syno?.synos || []).slice(0, 4).forEach(s => {
      const pos = s.pos || '';
      const tran = stripTags(s.tran);
      const ws = (s.ws || []).map(x => stripTags(x.w)).filter(Boolean).slice(0, 5);
      if (ws.length) rich.synos.push({ pos, tran, ws });
    });
    (yd.rel_word?.rels || []).slice(0, 4).forEach(r => {
      const pos = r.rel?.pos || '';
      const words = (r.rel?.words || []).slice(0, 4).map(w => ({ word: stripTags(w.word), tran: stripTags(w.tran) }));
      if (words.length) rich.relWords.push({ pos, words });
    });

    // 词源 (etym)
    const etymZh = yd.etym?.etyms?.zh || [];
    etymZh.slice(0, 3).forEach(e => {
      if (e?.value) rich.etym.push(`${stripTags(e.value)}${e.desc ? ' — ' + stripTags(e.desc) : ''}`);
    });

    // 多源丰富例句（双语 + 权威 + 影视原声）
    const seenSent = new Set();
    const pushEx = (en, zh, tag) => {
      const cleanEn = stripTags(en);
      if (!cleanEn || seenSent.has(cleanEn.toLowerCase())) return;
      seenSent.add(cleanEn.toLowerCase());
      rich.examples.push({ en: cleanEn, zh: stripTags(zh), tag: tag || '双语例句' });
    };
    (yd.blng_sents_part?.['sentence-pair'] || []).slice(0, 5).forEach(sp => {
      pushEx(sp.sentence || sp['sentence-eng'], sp['sentence-translation'], '精选双语');
    });
    (yd.auth_sents_part?.sent || []).slice(0, 4).forEach(sp => {
      pushEx(sp.foreign, '', `权威来源 · ${stripTags(sp.source || '报刊原声')}`);
    });
    (yd.media_sents_part?.sent || []).slice(0, 3).forEach(sp => {
      const en = sp.eng || sp.snippets?.snippet?.[0]?.name;
      const zh = sp.chn || '';
      if (en && /[A-Za-z]/.test(en)) pushEx(en, zh, '影视/媒体原声');
    });
  }

  // 2) FreeDictionaryAPI 补充纯英英牛津/Wiktionary释义与例句
  if (/^[a-zA-Z'-]+$/.test(q) && (!rich.usPhone || !rich.eeDefs.length || rich.examples.length < 3)) {
    try {
      const fd = await httpGetJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(q)}`, {}, 6000);
      const entry = Array.isArray(fd) ? fd[0] : null;
      if (entry) {
        if (!rich.usPhone) rich.usPhone = entry.phonetic || entry.phonetics?.find(p => p.text)?.text || '';
        (entry.meanings || []).forEach(m => {
          (m.definitions || []).slice(0, 2).forEach(def => {
            if (rich.eeDefs.length < 5 && def.definition) {
              rich.eeDefs.push({ pos: m.partOfSpeech || '', def: def.definition, example: def.example || '', similar: (m.synonyms || []).slice(0, 3) });
            }
            if (def.example && rich.examples.length < 8) {
              rich.examples.push({ en: def.example, zh: `(${m.partOfSpeech}) ${def.definition}`, tag: '英英词典例句' });
            }
          });
        });
      }
    } catch {}
  }

  return rich;
}

// ==================== 生词本（支持 CET4/CET6/考研 筛选与遮罩背诵自测） ====================
function updateWordbookBadge() {
  const el = document.getElementById('wordbookCount');
  if (el) el.textContent = String(wordbook.length);
}

function isInWordbook(word) {
  const key = String(word || '').trim().toLowerCase();
  return wordbook.some(w => w.word.toLowerCase() === key);
}

function toggleWordbookEntry(richObj) {
  const w = String(richObj?.word || '').trim();
  if (!w) return false;
  const key = w.toLowerCase();
  if (isInWordbook(w)) {
    wordbook = wordbook.filter(x => x.word.toLowerCase() !== key);
    safeStorageSet('dict_wordbook_v1', wordbook);
    updateWordbookBadge();
    deps.showToast(`已从生词本移除「${w}」`);
    return false;
  }
  wordbook.unshift({
    word: w,
    ukPhone: richObj.ukPhone || '',
    usPhone: richObj.usPhone || '',
    examTags: (richObj.examTags || []).slice(0, 6),
    meaning: (richObj.meanings || []).slice(0, 2).join('；') || lastTransResult || '',
    example: richObj.pastExamSents?.[0]?.en || richObj.examples?.[0]?.en || '',
    savedAt: Date.now()
  });
  wordbook = wordbook.slice(0, 500);
  safeStorageSet('dict_wordbook_v1', wordbook);
  updateWordbookBadge();
  deps.showToast(`⭐ 已加入生词本「${w}」`);
  return true;
}

function openWordbookModal() {
  let filterTag = 'all';
  let quizMask = false;
  const box = document.createElement('div');
  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
      <div class="day-tabs" id="wbFilterRow" style="flex:1; padding-bottom:0;">
        <button class="day-pill active" data-tag="all">全部(${wordbook.length})</button>
        <button class="day-pill" data-tag="考研">考研</button>
        <button class="day-pill" data-tag="CET6">六级</button>
        <button class="day-pill" data-tag="CET4">四级</button>
        <button class="day-pill" data-tag="IELTS">雅思/托福</button>
      </div>
    </div>
    <div style="display:flex; gap:6px; margin-bottom:10px; flex-wrap:wrap;">
      <button class="btn btn-sm btn-outline" id="wbQuizToggle" style="flex:1;">🧠 开启遮罩背诵自测</button>
      <button class="btn btn-sm btn-green" id="wbExportBtn">📤 导出本地备份</button>
    </div>
    <div id="wbListHost" style="max-height:54vh; overflow-y:auto;"></div>
  `;

  const renderWb = () => {
    const host = box.querySelector('#wbListHost');
    const items = wordbook.filter(item => {
      if (filterTag === 'all') return true;
      if (filterTag === 'IELTS') return item.examTags?.some(t => /IELTS|TOEFL|GRE/i.test(t));
      return item.examTags?.includes(filterTag);
    });
    if (!items.length) {
      host.innerHTML = '<div class="sub-text" style="text-align:center; padding:24px;">该分类暂无生词，查词时点 ⭐ 即可收藏复习 📖</div>';
      return;
    }
    host.innerHTML = '';
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.style.flexDirection = 'column';
      const tagsHtml = (item.examTags || []).slice(0, 4).map(t => `<span class="exam-tag ${t === '考研' ? 'kaoyan' : (/CET/.test(t) ? 'cet' : '')}">${escapeHtml(t)}</span>`).join('');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; width:100%; align-items:center; gap:6px;">
          <div style="flex:1; min-width:0; cursor:pointer;" class="wb-jump">
            <strong style="font-size:15px;">${escapeHtml(item.word)}</strong>
            ${item.usPhone ? `<span class="sub-text" style="margin-left:6px;">/${escapeHtml(item.usPhone.replace(/\//g, ''))}/</span>` : ''}
          </div>
          <div style="display:flex; gap:4px; flex-shrink:0;">
            <button class="btn btn-xs btn-outline wb-us">🇺🇸</button>
            <button class="btn btn-xs btn-outline wb-uk">🇬🇧</button>
            <button class="btn btn-xs btn-danger wb-del">删</button>
          </div>
        </div>
        <div class="exam-tags-row" style="margin:4px 0 2px;">${tagsHtml}</div>
        <div class="wb-meaning sub-text" style="color:var(--text); cursor:pointer; ${quizMask ? 'filter:blur(6px); user-select:none;' : ''}">${escapeHtml(item.meaning || '暂无释义')}</div>
        ${item.example && !quizMask ? `<div class="sub-text" style="font-style:italic;">"${escapeHtml(item.example)}"</div>` : ''}
      `;
      row.querySelector('.wb-meaning').onclick = (e) => {
        e.currentTarget.style.filter = e.currentTarget.style.filter ? '' : 'blur(6px)';
      };
      row.querySelector('.wb-us').onclick = () => speakEnglishWord(item.word, 'us');
      row.querySelector('.wb-uk').onclick = () => speakEnglishWord(item.word, 'uk');
      row.querySelector('.wb-jump').onclick = () => {
        deps.closeModal();
        lookupFullWord(item.word);
      };
      row.querySelector('.wb-del').onclick = () => {
        wordbook = wordbook.filter(x => x.word.toLowerCase() !== item.word.toLowerCase());
        safeStorageSet('dict_wordbook_v1', wordbook);
        updateWordbookBadge();
        renderWb();
      };
      host.appendChild(row);
    });
  };

  renderWb();
  box.querySelectorAll('#wbFilterRow .day-pill').forEach(b => {
    b.onclick = () => {
      box.querySelectorAll('#wbFilterRow .day-pill').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      filterTag = b.dataset.tag;
      renderWb();
    };
  });
  box.querySelector('#wbQuizToggle').onclick = (e) => {
    quizMask = !quizMask;
    e.currentTarget.textContent = quizMask ? '👁️ 显示全部释义' : '🧠 开启遮罩背诵自测';
    renderWb();
  };
  box.querySelector('#wbExportBtn').onclick = () => {
    triggerDownloadFile(`生词本_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(wordbook, null, 2));
    deps.showToast('📤 已导出本地生词本 JSON');
  };

  deps.openModal(`⭐ 我的生词本（${wordbook.length} 词）`, box);
}

// ==================== 全局轻量毛玻璃点词悬浮查词卡（不打断阅读） ====================
let quickLookupSeq = 0;
export async function openQuickDictPopover(word) {
  const clean = String(word || '').trim().replace(/^['"-]+|['"-]+$/g, '');
  if (!clean) return;
  const backdrop = document.getElementById('quickDictBackdrop');
  const card = document.getElementById('quickDictCard');
  if (!backdrop || !card) return;

  const seq = ++quickLookupSeq;
  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <strong style="font-size:18px;">${escapeHtml(clean)}</strong>
      <button class="btn btn-xs btn-danger" id="qdCloseBtn">✕</button>
    </div>
    <div class="sub-text" style="padding:12px 0;">🔍 正在查询四六级/考研/权威双解词典...</div>
  `;
  card.querySelector('#qdCloseBtn').onclick = closeQuickDictPopover;
  backdrop.classList.add('open');

  const rich = await fetchRichDictionary(clean);
  if (seq !== quickLookupSeq) return;

  const saved = isInWordbook(clean);
  const tagsHtml = (rich.examTags || []).slice(0, 6).map(t =>
    `<span class="exam-tag ${t === '考研' ? 'kaoyan' : (/CET/.test(t) ? 'cet' : '')}">${escapeHtml(t)}</span>`
  ).join('') + (rich.collinsStar ? `<span class="exam-tag collins">柯林斯 ${'★'.repeat(rich.collinsStar)}</span>` : '');

  const meaningsHtml = rich.meanings.length
    ? rich.meanings.slice(0, 4).map(m => `<div style="font-size:13px; margin-bottom:3px;">• ${escapeHtml(m)}</div>`).join('')
    : '<div class="sub-text">暂未命中基础释义，点下方查看完整翻译</div>';

  const topExam = rich.pastExamSents[0];
  const topPhrase = rich.phrases.slice(0, 3);

  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
      <div>
        <div style="font-size:20px; font-weight:800;">${escapeHtml(clean)}</div>
        <div class="phonetic-bar" style="margin:6px 0 4px;">
          <button class="phonetic-btn us" id="qdUsBtn">🇺🇸 美 ${rich.usPhone ? '/' + escapeHtml(rich.usPhone.replace(/\//g, '')) + '/' : ''} 🔊</button>
          <button class="phonetic-btn uk" id="qdUkBtn">🇬🇧 英 ${rich.ukPhone ? '/' + escapeHtml(rich.ukPhone.replace(/\//g, '')) + '/' : ''} 🔊</button>
        </div>
      </div>
      <div style="display:flex; gap:5px; flex-shrink:0;">
        <button class="btn btn-sm ${saved ? 'btn-warn' : 'btn-outline'}" id="qdFavBtn">${saved ? '★ 已收藏' : '☆ 生词本'}</button>
        <button class="btn btn-sm btn-danger" id="qdCloseBtn">✕</button>
      </div>
    </div>
    ${tagsHtml ? `<div class="exam-tags-row">${tagsHtml}</div>` : ''}
    <div style="margin:6px 0 8px;">${meaningsHtml}</div>
    ${topPhrase.length ? `<div style="margin-bottom:8px;">${topPhrase.map(p => `<span class="phrase-chip" style="padding:3px 7px; font-size:11px;"><strong>${escapeHtml(p.en)}</strong> ${escapeHtml(p.zh)}</span>`).join('')}</div>` : ''}
    ${topExam ? `<div style="padding:7px 9px; border-radius:10px; background:var(--card-sub); border:1px solid var(--border); font-size:12px; margin-bottom:10px;">
      <span class="exam-src-tag">🎓 真题 · ${escapeHtml(topExam.source)}</span>
      <div>${escapeHtml(topExam.en)}</div>
      <div class="sub-text">${escapeHtml(topExam.zh)}</div>
    </div>` : ''}
    <div style="display:flex; gap:8px;">
      <button class="btn btn-sm" id="qdFullBtn" style="flex:1;">📖 查看完整考研/牛津/柯林斯详解 ↗</button>
    </div>
  `;

  card.querySelector('#qdCloseBtn').onclick = closeQuickDictPopover;
  card.querySelector('#qdUsBtn').onclick = () => speakEnglishWord(clean, 'us');
  card.querySelector('#qdUkBtn').onclick = () => speakEnglishWord(clean, 'uk');
  card.querySelector('#qdFavBtn').onclick = (e) => {
    const nowSaved = toggleWordbookEntry(rich);
    e.currentTarget.textContent = nowSaved ? '★ 已收藏' : '☆ 生词本';
    e.currentTarget.className = `btn btn-sm ${nowSaved ? 'btn-warn' : 'btn-outline'}`;
  };
  card.querySelector('#qdFullBtn').onclick = () => {
    closeQuickDictPopover();
    lookupFullWord(clean);
  };
}

export async function agentLookupAndSaveWord({ word = '', saveToWordbook = false } = {}) {
  const w = String(word || '').trim();
  if (!w) throw new Error('缺少单词 word');
  const rich = await fetchRichDictionary(w, 'en');
  let saved = false;
  if (saveToWordbook && !isInWordbook(w)) {
    saved = toggleWordbookEntry(rich);
  }
  return {
    word: w,
    ukPhone: rich.ukPhone,
    usPhone: rich.usPhone,
    examTags: rich.examTags,
    meanings: rich.meanings.slice(0, 4),
    pastExamSent: rich.pastExamSents[0] || null,
    phrases: rich.phrases.slice(0, 4),
    savedToWordbook: saved || isInWordbook(w)
  };
}

export function closeQuickDictPopover() {
  document.getElementById('quickDictBackdrop')?.classList.remove('open');
}

export function lookupFullWord(word) {
  const clean = String(word || '').trim();
  if (!clean) return;
  deps.switchToTranslateTab?.();
  const inp = document.getElementById('transInput');
  if (inp) inp.value = clean;
  document.getElementById('transFrom').value = /^[a-zA-Z0-9\s.,!?;:'"()-]+$/.test(clean) ? 'en' : 'auto';
  document.getElementById('transTo').value = /^[a-zA-Z0-9\s.,!?;:'"()-]+$/.test(clean) ? 'zh-CN' : 'en';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  doTranslate(false);
}

// ==================== 权威词典多标签详情渲染 ====================
function renderRichDictBox(rich) {
  const box = document.getElementById('dictRichBox');
  if (!box) return;
  box.innerHTML = '';
  lastRichData = rich;
  if (!rich) return;

  const hasAny = rich.ukPhone || rich.usPhone || rich.meanings.length || rich.phrases.length || rich.examples.length || rich.collinsEntries.length || rich.pastExamSents.length;
  if (!hasAny) return;

  const saved = isInWordbook(rich.word);
  const examTagsHtml = (rich.examTags || []).map(t =>
    `<span class="exam-tag ${t === '考研' ? 'kaoyan' : (/CET/.test(t) ? 'cet' : '')}">${escapeHtml(t)}</span>`
  ).join('') + (rich.collinsStar ? `<span class="exam-tag collins">柯林斯 ${'★'.repeat(rich.collinsStar)}${'☆'.repeat(Math.max(0, 5 - rich.collinsStar))}</span>` : '');

  // 头部：英美双真人发音 + 收藏生词本 + 考纲标签
  const headerDiv = document.createElement('div');
  headerDiv.className = 'dict-sec';
  headerDiv.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
      <div class="phonetic-bar" style="margin:0;">
        <button class="phonetic-btn us" id="dictPlayUsBtn">🇺🇸 美 ${rich.usPhone ? '/' + escapeHtml(rich.usPhone.replace(/\//g, '')) + '/' : '发音'} 🔊</button>
        <button class="phonetic-btn uk" id="dictPlayUkBtn">🇬🇧 英 ${rich.ukPhone ? '/' + escapeHtml(rich.ukPhone.replace(/\//g, '')) + '/' : '发音'} 🔊</button>
      </div>
      <button class="btn btn-sm ${saved ? 'btn-warn' : 'btn-outline'}" id="dictFavBtn">${saved ? '★ 已藏生词本' : '☆ 存生词本'}</button>
    </div>
    ${examTagsHtml ? `<div class="exam-tags-row" style="margin-top:8px;">${examTagsHtml}</div>` : ''}
    <div class="day-tabs" id="dictSectionTabs" style="margin-top:6px;">
      <button class="day-pill ${activeDictTab === 'basic' ? 'active' : ''}" data-dtab="basic">📖 简明 & 词形</button>
      <button class="day-pill ${activeDictTab === 'exam' ? 'active' : ''}" data-dtab="exam">🎓 考研/四六级(${rich.pastExamSents.length + rich.expandMeanings.length})</button>
      <button class="day-pill ${activeDictTab === 'collins' ? 'active' : ''}" data-dtab="collins">📘 柯林斯/英英(${rich.collinsEntries.length + rich.eeDefs.length})</button>
      <button class="day-pill ${activeDictTab === 'phrases' ? 'active' : ''}" data-dtab="phrases">🔥 短语 & 流行(${rich.phrases.length + rich.idiomatics.length + rich.webPhrases.length})</button>
      <button class="day-pill ${activeDictTab === 'examples' ? 'active' : ''}" data-dtab="examples">💬 例句(${rich.examples.length})</button>
    </div>
    <div id="dictTabPanel"></div>
  `;
  box.appendChild(headerDiv);

  headerDiv.querySelector('#dictPlayUsBtn').onclick = () => speakEnglishWord(rich.word, 'us');
  headerDiv.querySelector('#dictPlayUkBtn').onclick = () => speakEnglishWord(rich.word, 'uk');
  headerDiv.querySelector('#dictFavBtn').onclick = (e) => {
    const nowSaved = toggleWordbookEntry(rich);
    e.currentTarget.textContent = nowSaved ? '★ 已藏生词本' : '☆ 存生词本';
    e.currentTarget.className = `btn btn-sm ${nowSaved ? 'btn-warn' : 'btn-outline'}`;
  };

  const renderPanel = () => {
    const panel = headerDiv.querySelector('#dictTabPanel');
    if (!panel) return;
    panel.innerHTML = '';

    if (activeDictTab === 'basic') {
      let html = '';
      if (rich.meanings.length) {
        html += `<div class="dict-sec-title" style="margin-top:8px;">📖 核心词性释义</div>`
          + rich.meanings.map(m => `<div style="font-size:13.5px; margin-bottom:5px; line-height:1.55;">• ${escapeHtml(m)}</div>`).join('');
      }
      if (rich.wfs.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🔄 词形变化</div><div style="display:flex; gap:6px; flex-wrap:wrap;">`
          + rich.wfs.map(w => `<span class="badge">${escapeHtml(w.name)}: ${escapeHtml(w.value)}</span>`).join('') + `</div>`;
      }
      if (rich.mnemonic) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">💡 巧记 / 词根助记</div><div class="sub-text" style="color:var(--text); background:var(--card-sub); padding:8px 10px; border-radius:10px; border:1px solid var(--border);">${escapeHtml(rich.mnemonic)}</div>`;
      }
      if (rich.etym.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🌱 词源解析</div>`
          + rich.etym.map(e => `<div class="sub-text" style="color:var(--text); margin-bottom:4px;">• ${escapeHtml(e)}</div>`).join('');
      }
      if (rich.webMeanings.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🌐 网络常见释义</div><div style="display:flex; gap:5px; flex-wrap:wrap;">`
          + rich.webMeanings.map(m => `<span class="badge badge-purple">${escapeHtml(m)}</span>`).join('') + `</div>`;
      }
      // 也在简明页下方快速预览 2 条精选例句与 4 个短语，信息一眼丰富！
      if (rich.phrases.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🔗 高频短语速览</div><div>`
          + rich.phrases.slice(0, 5).map(p => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(p.en)}"><strong>${escapeHtml(p.en)}</strong> <span class="sub-text">${escapeHtml(p.zh)}</span></span>`).join('') + `</div>`;
      }
      if (rich.pastExamSents[0] || rich.examples[0]) {
        const ex = rich.pastExamSents[0] || rich.examples[0];
        html += `<div class="dict-sec-title" style="margin-top:10px;">💬 精选例句（单击任意词弹悬浮释义，双击详查）</div>
          <div class="example-item">
            ${ex.source ? `<span class="exam-src-tag">🎓 ${escapeHtml(ex.source)}</span>` : ''}
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
              <div class="ex-sentence" style="flex:1;">${wrapTappableEnglishWords(ex.en)}</div>
              <button class="btn btn-xs btn-outline ex-speak" data-en="${escapeHtml(ex.en)}">🔊</button>
            </div>
            ${ex.zh ? `<div class="sub-text">${escapeHtml(ex.zh)}</div>` : ''}
          </div>`;
      }
      panel.innerHTML = html || '<div class="sub-text" style="padding:10px;">暂无基础词典数据</div>';
    } else if (activeDictTab === 'exam') {
      let html = '';
      if (rich.pastExamSents.length) {
        html += `<div class="dict-sec-title" style="margin-top:8px;">🎓 历年真题原句（考研 / 四六级 / 高考）</div>`;
        rich.pastExamSents.forEach(s => {
          html += `<div class="example-item">
            <span class="exam-src-tag">📌 ${escapeHtml(s.source)}</span>
            <div style="display:flex; justify-content:space-between; gap:6px;">
              <div class="ex-sentence" style="flex:1;">${wrapTappableEnglishWords(s.en)}</div>
              <button class="btn btn-xs btn-outline ex-speak" data-en="${escapeHtml(s.en)}">🔊</button>
            </div>
            ${s.zh ? `<div class="sub-text">${escapeHtml(s.zh)}</div>` : ''}
          </div>`;
        });
      }
      if (rich.highExpressions.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">✍️ 考研/四六级写作高分表达</div>`;
        rich.highExpressions.forEach(h => {
          html += `<div class="example-item">
            <div><strong class="phrase-chip quick-phrase" data-p="${escapeHtml(h.en)}">${escapeHtml(h.en)}</strong> <span class="sub-text">${escapeHtml(h.zh)}</span></div>
            ${h.sents.map(s => `<div style="margin-top:4px;"><span class="badge badge-green">${escapeHtml(s.category || '高分句')}</span> <span class="ex-sentence">${wrapTappableEnglishWords(s.en)}</span><div class="sub-text">${escapeHtml(s.zh)}</div></div>`).join('')}
          </div>`;
        });
      }
      if (rich.expandMeanings.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">📚 考纲分义项精解</div>`;
        rich.expandMeanings.forEach(em => {
          html += `<div class="example-item">
            <div><span class="badge">${escapeHtml(em.pos || '义项')}</span><strong>${escapeHtml(em.trans)}</strong> ${em.tags.map(t => `<span class="exam-tag cet">${escapeHtml(t)}</span>`).join('')}</div>
            ${em.sents.map(s => `<div style="margin-top:4px;"><div class="ex-sentence">${wrapTappableEnglishWords(s.en)}</div><div class="sub-text">${escapeHtml(s.zh)} ${s.source ? `(${escapeHtml(s.source)})` : ''}</div></div>`).join('')}
          </div>`;
        });
      }
      panel.innerHTML = html || '<div class="sub-text" style="padding:12px;">该词暂无收录的真题原句，可切换「柯林斯/英英」或「例句」查看权威语境。</div>';
    } else if (activeDictTab === 'collins') {
      let html = '';
      if (rich.collinsEntries.length) {
        html += `<div class="dict-sec-title" style="margin-top:8px;">📘 柯林斯高阶英汉双解</div>`;
        rich.collinsEntries.forEach((c, idx) => {
          html += `<div class="example-item">
            <div><span class="badge badge-alarm">${idx + 1}. ${escapeHtml(c.pos)} ${escapeHtml(c.posTips)}</span>${c.reg ? `<span class="badge">${escapeHtml(c.reg)}</span>` : ''}</div>
            <div style="margin-top:4px; font-size:13px;">${wrapTappableEnglishWords(c.tran)}</div>
            ${c.example ? `<div style="margin-top:5px; padding-left:8px; border-left:2px solid var(--primary);">
              <div style="display:flex; justify-content:space-between; gap:6px;">
                <div class="ex-sentence" style="flex:1;">${wrapTappableEnglishWords(c.example.en)}</div>
                <button class="btn btn-xs btn-outline ex-speak" data-en="${escapeHtml(c.example.en)}">🔊</button>
              </div>
              <div class="sub-text">${escapeHtml(c.example.zh)}</div>
            </div>` : ''}
          </div>`;
        });
      }
      if (rich.eeDefs.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🏛️ 英英权威双解（牛津/韦氏语境）</div>`;
        rich.eeDefs.forEach(d => {
          html += `<div class="example-item">
            <div><span class="badge">${escapeHtml(d.pos || 'def')}</span><span class="ex-sentence">${wrapTappableEnglishWords(d.def)}</span></div>
            ${d.example ? `<div class="sub-text" style="font-style:italic; margin-top:2px;">e.g. ${wrapTappableEnglishWords(d.example)}</div>` : ''}
            ${d.similar.length ? `<div style="margin-top:4px;">${d.similar.map(s => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(s)}" style="padding:2px 6px; font-size:11px;">≈ ${escapeHtml(s)}</span>`).join('')}</div>` : ''}
          </div>`;
        });
      }
      if (rich.discriminate) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">⚖️ 近义词精准辨析</div>
          <div class="sub-text" style="color:var(--text); white-space:pre-wrap; background:var(--card-sub); padding:10px; border-radius:10px; border:1px solid var(--border);">${escapeHtml(rich.discriminate)}</div>`;
      }
      panel.innerHTML = html || '<div class="sub-text" style="padding:12px;">暂无柯林斯/英英双解数据</div>';
    } else if (activeDictTab === 'phrases') {
      let html = '';
      if (rich.phrases.length) {
        html += `<div class="dict-sec-title" style="margin-top:8px;">🔗 常用固定短语（点击直查）</div><div>`
          + rich.phrases.map(p => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(p.en)}"><strong>${escapeHtml(p.en)}</strong> <span class="sub-text">${escapeHtml(p.zh)}</span></span>`).join('')
          + `</div>`;
      }
      if (rich.idiomatics.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🎯 地道惯用搭配</div>`;
        rich.idiomatics.forEach(id => {
          html += `<div class="example-item">
            <div><strong class="phrase-chip quick-phrase" data-p="${escapeHtml(id.en)}">${escapeHtml(id.en)}</strong> <span class="sub-text">${escapeHtml(id.zh)}</span></div>
            ${id.sent ? `<div class="ex-sentence" style="margin-top:3px;">${wrapTappableEnglishWords(id.sent.en)}</div><div class="sub-text">${escapeHtml(id.sent.zh)}</div>` : ''}
          </div>`;
        });
      }
      if (rich.webPhrases.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🔥 流行表达 & 网络高频短语</div><div>`
          + rich.webPhrases.map(p => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(p.en)}"><strong>${escapeHtml(p.en)}</strong> <span class="sub-text">${escapeHtml(p.zh)}</span></span>`).join('')
          + `</div>`;
      }
      if (rich.synos.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🤝 同近义词</div>`
          + rich.synos.map(s => `<div style="margin-bottom:6px; font-size:12.5px;"><span class="badge">${escapeHtml(s.pos)}</span>${escapeHtml(s.tran)}：${s.ws.map(w => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(w)}" style="padding:2px 6px;">${escapeHtml(w)}</span>`).join('')}</div>`).join('');
      }
      if (rich.relWords.length) {
        html += `<div class="dict-sec-title" style="margin-top:10px;">🌳 同根词族</div>`
          + rich.relWords.map(r => `<div style="margin-bottom:6px; font-size:12.5px;"><span class="badge badge-green">${escapeHtml(r.pos)}</span> ${r.words.map(w => `<span class="phrase-chip quick-phrase" data-p="${escapeHtml(w.word)}" style="padding:2px 6px;"><strong>${escapeHtml(w.word)}</strong> ${escapeHtml(w.tran)}</span>`).join('')}</div>`).join('');
      }
      panel.innerHTML = html || '<div class="sub-text" style="padding:12px;">暂无短语与搭配数据</div>';
    } else if (activeDictTab === 'examples') {
      if (!rich.examples.length) {
        panel.innerHTML = '<div class="sub-text" style="padding:12px;">暂无双语例句</div>';
      } else {
        panel.innerHTML = `<div class="dict-sec-title" style="margin-top:8px;">💬 多源精选例句（单击任意词弹悬浮释义，双击详查）</div>`
          + rich.examples.map(ex => `
            <div class="example-item">
              <span class="badge" style="margin-bottom:3px;">${escapeHtml(ex.tag)}</span>
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
                <div class="ex-sentence" style="flex:1;">${wrapTappableEnglishWords(ex.en)}</div>
                <div style="display:flex; gap:3px; flex-shrink:0;">
                  <button class="btn btn-xs btn-outline ex-speak-us" data-en="${escapeHtml(ex.en)}" title="美音朗读">🇺🇸</button>
                  <button class="btn btn-xs btn-outline ex-speak-uk" data-en="${escapeHtml(ex.en)}" title="英音朗读">🇬🇧</button>
                </div>
              </div>
              ${ex.zh ? `<div class="sub-text">${escapeHtml(ex.zh)}</div>` : ''}
            </div>
          `).join('');
      }
    }

    // 绑定短语直查与例句朗读
    panel.querySelectorAll('.quick-phrase').forEach(el => {
      el.onclick = () => lookupFullWord(el.dataset.p);
    });
    panel.querySelectorAll('.ex-speak').forEach(btn => {
      btn.onclick = () => speakEnglishWord(btn.dataset.en, defaultAccent);
    });
    panel.querySelectorAll('.ex-speak-us').forEach(btn => {
      btn.onclick = () => speakEnglishWord(btn.dataset.en, 'us');
    });
    panel.querySelectorAll('.ex-speak-uk').forEach(btn => {
      btn.onclick = () => speakEnglishWord(btn.dataset.en, 'uk');
    });
  };

  headerDiv.querySelectorAll('#dictSectionTabs .day-pill').forEach(btn => {
    btn.onclick = () => {
      headerDiv.querySelectorAll('#dictSectionTabs .day-pill').forEach(x => x.classList.remove('active'));
      btn.classList.add('active');
      activeDictTab = btn.dataset.dtab;
      renderPanel();
    };
  });

  renderPanel();
}

function renderTransHistory() {
  const list = document.getElementById('transHistory');
  if (!list) return;
  if (!transHistory.length) {
    list.innerHTML = '<div class="sub-text" style="text-align:center;">暂无查词记录</div>';
    return;
  }
  list.innerHTML = '';
  transHistory.slice(0, 18).forEach(h => {
    const div = document.createElement('div');
    div.className = 'item-row';
    div.style.cursor = 'pointer';
    div.innerHTML = `<div style="flex:1;"><div style="font-size:13px; font-weight:600;">${escapeHtml(h.src)}</div><div class="sub-text" style="color:var(--primary);">${escapeHtml(h.dst)}</div></div>`;
    div.onclick = () => { document.getElementById('transInput').value = h.src; doTranslate(false); };
    list.appendChild(div);
  });
}

// ==================== 翻译主流程（双向智能语种切换 + 并行权威词典） ====================
export async function doTranslate(withToast = false) {
  const inp = document.getElementById('transInput');
  const text = (inp?.value || '').trim();
  if (!text) { if (withToast) deps.showToast('请先输入要查询或翻译的内容'); return; }

  const reqSeq = ++translateReqSeq;
  const fromEl = document.getElementById('transFrom');
  const toEl = document.getElementById('transTo');
  const from = fromEl.value;
  let to = toEl.value;

  // 修复双向自动检测：纯英文自动译中文，纯中文自动译英文
  if (from === 'auto') {
    const isAsciiEn = /^[a-zA-Z0-9\s.,!?;:'"()-]+$/.test(text);
    const hasZh = /[\u4e00-\u9fa5]/.test(text);
    if (isAsciiEn && to === 'en') { to = 'zh-CN'; toEl.value = 'zh-CN'; }
    else if (hasZh && to === 'zh-CN') { to = 'en'; toEl.value = 'en'; }
  }

  const srcLang = detectSimpleLang(text, from);
  lastSrcText = text; lastSrcLang = srcLang; lastDstLang = to;

  const outEl = document.getElementById('transOutput');
  outEl.textContent = '🌐 正在查询权威词典与翻译...';
  document.getElementById('dictRichBox').innerHTML = '';

  // 确定有道目标语种（国内直连高速引擎，同时返回整句翻译 fanyi.tran 与完整词典，不受 Google 429/被墙影响！）
  const youdaoLe = (srcLang === 'zh-CN' ? to : srcLang);
  const rich = await fetchRichDictionary(text, youdaoLe);
  if (reqSeq !== translateReqSeq) return;

  let translated = '';
  // 第 1 顺位：有道直连翻译结果（中英/中日/中韩/中法等极速直连）
  const isZhPair = srcLang === 'zh-CN' || to === 'zh-CN';
  if (isZhPair) {
    if (rich?.fanyiTran) translated = rich.fanyiTran;
    else if (rich?.meanings?.length) translated = rich.meanings.join('\n');
    else if (rich?.webMeanings?.length) translated = rich.webMeanings.slice(0, 4).join('；');
  }

  // 第 2 顺位：Google Translate（非中文互译或有道未命中时兜底）
  if (!translated) {
    try {
      const g = await httpGetJson(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`,
        {},
        4500
      );
      if (Array.isArray(g?.[0])) translated = g[0].map(seg => seg?.[0] || '').join('');
    } catch {}
  }

  // 第 3 顺位：MyMemory 兜底
  if (!translated) {
    try {
      const mm = await httpGetJson(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${encodeURIComponent(srcLang + '|' + to)}`,
        {},
        5000
      );
      if (mm?.responseStatus !== 429 && mm?.responseData?.translatedText && !/MYMEMORY WARNING/i.test(mm.responseData.translatedText)) {
        translated = mm.responseData.translatedText;
      }
    } catch {}
  }

  if (reqSeq !== translateReqSeq) return;
  if (!translated && rich?.fanyiTran) translated = rich.fanyiTran;
  if (!translated && rich?.meanings?.length) translated = rich.meanings.join('\n');
  if (!translated && rich?.eeDefs?.length) translated = rich.eeDefs.slice(0, 2).map(d => `[${d.pos}] ${d.def}`).join('\n');
  if (!translated) {
    outEl.textContent = '翻译暂未连通：请确认网络正常（若在电脑浏览器预览，请用 npm run preview 启动本机服务以绕过浏览器跨域限制；安卓 APK 原生无跨域限制）。';
    return;
  }

  lastTransResult = translated;
  // 若译文含英文，也支持单击任意英文词弹出悬浮查词！
  if (/[A-Za-z]{2,}/.test(translated)) {
    outEl.innerHTML = wrapTappableEnglishWords(translated);
  } else {
    outEl.textContent = translated;
  }

  activeDictTab = 'basic';
  if (rich) renderRichDictBox(rich);
  if (withToast) deps.showToast('✅ 查词与翻译结果已刷新');

  transHistory = [{ src: text.slice(0, 120), dst: translated.slice(0, 160) }, ...transHistory.filter(x => x.src !== text.slice(0, 120))].slice(0, 20);
  safeStorageSet('trans_hist_v1', transHistory);
  renderTransHistory();
}

// ==================== 全局单击弹出悬浮查词 / 双击跳完整详解 ====================
function bindGlobalWordTapHandlers() {
  let clickTimer = null;
  let lastTappedWord = '';
  let lastTapAt = 0;

  document.addEventListener('click', (e) => {
    const span = e.target instanceof Element ? e.target.closest('.tap-word') : null;
    if (!span) return;
    if (span.closest('#quickDictCard')) return;
    const word = (span.dataset.word || span.textContent || '').trim();
    if (!word) return;

    const now = Date.now();
    if (lastTappedWord.toLowerCase() === word.toLowerCase() && now - lastTapAt < 340) {
      // 双击：直接跳转完整词典详解
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
      lastTappedWord = '';
      span.classList.add('flash');
      setTimeout(() => span.classList.remove('flash'), 220);
      closeQuickDictPopover();
      lookupFullWord(word);
      return;
    }

    // 单击：弹出轻量毛玻璃悬浮查词卡（不打断阅读）
    lastTappedWord = word;
    lastTapAt = now;
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      clickTimer = null;
      openQuickDictPopover(word);
    }, 220);
  });

  document.getElementById('quickDictBackdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeQuickDictPopover();
  });
}

// ==================== 初始化入口 ====================
export function initDictPro(hooks) {
  deps = { ...deps, ...(hooks || {}) };
  const accentSel = document.getElementById('defaultAccentSel');
  if (accentSel) {
    accentSel.value = defaultAccent;
    accentSel.addEventListener('change', () => {
      defaultAccent = accentSel.value;
      localStorage.setItem('dict_accent_v1', defaultAccent);
      deps.showToast(defaultAccent === 'uk' ? '🇬🇧 默认英语发音：英式' : '🇺🇸 默认英语发音：美式');
    });
  }

  document.getElementById('doTranslateBtn')?.addEventListener('click', () => doTranslate(false));
  document.getElementById('refreshTransBtn')?.addEventListener('click', () => doTranslate(true));
  document.getElementById('openWordbookBtn')?.addEventListener('click', openWordbookModal);
  document.getElementById('transInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doTranslate(false);
  });

  document.getElementById('clearTransBtn')?.addEventListener('click', () => {
    document.getElementById('transInput').value = '';
    document.getElementById('transOutput').textContent = '译文将显示在这里...（支持单击任意英文词弹出悬浮释义，双击跳转详查）';
    document.getElementById('dictRichBox').innerHTML = '';
    lastSrcText = ''; lastTransResult = ''; lastRichData = null;
  });

  document.getElementById('swapLangBtn')?.addEventListener('click', () => {
    const f = document.getElementById('transFrom'), t = document.getElementById('transTo');
    if (f.value === 'auto') {
      f.value = t.value;
      t.value = t.value === 'zh-CN' ? 'en' : 'zh-CN';
    } else {
      const tmp = f.value; f.value = t.value; t.value = tmp;
    }
  });

  document.getElementById('copyTransBtn')?.addEventListener('click', async () => {
    if (!lastTransResult) return;
    try { await navigator.clipboard.writeText(lastTransResult); deps.showToast('📋 已复制译文'); }
    catch { prompt('请长按复制译文：', lastTransResult); }
  });

  document.getElementById('speakSrcUsBtn')?.addEventListener('click', () => {
    if (!lastSrcText) return;
    if (lastSrcLang === 'en') speakEnglishWord(lastSrcText, 'us');
    else speakSingle(lastSrcText, lastSrcLang);
  });
  document.getElementById('speakSrcUkBtn')?.addEventListener('click', () => {
    if (!lastSrcText) return;
    if (lastSrcLang === 'en') speakEnglishWord(lastSrcText, 'uk');
    else speakSingle(lastSrcText, lastSrcLang);
  });
  document.getElementById('speakTransBtn')?.addEventListener('click', () => {
    if (!lastTransResult) return;
    if (lastDstLang === 'en') speakEnglishWord(lastTransResult, defaultAccent);
    else speakSingle(lastTransResult, lastDstLang);
  });
  document.getElementById('speakBothBtn')?.addEventListener('click', async () => {
    if (!lastSrcText || !lastTransResult) return;
    const l1 = lastSrcLang === 'en' ? (defaultAccent === 'uk' ? 'en-GB' : 'en-US') : lastSrcLang;
    const l2 = lastDstLang === 'en' ? (defaultAccent === 'uk' ? 'en-GB' : 'en-US') : lastDstLang;
    if (Capacitor.isNativePlatform()) {
      try { await deps.NativeTools.speakPair({ text1: lastSrcText, lang1: l1, text2: lastTransResult, lang2: l2 }); return; } catch {}
    }
    await speakSingle(lastSrcText, l1);
    setTimeout(() => speakSingle(lastTransResult, l2), 1600);
  });

  document.getElementById('clearTransHistBtn')?.addEventListener('click', () => {
    transHistory = [];
    safeStorageSet('trans_hist_v1', []);
    renderTransHistory();
  });

  document.getElementById('ocrTranslateBtn')?.addEventListener('click', () => {
    deps.triggerWebOcrPick(async (fileRecord) => {
      const outEl = document.getElementById('transOutput');
      outEl.textContent = '🌐 正在通过免费网页 OCR 识别图中文字...';
      try {
        const txt = await deps.extractTextWithOcr(fileRecord, {
          NativeTools: deps.NativeTools,
          isNative: Capacitor.isNativePlatform(),
          onProgress: (m) => { outEl.textContent = m; }
        });
        if (txt && txt.trim()) {
          document.getElementById('transInput').value = txt.trim();
          await doTranslate(false);
        } else {
          outEl.textContent = '未在图中检测到文字。';
          deps.showToast('未识别到文字');
        }
      } catch (e) {
        outEl.textContent = '译文将显示在这里...';
        deps.showOcrErrorModal(e.message);
      }
    });
  });

  bindGlobalWordTapHandlers();
  updateWordbookBadge();
  renderTransHistory();
}

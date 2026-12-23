import { Capacitor } from '@capacitor/core';
import * as XLSX from 'xlsx';

function sanitizeFilename(name, ext) {
  const base = String(name || '学财助手导出')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'export';
  return base.toLowerCase().endsWith('.' + ext) ? base : `${base}.${ext}`;
}

export function uint8ToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// 从 Markdown 文本中自动提取表格或结构化行，方便一键把任意 AI 回复转成高质量 Excel
export function extractStructuredRowsFromMarkdown(mdText) {
  const lines = String(mdText || '').split(/\r?\n/);
  const tables = [];
  let curTable = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (/^\|.+\|$/.test(t)) {
      const cells = t.slice(1, -1).split('|').map(c => c.trim());
      if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue; // separator row
      curTable.push(cells);
    } else if (curTable.length) {
      if (curTable.length >= 2) tables.push(curTable);
      curTable = [];
    }
  }
  if (curTable.length >= 2) tables.push(curTable);
  if (tables.length) {
    return tables.map((rows, idx) => ({ name: tables.length === 1 ? '数据表' : `表格${idx + 1}`, rows }));
  }

  // 若无 Markdown 表格，按标题/要点整理成两列表格
  const rows = [['分类 / 要点', '详细内容']];
  let section = '正文';
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    const h = t.match(/^#{1,6}\s+(.+)/);
    if (h) { section = h[1].replace(/\*\*/g, '').trim(); continue; }
    const kv = t.match(/^[-*•\d.)]+\s*([^：:]{1,24})[：:]\s*(.+)/);
    if (kv) {
      rows.push([kv[1].replace(/\*\*/g, '').trim(), kv[2].replace(/\*\*/g, '').trim()]);
    } else {
      rows.push([section, t.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim()]);
    }
  }
  return [{ name: '整理内容', rows }];
}

// 生成 100% 标准的微软 Excel / WPS .xlsx 二进制字节流
export function buildExcelWorkbookBytes({ title = '数据表', sheets = null, rows = null, content = '' }) {
  const wb = XLSX.utils.book_new();
  let targetSheets = [];

  if (Array.isArray(sheets) && sheets.length) {
    targetSheets = sheets.map((s, idx) => {
      const sheetName = String(s.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
      let aoa = [];
      if (Array.isArray(s.columns) && s.columns.length) aoa.push(s.columns);
      if (Array.isArray(s.rows)) {
        s.rows.forEach(r => {
          if (Array.isArray(r)) aoa.push(r);
          else if (r && typeof r === 'object') {
            if (!aoa.length) aoa.push(Object.keys(r));
            const keys = Array.isArray(s.columns) && s.columns.length ? s.columns : aoa[0];
            aoa.push(keys.map(k => r[k] ?? ''));
          }
        });
      }
      return { name: sheetName, rows: aoa.length ? aoa : [['内容'], ['空']] };
    });
  } else if (Array.isArray(rows) && rows.length) {
    const aoa = rows.map(r => (Array.isArray(r) ? r : (r && typeof r === 'object' ? Object.values(r) : [String(r)])));
    targetSheets = [{ name: String(title).replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet1', rows: aoa }];
  } else {
    targetSheets = extractStructuredRowsFromMarkdown(content);
  }

  targetSheets.forEach((sh, idx) => {
    const ws = XLSX.utils.aoa_to_sheet(sh.rows);
    // 自动计算中文友好列宽
    const colWidths = [];
    sh.rows.forEach(row => {
      row.forEach((cell, cIdx) => {
        const str = String(cell ?? '');
        let w = 0;
        for (const ch of str) w += ch.charCodeAt(0) > 127 ? 2 : 1;
        colWidths[cIdx] = Math.min(54, Math.max(colWidths[cIdx] || 10, w + 3));
      });
    });
    ws['!cols'] = colWidths.map(wch => ({ wch }));
    const safeName = (sh.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Uint8Array(out);
}

// 将多张 JPEG 页面图片打包为标准多页 PDF 1.4 二进制文件（零外挂字体，中英文/表格/符号 100% 清晰无乱码）
export function assembleJpegPagesToPdfBytes(jpegPages) {
  // jpegPages: Array<{ bytes: Uint8Array, widthPx: number, heightPx: number }>
  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [0]; // 1-indexed object offsets

  const pushStr = (s) => {
    const b = encoder.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Object layout:
  // 1 = Catalog, 2 = Pages
  // For each page i (0..N-1):
  //   imgObj  = 3 + i*3
  //   contObj = 4 + i*3
  //   pageObj = 5 + i*3
  const pageCount = jpegPages.length;
  const pageIds = [];
  for (let i = 0; i < pageCount; i++) pageIds.push(5 + i * 3);

  // Obj 1: Catalog
  offsets[1] = offset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets[2] = offset;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`);

  const A4_W = 595.28;
  const A4_H = 841.89;

  for (let i = 0; i < pageCount; i++) {
    const pg = jpegPages[i];
    const imgObj = 3 + i * 3;
    const contObj = 4 + i * 3;
    const pageObj = 5 + i * 3;

    // Image XObject
    offsets[imgObj] = offset;
    pushStr(
      `${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.widthPx} /Height ${pg.heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`
    );
    pushBytes(pg.bytes);
    pushStr('\nendstream\nendobj\n');

    // Page Content Stream
    const drawCmd = `q ${A4_W.toFixed(2)} 0 0 ${A4_H.toFixed(2)} 0 0 cm /Im0 Do Q\n`;
    const drawBytes = encoder.encode(drawCmd);
    offsets[contObj] = offset;
    pushStr(`${contObj} 0 obj\n<< /Length ${drawBytes.length} >>\nstream\n`);
    pushBytes(drawBytes);
    pushStr('endstream\nendobj\n');

    // Page Object
    offsets[pageObj] = offset;
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${contObj} 0 R >>\nendobj\n`
    );
  }

  const totalObjs = 2 + pageCount * 3;
  const xrefPos = offset;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(String(offsets[id]).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const totalLen = chunks.reduce((s, b) => s + b.length, 0);
  const finalBuf = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) { finalBuf.set(c, pos); pos += c.length; }
  return finalBuf;
}

function dataUrlToBytes(dataUrl) {
  const b64 = String(dataUrl).split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// 渲染高分辨率中文排版 A4 Canvas 并输出标准多页 PDF 二进制
export function buildChinesePdfBytes({ title = '学财助手 Pro 报告', subtitle = '', content = '' }) {
  if (typeof document === 'undefined') {
    // 非浏览器环境（如纯 Node 单元测试）输出最小合法 PDF 文档
    const enc = new TextEncoder();
    const safeTitle = String(title).replace(/[^\x20-\x7E]/g, '?');
    const txt = `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>endobj\n4 0 obj<< /Length ${28 + safeTitle.length} >>stream\nBT /F1 16 Tf 50 780 Td (${safeTitle}) Tj ET\nendstream\nendobj\ntrailer<< /Root 1 0 R >>\n%%EOF\n`;
    return enc.encode(txt);
  }

  const W = 1240;
  const H = 1754;
  const marginX = 86;
  const maxW = W - marginX * 2;
  const fontStack = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, sans-serif';

  const pages = [];
  let canvas, ctx, y;

  const startNewPage = (isFirst) => {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    if (isFirst) {
      // 顶部精致主题横幅
      const grad = ctx.createLinearGradient(0, 0, W, 170);
      grad.addColorStop(0, '#4f46e5');
      grad.addColorStop(1, '#2563eb');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, 175);

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 44px ${fontStack}`;
      ctx.fillText(String(title || '学财助手 Pro 文档').slice(0, 34), marginX, 92);

      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.font = `22px ${fontStack}`;
      const sub = subtitle || `由 学财助手 Pro AI 小熊猫生成 · ${new Date().toLocaleString('zh-CN', { hour12: false })}`;
      ctx.fillText(sub, marginX, 140);
      y = 228;
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = `20px ${fontStack}`;
      ctx.fillText(String(title || '学财助手 Pro'), marginX, 62);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(marginX, 78); ctx.lineTo(W - marginX, 78); ctx.stroke();
      y = 120;
    }
    pages.push(canvas);
  };

  const ensureSpace = (needH) => {
    if (y + needH > H - 96) startNewPage(false);
  };

  const wrapAndDrawText = (text, font, color, lineHeight, indent = 0) => {
    ctx.font = font;
    ctx.fillStyle = color;
    const avail = maxW - indent;
    let line = '';
    for (const ch of String(text || '')) {
      const test = line + ch;
      if (ctx.measureText(test).width > avail && line.length > 0) {
        ensureSpace(lineHeight);
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(line, marginX + indent, y);
        y += lineHeight;
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) {
      ensureSpace(lineHeight);
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(line, marginX + indent, y);
      y += lineHeight;
    }
  };

  startNewPage(true);

  const lines = String(content || '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();

    if (!t) {
      y += 18;
      continue;
    }

    // Markdown 分隔线
    if (/^[-*_]{3,}$/.test(t)) {
      ensureSpace(26);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(marginX, y - 6); ctx.lineTo(W - marginX, y - 6); ctx.stroke();
      y += 22;
      continue;
    }

    // Markdown 表格块
    if (/^\|.+\|$/.test(t)) {
      const tableRows = [];
      while (i < lines.length && /^\|.+\|$/.test(lines[i].trim())) {
        const cells = lines[i].trim().slice(1, -1).split('|').map(c => c.trim().replace(/\*\*/g, ''));
        if (!cells.every(c => /^:?-{2,}:?$/.test(c))) tableRows.push(cells);
        i++;
      }
      i--;
      if (tableRows.length) {
        const cols = Math.max(...tableRows.map(r => r.length), 1);
        const colW = maxW / cols;
        tableRows.forEach((row, rIdx) => {
          const rowH = 48;
          ensureSpace(rowH + 6);
          ctx.fillStyle = rIdx === 0 ? '#eef2ff' : (rIdx % 2 === 1 ? '#ffffff' : '#f8fafc');
          ctx.fillRect(marginX, y - 32, maxW, rowH);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(marginX, y - 32, maxW, rowH);
          row.forEach((cell, cIdx) => {
            const cx = marginX + cIdx * colW;
            if (cIdx > 0) {
              ctx.beginPath(); ctx.moveTo(cx, y - 32); ctx.lineTo(cx, y - 32 + rowH); ctx.stroke();
            }
            ctx.font = rIdx === 0 ? `bold 23px ${fontStack}` : `22px ${fontStack}`;
            ctx.fillStyle = rIdx === 0 ? '#3730a3' : '#1e293b';
            let txt = String(cell || '');
            while (txt.length > 1 && ctx.measureText(txt).width > colW - 18) txt = txt.slice(0, -1);
            ctx.fillText(txt, cx + 10, y);
          });
          y += rowH;
        });
        y += 18;
      }
      continue;
    }

    // 标题
    const hm = t.match(/^(#{1,4})\s+(.+)/);
    if (hm) {
      const lvl = hm[1].length;
      const clean = hm[2].replace(/\*\*/g, '').trim();
      y += lvl === 1 ? 18 : 12;
      ensureSpace(56);
      if (lvl <= 2) {
        ctx.fillStyle = '#4f46e5';
        ctx.fillRect(marginX, y - 28, 8, 34);
        wrapAndDrawText(clean, `bold ${lvl === 1 ? 34 : 30}px ${fontStack}`, '#1e1b4b', 46, 20);
      } else {
        wrapAndDrawText(clean, `bold 26px ${fontStack}`, '#334155', 40, 0);
      }
      y += 6;
      continue;
    }

    // 列表项
    const bm = t.match(/^([-*•]|\d+\.)\s+(.+)/);
    if (bm) {
      const prefix = /^\d/.test(bm[1]) ? bm[1] + ' ' : '• ';
      const clean = bm[2].replace(/\*\*/g, '');
      wrapAndDrawText(prefix + clean, `25px ${fontStack}`, '#1e293b', 40, 18);
      continue;
    }

    // 普通段落
    const clean = t.replace(/\*\*/g, '').replace(/`/g, '');
    wrapAndDrawText(clean, `25px ${fontStack}`, '#1e293b', 40, 0);
  }

  // 绘制页脚页码并编码 JPEG
  const totalPages = pages.length;
  const jpegPages = pages.map((pgCanvas, idx) => {
    const pCtx = pgCanvas.getContext('2d');
    pCtx.fillStyle = '#94a3b8';
    pCtx.font = `20px ${fontStack}`;
    const footer = `第 ${idx + 1} / ${totalPages} 页 · 学财助手 Pro`;
    const fw = pCtx.measureText(footer).width;
    pCtx.fillText(footer, (W - fw) / 2, H - 36);
    const dataUrl = pgCanvas.toDataURL('image/jpeg', 0.88);
    return { bytes: dataUrlToBytes(dataUrl), widthPx: W, heightPx: H };
  });

  return assembleJpegPagesToPdfBytes(jpegPages);
}

// 统一跨平台导出入口（Android 写入手机 Downloads + Desktop/Web 直接下载）
export async function exportAndSaveFile({
  format = 'pdf',
  filename = '',
  title = '学财助手导出文档',
  subtitle = '',
  content = '',
  sheets = null,
  rows = null,
  NativeTools = null
}) {
  const fmt = String(format || 'pdf').toLowerCase().replace(/^\./, '');
  let bytes, mime, finalName;

  if (fmt === 'xlsx' || fmt === 'excel') {
    bytes = buildExcelWorkbookBytes({ title, sheets, rows, content });
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    finalName = sanitizeFilename(filename || title, 'xlsx');
  } else if (fmt === 'csv') {
    const extracted = rows
      ? rows
      : (sheets?.[0]?.rows || extractStructuredRowsFromMarkdown(content)[0]?.rows || [[content]]);
    const csvBody = extracted.map(r => (Array.isArray(r) ? r : [r]).map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    bytes = new TextEncoder().encode('\uFEFF' + csvBody);
    mime = 'text/csv;charset=utf-8';
    finalName = sanitizeFilename(filename || title, 'csv');
  } else if (fmt === 'md' || fmt === 'txt') {
    bytes = new TextEncoder().encode(String(content || ''));
    mime = fmt === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    finalName = sanitizeFilename(filename || title, fmt);
  } else {
    bytes = buildChinesePdfBytes({ title, subtitle, content });
    mime = 'application/pdf';
    finalName = sanitizeFilename(filename || title, 'pdf');
  }

  if (Capacitor.isNativePlatform() && NativeTools?.saveExportFile) {
    const res = await NativeTools.saveExportFile({
      filename: finalName,
      base64: uint8ToBase64(bytes),
      mime
    });
    return { filename: finalName, size: bytes.length, savedPath: res?.path || `Downloads/StudyStockApp/${finalName}` };
  }

  if (typeof document !== 'undefined') {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return { filename: finalName, size: bytes.length, savedPath: finalName };
}

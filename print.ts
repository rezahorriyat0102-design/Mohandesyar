import { LOGO } from './brand';
/**
 * چاپ و ساخت PDF فارسی.
 *
 * چرا این روش؟ تولید PDF با کتابخانه‌های جاوااسکریپت نیاز به شکل‌دهی دستی حروف فارسی
 * (اتصال و راست‌به‌چپ) دارد و فونت باید به‌صورت base64 جاسازی شود. در مقابل، اگر
 * سند را به موتور چاپ خود مرورگر بسپاریم، شکل‌دهی فارسی بی‌نقص انجام می‌شود و
 * کاربر با «چاپ ← ذخیره به‌صورت PDF» فایل نهایی را می‌گیرد. روی آیفون هم همین مسیر
 * از Safari کار می‌کند (اشتراک‌گذاری ← Print ← Save to PDF).
 */

const PRINT_CSS = `
@font-face { font-family: 'Vazirmatn'; src: url('/fonts/Vazirmatn-Regular.woff2') format('woff2'); font-weight: 400; font-display: block; }
@font-face { font-family: 'Vazirmatn'; src: url('/fonts/Vazirmatn-Medium.woff2') format('woff2'); font-weight: 500; font-display: block; }
@font-face { font-family: 'Vazirmatn'; src: url('/fonts/Vazirmatn-Bold.woff2') format('woff2'); font-weight: 700; font-display: block; }

@page { size: A4; margin: 14mm 12mm 16mm; }

* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

html, body {
  margin: 0; padding: 0;
  font-family: 'Vazirmatn', Tahoma, sans-serif;
  direction: rtl; text-align: right;
  color: #111827; background: #fff;
  font-size: 10.5pt; line-height: 1.75;
}

.doc-head {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 12px; padding-bottom: 8px; margin-bottom: 10px;
  border-bottom: 2.5px solid #1e5f8e;
}
.doc-head .brand { display: flex; align-items: center; gap: 8px; }
.doc-head .logo {
  width: 44px; height: 44px; border-radius: 8px; background: #fff;
  object-fit: contain; flex: 0 0 auto;
}
.doc-head h1 { margin: 0; font-size: 14pt; color: #1e5f8e; }
.doc-head .sub { font-size: 8.5pt; color: #6b7280; margin-top: 1px; }
.doc-head .meta { font-size: 8.5pt; color: #374151; text-align: left; line-height: 1.9; }
.doc-head .meta b { color: #111827; }

h2.sec { font-size: 11pt; margin: 14px 0 6px; color: #1e5f8e; border-right: 3px solid #1e5f8e; padding-right: 7px; }

table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; font-size: 9pt; }
th, td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: middle; }
th { background: #eef4f9; color: #0f172a; font-weight: 700; font-size: 8.5pt; text-align: center; }
td.num { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
td.money { text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr.total td { background: #f1f5f9; font-weight: 700; }
thead { display: table-header-group; }
tr { page-break-inside: avoid; }

.kv { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 9pt; margin: 4px 0 8px; }
.kv div { min-width: 120px; }
.kv span { color: #6b7280; }

.box { border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 9px; margin: 6px 0 10px; font-size: 9.5pt; }
.box .t { font-size: 8.5pt; color: #6b7280; margin-bottom: 2px; }
.box p { margin: 0; white-space: pre-wrap; line-height: 1.85; }

.sig { display: flex; gap: 14px; margin-top: 22px; page-break-inside: avoid; }
.sig div { flex: 1; border: 1px solid #cbd5e1; border-radius: 5px; height: 62px; padding: 5px 7px; font-size: 8.5pt; color: #6b7280; }

.foot { margin-top: 14px; padding-top: 6px; border-top: 1px solid #e2e8f0; font-size: 7.5pt; color: #9ca3af; display: flex; justify-content: space-between; }

@media screen {
  body { background: #f1f5f9; padding: 18px; }
  .sheet { background: #fff; max-width: 210mm; margin: 0 auto; padding: 14mm 12mm; box-shadow: 0 4px 24px rgba(0,0,0,.12); border-radius: 4px; }
  .screen-bar { max-width: 210mm; margin: 0 auto 12px; display: flex; gap: 8px; justify-content: flex-end; }
  .screen-bar button {
    font-family: inherit; font-size: 10pt; padding: 9px 16px; border-radius: 8px; cursor: pointer;
    border: 1px solid #cbd5e1; background: #fff; color: #0f172a;
  }
  .screen-bar button.primary { background: #1e5f8e; border-color: #1e5f8e; color: #fff; font-weight: 700; }
}
@media print {
  .screen-bar { display: none !important; }
  .sheet { padding: 0; box-shadow: none; }
}
`;

export interface DocHead {
  title: string;
  subtitle?: string;
  projectName: string;
  projectMeta?: string[];
  docDate: string;
  docNo?: string;
}

/** سربرگ مشترک همه اسناد چاپی */
export function docHeader(h: DocHead): string {
  const meta = (h.projectMeta ?? []).filter(Boolean).map((m) => `<div>${m}</div>`).join('');
  return `
  <div class="doc-head">
    <div class="brand">
      <img class="logo" src="${LOGO}" alt="مهندسیار" />
      <div>
        <h1>${esc(h.title)}</h1>
        <div class="sub">مهندس‌یار — دستیار مهندسی عمران${h.subtitle ? ' · ' + esc(h.subtitle) : ''}</div>
      </div>
    </div>
    <div class="meta">
      <div><b>${esc(h.projectName)}</b></div>
      ${meta}
      <div>تاریخ: ${esc(h.docDate)}${h.docNo ? ' · شماره: ' + esc(h.docNo) : ''}</div>
    </div>
  </div>`;
}

export function esc(s: string | number | undefined | null): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** عدد فارسی با جداکننده هزارگان */
export function fa(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('fa-IR', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

export function docFooter(note = 'این سند به‌صورت خودکار توسط نرم‌افزار مهندس‌یار تولید شده است.'): string {
  return `<div class="foot"><span>${esc(note)}</span><span>مهندس‌یار</span></div>`;
}

/**
 * سند را در یک پیش‌نمایش تمام‌صفحه نشان می‌دهد و دکمهٔ چاپ می‌گذارد.
 *
 * چرا پیش‌نمایش و نه چاپ مستقیم؟ چون Safari آیفون پنجرهٔ جدید را بلاک می‌کند و
 * در حالت «افزودن به صفحهٔ اصلی» هم رفتار چاپ قابل پیش‌بینی نیست. با پیش‌نمایش،
 * کاربر اول سند را می‌بیند و اگر دکمهٔ چاپ کار نکرد، از منوی اشتراک‌گذاری
 * Safari گزینهٔ Print را می‌زند.
 */
export function openDocPreview(title: string, bodyHtml: string): void {
  document.getElementById('__doc_preview')?.remove();

  const root = document.createElement('div');
  root.id = '__doc_preview';
  root.setAttribute('dir', 'rtl');
  root.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:#e2e8f0;display:flex;flex-direction:column;';

  const bar = document.createElement('div');
  bar.style.cssText =
    'display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;' +
    'background:#0f172a;color:#fff;font-family:Vazirmatn,Tahoma,sans-serif;flex:0 0 auto;';

  const h = document.createElement('div');
  h.textContent = title;
  h.style.cssText = 'flex:1;font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

  const mkBtn = (label: string, primary: boolean) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      'font-family:inherit;font-size:13px;min-height:38px;padding:0 14px;border-radius:9px;cursor:pointer;' +
      (primary
        ? 'background:#1e5f8e;border:1px solid #2b7cb5;color:#fff;font-weight:700;'
        : 'background:transparent;border:1px solid #475569;color:#e2e8f0;');
    return b;
  };

  const printBtn = mkBtn('🖨 چاپ / ذخیره PDF', true);
  const closeBtn = mkBtn('بستن', false);

  const hint = document.createElement('div');
  hint.textContent = 'اگر پنجرهٔ چاپ باز نشد: در Safari دکمهٔ اشتراک‌گذاری ← Print ← Save to PDF';
  hint.style.cssText =
    'flex:0 0 auto;background:#fff7ed;color:#9a3412;font-family:Vazirmatn,Tahoma,sans-serif;' +
    'font-size:11px;line-height:1.8;padding:6px 12px;border-bottom:1px solid #fed7aa;text-align:center;';

  const frame = document.createElement('iframe');
  frame.title = title;
  frame.style.cssText = 'flex:1 1 auto;width:100%;border:0;background:#f1f5f9;';

  bar.append(h, printBtn, closeBtn);
  root.append(bar, hint, frame);
  document.body.append(root);
  document.body.style.overflow = 'hidden';

  const close = () => {
    root.remove();
    document.body.style.overflow = '';
  };
  closeBtn.addEventListener('click', close);

  const doc = frame.contentDocument;
  if (!doc) {
    close();
    throw new Error('ساخت سند چاپ ممکن نشد');
  }
  doc.open();
  doc.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(title)}</title><style>${PRINT_CSS}</style></head>
    <body><div class="sheet">${bodyHtml}</div></body></html>`);
  doc.close();

  printBtn.addEventListener('click', () => {
    const win = frame.contentWindow;
    if (!win) return;
    try {
      win.focus();
      win.print();
    } catch {
      hint.textContent = 'چاپ مستقیم ممکن نشد؛ از منوی اشتراک‌گذاری Safari گزینهٔ Print را بزنید.';
    }
  });
}

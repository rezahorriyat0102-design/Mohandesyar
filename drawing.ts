/**
 * مرحلهٔ ۶ — ورود نقشه به متره.
 *
 * محدودهٔ پشتیبانی (صادقانه):
 *  ✅ DXF متنی (ASCII/Binary نیست) — خوانده و متره می‌شود.
 *  ❌ DWG — فرمت بسته است؛ پیام «در اتوکد DXFOUT بزنید».
 *  ✅ PDF برداری — با pdf.js نمایش داده می‌شود و اندازه‌گیری با مقیاس کالیبره انجام می‌شود
 *     (متن و هندسه خوانده می‌شود؛ واحد ندارد و مقیاس را کاربر با اندازهٔ معلوم تعیین می‌کند).
 *  ❌ عکس/اسکن — هیچ اندازه‌ای قابل استخراج نیست.
 *
 * هیچ عددی حدس زده نمی‌شود: واحد نقشه اگر در فایل نبود از کاربر پرسیده می‌شود
 * و مقیاس انتخابی در ردیف‌های متره به‌عنوان مرجع نقشه ثبت می‌گردد.
 */
import { parseDxf, suggestTakeoff, detectLayerRole, decodeDxfBytes, type DxfSummary, type DxfUnit } from '../dxf';
export { decodeDxfBytes };
import type { FrameSystem } from './types';

export type DrawingKind = 'dxf' | 'dwg' | 'pdf' | 'image' | 'unknown';

export interface DrawingCheck {
  kind: DrawingKind;
  /** آیا قابل خواندن است */
  ok: boolean;
  /** پیام فارسی برای کاربر */
  message: string;
  /** راهنمای عملی */
  advice: string;
}

/** تشخیص نوع فایل از پسوند و ابتدای محتوا */
export function detectDrawingKind(name: string, head?: string): DrawingKind {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'dxf') return 'dxf';
  if (ext === 'dwg') return 'dwg';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'heic', 'tif', 'tiff', 'bmp'].includes(ext)) return 'image';
  if (head) {
    if (head.startsWith('%PDF')) return 'pdf';
    if (head.includes('AC10') || head.startsWith('AC10')) return 'dwg';
    if (head.includes('SECTION') || head.includes('ENTITIES')) return 'dxf';
  }
  return 'unknown';
}

export function drawingCheck(kind: DrawingKind): DrawingCheck {
  switch (kind) {
    case 'dxf':
      return {
        kind, ok: true,
        message: 'فایل DXF پذیرفته می‌شود.',
        advice: 'واحد نقشه از فایل خوانده می‌شود؛ اگر در فایل نبود، واحد را دستی انتخاب کنید.',
      };
    case 'dwg':
      return {
        kind, ok: false,
        message: 'فایل DWG قابل خواندن نیست.',
        advice: 'در اتوکد نقشه را باز کنید و DXFOUT بزنید (Save As → AutoCAD DXF)، سپس فایل DXF را بارگذاری کنید.',
      };
    case 'pdf':
      return {
        kind, ok: true,
        message: 'فایل PDF پذیرفته می‌شود (نمایش و اندازه‌گیری).',
        advice:
          'PDF واحد ندارد؛ برای متره، یک اندازهٔ معلوم روی نقشه را با ابزار «کالیبره» بکشید و طول واقعی آن را وارد کنید. PDF اسکن‌شده (تصویری) هندسه ندارد و فقط نمایش داده می‌شود.',
      };
    case 'image':
      return {
        kind, ok: false,
        message: 'عکس یا اسکن نقشه اندازه ندارد.',
        advice: 'از عکس نمی‌توان طول واقعی استخراج کرد. ابعاد را از روی نقشه در فرم فصل وارد کنید.',
      };
    default:
      return {
        kind, ok: false,
        message: 'نوع فایل شناسایی نشد.',
        advice: 'فرمت‌های پذیرفته‌شده: DXF و PDF.',
      };
  }
}

/* ---------- اتصال لایه‌های نقشه به فصل‌های متره ---------- */

/** نقش لایه → شناسهٔ فصل در هر سیستم */
const ROLE_CHAPTER: Record<string, { concrete: string; steel: string }> = {
  'خاکبرداری': { concrete: 'c01-excavation', steel: 's01-excavation' },
  'فونداسیون': { concrete: 'c03-isolated-footing', steel: 's03-footing' },
  'ستون': { concrete: 'c06-column-rect', steel: 's07-column' },
  'تیر': { concrete: 'c09-beam', steel: 's08-beam' },
  'سقف / دال': { concrete: 'c10-slab', steel: 's12-slab' },
  'دیوار': { concrete: 'c12-block-wall', steel: 's17-block-wall' },
  'اندود / نازک‌کاری': { concrete: 'c14-plaster', steel: 's19-plaster' },
  'کف‌سازی': { concrete: 'c15-tile', steel: 's20-tile' },
  'عایق‌کاری': { concrete: 'c16-waterproof', steel: 's21-waterproof' },
  'قالب‌بندی': { concrete: 'c17-formwork', steel: 's15-welding' },
  'محوطه / زمین': { concrete: 'c19-backfill', steel: 's01-excavation' },
};

export interface DrawingLink {
  layer: string;
  role: string;
  unit: string;
  /** مقدار خام از نقشه (به متر/مترمربع/مترمکعب/عدد) */
  quantity: number;
  /** فصل پیشنهادی */
  chapterId: string | null;
  /** نام فصل پیشنهادی برای نمایش */
  chapterName: string;
  hint: string;
  /** آیا کاربر پذیرفته است */
  accepted: boolean;
}

/** ساخت پیوند لایه‌ها به فصل‌ها برای یک سیستم سازه‌ای */
export function linkLayers(
  summary: DxfSummary,
  system: FrameSystem,
  chapters: { id: string; name: string }[],
): DrawingLink[] {
  const nameOf = new Map(chapters.map((c) => [c.id, c.name]));
  const out: DrawingLink[] = [];
  for (const t of suggestTakeoff(summary)) {
    const role = detectLayerRole(t.layer);
    const map = ROLE_CHAPTER[role.role];
    const id = map ? map[system] : null;
    const chapterId = id && nameOf.has(id) ? id : null;
    out.push({
      layer: t.layer,
      role: role.role,
      unit: t.unit,
      quantity: t.quantity,
      chapterId,
      chapterName: chapterId ? nameOf.get(chapterId)! : '—',
      hint: role.hint,
      accepted: chapterId !== null,
    });
  }
  return out;
}

/** جمع مقادیر پذیرفته‌شده به تفکیک واحد — برای نمایش خلاصهٔ نقشه */
export function acceptedTotals(links: DrawingLink[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of links) {
    if (!l.accepted) continue;
    out[l.unit] = (out[l.unit] ?? 0) + l.quantity;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 1000) / 1000;
  return out;
}

/** واحد نقشه اگر نامعلوم بود، از کاربر پرسیده می‌شود — هیچ پیش‌فرضی اعمال نمی‌شود */
export function needsUnit(summary: DxfSummary): boolean {
  return summary.unit === 'unknown';
}

/** آیا واحد تأییدپذیر نیست: نامعلوم است یا از هدر فایل خوانده نشده (انتخاب کاربر) */
export function unitIsGuessed(summary: DxfSummary): boolean {
  return summary.unit === 'unknown' || !summary.unitFromHeader;
}

/** کلید ذخیرهٔ واحد تأییدشدهٔ هر فایل در تنظیمات */
export function drawingUnitKey(fileName: string, size: number): string {
  return `metreUnit:${fileName}:${size}`;
}

/** واحد تأییدشدهٔ ذخیره‌شده برای این فایل (یا null) */
export function savedUnit(settings: { key: string; value: string }[], fileName: string, size: number): DxfUnit | null {
  const k = drawingUnitKey(fileName, size);
  const row = settings.find((s) => s.key === k);
  if (!row) return null;
  return row.value === 'mm' || row.value === 'cm' || row.value === 'm' || row.value === 'in' || row.value === 'ft' ? row.value : null;
}

/** متن مرجع نقشه که در ردیف متره ذخیره می‌شود */
export function drawingRefText(fileName: string, unit: DxfUnit, layer: string): string {
  const u = unit === 'unknown' ? 'واحد نامعلوم' : `واحد ${unit}`;
  return `${fileName} — لایهٔ «${layer}» — ${u}`;
}

/** هشدارهای نقشه به فارسی */
export function drawingWarnings(summary: DxfSummary, fileName: string): string[] {
  const w: string[] = [];
  if (summary.unit === 'unknown') {
    w.push('واحد نقشه در فایل ثبت نشده است؛ واحد را انتخاب و تأیید کنید وگرنه مقادیر نادرست می‌شوند.');
  } else if (!summary.unitFromHeader) {
    w.push(`واحد «${summary.unit}» انتخاب شماست (در هدر فایل نبود)؛ تا تأیید نکنید ثبت نمی‌شود.`);
  }
  if (!summary.extents) w.push('کادر محدودکننده پیدا نشد؛ ممکن است نقشه ناقص باشد.');
  if (summary.entities.length === 0) w.push('هیچ موجودیت هندسی در نقشه نیست.');
  if (summary.layers.length > 60) {
    w.push(`نقشه ${summary.layers.length} لایه دارد؛ فقط لایه‌های مرتبط پیشنهاد شده‌اند.`);
  }
  const unknown = summary.layers.filter((l) => detectLayerRole(l.layer).role === 'نامشخص').length;
  if (unknown > 0) w.push(`${unknown} لایه نامشخص است و پیشنهاد نشده؛ این لایه‌ها نامشان هیچ‌یک از واژه‌های شناخته‌شدهٔ نقش (تیر، ستون، دیوار، …) را ندارد. برای متره، نقش آن‌ها را دستی با «مترهٔ دستی» ثبت کنید.`);
  if (!fileName.toLowerCase().endsWith('.dxf')) w.push('نام فایل DXF نیست؛ مطمئن شوید فایل درست است.');
  return w;
}

/**
 * تجزیهٔ کامل یک فایل متنی نقشه.
 * اگر واحد در فایل نبود، حدس زده نمی‌شود (unit='unknown')؛ فقط واحد صریحِ تأییدشدهٔ
 * کاربر (پارامتر unit) اعمال و unitConfirmed=true می‌شود.
 */
export function readDrawing(
  text: string, name: string, unit?: DxfUnit,
): { summary: DxfSummary; warnings: string[]; unitConfirmed: boolean } {
  const summary = parseDxf(text, unit);
  // واحد از هدر فایل یا واحد ذخیره‌شدهٔ تأییدشدهٔ کاربر (که UI فقط بعد از دکمهٔ «تأیید» پاس می‌دهد) معتبر است
  const confirmed = !!summary.unitFromHeader || (!!unit && unit !== 'unknown' && summary.unit === unit);
  return { summary, warnings: drawingWarnings(summary, name), unitConfirmed: confirmed };
}

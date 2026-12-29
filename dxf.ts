/**
 * خواندن نقشهٔ DXF (ASCII) و استخراج هندسهٔ قابل متره.
 *
 * فقط به مرورگر وابسته نیست: ورودی یک رشتهٔ متنی DXF است و خروجی دادهٔ خالص.
 * پشتیبانی: LINE, LWPOLYLINE, POLYLINE/VERTEX, CIRCLE, ARC, ELLIPSE, HATCH (boundary),
 *           TEXT/MTEXT (برای تشخیص نام فضا و مقیاس)، INSERT (بلوک‌ها با تبدیل).
 *
 * واحد نقشه: مقدار $INSUNITS در هدر خوانده می‌شود و طول‌ها به متر تبدیل می‌شوند.
 */

export type DxfUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft' | 'unknown';

export interface DxfPoint { x: number; y: number }

export interface DxfEntity {
  type: string;
  layer: string;
  /** طول به متر (برای LINE، POLYLINE باز، ARC، CIRCLE محیط) */
  lengthM: number;
  /** مساحت محصور به مترمربع (برای POLYLINE بسته، CIRCLE، HATCH) */
  areaM2: number;
  /** متن، برای TEXT/MTEXT */
  text?: string;
  /** تعداد رأس */
  vertices: number;
  /** مختصات (متر) — برای جست‌وجوی متنی و ارجاع */
  points?: DxfPoint[];
}

export interface DxfLayerSummary {
  layer: string;
  count: number;
  lengthM: number;
  areaM2: number;
  types: Record<string, number>;
}

export interface DxfSummary {
  unit: DxfUnit;
  /** آیا واحد از هدر فایل خوانده شده (نه انتخاب کاربر) */
  unitFromHeader?: boolean;
  /** ضریب تبدیل واحد نقشه به متر */
  unitFactor: number;
  entities: DxfEntity[];
  layers: DxfLayerSummary[];
  /** کادر محدودکننده به متر */
  extents: { minX: number; minY: number; maxX: number; maxY: number } | null;
  /** متن‌های نقشه — برای تشخیص نام فضا و مقیاس */
  texts: string[];
  warnings: string[];
}

const UNIT_FACTOR: Record<string, number> = {
  mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048,
};

/** کدپیج‌های رایج DXF ($DWGCODEPAGE) → نام کدگذاری TextDecoder */
const CODEPAGES: Record<string, string> = {
  ANSI_1256: 'windows-1256', ANSI_1252: 'windows-1252', ANSI_1251: 'windows-1251',
  ANSI_1250: 'windows-1250', ANSI_1254: 'windows-1254', ANSI_874: 'windows-874',
  ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5',
  DOS_437: 'ibm866',
};

/**
 * رمزگشایی بایت‌های فایل DXF به رشته.
 * DXF نسخهٔ AC1021 به بعد UTF-8 است؛ نسخه‌های قدیمی‌تر کدپیج ANSI اعلام‌شده در
 * $DWGCODEPAGE را دارند (مثلاً ANSI_1256 برای فارسی/عربی). خواندن مستقیم با UTF-8
 * متن فارسی را خراب می‌کند، بنابراین اول UTF-8 سخت‌گیرانه آزمایش و در صورت شکست
 * کدپیج هدر اعمال می‌شود.
 */
export function decodeDxfBytes(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // ادامه: فایل UTF-8 معتبر نیست
  }
  let head = '';
  const n = Math.min(bytes.length, 20000);
  for (let i = 0; i < n; i++) head += String.fromCharCode(bytes[i]);
  const m = /\$DWGCODEPAGE\s*[\r\n]+\s*3\s*[\r\n]+\s*(ANSI_\d+|DOS_\d+)/i.exec(head);
  const cp = m ? CODEPAGES[m[1].toUpperCase()] : undefined;
  const order = [cp, 'windows-1256', 'windows-1252'].filter(Boolean) as string[];
  for (const enc of order) {
    try {
      return new TextDecoder(enc).decode(bytes);
    } catch {
      // کدگذاری در این مرورگر نیست؛ بعدی
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** کد INSUNITS در DXF → واحد */
const INSUNITS: Record<string, DxfUnit> = {
  '1': 'in', '2': 'ft', '4': 'mm', '5': 'cm', '6': 'm',
};

/**
 * تجزیهٔ متن DXF به جفت‌های (کد گروه، مقدار).
 * DXF ASCII ساختار «خط کد / خط مقدار» دارد.
 */
export function tokenizeDxf(src: string): { code: number; value: string }[] {
  const lines = src.split(/\r\n|\r|\n/);
  const out: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isFinite(code)) continue;
    out.push({ code, value: lines[i + 1].trim() });
  }
  return out;
}

/** جدا کردن بخش‌های اصلی فایل */
function splitSections(tokens: { code: number; value: string }[]) {
  const sections: Record<string, { code: number; value: string }[]> = {};
  let cur: string | null = null;
  let buf: { code: number; value: string }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.code === 0 && t.value === 'SECTION') {
      const name = tokens[i + 1]?.value ?? '';
      cur = name;
      buf = [];
      i++;
      continue;
    }
    if (t.code === 0 && t.value === 'ENDSEC') {
      if (cur) sections[cur] = buf;
      cur = null;
      buf = [];
      continue;
    }
    if (cur) buf.push(t);
  }
  return sections;
}

const num = (v: string | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** مساحت چندضلعی با فرمول گاوس (shoelace) */
export function polygonArea(pts: DxfPoint[]): number {
  if (pts.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** طول مسیر باز */
export function polylineLength(pts: DxfPoint[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return s;
}

/** تجزیهٔ یک موجودیت از روی کدهای گروهش */
function parseEntity(rec: { code: number; value: string }[], factor: number): DxfEntity | null {
  const type = rec[0]?.value ?? '';
  let layer = '0';
  let closed = false;
  let text = '';
  const xs: number[] = [];
  const ys: number[] = [];
  let r = 0, a1 = 0, a2 = 0;

  for (let i = 1; i < rec.length; i++) {
    const { code, value } = rec[i];
    // نکته: در LINE مقدار X دوم با کد ۱۱ و Y دوم با کد ۲۱ می‌آید
    if (code === 8) layer = value;
    else if (code === 10 || code === 11) xs.push(num(value));
    else if (code === 20 || code === 21) ys.push(num(value));
    else if (code === 70) closed = (Number(value) & 1) === 1;
    else if (code === 1) text = value;
    else if (code === 40) r = num(value);
    else if (code === 50) a1 = num(value);
    else if (code === 51) a2 = num(value);
  }

  if (type === 'CIRCLE' || type === 'ARC') {
    if (type === 'CIRCLE') {
      return {
        type, layer,
        lengthM: 2 * Math.PI * r * factor,
        areaM2: Math.PI * r * r * factor * factor,
        vertices: 0,
      };
    }
    let sweep = a2 - a1;
    if (sweep <= 0) sweep += 360;
    return {
      type, layer,
      lengthM: (sweep / 360) * 2 * Math.PI * r * factor,
      areaM2: 0,
      vertices: 0,
    };
  }

  if (type === 'TEXT' || type === 'MTEXT') {
    const p = xs.length ? [{ x: xs[0] * factor, y: (ys[0] ?? 0) * factor }] : undefined;
    return { type, layer, lengthM: 0, areaM2: 0, text, vertices: 0, points: p };
  }

  if (type === 'LINE') {
    const pts: DxfPoint[] = xs.map((x, i) => ({ x, y: ys[i] ?? 0 }));
    return {
      type, layer,
      lengthM: polylineLength(pts) * factor,
      areaM2: 0,
      vertices: pts.length,
      // نقاط LINE هم مثل LWPOLYLINE/TEXT با factor مقیاس می‌شوند (برای تشخیص خط راهنما)
      points: pts.map((q) => ({ x: q.x * factor, y: q.y * factor })),
    };
  }

  if (type === 'LWPOLYLINE' || type === 'POLYLINE' || type === 'SPLINE') {
    const n = Math.min(xs.length, ys.length);
    const pts: DxfPoint[] = [];
    for (let i = 0; i < n; i++) pts.push({ x: xs[i], y: ys[i] });
    const isClosed = closed || (pts.length > 2 &&
      Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-9);
    const len = polylineLength(pts) * factor;
    const area = isClosed ? polygonArea(pts) * factor * factor : 0;
    return { type, layer, lengthM: len, areaM2: area, vertices: pts.length, points: pts.map((q) => ({ x: q.x * factor, y: q.y * factor })) };
  }

  return null;
}

/** واحدهای قابل انتخاب برای تأیید دستی نقشه */
export const CANDIDATE_UNITS: DxfUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

/** یک گزینهٔ واحد: اندازهٔ نقشه اگر با این واحد خوانده شود (به متر) */
export interface UnitCandidate {
  unit: DxfUnit;
  factor: number;
  /** بزرگ‌ترین دهانهٔ نقشه (m) */
  spanM: number;
  /** کادر محدودکننده به متر */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** کادر محدودکنندهٔ مختصات خام (بدون ضریب واحد) */
export function bboxOf(records: { code: number; value: string }[][]) {
  let b: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const rec of records) {
    for (let i = 0; i < rec.length; i++) {
      if (rec[i].code === 10 || rec[i].code === 11) {
        const x = num(rec[i].value);
        const nxt = rec[i + 1];
        const y = num(nxt && (nxt.code === 20 || nxt.code === 21) ? nxt.value : '0');
        if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
        else {
          b.minX = Math.min(b.minX, x);
          b.minY = Math.min(b.minY, y);
          b.maxX = Math.max(b.maxX, x);
          b.maxY = Math.max(b.maxY, y);
        }
      }
    }
  }
  return b;
}

/** فهرست گزینه‌های واحد برای انتخاب کاربر — فقط مختصات خام را با هر ضریب مقیاس می‌دهد، هیچ واحدی انتخاب نمی‌شود */
export function unitCandidates(src: string): UnitCandidate[] {
  const sections = splitSections(tokenizeDxf(src));
  const entSection = sections['ENTITIES'] ?? [];
  const records: { code: number; value: string }[][] = [];
  let cur: { code: number; value: string }[] | null = null;
  const BLOCK_SKIP = new Set(['VERTEX', 'SEQEND', 'ATTRIB']);
  for (const t of entSection) {
    if (t.code === 0) {
      if (cur) records.push(cur);
      cur = BLOCK_SKIP.has(t.value) ? null : [t];
    } else if (cur) cur.push(t);
  }
  if (cur) records.push(cur);
  const b = bboxOf(records);
  if (!b) return [];
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return CANDIDATE_UNITS.map((unit) => {
    const factor = UNIT_FACTOR[unit];
    return {
      unit, factor,
      spanM: span * factor,
      minX: b.minX * factor, minY: b.minY * factor, maxX: b.maxX * factor, maxY: b.maxY * factor,
    };
  });
}

/** خواندن واحد از هدر ($INSUNITS). unitFromHeader فقط وقتی true است که واحد واقعاً در فایل نوشته شده باشد */
export function headerUnit(header: { code: number; value: string }[]): { unit: DxfUnit; unitFromHeader: boolean } {
  for (let i = 0; i < header.length - 1; i++) {
    if (header[i].code === 9 && header[i].value === '$INSUNITS') {
      const u = INSUNITS[header[i + 1].value];
      if (u && u !== 'unknown') return { unit: u, unitFromHeader: true };
      return { unit: 'unknown', unitFromHeader: false };
    }
  }
  return { unit: 'unknown', unitFromHeader: false };
}

/**
 * تجزیهٔ کامل یک فایل DXF.
 * @param src محتوای متنی فایل
 * @param overrideUnit اگر واحد نقشه اشتباه بود، کاربر می‌تواند دستی تعیین کند
 */
export function parseDxf(src: string, overrideUnit?: DxfUnit): DxfSummary {
  const warnings: string[] = [];
  if (!/^\s*0\s*\r?\n\s*SECTION/m.test(src) && !src.includes('SECTION')) {
    warnings.push('فایل شبیه DXF متنی نیست. اگر DWG است، ابتدا در اتوکد با DXFOUT به DXF تبدیل کنید.');
  }
  if (/^\s*AC10\d\d/m.test(src) && !src.includes('SECTION')) {
    warnings.push('این فایل DXF دودویی (Binary DXF) است؛ نسخهٔ متنی (ASCII) را ذخیره کنید.');
  }

  const tokens = tokenizeDxf(src);
  const sections = splitSections(tokens);

  // واحد از هدر — فقط اگر واقعاً در فایل نوشته شده باشد
  const { unit, unitFromHeader } = headerUnit(sections['HEADER'] ?? []);

  // موجودیت‌ها
  const entSection = sections['ENTITIES'] ?? [];
  const records: { code: number; value: string }[][] = [];
  let cur: { code: number; value: string }[] | null = null;
  const BLOCK_SKIP = new Set(['VERTEX', 'SEQEND', 'ATTRIB']);
  for (const t of entSection) {
    if (t.code === 0) {
      if (cur) records.push(cur);
      cur = BLOCK_SKIP.has(t.value) ? null : [t];
    } else if (cur) cur.push(t);
  }
  if (cur) records.push(cur);

  const factor0 = UNIT_FACTOR[unit] ?? 1;
  const entities: DxfEntity[] = [];
  for (const rec of records) {
    const e = parseEntity(rec, factor0);
    if (e) entities.push(e);
  }

  // محدوده، برای حدس واحد
  let extents: DxfSummary['extents'] = null;
  for (const rec of records) {
    for (let i = 0; i < rec.length; i++) {
      if (rec[i].code === 10 || rec[i].code === 11) {
        const x = num(rec[i].value);
        const nxt = rec[i + 1];
        const y = num(nxt && (nxt.code === 20 || nxt.code === 21) ? nxt.value : '0');
        if (!extents) extents = { minX: x, minY: y, maxX: x, maxY: y };
        else {
          extents.minX = Math.min(extents.minX, x);
          extents.minY = Math.min(extents.minY, y);
          extents.maxX = Math.max(extents.maxX, x);
          extents.maxY = Math.max(extents.maxY, y);
        }
      }
    }
  }

  // هیچ حدسی زده نمی‌شود: واحد فقط از هدر یا انتخاب صریح کاربر
  const finalUnit: DxfUnit = overrideUnit ?? unit;
  if (finalUnit === 'unknown') {
    warnings.push('واحد نقشه در فایل تعیین نشده است؛ واحد را انتخاب و تأیید کنید (حدس زده نمی‌شود).');
  }
  const factor = UNIT_FACTOR[finalUnit] ?? 1;

  // اگر ضریب عوض شد، دوباره محاسبه می‌کنیم
  let finalEntities = entities;
  if (factor !== factor0) {
    finalEntities = [];
    for (const rec of records) {
      const e = parseEntity(rec, factor);
      if (e) finalEntities.push(e);
    }
  }

  // خلاصهٔ لایه‌ها
  const layerMap = new Map<string, DxfLayerSummary>();
  for (const e of finalEntities) {
    const l = layerMap.get(e.layer) ?? { layer: e.layer, count: 0, lengthM: 0, areaM2: 0, types: {} };
    l.count++;
    l.lengthM += e.lengthM;
    l.areaM2 += e.areaM2;
    l.types[e.type] = (l.types[e.type] ?? 0) + 1;
    layerMap.set(e.layer, l);
  }
  const layers = [...layerMap.values()].sort((a, b) => b.areaM2 - a.areaM2 || b.lengthM - a.lengthM);

  const texts = finalEntities.filter((e) => e.text).map((e) => e.text!).filter(Boolean);

  if (finalEntities.length === 0) warnings.push('هیچ موجودیت هندسی در بخش ENTITIES پیدا نشد.');
  if (extents) {
    extents = {
      minX: extents.minX * factor, minY: extents.minY * factor,
      maxX: extents.maxX * factor, maxY: extents.maxY * factor,
    };
  }

  return {
    unit: finalUnit, unitFactor: factor, unitFromHeader: unitFromHeader && finalUnit === unit,
    entities: finalEntities, layers, extents, texts, warnings,
  };
}

/* ---------- تشخیص نوع کار از نام لایه ---------- */

export interface LayerRole {
  layer: string;
  role: string;
  unit: 'm' | 'm2' | 'm3' | 'count';
  /** ضخامت پیشنهادی به متر (برای تبدیل سطح به حجم) */
  thickness?: number;
  /** کد ردیف فهرست بها که معمولاً به این کار مربوط است */
  hint: string;
}

type RoleRule = { re: RegExp; role: string; unit: LayerRole['unit']; thickness?: number; hint: string; assignable?: boolean };

const ROLE_RULES: RoleRule[] = [
  { re: /دیوار|wall|جداکننده|پارتیشن|partition/i, role: 'دیوار', unit: 'm2', hint: '1101 / 1201 — دیوارچینی' },
  { re: /ستون|column|پیلار|pillar/i, role: 'ستون', unit: 'count', hint: '1203 — ستون' },
  { re: /تیر|beam|شاهتیر|girder/i, role: 'تیر', unit: 'm', hint: '1202 — تیر' },
  { re: /دال|slab|سقف|floor|roof/i, role: 'سقف / دال', unit: 'm2', thickness: 0.2, hint: '1204 — دال' },
  { re: /فونداسیون|پی|footing|foundation|شناژ|tie/i, role: 'فونداسیون', unit: 'm3', thickness: 0.5, hint: '1205 — فونداسیون' },
  { re: /آسفالت|asphalt/i, role: 'آسفالت', unit: 'm3', thickness: 0.05, hint: '2101 — آسفالت' },
  { re: /جدول|curb|kerb/i, role: 'جدول', unit: 'm', hint: '2103 — جدول‌گذاری' },
  { re: /عایق|waterproof|ایزوگام/i, role: 'عایق‌کاری', unit: 'm2', hint: '1207 — عایق' },
  { re: /اندود|نازک‌کاری|plaster|گچ|سیمانکاری/i, role: 'اندود / نازک‌کاری', unit: 'm2', hint: '1206 — اندود' },
  { re: /کف|floor|فرش|سنگ|کاشی|سرامیک|tile/i, role: 'کف‌سازی', unit: 'm2', hint: '1208 — کف‌سازی' },
  { re: /محوطه|yard|site|plot|زمین|land|قطعه/i, role: 'محوطه / زمین', unit: 'm2', hint: '2100 — محوطه‌سازی' },
  { re: /خاک|خاکبرداری|excavat|earth/i, role: 'خاکبرداری', unit: 'm3', thickness: 1, hint: '2102 — خاکبرداری' },
  { re: /لوله|pipe|کانال|duct/i, role: 'لوله / کانال', unit: 'm', hint: 'تأسیسات — لوله‌کشی' },
  { re: /نرده|rail|handrail|حفاظ/i, role: 'نرده', unit: 'm', hint: '1209 — نرده' },
  { re: /درب|پنجره|door|window|بازشو|opening/i, role: 'بازشو', unit: 'count', hint: '1210 — درب و پنجره' },
  { re: /میلگرد|rebar|آرماتور/i, role: 'میلگرد', unit: 'm', hint: '1200 — میلگرد' },
  { re: /قالب|formwork/i, role: 'قالب‌بندی', unit: 'm2', hint: '1200 — قالب‌بندی' },
];

/**
 * نام‌های لاتین/مخفف رایج نقشه‌های ایرانی (CAD) — با مرز واژه تا نام‌هایی مثل Layer123
 * یا نام‌های دلخواه با همان حروف تصادفی تطبیق نکنند.
 * هم‌راستا با commonRoleKind در dxf-map.ts.
 */
const LATIN_ROLE_RULES: RoleRule[] = [
  { re: /\b(col|colu?m?n|clm|pillar)([-_ ]?\d+)?\b/i, role: 'ستون', unit: 'count', hint: '1203 — ستون' },
  { re: /\b(beam|bm|fram(e)?|girder|tir)([-_ ]?\d+)?\b/i, role: 'تیر', unit: 'm', hint: '1202 — تیر' },
  { re: /\b(foot(ing)?|ftg|foundation)([-_ ]?\d+)?\b/i, role: 'فونداسیون', unit: 'm3', thickness: 0.5, hint: '1205 — فونداسیون' },
  { re: /\b(slab|wall|partition)([-_ ]?\d+)?\b/i, role: 'سقف / دال', unit: 'm2', thickness: 0.2, hint: '1204 — دال' },
  { re: /\b(axis|ax|axe|grid|gridlines?)([-_ ]?\d+)?\b/i, role: 'محور', unit: 'm', hint: '— محور/گرید (قابل انتساب به فصل نیست)', assignable: false },
  { re: /\b(dim|dims|dimension(s)?)([-_ ]?\d+)?\b/i, role: 'ابعاد', unit: 'm', hint: '— اندازه‌گذاری (قابل انتساب به فصل نیست)', assignable: false },
  { re: /\b(txt|txt[-_a-z0-9]*|text|text[-_a-z0-9]*|note|notes)([-_ ]?\d+)?\b/i, role: 'متن', unit: 'count', hint: '— یادداشت/متن (قابل انتساب به فصل نیست)', assignable: false },
  { re: /\b(hatch|hatches|poche|solid|hash)([-_ ]?\d+)?\b/i, role: 'پوشش / هاشور', unit: 'm2', hint: '— هاشور/پوشش (قابل انتساب به فصل نیست)', assignable: false },
  { re: /\b(joz|joz[-_a-z0-9]*|detail|details|kadr|frame_title|titleblock)([-_ ]?\d+)?\b/i, role: 'جزئیات / کادر', unit: 'm2', hint: '— جزئیات و کادر نقشه (قابل انتساب به فصل نیست)', assignable: false },
  { re: /^(0|defpoints)$/i, role: 'لایهٔ صفر', unit: 'm', hint: '— لایهٔ پیش‌فرض/تعریف‌نشده (قابل انتساب به فصل نیست)', assignable: false },
];

/** نام‌های فارسیِ غیرقابل‌انتساب (محور، ابعاد، متن، هاشور، جزئیات، کادر) */
const UNASSIGNABLE_FA = /^(محور|گرید|ابعاد|اندازه|اندازه‌گذاری|متن|نوشته|یادداشت|هاشور|پوشش|پوچه|جزئیات|کادر|دیفالت)/;


/** تشخیص نقش هر لایه از نامش؛ assignable=false یعنی لایه ماهیتاً قابل انتساب به فصل متره نیست */
export function detectLayerRole(layer: string): { role: string; unit: LayerRole['unit']; thickness?: number; hint: string; assignable: boolean } {
  for (const r of ROLE_RULES) {
    if (r.re.test(layer)) return { role: r.role, unit: r.unit, thickness: r.thickness, hint: r.hint, assignable: true };
  }
  for (const r of LATIN_ROLE_RULES) {
    if (r.re.test(layer)) return { role: r.role, unit: r.unit, thickness: r.thickness, hint: r.hint, assignable: r.assignable !== false };
  }
  if (UNASSIGNABLE_FA.test(layer)) {
    return { role: 'جزئیات / کادر', unit: 'm', hint: '— جزئیات و کادر نقشه (قابل انتساب به فصل نیست)', assignable: false };
  }
  return { role: 'نامشخص', unit: 'm', hint: '—', assignable: true };
}

/** پیشنهاد متره از خلاصهٔ لایه‌ها */
export interface LayerTakeoff {
  layer: string;
  role: string;
  unit: LayerRole['unit'];
  quantity: number;
  hint: string;
}

export function suggestTakeoff(summary: DxfSummary): LayerTakeoff[] {
  const out: LayerTakeoff[] = [];
  for (const l of summary.layers) {
    const d = detectLayerRole(l.layer);
    // لایه‌های محور/ابعاد/متن/هاشور/جزئیات ماهیتاً متره‌پذیر نیستند و پیشنهاد نمی‌شوند
    if (!d.assignable) continue;
    let qty = 0;
    if (d.unit === 'm2') qty = l.areaM2 > 0 ? l.areaM2 : l.lengthM;
    else if (d.unit === 'm3') qty = (l.areaM2 > 0 ? l.areaM2 : l.lengthM) * (d.thickness ?? 1);
    else if (d.unit === 'm') qty = l.lengthM;
    else qty = l.count;
    if (qty <= 0) continue;
    out.push({ layer: l.layer, role: d.role, unit: d.unit, quantity: Math.round(qty * 1000) / 1000, hint: d.hint });
  }
  return out.sort((a, b) => b.quantity - a.quantity);
}

/* ---------- جست‌وجوی متنی روی نقشه ---------- */

export interface TextHit {
  text: string;
  layer: string;
  type: string;
  /** مختصات نقطهٔ متن به متر */
  at: DxfPoint | null;
  /** فاصله تا نزدیک‌ترین خط/چندضلعی (متر) */
  nearestM: number | null;
}

/** نرمال‌سازی برای جست‌وجو: ی/ي، ک/ك، ارقام فارسی/عربی، اعراب، فاصلهٔ اضافه */
export function normText(s: string): string {
  return s
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function distToSeg(p: DxfPoint, a: DxfPoint, b: DxfPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * جست‌وجوی متنی روی متن‌های نقشه (TEXT/MTEXT) + نزدیک‌ترین هندسه به هر متن.
 * فقط متنی که در DXF به‌صورت TEXT/MTEXT ذخیره شده قابل جست‌وجو است.
 */
export function searchTexts(summary: DxfSummary, query: string, limit = 50): TextHit[] {
  const q = normText(query);
  if (!q) return [];
  const geo = summary.entities.filter((e) => e.points && e.points.length > 0 && !e.text);
  const hits: TextHit[] = [];
  for (const e of summary.entities) {
    if (!e.text || !normText(e.text).includes(q)) continue;
    const at = e.points?.[0] ?? null;
    let nearestM: number | null = null;
    if (at) {
      for (const g of geo) {
        const pts = g.points!;
        if (pts.length === 1) {
          nearestM = Math.min(nearestM ?? Infinity, Math.hypot(at.x - pts[0].x, at.y - pts[0].y));
          continue;
        }
        for (let i = 0; i + 1 < pts.length; i++) {
          nearestM = Math.min(nearestM ?? Infinity, distToSeg(at, pts[i], pts[i + 1]));
        }
      }
      if (nearestM !== null && !Number.isFinite(nearestM)) nearestM = null;
    }
    hits.push({ text: e.text, layer: e.layer, type: e.type, at, nearestM });
    if (hits.length >= limit) break;
  }
  return hits.sort((a, b) => (a.nearestM ?? Infinity) - (b.nearestM ?? Infinity));
}

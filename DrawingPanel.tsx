import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { Field, Modal, useToast } from '../ui';
import { fmtFa } from '../../lib/calc/units';
import {
  detectDrawingKind, drawingCheck, linkLayers, acceptedTotals, needsUnit, unitIsGuessed,
  drawingRefText, readDrawing, drawingUnitKey, decodeDxfBytes, type DrawingLink,
} from '../../lib/metre/drawing';
import { unitCandidates, type DxfSummary, type DxfUnit } from '../../lib/dxf';
import { db } from '../../db/db';
import { UNIT_LABEL, type ChapterDef, type FrameSystem } from '../../lib/metre/types';
import type { PdfMeasureResult } from './PdfViewer';

// pdf.js سنگین است — فقط وقتی PDF باز شد دانلود می‌شود
const PdfViewer = lazy(() => import('./PdfViewer'));

const UNITS: { id: DxfUnit; label: string }[] = [
  { id: 'mm', label: 'میلی‌متر' },
  { id: 'cm', label: 'سانتی‌متر' },
  { id: 'm', label: 'متر' },
  { id: 'in', label: 'اینچ' },
  { id: 'ft', label: 'فوت' },
];

interface Props {
  system: FrameSystem;
  chapters: ChapterDef[];
  onClose: () => void;
  /** فصل انتخابی برای ثبت مقدار پیش‌فرض */
  onPick: (chapter: ChapterDef, preset: { input: Record<string, number | string>; drawingRef: string; location: string }) => void;
}

export default function DrawingPanel({ system, chapters, onClose, onPick }: Props) {
  const [fileName, setFileName] = useState('');
  const [text, setText] = useState('');
  /** واحدی که کاربر انتخاب کرده ولی هنوز «تأیید» نکرده — تا تأیید، ثبت ممکن نیست */
  const [pending, setPending] = useState<DxfUnit | ''>('');
  const [fileSize, setFileSize] = useState(0);
  const [links, setLinks] = useState<DrawingLink[]>([]);
  const [summary, setSummary] = useState<DxfSummary | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  /** واحدی که برای همین فایل ذخیره شده و خودکار اعمال شده (بعد از بارگذاری مجدد) */
  const [savedFor, setSavedFor] = useState<DxfUnit | ''>('');
  const [busy, setBusy] = useState(false);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfResult, setPdfResult] = useState<PdfMeasureResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const kind = useMemo(() => detectDrawingKind(fileName), [fileName]);
  const check = useMemo(() => drawingCheck(kind), [kind]);

  const parse = (src: string, name: string, u?: DxfUnit) => {
    const r = readDrawing(src, name, u);
    setSummary(r.summary);
    setWarnings(r.warnings);
    setConfirmed(r.unitConfirmed);
    setLinks(linkLayers(r.summary, system, chapters));
  };

  const candidates = useMemo(() => (text ? unitCandidates(text) : []), [text]);

  const pick = async (f: File | undefined | null) => {
    if (!f) return;
    setBusy(true);
    setFileName(f.name);
    setLinks([]);
    setSummary(null);
    setWarnings([]);
    setConfirmed(false);
    setPending('');
    setSavedFor('');
    setFileSize(f.size);
    setPdfFile(null);
    setPdfResult(null);
    try {
      const k = detectDrawingKind(f.name);
      if (k === 'pdf') {
        setText('');
        setPdfFile(f); // نمایشگر PDF (تنبل بارگذاری می‌شود)
        return;
      }
      if (k !== 'dxf') {
        setText('');
        toast(drawingCheck(k).message);
        return;
      }
      const src = decodeDxfBytes(await f.arrayBuffer());
      setText(src);
      // واحد ذخیره‌شدهٔ همین فایل (تأیید قبلی کاربر) خودکار اعمال می‌شود؛ وگرنه هیچ واحدی انتخاب نمی‌شود
      const saved = await db.settings.getSetting(drawingUnitKey(f.name, f.size));
      const su: DxfUnit | '' = saved === 'mm' || saved === 'cm' || saved === 'm' || saved === 'in' || saved === 'ft' ? saved : '';
      parse(src, f.name, su === '' ? undefined : su);
      setSavedFor(su);
    } catch (e: any) {
      toast('خواندن فایل ناموفق بود: ' + (e?.message ?? ''));
    } finally {
      setBusy(false);
    }
  };

  /** انتخاب واحد فقط پیش‌نمایش را با آن واحد نشان می‌دهد؛ ثبت تا «تأیید» قفل است */
  const previewUnit = (u: DxfUnit) => {
    setPending(u);
    if (text) parse(text, fileName, u);
  };

  /** تأیید صریح واحد برای این فایل: در تنظیمات ذخیره و ثبت باز می‌شود */
  const confirmUnit = async () => {
    if (pending === '' || !text) return;
    const u = pending;
    setPending('');
    parse(text, fileName, u);
    setConfirmed(true);
    setSavedFor(u);
    try {
      await db.settings.setSetting(drawingUnitKey(fileName, fileSize), u);
    } catch (e: any) {
      toast('ذخیرهٔ واحد ناموفق بود: ' + (e?.message ?? ''));
    }
  };

  const toggle = (layer: string) =>
    setLinks((ls) => ls.map((l) => (l.layer === layer ? { ...l, accepted: !l.accepted } : l)));

  const totals = useMemo(() => acceptedTotals(links), [links]);
  const accepted = links.filter((l) => l.accepted && l.chapterId);

  const send = (l: DrawingLink) => {
    const def = chapters.find((c) => c.id === l.chapterId);
    if (!def) return;
    // تا واحد تأیید نشده، هیچ مقداری به فرم فصل فرستاده نمی‌شود
    if (!confirmed || pending !== '' || unitIsGuessed(summary ?? ({ unit: 'unknown' } as DxfSummary))) {
      toast('واحد نقشه تأیید نشده است؛ ابتدا واحد را انتخاب و تأیید کنید.');
      return;
    }
    // مقدار نقشه به‌عنوان پیش‌فرض فیلد اصلی فصل (اگر واحدها یکی بود)
    const preset: Record<string, number | string> = {};
    const first = def.fields.find((f) => f.kind === 'number');
    const unitMatch = first?.unit === l.unit;
    if (first && unitMatch) preset[first.key] = l.quantity;
    onPick(def, {
      input: preset,
      drawingRef: drawingRefText(fileName, summary?.unit ?? 'unknown', l.layer),
      location: l.layer,
    });
  };

  return (
    <Modal
      title="ورود نقشه"
      onClose={onClose}
      footer={<button className="btn" onClick={onClose}>بستن</button>}
    >
      <div className="box" style={{ marginBottom: 12 }}>
        <b>چه فایلی پذیرفته می‌شود؟</b>
        <div className="hint" style={{ marginTop: 4 }}>
          ✅ DXF متنی — خوانده می‌شود و لایه‌ها به فصل‌ها وصل می‌شوند.<br />
          ✅ PDF — نمایش، زوم، جابه‌جایی، خواندن متن و اندازه‌گیری با مقیاس کالیبره.<br />
          ⚠️ PDF واحد ندارد؛ یک اندازهٔ معلوم را کالیبره کنید تا متره ممکن شود.<br />
          ❌ DWG — در اتوکد DXFOUT بزنید و DXF را بارگذاری کنید.<br />
          ❌ عکس — اندازهٔ واقعی قابل استخراج نیست؛ ابعاد را در فرم فصل وارد کنید.
        </div>
      </div>

      <Field label="فایل نقشه (DXF یا PDF)">
        <input
          ref={fileRef}
          type="file"
          accept=".dxf,.pdf,application/pdf"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </Field>

      {pdfFile && (
        <div className="box" style={{ marginBottom: 12 }}>
          <b>نمایش و اندازه‌گیری PDF</b>
          <div className="hint" style={{ marginTop: 4 }}>
            برای متره: دکمهٔ «کالیبرهٔ مقیاس» را بزنید، یک خط با اندازهٔ معلوم روی نقشه بکشید و طول واقعی آن را به متر بنویسید.
            تا کالیبره نشود، اندازه‌گیری غیرفعال است.
          </div>
          <Suspense fallback={<p className="hint">در حال آماده‌سازی نمایشگر PDF…</p>}>
            <PdfViewer file={pdfFile} onMeasure={(r) => { setPdfResult(r); toast('اندازه‌گیری آماده شد.'); }} />
          </Suspense>

          {pdfResult && (
            <div className="box" style={{ marginTop: 8, background: '#f0f9ff' }}>
              <b>ثبت در فرم فصل</b>
              <div className="hint" style={{ marginTop: 4 }}>{pdfResult.ref}</div>
              <div className="field-row" style={{ marginTop: 8 }}>
                {chapters.slice(0, 40).map((c) => (
                  <button
                    key={c.id}
                    className="btn"
                    onClick={() => {
                      const preset: Record<string, number | string> = {};
                      const first = c.fields.find((f) => f.kind === 'number');
                      if (first) {
                        if (pdfResult.areaM2 !== undefined && (first.unit === 'm2' || first.unit === 'مترمربع')) preset[first.key] = Number(pdfResult.areaM2.toFixed(3));
                        else if (pdfResult.lengthM !== undefined && (first.unit === 'm' || first.unit === 'متر')) preset[first.key] = Number(pdfResult.lengthM.toFixed(3));
                      }
                      onPick(c, { input: preset, drawingRef: pdfResult.ref, location: `صفحهٔ ${pdfResult.ref}` });
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {fileName && !check.ok && (
        <div className="box" style={{ borderColor: '#e0a800', background: '#fffbe6' }}>
          <b>{check.message}</b>
          <div className="hint" style={{ marginTop: 4 }}>{check.advice}</div>
        </div>
      )}

      {busy && <p className="hint">در حال خواندن نقشه…</p>}

      {summary && (
        <>
          <div className="kv">
            <div><span>فایل</span><b>{fileName}</b></div>
            <div><span>واحد نقشه</span><b>{summary.unit === 'unknown' ? 'نامعلوم' : summary.unit}</b></div>
            <div><span>لایه‌ها</span><b>{fmtFa(summary.layers.length)}</b></div>
            <div><span>موجودیت‌ها</span><b>{fmtFa(summary.entities.length)}</b></div>
          </div>

          {(needsUnit(summary) || unitIsGuessed(summary) || !confirmed) && (
            <div className="box" style={{ borderColor: '#e0a800', background: '#fffbe6' }}>
              <b>واحد نقشه تأیید نشده است</b>
              <div className="hint" style={{ marginTop: 4 }}>
                واحد در هدر فایل نوشته نشده و حدس زده نمی‌شود. یک واحد را انتخاب کنید، اندازه‌های نمونه را ببینید و اگر درست بود «تأیید» بزنید. تا تأیید، هیچ مقداری ثبت نمی‌شود.
              </div>
              <div className="field-row" style={{ marginTop: 8 }}>
                {UNITS.map((u) => (
                  <button
                    key={u.id}
                    className={'btn' + (pending === u.id ? ' btn-primary' : '')}
                    onClick={() => previewUnit(u.id)}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
              {candidates.length > 0 && (
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table>
                    <thead>
                      <tr><th>واحد</th><th>دهانهٔ نقشه (m)</th><th>کادر x (m)</th><th>کادر y (m)</th></tr>
                    </thead>
                    <tbody>
                      {candidates.map((c) => (
                        <tr key={c.unit} style={pending === c.unit ? { background: '#fff3cd' } : undefined}>
                          <td>{UNITS.find((u) => u.id === c.unit)?.label ?? c.unit}</td>
                          <td className="num">{fmtFa(Number(c.spanM.toFixed(3)))}</td>
                          <td className="num">{fmtFa(Number(c.minX.toFixed(2)))} … {fmtFa(Number(c.maxX.toFixed(2)))}</td>
                          <td className="num">{fmtFa(Number(c.minY.toFixed(2)))} … {fmtFa(Number(c.maxY.toFixed(2)))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {savedFor !== '' && pending === '' && (
                <div className="hint" style={{ marginTop: 6 }} data-status="unit-restored">
                  واحد تأییدشدهٔ قبلی برای این فایل («{UNITS.find((u) => u.id === savedFor)?.label ?? savedFor}») خودکار اعمال شد.
                </div>
              )}
              <div style={{ marginTop: 8 }}>
                <button className="btn btn-primary" disabled={pending === ''} onClick={() => void confirmUnit()}>
                  {pending === '' ? 'ابتدا یک واحد انتخاب کنید' : `تأیید واحد «${UNITS.find((u) => u.id === pending)?.label ?? pending}» برای این فایل`}
                </button>
              </div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="box">
              <b>هشدارها</b>
              <ul className="hint" style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
                {warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}

          {links.length === 0 ? (
            <p className="empty">لایهٔ قابل متره‌ای در این نقشه پیدا نشد.</p>
          ) : (
            <>
              <h3 className="sec">لایه‌ها و فصل پیشنهادی</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>لایه</th><th>نوع کار</th><th>مقدار</th><th>فصل پیشنهادی</th><th>ثبت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {links.map((l) => (
                      <tr key={l.layer}>
                        <td>{l.layer}</td>
                        <td>{l.role}<div className="hint">{l.hint}</div></td>
                        <td className="num">{fmtFa(l.quantity)} {UNIT_LABEL[l.unit as keyof typeof UNIT_LABEL] ?? l.unit}</td>
                        <td>{l.chapterName}</td>
                        <td>
                          {l.chapterId ? (
                            <span style={{ display: 'inline-flex', gap: 6 }}>
                              <input type="checkbox" checked={l.accepted} disabled={!confirmed || pending !== ''} onChange={() => toggle(l.layer)} />
                              <button className="btn" disabled={!confirmed || pending !== ''} onClick={() => send(l)}>فرم</button>
                            </span>
                          ) : (
                            <span className="badge badge-warn">بدون فصل</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="kv" style={{ marginTop: 10 }}>
                <div><span>لایه‌های انتخابی</span><b>{fmtFa(accepted.length)}</b></div>
                {Object.entries(totals).map(([u, v]) => (
                  <div key={u}><span>جمع {UNIT_LABEL[u as keyof typeof UNIT_LABEL] ?? u}</span><b>{fmtFa(v)}</b></div>
                ))}
              </div>
              <p className="hint">
                مقدار نقشه فقط پیش‌فرض فیلد فصل است؛ در فرم می‌بینید و تأیید می‌کنید.
                ضخامت‌ها و ابعادی که نقشه نمی‌دهد باید دستی وارد شوند.
              </p>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

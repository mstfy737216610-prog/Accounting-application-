import React, { useRef, useState } from 'react';
import { Download, FileText, Printer, Receipt, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ResolvedPrintHeader } from '../utils/erpHelpers';
import { triggerFileDownload } from '../utils/erpHelpers';

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  filename?: string;
  header: ResolvedPrintHeader;
  showLogo?: boolean;
  children: React.ReactNode;
}

export function PrintPreviewModal({
  open,
  onClose,
  title,
  filename = 'document-print.html',
  header,
  showLogo = true,
  children,
}: PrintPreviewModalProps) {
  const [paper, setPaper] = useState<'a4' | 'thermal'>('a4');
  const [zoom, setZoom] = useState<number>(100);
  const sheetRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  const handleDownloadHtml = () => {
    const inner = sheetRef.current?.innerHTML || '';
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: #fff; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
  th { background: #f1f5f9; }
  img { max-height: 72px; object-fit: contain; }
  @media print { body { padding: 0; } }
</style></head><body>${inner}</body></html>`;
    triggerFileDownload(filename, html, 'text/html;charset=utf-8');
  };

  const handlePrint = () => {
    const androidBridge = (
      window as unknown as { AlKahlaniAndroid?: { printPage?: () => void } }
    ).AlKahlaniAndroid;
    if (androidBridge && typeof androidBridge.printPage === 'function') {
      androidBridge.printPage();
      return;
    }
    window.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة قبل الطباعة — ${title}`}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex flex-col p-3 md:p-6 overflow-hidden"
    >
      {/* Toolbar */}
      <div className="no-print max-w-5xl w-full mx-auto bg-slate-900 text-white rounded-t-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border border-slate-700">
        <div className="flex items-center gap-2 text-xs md:text-sm font-display font-bold">
          <Printer className="w-4 h-4 text-emerald-400" />
          <span>معاينة قبل الطباعة — {title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Paper size switch */}
          <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
            <button
              type="button"
              onClick={() => setPaper('a4')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                paper === 'a4' ? 'bg-white text-slate-900 font-bold' : 'text-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>A4</span>
            </button>
            <button
              type="button"
              onClick={() => setPaper('thermal')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                paper === 'thermal' ? 'bg-white text-slate-900 font-bold' : 'text-slate-300'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>حراري 80mm</span>
            </button>
          </div>

          {/* Zoom */}
          <div className="inline-flex items-center gap-1 bg-slate-800 px-2 py-1 rounded-lg border border-slate-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(70, z - 15))}
              className="p-0.5 hover:text-emerald-300 cursor-pointer"
              aria-label="تصغير"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="num w-10 text-center font-mono">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(130, z + 15))}
              className="p-0.5 hover:text-emerald-300 cursor-pointer"
              aria-label="تكبير"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تحميل</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة الآن</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="max-w-5xl w-full mx-auto flex-1 bg-slate-200 dark:bg-slate-800 overflow-auto p-4 md:p-8 rounded-b-2xl border-x border-b border-slate-700 flex justify-center items-start">
        <div
          ref={sheetRef}
          style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top center' }}
          className={`bg-white text-slate-900 shadow-xl rounded-lg border border-slate-300 transition-all ${
            paper === 'thermal' ? 'w-[340px] p-4 text-[11px]' : 'w-full max-w-[800px] p-7 text-xs'
          }`}
        >
          {/* Official Per-Branch Header */}
          <div
            className={`pb-4 mb-4 border-b-2 border-brand-700 flex ${
              paper === 'thermal'
                ? 'flex-col items-center text-center gap-2'
                : 'items-center justify-between gap-4'
            }`}
          >
            <div className={`flex items-center gap-3 ${paper === 'thermal' ? 'flex-col' : ''}`}>
              {showLogo && header.logoUrl && (
                <img
                  src={header.logoUrl}
                  alt={header.companyName}
                  className={`${
                    paper === 'thermal' ? 'w-14 h-14' : 'w-16 h-16'
                  } rounded-xl object-cover border border-slate-200 bg-white shrink-0`}
                />
              )}
              <div>
                <h2 className={`${paper === 'thermal' ? 'text-sm' : 'text-lg'} font-display font-bold text-slate-900`}>
                  {header.companyName}
                </h2>
                {header.companyNameEn && (
                  <p dir="ltr" className={`text-[10px] font-mono text-slate-500 ${paper === 'thermal' ? 'text-center' : 'text-right'}`}>
                    {header.companyNameEn}
                  </p>
                )}
                {header.branchName && (
                  <div className="text-xs font-bold text-brand-700 mt-0.5">
                    {header.branchName}
                  </div>
                )}
                {header.subtitle && (
                  <div className="text-[10px] text-slate-500">{header.subtitle}</div>
                )}
              </div>
            </div>

            <div className={`${paper === 'thermal' ? 'text-center' : 'text-left'} text-[11px] text-slate-600 space-y-0.5`}>
              {header.phone && (
                <div className="num font-semibold text-slate-800">
                  هاتف: <span dir="ltr">{header.phone}</span>
                  {header.phoneSecondary ? (
                    <>
                      {' '}· <span dir="ltr">{header.phoneSecondary}</span>
                    </>
                  ) : null}
                </div>
              )}
              {header.address && <div>{header.address}</div>}
              {header.email && <div dir="ltr" className="font-mono text-[10px]">{header.email}</div>}
              {header.taxNumber && <div className="num text-[10px]">الرقم الضريبي: {header.taxNumber}</div>}
            </div>
          </div>

          {/* Document Body */}
          {children}

          {/* Official Footer */}
          {header.footerNote && (
            <div className="mt-6 pt-3 border-t border-slate-200 text-center text-[10px] text-slate-500">
              {header.footerNote}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

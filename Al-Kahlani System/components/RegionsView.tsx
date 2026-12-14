import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  Map,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Customer, Region } from '../types/accounting';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { filterByBranch, formatMoney } from '../utils/rules';
import {
  buildSmsUrl,
  buildWhatsAppUrl,
  filterRegionCustomers,
  formatTemplateMessage,
  getResolvedMessaging,
  hasPermission,
  triggerFileDownload,
  type RegionReportFilter,
} from '../utils/erpHelpers';
import { getVisibleCustomersForUser } from '../utils/rbacNumbering';

const MAPS_API_KEY =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_GOOGLE_MAPS_API_KEY) ||
  '';

/** Renders a crisp high-res SVG coordinate map plate pinning up to 6 customers with Name, Farm Name, Status & Balance */
function RegionMapPlateSvg({
  regionName,
  customers,
  plateIndex,
  totalPlates,
  symbol,
}: {
  regionName: string;
  customers: Array<Customer & { daysSincePayment: number | null }>;
  plateIndex: number;
  totalPlates: number;
  symbol: string;
}) {
  const pinned = customers.filter(
    (c) => c.location && Number.isFinite(c.location.lat) && Number.isFinite(c.location.lng)
  );
  const width = 920;
  const height = 430;
  const padX = 95;
  const padY = 65;

  const lats = pinned.map((c) => c.location!.lat);
  const lngs = pinned.map((c) => c.location!.lng);
  const minLat = lats.length ? Math.min(...lats) : 15.0;
  const maxLat = lats.length ? Math.max(...lats) : 15.6;
  const minLng = lngs.length ? Math.min(...lngs) : 43.8;
  const maxLng = lngs.length ? Math.max(...lngs) : 44.5;
  const latSpan = Math.max(0.04, (maxLat - minLat) * 1.35);
  const lngSpan = Math.max(0.04, (maxLng - minLng) * 1.35);
  const cLat = (minLat + maxLat) / 2;
  const cLng = (minLng + maxLng) / 2;

  const project = (lat: number, lng: number, idx: number) => {
    if (pinned.length === 1) {
      return { x: width / 2, y: height / 2 };
    }
    const nx = (lng - (cLng - lngSpan / 2)) / lngSpan;
    const ny = 1 - (lat - (cLat - latSpan / 2)) / latSpan;
    const x = padX + Math.min(0.95, Math.max(0.05, nx)) * (width - padX * 2);
    const y = padY + Math.min(0.92, Math.max(0.08, ny)) * (height - padY * 2);
    // Tiny stagger if two points overlap identically
    return { x: x + (idx % 2 === 0 ? 0 : 6), y: y + (idx % 3 === 0 ? 0 : -4) };
  };

  // Optional real Google Static Maps backdrop if API key is present
  const staticMapUrl = useMemo(() => {
    if (!MAPS_API_KEY || pinned.length === 0) return '';
    const markers = pinned
      .map((c, i) => {
        const color = c.isSuspended ? 'red' : c.balance > 0 ? 'orange' : 'green';
        return `markers=color:${color}|label:${i + 1}|${c.location!.lat},${c.location!.lng}`;
      })
      .join('&');
    return `https://maps.googleapis.com/maps/api/staticmap?size=920x430&scale=2&maptype=hybrid&language=ar&${markers}&key=${MAPS_API_KEY}`;
  }, [pinned]);

  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="border border-slate-300 rounded-xl overflow-hidden bg-slate-50">
      <div className="px-4 py-2 bg-slate-900 text-white text-xs flex items-center justify-between">
        <span className="font-semibold">
          لوحة الخارطة ({plateIndex + 1} من {totalPlates}) — منطقة: {regionName}
        </span>
        <span className="text-slate-300 num">
          {pinned.length} موقع GPS محدد من أصل {customers.length} عميل
        </span>
      </div>

      {staticMapUrl && !imgFailed ? (
        <div className="relative bg-slate-200">
          <img
            src={staticMapUrl}
            alt={`خارطة منطقة ${regionName}`}
            className="w-full h-[360px] object-cover block"
            onError={() => setImgFailed(true)}
          />
          <div className="absolute bottom-2 right-2 bg-slate-950/75 text-white text-[10px] px-2.5 py-1 rounded">
            صورة قمر صناعي حقيقية · الأرقام مطابقة لجدول العملاء أدناه
          </div>
        </div>
      ) : (
        <svg
          direction="ltr"
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block bg-[#eef5f0]"
          role="img"
          aria-label={`مخطط خارطة عملاء منطقة ${regionName}`}
        >
          {/* Subtle topographic grid */}
          {Array.from({ length: 10 }, (_, i) => (
            <line
              key={`vx-${i}`}
              x1={(width / 10) * i}
              y1={0}
              x2={(width / 10) * i}
              y2={height}
              stroke="#d5e4da"
              strokeWidth="1"
            />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line
              key={`hy-${i}`}
              x1={0}
              y1={(height / 6) * i}
              x2={width}
              y2={(height / 6) * i}
              stroke="#d5e4da"
              strokeWidth="1"
            />
          ))}
          {/* Decorative terrain contour rings */}
          <ellipse cx={width * 0.5} cy={height * 0.52} rx={320} ry={145} fill="none" stroke="#c3dacb" strokeDasharray="6 6" />
          <ellipse cx={width * 0.5} cy={height * 0.52} rx={190} ry={85} fill="none" stroke="#c3dacb" strokeDasharray="4 4" />

          {/* Connecting route dashed lines */}
          {pinned.length > 1 && (
            <polyline
              fill="none"
              stroke="#0f766e"
              strokeWidth="1.5"
              strokeDasharray="5 5"
              opacity="0.45"
              points={pinned
                .map((c, idx) => {
                  const p = project(c.location!.lat, c.location!.lng, idx);
                  return `${p.x},${p.y}`;
                })
                .join(' ')}
            />
          )}

          {/* Customer & Farm Pins */}
          {pinned.map((c, idx) => {
            const { x, y } = project(c.location!.lat, c.location!.lng, idx);
            const pinColor = c.isSuspended ? '#dc2626' : c.balance > 0 ? '#d97706' : '#059669';
            const cardW = 184;
            const cardH = 54;
            const preferredX = x + 16 + cardW <= width - 12 ? x + 16 : x - cardW - 16;
            const cardX = Math.max(12, Math.min(width - cardW - 12, preferredX));
            const cardY = Math.max(12, Math.min(height - cardH - 32, y - cardH / 2));
            return (
              <g key={c.id}>
                <circle cx={x} cy={y} r={18} fill={pinColor} opacity={0.18} />
                <circle cx={x} cy={y} r={11} fill={pinColor} stroke="#ffffff" strokeWidth={2.5} />
                <text
                  x={x}
                  y={y + 4}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="11"
                  fontWeight="700"
                >
                  {plateIndex * 6 + idx + 1}
                </text>
                <rect
                  x={cardX}
                  y={cardY}
                  width={cardW}
                  height={cardH}
                  rx={8}
                  fill="#ffffff"
                  stroke={pinColor}
                  strokeWidth={1.5}
                />
                <foreignObject x={cardX + 2} y={cardY + 2} width={cardW - 4} height={cardH - 4}>
                  <div
                    dir="rtl"
                    className="w-full h-full px-2 py-1 flex flex-col justify-center text-right leading-tight overflow-hidden"
                  >
                    <div className="text-[11px] font-bold text-slate-900 truncate">
                      {c.name}
                    </div>
                    <div className="text-[9.5px] text-slate-500 truncate mt-0.5">
                      {c.farmName || c.location?.label || 'مزرعة مسجلة'}
                    </div>
                    <div
                      className={`text-[9.5px] font-semibold truncate mt-0.5 num ${
                        c.isSuspended
                          ? 'text-red-600'
                          : c.balance > 0
                            ? 'text-amber-600'
                            : 'text-emerald-600'
                      }`}
                    >
                      {c.isSuspended ? 'موقوف · ' : ''}
                      {formatMoney(c.balance, symbol)}
                    </div>
                  </div>
                </foreignObject>
              </g>
            );
          })}

          {pinned.length === 0 && (
            <text x={width / 2} y={height / 2} textAnchor="middle" fontSize="14" fill="#64748b">
              لا توجد إحداثيات GPS محفوظة للعملاء في هذه اللوحة — يمكنك تحديد مواقعهم من شاشة الخريطة
            </text>
          )}

          {/* Compass & Scale Footer */}
          <text x={18} y={height - 12} textAnchor="start" fontSize="10" fill="#475569" fontFamily="monospace">
            N ↑ · LAT {cLat.toFixed(4)} / LNG {cLng.toFixed(4)}
          </text>
          <text x={width - 18} y={height - 12} textAnchor="end" fontSize="10" fill="#334155">
            أخضر: منتظم | برتقالي: مدين | أحمر: موقوف
          </text>
        </svg>
      )}
    </div>
  );
}

export function RegionsView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    saveRegion,
    deleteRegion,
    assignCustomersToRegion,
    logCustomerMessage,
    jumpToRecord,
    pushToast,
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegionId, setSelectedRegionId] = useState<string>('');
  const [reportFilter, setReportFilter] = useState<RegionReportFilter>('all');
  const [unpaidDays, setUnpaidDays] = useState<number>(60);

  // Add/Edit Region modal
  const [regionModalOpen, setRegionModalOpen] = useState(false);
  const [editingRegion, setEditingRegion] = useState<Region | null>(null);
  const [rName, setRName] = useState('');
  const [rCode, setRCode] = useState('');
  const [rSupervisor, setRSupervisor] = useState('');
  const [rDesc, setRDesc] = useState('');

  // Multi-select Assign Customers modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [pickedCustomerIds, setPickedCustomerIds] = useState<string[]>([]);

  // Printable Map PDF modal
  const [mapPdfOpen, setMapPdfOpen] = useState(false);

  const symbol = state.settings.currencySymbol;
  const logoSrc = state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;
  const canManageRegions = hasPermission(currentUser, 'canManageRegions');
  const canExport = hasPermission(currentUser, 'canExportReports');
  const canSend = hasPermission(currentUser, 'canSendMessages');
  const messaging = getResolvedMessaging(state.settings);

  const visibleRegions = useMemo(() => {
    if (!currentUser) return [];
    const base = filterByBranch(state.regions, activeBranchId, currentUser.role, currentUser.branchId);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.code || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q) ||
        (r.supervisor || '').toLowerCase().includes(q)
    );
  }, [state.regions, activeBranchId, currentUser, searchQuery]);

  const visibleCustomers = useMemo(() => {
    if (!currentUser) return [];
    return getVisibleCustomersForUser(
      filterByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
      currentUser,
      workingBranchId
    );
  }, [state.customers, activeBranchId, currentUser, workingBranchId]);

  // Handle deep-link to a specific region
  useEffect(() => {
    if (deepLink?.nav === 'regions' && deepLink.recordId) {
      setSelectedRegionId(deepLink.recordId);
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);

  // Default to first visible region (e.g. خداشة)
  useEffect(() => {
    if (visibleRegions.length > 0 && !visibleRegions.some((r) => r.id === selectedRegionId)) {
      setSelectedRegionId(visibleRegions[0].id);
    }
  }, [visibleRegions, selectedRegionId]);

  const activeRegion = visibleRegions.find((r) => r.id === selectedRegionId) || null;

  const regionCustomersAll = useMemo(() => {
    if (!activeRegion) return [];
    return filterRegionCustomers({
      customers: visibleCustomers,
      regionId: activeRegion.id,
      filter: 'all',
      unpaidDays,
      todayIso,
    });
  }, [activeRegion, visibleCustomers, unpaidDays, todayIso]);

  const regionCustomersFiltered = useMemo(() => {
    if (!activeRegion) return [];
    return filterRegionCustomers({
      customers: visibleCustomers,
      regionId: activeRegion.id,
      filter: reportFilter,
      unpaidDays,
      todayIso,
    });
  }, [activeRegion, visibleCustomers, reportFilter, unpaidDays, todayIso]);

  const suspendedCount = regionCustomersAll.filter((c) => c.isSuspended).length;
  const unpaidCount = filterRegionCustomers({
    customers: visibleCustomers,
    regionId: activeRegion?.id || '',
    filter: 'unpaid_period',
    unpaidDays,
    todayIso,
  }).length;
  const totalRegionDebt = regionCustomersAll.reduce((s, c) => s + c.balance, 0);

  const openNewRegion = () => {
    setEditingRegion(null);
    setRName('');
    setRCode(`R-${String(state.regions.length + 1).padStart(2, '0')}`);
    setRSupervisor(currentUser?.fullName || '');
    setRDesc('');
    setRegionModalOpen(true);
  };

  const openEditRegion = (r: Region) => {
    setEditingRegion(r);
    setRName(r.name);
    setRCode(r.code || '');
    setRSupervisor(r.supervisor || '');
    setRDesc(r.description || '');
    setRegionModalOpen(true);
  };

  const handleSaveRegion = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveRegion({
      id: editingRegion?.id,
      name: rName.trim(),
      code: rCode.trim(),
      supervisor: rSupervisor.trim(),
      description: rDesc.trim(),
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setRegionModalOpen(false);
  };

  const openAssignCustomers = () => {
    if (!activeRegion) return;
    setPickedCustomerIds(
      visibleCustomers.filter((c) => c.regionId === activeRegion.id).map((c) => c.id)
    );
    setAssignSearch('');
    setAssignModalOpen(true);
  };

  const togglePick = (cid: string) => {
    setPickedCustomerIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
    );
  };

  const handleSaveAssignment = () => {
    if (!activeRegion) return;
    const res = assignCustomersToRegion(activeRegion.id, pickedCustomerIds);
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setAssignModalOpen(false);
  };

  const exportCsvReport = (mode: RegionReportFilter) => {
    if (!activeRegion || !canExport) {
      pushToast('error', 'ليست لديك صلاحية تصدير التقارير.');
      return;
    }
    const rows = filterRegionCustomers({
      customers: visibleCustomers,
      regionId: activeRegion.id,
      filter: mode,
      unpaidDays,
      todayIso,
    });
    const label =
      mode === 'all'
        ? 'كامل'
        : mode === 'suspended'
        ? 'الموقفين'
        : `لم_يسددوا_خلال_${unpaidDays}_يوم`;
    const header = [
      'الكود',
      'اسم العميل',
      'اسم المزرعة',
      'الهاتف',
      'الحالة',
      'الرصيد الافتتاحي',
      'الرصيد الحالي',
      'آخر سداد',
      'أيام التأخير',
      'خط العرض',
      'خط الطول',
      'ملاحظات',
    ].join(',');
    const body = rows
      .map((c) =>
        [
          c.code,
          `"${c.name}"`,
          `"${c.farmName || ''}"`,
          c.phone,
          c.isSuspended ? 'موقوف' : 'نشط',
          c.openingBalance,
          c.balance,
          c.lastPaymentDate || 'لا يوجد',
          c.daysSincePayment ?? '',
          c.location?.lat ?? '',
          c.location?.lng ?? '',
          `"${(c.notes || '').replace(/"/g, "'")}"`,
        ].join(',')
      )
      .join('\n');
    triggerFileDownload(
      `تقرير_منطقة_${activeRegion.name}_${label}_${todayIso}.csv`,
      '\uFEFF' + header + '\n' + body,
      'text/csv;charset=utf-8;'
    );
    pushToast('success', `تم تنزيل تقرير (${label}) لمنطقة "${activeRegion.name}" (${rows.length} عميل).`);
  };

  const handleSendCustomerMsg = (c: Customer, channel: 'whatsapp' | 'sms') => {
    const body = formatTemplateMessage(messaging.overdueTemplate, {
      customer: c.name,
      balance: formatMoney(c.balance, symbol),
      company: state.settings.companyName,
      phone: state.settings.phone,
    });
    logCustomerMessage({
      customerId: c.id,
      customerName: c.name,
      phone: c.phone,
      channel,
      mode: 'manual',
      body,
    });
    const href = channel === 'whatsapp' ? buildWhatsAppUrl(c.phone, body) : buildSmsUrl(c.phone, body);
    const a = document.createElement('a');
    a.href = href;
    if (channel === 'whatsapp') {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.click();
    pushToast('info', `تم تجهيز رسالة ${channel === 'whatsapp' ? 'واتساب' : 'SMS'} إلى ${c.name}.`);
  };

  // Split customers into plates of 6 for multi-page Map PDF
  const mapPlates = useMemo(() => {
    const src = regionCustomersFiltered.length ? regionCustomersFiltered : regionCustomersAll;
    const chunks: Array<Array<Customer & { daysSincePayment: number | null }>> = [];
    for (let i = 0; i < src.length; i += 6) {
      chunks.push(src.slice(i, i + 6));
    }
    return chunks.length ? chunks : [[]];
  }, [regionCustomersFiltered, regionCustomersAll]);

  return (
    <div className="space-y-5">
      {/* Top Search & Action Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المنطقة (مثال: خداشة) لعرض جميع عملائها..."
            className="w-full h-10 pr-10 pl-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
          />
        </div>
        {canManageRegions && (
          <button
            type="button"
            onClick={openNewRegion}
            className="inline-flex items-center gap-1.5 h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل منطقة جديدة</span>
          </button>
        )}
      </div>

      {/* Main Split: Regions List + Active Region Detail & Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Regions Sidebar List */}
        <div className="lg:col-span-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-500 px-1">
            المناطق المسجلة ({visibleRegions.length})
          </div>
          {visibleRegions.map((r) => {
            const count = visibleCustomers.filter((c) => c.regionId === r.id).length;
            const debt = visibleCustomers
              .filter((c) => c.regionId === r.id)
              .reduce((s, c) => s + c.balance, 0);
            const active = r.id === selectedRegionId;
            return (
              <div
                key={r.id}
                onClick={() => setSelectedRegionId(r.id)}
                className={`p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-brand-50/70 dark:bg-emerald-950/40 border-brand-600 dark:border-emerald-500'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <MapPin className={`w-3.5 h-3.5 ${active ? 'text-brand-600' : 'text-slate-400'}`} />
                      <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                        {r.name}
                      </span>
                    </div>
                    {r.description && (
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">{r.description}</p>
                    )}
                  </div>
                  {canManageRegions && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditRegion(r);
                        }}
                        aria-label="تعديل المنطقة"
                        className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const res = deleteRegion(r.id);
                          if (!res.ok && res.error) pushToast('error', res.error);
                        }}
                        aria-label="حذف المنطقة"
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-600 dark:text-slate-300">
                    <strong className="num">{count}</strong> عميل ومزرعة
                  </span>
                  <span className="font-semibold num text-slate-900 dark:text-slate-100">
                    {formatMoney(debt, symbol)}
                  </span>
                </div>
              </div>
            );
          })}
          {visibleRegions.length === 0 && (
            <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center text-xs text-slate-400">
              لا توجد منطقة تطابق البحث "{searchQuery}".
            </div>
          )}
        </div>

        {/* Active Region Workspace */}
        <div className="lg:col-span-8 space-y-4">
          {activeRegion ? (
            <>
              {/* Region Header Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
                        منطقة {activeRegion.name}
                      </h2>
                      {activeRegion.code && (
                        <span className="text-xs font-mono text-slate-400">({activeRegion.code})</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {activeRegion.description || 'منطقة زراعية مسجلة'}
                      {activeRegion.supervisor ? ` · المشرف: ${activeRegion.supervisor}` : ''}
                    </p>
                  </div>
                  {canManageRegions && (
                    <button
                      type="button"
                      onClick={openAssignCustomers}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>ربط / تحديد عملاء المنطقة</span>
                    </button>
                  )}
                </div>

                {/* Stats strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">إجمالي العملاء</div>
                    <div className="text-lg font-bold num mt-0.5">{regionCustomersAll.length}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">إجمالي المديونية</div>
                    <div className="text-lg font-bold num mt-0.5">{formatMoney(totalRegionDebt, symbol)}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                    <div className="text-red-700 dark:text-red-400">العملاء الموقفين</div>
                    <div className="text-lg font-bold num text-red-700 dark:text-red-400 mt-0.5">
                      {suspendedCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                    <div className="text-amber-700 dark:text-amber-400">
                      لم يسددوا ≥ {unpaidDays} يوم
                    </div>
                    <div className="text-lg font-bold num text-amber-700 dark:text-amber-400 mt-0.5">
                      {unpaidCount}
                    </div>
                  </div>
                </div>

                {/* 4 Export / Report Buttons */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => exportCsvReport('all')}
                    className="inline-flex items-center gap-1.5 h-9 px-3 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg font-medium cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تنزيل تقرير كامل للعملاء</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCsvReport('suspended')}
                    className="inline-flex items-center gap-1.5 h-9 px-3 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg font-medium cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>تقرير العملاء الموقفين</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCsvReport('unpaid_period')}
                    className="inline-flex items-center gap-1.5 h-9 px-3 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg font-medium cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>لم يسددوا خلال ({unpaidDays} يوم)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapPdfOpen(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold cursor-pointer mr-auto"
                  >
                    <Map className="w-3.5 h-3.5" />
                    <span>تحميل PDF بالخارطة</span>
                  </button>
                </div>
              </div>

              {/* Filter Tabs + Days Control */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {[
                    { id: 'all' as const, label: `الكل (${regionCustomersAll.length})` },
                    { id: 'suspended' as const, label: `الموقفين (${suspendedCount})` },
                    { id: 'unpaid_period' as const, label: `المتأخرين (${unpaidCount})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setReportFilter(t.id)}
                      className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                        reportFilter === t.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span>فترة عدم السداد (أيام):</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={unpaidDays}
                    onChange={(e) => setUnpaidDays(Math.max(1, Number(e.target.value) || 30))}
                    className="w-20 h-8 px-2 text-center num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                  />
                </label>
              </div>

              {/* Customers Table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="text-right py-2.5 px-4 font-medium">العميل والمزرعة</th>
                        <th className="text-right py-2.5 px-3 font-medium">الهاتف</th>
                        <th className="text-center py-2.5 px-3 font-medium">الحالة</th>
                        <th className="text-right py-2.5 px-3 font-medium">آخر سداد</th>
                        <th className="text-left py-2.5 px-3 font-medium">الرصيد</th>
                        <th className="text-center py-2.5 px-3 font-medium">الموقع / تواصل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {regionCustomersFiltered.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {c.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {c.farmName || c.location?.label || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                            {c.phone}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {c.isSuspended ? (
                              <span className="text-[11px] font-semibold text-red-700 dark:text-red-400">
                                موقوف
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                نشط
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300 num">
                            {c.lastPaymentDate
                              ? `${c.lastPaymentDate} (${c.daysSincePayment} يوم)`
                              : 'لم يسدد'}
                          </td>
                          <td className="py-3 px-3 text-left font-bold num text-slate-900 dark:text-slate-100">
                            {formatMoney(c.balance, symbol)}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                title="عرض على الخريطة"
                                onClick={() => jumpToRecord({ nav: 'customer_map', recordId: c.id })}
                                className="p-1.5 text-slate-500 hover:text-brand-600 rounded cursor-pointer"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                              </button>
                              {canSend && (
                                <>
                                  <button
                                    type="button"
                                    title="إرسال واتساب"
                                    onClick={() => handleSendCustomerMsg(c, 'whatsapp')}
                                    className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="إرسال رسالة نصية SMS"
                                    onClick={() => handleSendCustomerMsg(c, 'sms')}
                                    className="p-1.5 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded cursor-pointer"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {regionCustomersFiltered.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-400">
                            لا يوجد عملاء ضمن هذا التصنيف في منطقة {activeRegion.name}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="p-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center text-xs text-slate-500">
              اختر منطقة من القائمة أو أضف منطقة جديدة لعرض العملاء والتقارير والخارطة.
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Region Modal */}
      {regionModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveRegion}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingRegion ? 'تعديل المنطقة' : 'تسجيل منطقة جديدة'}
              </h3>
              <button type="button" onClick={() => setRegionModalOpen(false)} className="p-1 text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block font-medium mb-1">اسم المنطقة *</label>
                <input
                  required
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="مثال: خداشة"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">الرمز</label>
                <input
                  value={rCode}
                  onChange={(e) => setRCode(e.target.value)}
                  placeholder="R-10"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">المشرف / المندوب المسؤول</label>
              <input
                value={rSupervisor}
                onChange={(e) => setRSupervisor(e.target.value)}
                placeholder="اسم المندوب المسؤول عن المنطقة"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">وصف المنطقة</label>
              <textarea
                rows={2}
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                placeholder="المحاصيل الرئيسية، الحدود، ملاحظات التوصيل..."
                className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRegionModalOpen(false)}
                className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                حفظ المنطقة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Assign Customers to Region Modal */}
      {assignModalOpen && activeRegion && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden text-xs shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-display font-bold">
                  تحديد عملاء منطقة: {activeRegion.name}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اختر العملاء المراد ربطهم بهذه المنطقة ثم اضغط حفظ ({pickedCustomerIds.length} محدد)
                </p>
              </div>
              <button type="button" onClick={() => setAssignModalOpen(false)} className="p-1 text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800">
              <input
                type="text"
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                placeholder="ابحث باسم العميل أو المزرعة أو الهاتف..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {visibleCustomers
                .filter((c) => {
                  const q = assignSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    c.name.toLowerCase().includes(q) ||
                    (c.farmName || '').toLowerCase().includes(q) ||
                    c.phone.includes(q)
                  );
                })
                .map((c) => {
                  const checked = pickedCustomerIds.includes(c.id);
                  const currentReg = state.regions.find((r) => r.id === c.regionId)?.name;
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center justify-between gap-3 px-5 py-3 cursor-pointer ${
                        checked ? 'bg-brand-50/60 dark:bg-emerald-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePick(c.id)}
                          className="w-4 h-4 accent-emerald-600 rounded"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {c.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {c.farmName || c.phone}
                            {currentReg && c.regionId !== activeRegion.id ? ` · حالياً في: ${currentReg}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="num font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                        {formatMoney(c.balance, symbol)}
                      </span>
                    </label>
                  );
                })}
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveAssignment}
                className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>حفظ ربط العملاء ({pickedCustomerIds.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Multi-Plate Map PDF Preview Modal */}
      {mapPdfOpen && activeRegion && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white text-slate-900 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print">
              <div className="flex items-center gap-2">
                <Map className="w-4 h-4 text-emerald-400" />
                <span className="font-display font-bold text-sm">
                  تقرير PDF بالخارطة — منطقة {activeRegion.name} ({mapPlates.length}{' '}
                  {mapPlates.length === 1 ? 'لوحة' : 'لوحات'})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / حفظ كـ PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const summaryHtml = document.getElementById('region-map-pdf-content')?.innerHTML || '';
                    triggerFileDownload(
                      `خارطة_منطقة_${activeRegion.name}_${todayIso}.html`,
                      `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>خارطة منطقة ${activeRegion.name}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:right}th{background:#f1f5f9}</style></head><body>${summaryHtml}</body></html>`,
                      'text/html;charset=utf-8'
                    );
                    pushToast('success', 'تم تنزيل ملف تقرير الخارطة الجاهز للطباعة PDF.');
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل ملف</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMapPdfOpen(false)}
                  className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div id="region-map-pdf-content" className="p-6 overflow-y-auto space-y-6 bg-white">
              {/* Official Branded Header */}
              <div className="flex items-center justify-between border-b-2 border-emerald-700 pb-4">
                {(() => {
                  const regBranch = state.branches.find((b) => b.id === activeRegion.branchId);
                  const brLogo = regBranch?.logoDataUrl || logoSrc;
                  const brPhone = regBranch?.phone || state.settings.phone;
                  const brPhone2 = regBranch?.phoneSecondary || state.settings.phoneSecondary;
                  return (
                    <div className="flex items-center gap-3">
                      <img
                        src={brLogo}
                        alt={regBranch?.name || state.settings.companyName}
                        className="w-14 h-14 rounded-xl object-contain border border-slate-200 p-1 bg-white"
                      />
                      <div>
                        <h2 className="text-lg font-display font-bold text-slate-900">
                          {state.settings.companyName}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {regBranch ? `${regBranch.name} · ` : ''}
                          {state.settings.companyNameEn}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5 flex items-center gap-1.5 num">
                          <Phone className="w-3 h-3 inline" />
                          <span dir="ltr">{brPhone}</span>
                          {brPhone2 ? (
                            <>
                              <span>/</span>
                              <span dir="ltr">{brPhone2}</span>
                            </>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  );
                })()}
                <div className="text-left text-xs space-y-0.5">
                  <div className="font-display font-bold text-base text-emerald-800">
                    كشف وخارطة عملاء منطقة: {activeRegion.name}
                  </div>
                  <div className="text-slate-500">تاريخ الإصدار: {todayIso}</div>
                  <div className="text-slate-600">
                    إجمالي العملاء: <strong>{regionCustomersAll.length}</strong> · المديونية:{' '}
                    <strong>{formatMoney(totalRegionDebt, symbol)}</strong>
                  </div>
                </div>
              </div>

              {/* Multi-plate Maps + Legend Tables */}
              {mapPlates.map((plateCustomers, pIdx) => (
                <div key={pIdx} className="space-y-3 break-inside-avoid">
                  <RegionMapPlateSvg
                    regionName={activeRegion.name}
                    customers={plateCustomers}
                    plateIndex={pIdx}
                    totalPlates={mapPlates.length}
                    symbol={symbol}
                  />
                  <table className="w-full text-xs border border-slate-300">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="py-2 px-2.5 border border-slate-300 text-center w-10">#</th>
                        <th className="py-2 px-3 border border-slate-300 text-right">اسم العميل</th>
                        <th className="py-2 px-3 border border-slate-300 text-right">اسم المزرعة / الموقع</th>
                        <th className="py-2 px-3 border border-slate-300 text-right">الهاتف</th>
                        <th className="py-2 px-3 border border-slate-300 text-center">الحالة</th>
                        <th className="py-2 px-3 border border-slate-300 text-left">الرصيد</th>
                        <th className="py-2 px-3 border border-slate-300 text-left">الإحداثيات GPS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plateCustomers.map((c, idx) => (
                        <tr key={c.id}>
                          <td className="py-2 px-2.5 border border-slate-300 text-center font-bold num">
                            {pIdx * 6 + idx + 1}
                          </td>
                          <td className="py-2 px-3 border border-slate-300 font-semibold">{c.name}</td>
                          <td className="py-2 px-3 border border-slate-300 text-slate-600">
                            {c.farmName || c.location?.label || '—'}
                          </td>
                          <td className="py-2 px-3 border border-slate-300 font-mono" dir="ltr">
                            {c.phone}
                          </td>
                          <td className="py-2 px-3 border border-slate-300 text-center">
                            {c.isSuspended ? 'موقوف' : 'نشط'}
                          </td>
                          <td className="py-2 px-3 border border-slate-300 text-left font-bold num">
                            {formatMoney(c.balance, symbol)}
                          </td>
                          <td className="py-2 px-3 border border-slate-300 text-left font-mono text-[10px]" dir="ltr">
                            {c.location ? `${c.location.lat.toFixed(4)}, ${c.location.lng.toFixed(4)}` : 'غير محدد'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

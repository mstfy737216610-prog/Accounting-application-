/// <reference types="google.maps" />
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Building2,
  Crosshair,
  ExternalLink,
  Layers,
  MapPin,
  MapPinOff,
  Maximize2,
  Plus,
  Radar,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Branch, Customer } from '../types/accounting';
import { daysBetween, formatMoney, scopeByBranch } from '../utils/rules';
import { getVisibleCustomersForUser } from '../utils/rbacNumbering';
import { KeylessYemenMap } from './KeylessYemenMap';

// Uses Google Maps JavaScript API when key is configured, otherwise falls back to keyless OpenStreetMap/Esri Yemen map
const MAPS_API_KEY =
  (typeof import.meta !== 'undefined'
    ? ((import.meta.env as Record<string, string | undefined> | undefined)?.VITE_GOOGLE_MAPS_API_KEY ?? '')
    : '') || '';
const YEMEN_CENTER = { lat: 14.85, lng: 43.95 };

const YEMEN_GOVERNORATES = [
  { id: 'all', label: 'كل الفروع', lat: 14.85, lng: 43.95, zoom: 7 },
  { id: 'sanaa', label: 'صنعاء', lat: 15.3694, lng: 44.191, zoom: 11 },
  { id: 'ibb', label: 'إب', lat: 13.9667, lng: 44.1667, zoom: 11 },
  { id: 'dhamar', label: 'ذمار', lat: 14.5426, lng: 44.4051, zoom: 11 },
  { id: 'hodeidah', label: 'الحديدة', lat: 14.7978, lng: 42.9545, zoom: 10 },
  { id: 'taiz', label: 'تعز', lat: 13.5795, lng: 44.0209, zoom: 11 },
  { id: 'amran', label: 'عمران', lat: 15.6594, lng: 43.9438, zoom: 11 },
  { id: 'aden', label: 'عدن', lat: 12.7855, lng: 45.0187, zoom: 11 },
  { id: 'hadramout', label: 'حضرموت', lat: 15.9329, lng: 48.7872, zoom: 9 },
  { id: 'marib', label: 'مأرب', lat: 15.4625, lng: 45.3258, zoom: 10 },
] as const;

type MapLayerMode = 'roadmap' | 'hybrid' | 'terrain';
type DebtFilter = 'all' | 'pinned' | 'unpinned' | 'overdue' | 'debt' | 'clear';
type PinTarget = { kind: 'customer'; id: string } | { kind: 'branch'; id: string } | null;

interface PlaceSuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  toPlace: () => google.maps.places.Place;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429')
  );
}

function PlacesSearchBox({
  onSelectLocation,
}: {
  onSelectLocation: (lat: number, lng: number, label: string, placeId?: string) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const map = useMap();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [open, setOpen] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedRef = useRef<string>('');
  const onSelectRef = useRef(onSelectLocation);
  onSelectRef.current = onSelectLocation;

  const trimmed = query.trim();

  useEffect(() => {
    if (!placesLib || trimmed.length < 2) {
      setSuggestions([]);
      setOpen(false);
      setErrorMsg('');
      return;
    }
    if (trimmed === lastFetchedRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          language: 'ar',
          includedRegionCodes: ['ye'],
        });
        if (cancelled) return;
        lastFetchedRef.current = trimmed;
        const list: PlaceSuggestionItem[] = (res?.suggestions ?? [])
          .map((s) => s.placePrediction)
          .filter((p): p is google.maps.places.PlacePrediction => Boolean(p))
          .map((p) => ({
            id: p.placeId,
            mainText: p.mainText?.text ?? p.text?.text ?? '',
            secondaryText: p.secondaryText?.text ?? '',
            toPlace: () => p.toPlace(),
          }));
        setSuggestions(list);
        setOpen(list.length > 0);
      } catch (err) {
        if (cancelled) return;
        lastFetchedRef.current = trimmed;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setErrorMsg('تم الوصول إلى حد البحث اليومي في خرائط جوجل.');
        } else {
          setErrorMsg('تعذر جلب نتائج البحث حالياً.');
        }
        setSuggestions([]);
        setOpen(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 380);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, trimmed]);

  const handlePick = async (item: PlaceSuggestionItem) => {
    setOpen(false);
    setQuery(item.mainText);
    try {
      const place = item.toPlace();
      await place.fetchFields({
        fields: ['location', 'displayName', 'formattedAddress', 'id'],
      });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (!loc) return;
      const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
      const label = place.displayName || place.formattedAddress || item.mainText;
      if (map) {
        map.panTo({ lat, lng });
        map.setZoom(13);
      }
      onSelectRef.current(lat, lng, label, place.id ?? item.id);
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setErrorMsg('تم الوصول إلى حد البحث اليومي في خرائط جوجل.');
      }
    }
  };

  return (
    <div className="relative flex-1 min-w-[220px]">
      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value.trim()) lastFetchedRef.current = '';
        }}
        onFocus={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        placeholder="ابحث عن موقع (مدينة، منطقة، مزرعة، شارع)..."
        className="w-full h-9 pr-9 pl-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
      />
      {loading && (
        <span className="absolute left-3 top-2.5 text-[10px] text-slate-400">جاري البحث...</span>
      )}
      {errorMsg && (
        <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">{errorMsg}</div>
      )}
      {open && suggestions.length > 0 && (
        <ul className="absolute z-30 right-0 left-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => handlePick(s)}
                className="w-full text-right px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <div className="font-medium text-slate-900 dark:text-slate-100">{s.mainText}</div>
                {s.secondaryText && (
                  <div className="text-[11px] text-slate-500 truncate">{s.secondaryText}</div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Draws actual Google Maps Circle coverage perimeters directly around each branch. */
function BranchCoverageCircles({
  branches,
  visible,
}: {
  branches: Branch[];
  visible: boolean;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !visible || typeof google === 'undefined' || !google.maps?.Circle) return;
    const circles: google.maps.Circle[] = [];
    for (const b of branches) {
      if (!b.location) continue;
      const radiusMeters = (b.coverageRadiusKm ?? 35) * 1000;
      const circle = new google.maps.Circle({
        map,
        center: { lat: b.location.lat, lng: b.location.lng },
        radius: radiusMeters,
        strokeColor: '#0F6A46',
        strokeOpacity: 0.65,
        strokeWeight: 1.75,
        fillColor: '#0F6A46',
        fillOpacity: 0.08,
        clickable: false,
      });
      circles.push(circle);
    }
    return () => {
      circles.forEach((c) => c.setMap(null));
    };
  }, [map, branches, visible]);

  return null;
}

function MapCameraController({
  focusCoords,
  fitSeq,
  points,
}: {
  focusCoords: { lat: number; lng: number; zoom?: number; seq: number } | null;
  fitSeq: number;
  points: Array<{ lat: number; lng: number }>;
}) {
  const map = useMap();
  const seq = focusCoords?.seq ?? 0;
  const lat = focusCoords?.lat;
  const lng = focusCoords?.lng;
  const zoom = focusCoords?.zoom ?? 12;

  useEffect(() => {
    if (!map || lat === undefined || lng === undefined || seq === 0) return;
    map.panTo({ lat, lng });
    map.setZoom(zoom);
  }, [map, lat, lng, zoom, seq]);

  useEffect(() => {
    if (!map || fitSeq === 0 || points.length === 0 || typeof google === 'undefined') return;
    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 60);
  }, [map, fitSeq, points]);

  return null;
}

export function CustomerMapView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    setActiveNav,
    updateCustomerLocation,
    updateBranchLocation,
    quickAddCustomerAtLocation,
    pushToast,
  } = useStore();

  const [listMode, setListMode] = useState<'customers' | 'branches'>('customers');
  const [customerQuickQuery, setCustomerQuickQuery] = useState('');
  const [customerQuickOpen, setCustomerQuickOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [debtFilter, setDebtFilter] = useState<DebtFilter>('all');
  const [mapType, setMapType] = useState<MapLayerMode>('hybrid');
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [activeGov, setActiveGov] = useState<string>('all');
  const [pinTarget, setPinTarget] = useState<PinTarget>(null);
  const [selectedInfo, setSelectedInfo] = useState<PinTarget>(null);
  const [clickedDraft, setClickedDraft] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [quickMode, setQuickMode] = useState<'new' | 'existing'>('new');
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickExistingCusId, setQuickExistingCusId] = useState('');
  const [focusCoords, setFocusCoords] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const [fitSeq, setFitSeq] = useState(0);
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [locatingGps, setLocatingGps] = useState(false);

  const symbol = state.settings.currencySymbol;
  const graceDays = state.settings.defaultGraceAlertDays || 60;

  useEffect(() => {
    if (deepLink?.nav === 'customer_map' && deepLink.recordId) {
      const target = state.customers.find((c) => c.id === deepLink.recordId);
      if (target) {
        setListMode('customers');
        setSearch(target.name);
        if (target.location) {
          setFocusCoords((prev) => ({
            lat: target.location!.lat,
            lng: target.location!.lng,
            zoom: 14,
            seq: (prev?.seq ?? 0) + 1,
          }));
          setSelectedInfo({ kind: 'customer', id: target.id });
        } else {
          setPinTarget({ kind: 'customer', id: target.id });
          pushToast('info', `اضغط على الخريطة لتثبيت موقع العميل "${target.name}".`);
        }
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, state.customers, pushToast]);

  const [useGoogleEngine, setUseGoogleEngine] = useState(false);

  useEffect(() => {
    const onQuotaOrAuthErr = () => setUseGoogleEngine(false);
    window.addEventListener('gmp-quota-exceeded', onQuotaOrAuthErr);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaOrAuthErr);
  }, []);

  const scopedCustomers = useMemo(
    () =>
      currentUser
        ? getVisibleCustomersForUser(
            scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
            currentUser,
            activeBranchId
          )
        : [],
    [state.customers, activeBranchId, currentUser]
  );

  const scopedRegions = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.regions, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.regions, activeBranchId, currentUser]
  );

  const visibleBranches = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return state.branches.filter((b) => b.id === currentUser.branchId);
    }
    if (activeBranchId === 'all') return state.branches;
    return state.branches.filter((b) => b.id === activeBranchId);
  }, [state.branches, currentUser, activeBranchId]);

  const enrichedCustomers = useMemo(() => {
    return scopedCustomers.map((c) => {
      const daysSince = c.lastPaymentDate ? daysBetween(c.lastPaymentDate, todayIso) : null;
      const isOverdue = c.balance > 0 && (daysSince === null || daysSince > graceDays);
      const regionName = state.regions.find((r) => r.id === c.regionId)?.name ?? '—';
      const branchName = state.branches.find((b) => b.id === c.branchId)?.name ?? '—';
      return { customer: c, daysSince, isOverdue, regionName, branchName };
    });
  }, [scopedCustomers, state.regions, state.branches, todayIso, graceDays]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedCustomers.filter(({ customer, isOverdue, regionName }) => {
      if (regionFilter !== 'all' && customer.regionId !== regionFilter) return false;
      if (debtFilter === 'pinned' && !customer.location) return false;
      if (debtFilter === 'unpinned' && customer.location) return false;
      if (debtFilter === 'overdue' && !isOverdue) return false;
      if (debtFilter === 'debt' && customer.balance <= 0) return false;
      if (debtFilter === 'clear' && customer.balance > 0) return false;
      if (!q) return true;
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.code.toLowerCase().includes(q) ||
        customer.phone.toLowerCase().includes(q) ||
        regionName.toLowerCase().includes(q)
      );
    });
  }, [enrichedCustomers, search, regionFilter, debtFilter]);

  const pinnedCustomers = useMemo(
    () => filteredCustomers.filter((x) => Boolean(x.customer.location)),
    [filteredCustomers]
  );
  const pinnedBranches = useMemo(
    () => visibleBranches.filter((b) => Boolean(b.location)),
    [visibleBranches]
  );

  const allPoints = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    pinnedBranches.forEach((b) => b.location && pts.push({ lat: b.location.lat, lng: b.location.lng }));
    pinnedCustomers.forEach((x) => x.customer.location && pts.push({ lat: x.customer.location.lat, lng: x.customer.location.lng }));
    return pts;
  }, [pinnedBranches, pinnedCustomers]);

  const stats = useMemo(() => {
    const total = enrichedCustomers.length;
    const pinned = enrichedCustomers.filter((x) => Boolean(x.customer.location)).length;
    const overduePinned = enrichedCustomers.filter((x) => x.isOverdue && x.customer.location).length;
    const totalPinnedDebt = enrichedCustomers
      .filter((x) => Boolean(x.customer.location))
      .reduce((s, x) => s + x.customer.balance, 0);
    return { total, pinned, overduePinned, totalPinnedDebt };
  }, [enrichedCustomers]);

  if (!currentUser) return null;

  const activePinCustomer: Customer | null =
    pinTarget?.kind === 'customer'
      ? state.customers.find((c) => c.id === pinTarget.id) ?? null
      : null;
  const activePinBranch: Branch | null =
    pinTarget?.kind === 'branch'
      ? state.branches.find((b) => b.id === pinTarget.id) ?? null
      : null;

  const savePinCoords = (lat: number, lng: number, label?: string, placeId?: string) => {
    if (!pinTarget) return;
    const geo = { lat, lng, label: label?.trim() || undefined, placeId, updatedAt: todayIso };
    if (pinTarget.kind === 'customer') {
      updateCustomerLocation(pinTarget.id, geo);
    } else {
      updateBranchLocation(pinTarget.id, geo);
    }
    setSelectedInfo(pinTarget);
    setPinTarget(null);
    setManualLat('');
    setManualLng('');
    setManualLabel('');
    setFocusCoords((prev) => ({ lat, lng, zoom: 13, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleUseMyGps = () => {
    if (!navigator.geolocation) {
      pushToast('warning', 'المتصفح الحالي لا يدعم خدمة تحديد الموقع GPS.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (pinTarget) {
          savePinCoords(lat, lng, 'موقع GPS حالي');
        } else {
          setFocusCoords((prev) => ({ lat, lng, zoom: 14, seq: (prev?.seq ?? 0) + 1 }));
          setClickedDraft({ lat, lng, label: 'موقع GPS الحالي' });
          pushToast('info', `تم تحديد موقعك الحالي (${lat}, ${lng}).`);
        }
      },
      () => {
        setLocatingGps(false);
        pushToast('warning', 'تعذر الحصول على إذن الموقع GPS — يمكنك النقر مباشرة في أي مكان على الخريطة التفاعلية.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleManualSave = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      pushToast('error', 'أدخل إحداثيات صحيحة (مثال: 15.3694, 44.1910).');
      return;
    }
    savePinCoords(lat, lng, manualLabel);
  };

  const handleQuickSaveFromMapClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clickedDraft) return;
    const geo = {
      lat: clickedDraft.lat,
      lng: clickedDraft.lng,
      label: clickedDraft.label || 'موقع محدد مباشرة على الخريطة',
      updatedAt: todayIso,
    };
    if (quickMode === 'new') {
      const res = quickAddCustomerAtLocation({
        name: quickName,
        phone: quickPhone,
        location: geo,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'يرجى إدخال اسم العميل.');
        return;
      }
      if (res.customer) {
        setSelectedInfo({ kind: 'customer', id: res.customer.id });
      }
    } else {
      const id = quickExistingCusId || scopedCustomers[0]?.id;
      if (!id) return;
      updateCustomerLocation(id, geo);
      setSelectedInfo({ kind: 'customer', id });
    }
    setClickedDraft(null);
    setQuickName('');
    setQuickPhone('');
  };

  const selectedCustomerEntry =
    selectedInfo?.kind === 'customer'
      ? enrichedCustomers.find((x) => x.customer.id === selectedInfo.id) ?? null
      : null;
  const selectedBranchEntry =
    selectedInfo?.kind === 'branch'
      ? visibleBranches.find((b) => b.id === selectedInfo.id) ?? null
      : null;

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">المزارع والعملاء على الخريطة</div>
          <div className="text-2xl font-bold num text-brand-700 dark:text-emerald-400 mt-1">
            {stats.pinned} <span className="text-sm font-normal text-slate-400">/ {stats.total}</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">الفروع المحددة على الخريطة</div>
          <div className="text-2xl font-bold num text-slate-800 dark:text-slate-100 mt-1">
            {pinnedBranches.length}{' '}
            <span className="text-sm font-normal text-slate-400">/ {visibleBranches.length}</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">مواقع متأخرة السداد (أحمر)</div>
          <div className="text-2xl font-bold num text-red-700 dark:text-red-400 mt-1">
            {stats.overduePinned}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">ذمم المواقع المثبتة</div>
          <div className="text-2xl font-bold num text-slate-900 dark:text-slate-100 mt-1">
            {formatMoney(stats.totalPinnedDebt, symbol)}
          </div>
        </div>
      </div>

      {/* Regions Quick-Jump Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 flex items-center gap-2 overflow-x-auto text-xs">
        <span className="text-slate-500 font-medium whitespace-nowrap shrink-0">
          اختصار المدن والمناطق:
        </span>
        {YEMEN_GOVERNORATES.map((gov) => (
          <button
            key={gov.id}
            type="button"
            onClick={() => {
              setActiveGov(gov.id);
              setFocusCoords((prev) => ({
                lat: gov.lat,
                lng: gov.lng,
                zoom: gov.zoom,
                seq: (prev?.seq ?? 0) + 1,
              }));
            }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeGov === gov.id
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {gov.label}
          </button>
        ))}
      </div>

      {/* Active Pinning Mode Banner */}
      {pinTarget && (
        <div className="bg-brand-50 dark:bg-emerald-950/40 border border-brand-200 dark:border-emerald-800 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-brand-900 dark:text-emerald-200 font-semibold">
              <MapPin className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
              <span>
                وضع تحديث الموقع لـ: {activePinCustomer?.name || activePinBranch?.name} — انقر في أي
                نقطة على الخريطة التفاعلية لحفظ الموقع فوراً، أو ابحث بالاسم، أو أدخل الإحداثيات.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPinTarget(null)}
              className="px-3 py-1 border border-brand-200 dark:border-emerald-700 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
          </div>
          <form onSubmit={handleManualSave} className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                خط العرض (Lat)
              </label>
              <input
                type="number"
                step="any"
                dir="ltr"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                placeholder="15.3694"
                className="w-32 h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                خط الطول (Lng)
              </label>
              <input
                type="number"
                step="any"
                dir="ltr"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                placeholder="44.1910"
                className="w-32 h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div className="flex-1 min-w-[160px]">
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                وصف الموقع / علامة مميزة
              </label>
              <input
                type="text"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
                placeholder="مثال: بني حشيش — جوار سوق العنب"
                className="w-full h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <button
              type="submit"
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded cursor-pointer whitespace-nowrap"
            >
              حفظ الإحداثيات
            </button>
          </form>
        </div>
      )}

      {/* Main Split Workspace: Interactive Google Map (8 cols) + Directory (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Directory List (4 cols) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[690px]">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setListMode('customers')}
                className={`flex-1 py-1.5 font-semibold rounded-md cursor-pointer ${
                  listMode === 'customers'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                العملاء ({scopedCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setListMode('branches')}
                className={`flex-1 py-1.5 font-semibold rounded-md cursor-pointer ${
                  listMode === 'branches'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                الفروع ({visibleBranches.length})
              </button>
            </div>

            {listMode === 'customers' && (
              <>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث باسم العميل أو الهاتف أو المنطقة..."
                  className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={regionFilter}
                    onChange={(e) => setRegionFilter(e.target.value)}
                    className="h-8 px-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px]"
                  >
                    <option value="all">كل المناطق الزراعية</option>
                    {scopedRegions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={debtFilter}
                    onChange={(e) => setDebtFilter(e.target.value as DebtFilter)}
                    className="h-8 px-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-[11px]"
                  >
                    <option value="all">كل الحالات</option>
                    <option value="pinned">محدد على الخريطة</option>
                    <option value="unpinned">غير محدد بعد</option>
                    <option value="overdue">متأخر بالسداد</option>
                    <option value="debt">عليه رصيد</option>
                    <option value="clear">رصيده صفر</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {listMode === 'customers' ? (
              filteredCustomers.length === 0 ? (
                <div className="p-8 text-center text-slate-400">لا يوجد عملاء مطابقون.</div>
              ) : (
                filteredCustomers.map(({ customer, isOverdue, regionName }) => {
                  const isPinning = pinTarget?.kind === 'customer' && pinTarget.id === customer.id;
                  const isSelected = selectedInfo?.kind === 'customer' && selectedInfo.id === customer.id;
                  const loc = customer.location;
                  return (
                    <div
                      key={customer.id}
                      className={`p-3.5 transition-colors ${
                        isPinning || isSelected
                          ? 'bg-brand-50/80 dark:bg-emerald-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (loc) {
                              setFocusCoords((prev) => ({
                                lat: loc.lat,
                                lng: loc.lng,
                                zoom: 13,
                                seq: (prev?.seq ?? 0) + 1,
                              }));
                              setSelectedInfo({ kind: 'customer', id: customer.id });
                            } else {
                              setPinTarget({ kind: 'customer', id: customer.id });
                            }
                          }}
                          className="text-right min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {customer.name}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {regionName} · <span className="num">{customer.phone}</span>
                          </div>
                          <div className="text-[11px] mt-1 num">
                            <span
                              className={
                                isOverdue
                                  ? 'text-red-700 dark:text-red-400 font-semibold'
                                  : customer.balance > 0
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {formatMoney(customer.balance, symbol)}
                            </span>
                            {isOverdue && (
                              <span className="text-red-600 dark:text-red-400"> · متأخر</span>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setPinTarget({ kind: 'customer', id: customer.id });
                              setManualLat(loc ? String(loc.lat) : '');
                              setManualLng(loc ? String(loc.lng) : '');
                              setManualLabel(loc?.label ?? '');
                            }}
                            title={loc ? 'تعديل الموقع' : 'تحديد الموقع على الخريطة'}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                              loc
                                ? 'text-brand-700 dark:text-emerald-400 hover:bg-brand-50 dark:hover:bg-emerald-950/50'
                                : 'bg-brand-600 hover:bg-brand-700 text-white'
                            }`}
                          >
                            <MapPin className="w-3 h-3" />
                            <span>{loc ? 'تعديل' : 'تحديد'}</span>
                          </button>
                          {loc && (
                            <button
                              type="button"
                              aria-label={`إزالة موقع ${customer.name}`}
                              onClick={() => updateCustomerLocation(customer.id, null)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {loc && (
                        <div className="mt-1.5 text-[10px] font-mono text-slate-400 truncate" dir="ltr">
                          {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
                        </div>
                      )}
                    </div>
                  );
                })
              )
            ) : (
              visibleBranches.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (b.location) {
                        setFocusCoords((prev) => ({
                          lat: b.location!.lat,
                          lng: b.location!.lng,
                          zoom: 12,
                          seq: (prev?.seq ?? 0) + 1,
                        }));
                        setSelectedInfo({ kind: 'branch', id: b.id });
                      } else {
                        setPinTarget({ kind: 'branch', id: b.id });
                      }
                    }}
                    className="text-right min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-brand-600" />
                      <span className="truncate">{b.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {b.city} · نطاق التغطية {b.coverageRadiusKm ?? 35} كم
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{b.address}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPinTarget({ kind: 'branch', id: b.id });
                      setManualLat(b.location ? String(b.location.lat) : '');
                      setManualLng(b.location ? String(b.location.lng) : '');
                      setManualLabel(b.location?.label ?? '');
                    }}
                    className="px-2 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {b.location ? 'تعديل' : 'تحديد'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Map Canvas Column (8 cols) */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {MAPS_API_KEY && (
            <div className="px-2.5 py-1 bg-[#edf4fc] dark:bg-slate-800/80 border-b border-[#b8cce2] dark:border-slate-700 flex items-center justify-between text-[11px]">
              <span className="text-[#154682] dark:text-sky-300 font-semibold">
                {useGoogleEngine ? 'المحرك النشط: خرائط جوجل' : 'المحرك النشط: الخريطة المفتوحة (بحث مباشر للأحياء والبقالات + أوفلاين بدون مفتاح)'}
              </span>
              <button
                type="button"
                onClick={() => setUseGoogleEngine((v) => !v)}
                className="erp-btn px-2 py-0.5 text-[10px] font-bold cursor-pointer"
              >
                {useGoogleEngine ? 'التبديل للخريطة المفتوحة' : 'تجربة خرائط جوجل'}
              </button>
            </div>
          )}
          {!MAPS_API_KEY || !useGoogleEngine ? (
            <KeylessYemenMap
              customers={scopedCustomers}
              branches={visibleBranches}
              pinTarget={pinTarget}
              onSetPinTarget={setPinTarget}
              onPinAtCoords={(lat, lng, label) => {
                if (!pinTarget) return;
                const geo = {
                  lat,
                  lng,
                  label: label || `إحداثيات ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
                  updatedAt: new Date().toISOString(),
                };
                if (pinTarget.kind === 'customer') {
                  updateCustomerLocation(pinTarget.id, geo);
                } else {
                  updateBranchLocation(pinTarget.id, geo);
                }
                setSelectedInfo(pinTarget);
                setPinTarget(null);
              }}
              onClearCustomerPin={(id) => updateCustomerLocation(id, null)}
              onClearBranchPin={(id) => updateBranchLocation(id, null)}
              onGoSales={() => setActiveNav('sales')}
              onGoVouchers={() => setActiveNav('vouchers')}
              symbol={symbol}
            />
          ) : (
            <APIProvider
              apiKey={MAPS_API_KEY}
              language="ar"
              region="YE"
              libraries={['marker', 'places']}
              onError={() => setUseGoogleEngine(false)}
            >
              {/* Map Toolbar */}
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                {/* Direct Customer Name Quick-Search & Pin */}
                <div className="relative min-w-[230px] flex-1" data-testid="map-customer-quick-search">
                  <MapPin className="w-4 h-4 text-brand-600 absolute right-3 top-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={customerQuickQuery}
                    onFocus={() => setCustomerQuickOpen(true)}
                    onBlur={() => setTimeout(() => setCustomerQuickOpen(false), 180)}
                    onChange={(e) => {
                      setCustomerQuickQuery(e.target.value);
                      setCustomerQuickOpen(true);
                    }}
                    placeholder={`ابحث باسم عميل لتحديد أو تثبيت دبوسه (${scopedCustomers.length})...`}
                    className="w-full h-9 pr-9 pl-3 text-xs bg-brand-50/40 dark:bg-slate-950 border border-brand-300 dark:border-emerald-800 rounded-lg font-medium"
                  />
                  {customerQuickOpen && (
                    <div className="absolute z-40 right-0 left-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {scopedCustomers.length === 0 ? (
                        <div className="p-3 text-center text-slate-500">
                          لا يوجد عملاء مسجلون بعد — أضف عميلاً من قسم «العملاء والموردون» أو اضغط على الخريطة.
                        </div>
                      ) : (
                        scopedCustomers
                          .filter((c) => {
                            const q = customerQuickQuery.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              c.name.toLowerCase().includes(q) ||
                              (c.phone || '').includes(q) ||
                              (c.code || '').toLowerCase().includes(q) ||
                              (c.farmName || '').toLowerCase().includes(q)
                            );
                          })
                          .slice(0, 12)
                          .map((c) => (
                            <div
                              key={c.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                            >
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setCustomerQuickQuery(c.name);
                                  setCustomerQuickOpen(false);
                                  if (c.location) {
                                    setFocusCoords((prev) => ({
                                      lat: c.location!.lat,
                                      lng: c.location!.lng,
                                      zoom: 15,
                                      seq: (prev?.seq ?? 0) + 1,
                                    }));
                                    setSelectedInfo({ kind: 'customer', id: c.id });
                                  } else {
                                    setPinTarget({ kind: 'customer', id: c.id });
                                    pushToast('info', `اضغط على موقع العميل "${c.name}" في الخريطة لتثبيت الدبوس.`);
                                  }
                                }}
                                className="text-right flex-1 min-w-0 cursor-pointer"
                              >
                                <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {c.name}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {c.phone || 'بدون هاتف'} · {c.location ? 'مثبّت على الخريطة ✓' : 'غير مثبّت'}
                                </div>
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setPinTarget({ kind: 'customer', id: c.id });
                                  setCustomerQuickQuery(c.name);
                                  setCustomerQuickOpen(false);
                                  pushToast('info', `انقر على الخريطة لتثبيت دبوس "${c.name}".`);
                                }}
                                className="px-2 py-1 rounded bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                              >
                                {c.location ? 'نقل الدبوس' : 'تثبيت دبوس'}
                              </button>
                            </div>
                          ))
                      )}
                    </div>
                  )}
                </div>

                <PlacesSearchBox
                  onSelectLocation={(lat, lng, label, placeId) => {
                    if (pinTarget) {
                      savePinCoords(lat, lng, label, placeId);
                    } else {
                      setFocusCoords((prev) => ({ lat, lng, zoom: 13, seq: (prev?.seq ?? 0) + 1 }));
                      setClickedDraft({ lat, lng, label });
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowBoundaries((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 border rounded-lg cursor-pointer whitespace-nowrap ${
                    showBoundaries
                      ? 'bg-brand-50 dark:bg-emerald-950/50 border-brand-200 dark:border-emerald-800 text-brand-700 dark:text-emerald-300 font-medium'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>نطاق الفروع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFitSeq((s) => s + 1)}
                  title="احتواء جميع المواقع المثبتة"
                  className="inline-flex items-center gap-1.5 h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>احتواء الكل</span>
                </button>
                <button
                  type="button"
                  onClick={handleUseMyGps}
                  disabled={locatingGps}
                  className="inline-flex items-center gap-1.5 h-9 px-3 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Crosshair className="w-3.5 h-3.5 text-brand-600" />
                  <span>{locatingGps ? 'جاري...' : 'GPS'}</span>
                </button>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <Layers className="w-3.5 h-3.5 text-slate-400 mx-1" />
                  {(
                    [
                      { id: 'hybrid', label: 'قمر صناعي' },
                      { id: 'roadmap', label: 'طرق' },
                      { id: 'terrain', label: 'تضاريس' },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setMapType(l.id)}
                      className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                        mapType === l.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Explicit Sized Map Container */}
              <div className="relative h-[540px] lg:h-[580px] w-full">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={YEMEN_CENTER}
                  defaultZoom={7}
                  mapTypeId={mapType}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  onClick={(ev) => {
                    const ll = ev.detail?.latLng;
                    if (!ll) return;
                    const lat = Number(ll.lat.toFixed(6));
                    const lng = Number(ll.lng.toFixed(6));
                    if (pinTarget) {
                      savePinCoords(lat, lng);
                    } else {
                      setSelectedInfo(null);
                      setClickedDraft({ lat, lng });
                      if (!quickExistingCusId && scopedCustomers[0]) {
                        setQuickExistingCusId(scopedCustomers[0].id);
                      }
                    }
                  }}
                >
                  <MapCameraController
                    focusCoords={focusCoords}
                    fitSeq={fitSeq}
                    points={allPoints}
                  />
                  <BranchCoverageCircles branches={pinnedBranches} visible={showBoundaries} />

                  {/* Branch Markers */}
                  {pinnedBranches.map((b) => (
                    <AdvancedMarker
                      key={`br-${b.id}`}
                      position={{ lat: b.location!.lat, lng: b.location!.lng }}
                      title={b.name}
                      onClick={() => {
                        setClickedDraft(null);
                        setSelectedInfo({ kind: 'branch', id: b.id });
                      }}
                    >
                      <Pin background="#0F172A" borderColor="#FFFFFF" glyphColor="#34D399" scale={1.15} />
                    </AdvancedMarker>
                  ))}

                  {/* Customer / Farm Markers */}
                  {pinnedCustomers.map(({ customer, isOverdue }) => {
                    const bg = isOverdue
                      ? '#DC2626'
                      : customer.balance > 0
                      ? '#D97706'
                      : '#0F6A46';
                    const border = isOverdue
                      ? '#991B1B'
                      : customer.balance > 0
                      ? '#92400E'
                      : '#064E3B';
                    return (
                      <AdvancedMarker
                        key={`cus-${customer.id}`}
                        position={{ lat: customer.location!.lat, lng: customer.location!.lng }}
                        title={`${customer.name} — ${formatMoney(customer.balance, symbol)}`}
                        draggable
                        onDragEnd={(ev) => {
                          const ll = ev.latLng;
                          if (!ll) return;
                          updateCustomerLocation(customer.id, {
                            ...customer.location!,
                            lat: Number(ll.lat().toFixed(6)),
                            lng: Number(ll.lng().toFixed(6)),
                            updatedAt: todayIso,
                          });
                        }}
                        onClick={() => {
                          setClickedDraft(null);
                          setSelectedInfo({ kind: 'customer', id: customer.id });
                        }}
                      >
                        <Pin background={bg} borderColor={border} glyphColor="#FFFFFF" />
                      </AdvancedMarker>
                    );
                  })}

                  {/* Direct Click-to-Pin Draft Marker + InfoWindow */}
                  {clickedDraft && (
                    <InfoWindow
                      position={{ lat: clickedDraft.lat, lng: clickedDraft.lng }}
                      onCloseClick={() => setClickedDraft(null)}
                    >
                      <form
                        onSubmit={handleQuickSaveFromMapClick}
                        className="p-1.5 min-w-[235px] text-right text-slate-900 space-y-2 text-xs"
                        dir="rtl"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 flex items-center gap-1">
                            <Plus className="w-3.5 h-3.5 text-emerald-700" />
                            تثبيت موقع مباشر هنا
                          </span>
                          <button
                            type="button"
                            onClick={() => setClickedDraft(null)}
                            className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label="إغلاق"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500" dir="ltr">
                          {clickedDraft.lat.toFixed(5)}, {clickedDraft.lng.toFixed(5)}
                        </div>
                        <div className="flex gap-1 p-0.5 bg-slate-100 rounded">
                          <button
                            type="button"
                            onClick={() => setQuickMode('new')}
                            className={`flex-1 py-1 text-[11px] rounded cursor-pointer font-medium ${
                              quickMode === 'new' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                            }`}
                          >
                            عميل جديد
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickMode('existing')}
                            className={`flex-1 py-1 text-[11px] rounded cursor-pointer font-medium ${
                              quickMode === 'existing' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                            }`}
                          >
                            عميل حالي
                          </button>
                        </div>
                        {quickMode === 'new' ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              required
                              value={quickName}
                              onChange={(e) => setQuickName(e.target.value)}
                              placeholder="اسم العميل أو المزرعة..."
                              className="w-full h-8 px-2 border border-slate-300 rounded text-xs"
                            />
                            <input
                              type="tel"
                              value={quickPhone}
                              onChange={(e) => setQuickPhone(e.target.value)}
                              placeholder="رقم الهاتف (مثال: 77xxxxxxx)"
                              className="w-full h-8 px-2 border border-slate-300 rounded text-xs num"
                            />
                          </div>
                        ) : (
                          <select
                            value={quickExistingCusId}
                            onChange={(e) => setQuickExistingCusId(e.target.value)}
                            className="w-full h-8 px-2 border border-slate-300 rounded text-xs"
                          >
                            {scopedCustomers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}{c.phone ? ` · ${c.phone}` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="submit"
                          className="w-full h-8 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded cursor-pointer"
                        >
                          حفظ الدبوس على الخريطة
                        </button>
                      </form>
                    </InfoWindow>
                  )}

                  {/* Customer InfoWindow */}
                  {selectedCustomerEntry && selectedCustomerEntry.customer.location && (
                    <InfoWindow
                      position={{
                        lat: selectedCustomerEntry.customer.location.lat,
                        lng: selectedCustomerEntry.customer.location.lng,
                      }}
                      onCloseClick={() => setSelectedInfo(null)}
                    >
                      <div className="p-1 min-w-[220px] text-right text-slate-900 space-y-2" dir="rtl">
                        <div>
                          <div className="font-bold text-sm">
                            {selectedCustomerEntry.customer.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {selectedCustomerEntry.regionName} · {selectedCustomerEntry.branchName}
                          </div>
                          {selectedCustomerEntry.customer.location.label && (
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {selectedCustomerEntry.customer.location.label}
                            </div>
                          )}
                        </div>
                        <div className="border-t border-slate-200 pt-1.5 text-xs space-y-0.5">
                          <div className="flex justify-between gap-3">
                            <span className="text-slate-500">الرصيد الحالي:</span>
                            <span
                              className={`font-bold num ${
                                selectedCustomerEntry.isOverdue
                                  ? 'text-red-700'
                                  : selectedCustomerEntry.customer.balance > 0
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {formatMoney(selectedCustomerEntry.customer.balance, symbol)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-3">
                            <span className="text-slate-500">الهاتف:</span>
                            <span className="num">{selectedCustomerEntry.customer.phone}</span>
                          </div>
                          <div className="flex justify-between gap-3">
                            <span className="text-slate-500">آخر سداد:</span>
                            <span className="num">
                              {selectedCustomerEntry.customer.lastPaymentDate || 'لا يوجد'}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setActiveNav('sales')}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-700 text-white rounded cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>فاتورة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveNav('vouchers')}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded cursor-pointer"
                          >
                            <Wallet className="w-3 h-3" />
                            <span>سند قبض</span>
                          </button>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${selectedCustomerEntry.customer.location.lat},${selectedCustomerEntry.customer.location.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 text-emerald-800 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>اتجاهات</span>
                          </a>
                        </div>
                      </div>
                    </InfoWindow>
                  )}

                  {/* Branch InfoWindow */}
                  {selectedBranchEntry && selectedBranchEntry.location && (
                    <InfoWindow
                      position={{
                        lat: selectedBranchEntry.location.lat,
                        lng: selectedBranchEntry.location.lng,
                      }}
                      onCloseClick={() => setSelectedInfo(null)}
                    >
                      <div className="p-1 min-w-[205px] text-right text-slate-900 space-y-1" dir="rtl">
                        <div className="font-bold text-sm">{selectedBranchEntry.name}</div>
                        <div className="text-[11px] text-slate-500">{selectedBranchEntry.address}</div>
                        <div className="text-[11px] text-emerald-800 font-medium">
                          نطاق التغطية: {selectedBranchEntry.coverageRadiusKm ?? 35} كم
                        </div>
                        <div className="text-[11px] num text-slate-600">{selectedBranchEntry.phone}</div>
                      </div>
                    </InfoWindow>
                  )}
                </GoogleMap>
              </div>

              {/* Legend Footer */}
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">أخضر: سليم</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-medium">كهرماني: مدين داخل السماح</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-700 dark:text-red-400 font-medium">أحمر: متأخر بالسداد</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-900 dark:text-slate-200 font-medium">داكن: فرع + دائرة التغطية</span>
                </div>
                <span className="text-[10px] text-slate-400">
                  انقر في أي نقطة على الخريطة لإضافة عميل مباشرة أو اسحب أي دبوس
                </span>
              </div>
            </APIProvider>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Crosshair,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { Branch, Customer } from '../types/accounting';
import { formatMoney } from '../utils/rules';
import {
  matchesSmartQuery,
  searchOfflinePlaces,
  searchOnlinePlacesNominatim,
  type MapPlaceResult,
} from '../utils/searchUtils';

interface GovernoratePreset {
  id: string;
  label: string;
  lat: number;
  lng: number;
  zoom: number;
}

const YEMEN_PRESETS: GovernoratePreset[] = [
  { id: 'all', label: 'اليمن كامل', lat: 15.1, lng: 44.3, zoom: 7 },
  { id: 'sanaa', label: 'صنعاء', lat: 15.3694, lng: 44.191, zoom: 12 },
  { id: 'ibb', label: 'إب', lat: 13.9667, lng: 44.1667, zoom: 12 },
  { id: 'dhamar', label: 'ذمار', lat: 14.5426, lng: 44.4051, zoom: 12 },
  { id: 'hodeidah', label: 'الحديدة', lat: 14.7978, lng: 42.9545, zoom: 11 },
  { id: 'taiz', label: 'تعز', lat: 13.5795, lng: 44.0209, zoom: 12 },
  { id: 'amran', label: 'عمران', lat: 15.6594, lng: 43.9438, zoom: 12 },
  { id: 'aden', label: 'عدن', lat: 12.7855, lng: 45.0187, zoom: 12 },
  { id: 'hadramout', label: 'حضرموت', lat: 15.9329, lng: 48.7872, zoom: 10 },
  { id: 'marib', label: 'مأرب', lat: 15.4625, lng: 45.3258, zoom: 11 },
];

const TILE_SIZE = 256;

function latLngToWorld(lat: number, lng: number, zoom: number) {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x: number, y: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

export interface KeylessYemenMapProps {
  customers: Customer[];
  branches: Branch[];
  pinTarget: { kind: 'customer'; id: string } | { kind: 'branch'; id: string } | null;
  onSetPinTarget: (target: { kind: 'customer'; id: string } | { kind: 'branch'; id: string } | null) => void;
  onPinAtCoords: (lat: number, lng: number, label?: string) => void;
  onClearCustomerPin: (id: string) => void;
  onClearBranchPin: (id: string) => void;
  onGoSales: () => void;
  onGoVouchers: () => void;
  symbol: string;
}

export function KeylessYemenMap({
  customers,
  branches,
  pinTarget,
  onSetPinTarget,
  onPinAtCoords,
  onClearCustomerPin,
  onClearBranchPin,
  onGoSales,
  onGoVouchers,
  symbol,
}: KeylessYemenMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [center, setCenter] = useState({ lat: 15.1, lng: 44.3 });
  const [zoom, setZoom] = useState(7);
  const [tileMode, setTileMode] = useState<'osm' | 'satellite'>('osm');
  const [quickQuery, setQuickQuery] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeOpen, setPlaceOpen] = useState(false);
  const [onlinePlaces, setOnlinePlaces] = useState<MapPlaceResult[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeError, setPlaceError] = useState('');
  const [searchedMarker, setSearchedMarker] = useState<MapPlaceResult | null>(null);
  const [selectedPin, setSelectedPin] = useState<{ kind: 'customer' | 'branch'; id: string } | null>(null);
  const [gpsStatus, setGpsStatus] = useState('');
  const [dragState, setDragState] = useState<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originWorldX: number;
    originWorldY: number;
  } | null>(null);

  const viewW = containerRef.current?.clientWidth || 760;
  const viewH = 520;
  const centerWorld = useMemo(() => latLngToWorld(center.lat, center.lng, zoom), [center, zoom]);
  const maxTileIdx = Math.pow(2, zoom) - 1;

  const tiles = useMemo(() => {
    const startX = Math.floor((centerWorld.x - viewW / 2) / TILE_SIZE) - 1;
    const endX = Math.floor((centerWorld.x + viewW / 2) / TILE_SIZE) + 1;
    const startY = Math.floor((centerWorld.y - viewH / 2) / TILE_SIZE) - 1;
    const endY = Math.floor((centerWorld.y + viewH / 2) / TILE_SIZE) + 1;
    const list: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = startX; tx <= endX; tx++) {
      for (let ty = startY; ty <= endY; ty++) {
        if (ty < 0 || ty > maxTileIdx) continue;
        const wrappedX = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
        const url =
          tileMode === 'osm'
            ? `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`
            : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${wrappedX}`;
        list.push({
          key: `${tileMode}-${zoom}-${tx}-${ty}`,
          url,
          left: tx * TILE_SIZE - centerWorld.x + viewW / 2,
          top: ty * TILE_SIZE - centerWorld.y + viewH / 2,
        });
      }
    }
    return list;
  }, [centerWorld, viewW, viewH, zoom, maxTileIdx, tileMode]);

  const pinnedCustomers = useMemo(() => customers.filter((c) => Boolean(c.location)), [customers]);
  const pinnedBranches = useMemo(() => branches.filter((b) => Boolean(b.location)), [branches]);

  const filteredQuick = useMemo(() => {
    const q = quickQuery.trim();
    if (!q) return customers.slice(0, 12);
    return customers
      .filter((c) => matchesSmartQuery([c.name, c.phone, c.code, c.location?.label], q))
      .slice(0, 12);
  }, [customers, quickQuery]);

  const offlinePlaces = useMemo(() => searchOfflinePlaces(placeQuery, 6), [placeQuery]);

  // Debounced live online search via OpenStreetMap Nominatim (free, zero API key)
  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 2) {
      setOnlinePlaces([]);
      setPlaceLoading(false);
      setPlaceError('');
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setPlaceLoading(true);
      setPlaceError('');
      try {
        const found = await searchOnlinePlacesNominatim(q, ctrl.signal);
        setOnlinePlaces(found);
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setOnlinePlaces([]);
          setPlaceError('تعذّر البحث المباشر (أوفلاين) — تظهر النتائج المحلية المحفوظة فقط.');
        }
      } finally {
        setPlaceLoading(false);
      }
    }, 380);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [placeQuery]);

  const selectPlace = (place: MapPlaceResult) => {
    setPlaceQuery(place.name);
    setPlaceOpen(false);
    setCenter({ lat: place.lat, lng: place.lng });
    setZoom(place.zoom);
    setSearchedMarker(place);
    setSelectedPin(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragState({
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originWorldX: centerWorld.x,
      originWorldY: centerWorld.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState?.active) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      const next = worldToLatLng(dragState.originWorldX - dx, dragState.originWorldY - dy, zoom);
      setCenter(next);
      if (!dragState.moved) setDragState({ ...dragState, moved: true });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const wasMoved = dragState.moved;
    setDragState(null);
    if (!wasMoved && pinTarget && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const worldX = centerWorld.x + (px - rect.width / 2);
      const worldY = centerWorld.y + (py - rect.height / 2);
      const coords = worldToLatLng(worldX, worldY, zoom);
      onPinAtCoords(coords.lat, coords.lng);
      setSelectedPin(pinTarget);
    }
  };

  const locateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('المتصفح لا يدعم تحديد الموقع GPS.');
      return;
    }
    setGpsStatus('جاري تحديد موقعك عبر GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setCenter({ lat, lng });
        setZoom(14);
        setGpsStatus(`تم تحديد موقعك: ${lat}, ${lng}`);
        if (pinTarget) {
          onPinAtCoords(lat, lng, 'موقع GPS حالي');
          setSelectedPin(pinTarget);
        }
      },
      () => setGpsStatus('تعذّر قراءة GPS — فعّل الموقع على الهاتف وحاول مجدداً.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const activePinCustomer =
    selectedPin?.kind === 'customer' ? customers.find((c) => c.id === selectedPin.id) ?? null : null;
  const activePinBranch =
    selectedPin?.kind === 'branch' ? branches.find((b) => b.id === selectedPin.id) ?? null : null;

  const pinTargetLabel =
    pinTarget?.kind === 'customer'
      ? customers.find((c) => c.id === pinTarget.id)?.name
      : pinTarget?.kind === 'branch'
        ? branches.find((b) => b.id === pinTarget.id)?.name
        : null;

  return (
    <div className="flex flex-col">
      {/* Toolbar — Works without any API Key */}
      <div className="erp-toolbar p-2 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="w-3.5 h-3.5 text-[#2d5380] absolute right-2.5 top-2.5 pointer-events-none" />
          <input
            type="search"
            value={quickQuery}
            onFocus={() => setQuickOpen(true)}
            onBlur={() => setTimeout(() => setQuickOpen(false), 180)}
            onChange={(e) => {
              setQuickQuery(e.target.value);
              setQuickOpen(true);
            }}
            placeholder={`ابحث باسم عميل لتثبيت أو عرض دبوسه (${customers.length})...`}
            className="erp-input w-full h-8 pr-8 pl-2 text-xs"
          />
          {quickOpen && (
            <div className="absolute z-40 inset-x-0 mt-0.5 bg-white dark:bg-slate-900 border border-[#6f93bd] dark:border-slate-700 shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredQuick.length === 0 ? (
                <div className="p-2.5 text-center text-slate-500">لا يوجد عملاء مطابقون.</div>
              ) : (
                filteredQuick.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQuickQuery(c.name);
                      setQuickOpen(false);
                      if (c.location) {
                        setCenter({ lat: c.location.lat, lng: c.location.lng });
                        setZoom(14);
                        setSelectedPin({ kind: 'customer', id: c.id });
                      } else {
                        onSetPinTarget({ kind: 'customer', id: c.id });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-right hover:bg-[#1f70c7] hover:text-white flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="font-semibold truncate">{c.name}</span>
                    <span className="text-[10px] opacity-80 shrink-0">
                      {c.location ? '📍 عرض' : '+ اضغط لتثبيت'}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Live Place / City / Neighborhood / Shop Search (Nominatim + Offline Yemen Gazetteer) */}
        <div className="relative flex-1 min-w-[230px]">
          <Globe className="w-3.5 h-3.5 text-emerald-700 absolute right-2.5 top-2.5 pointer-events-none" />
          <input
            type="search"
            value={placeQuery}
            onFocus={() => setPlaceOpen(true)}
            onBlur={() => setTimeout(() => setPlaceOpen(false), 200)}
            onChange={(e) => {
              setPlaceQuery(e.target.value);
              setPlaceOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const first = onlinePlaces[0] || offlinePlaces[0];
                if (first) selectPlace(first);
              }
            }}
            placeholder="ابحث عن موقع: مدينة، حي، بقالة، شارع، سوق..."
            className="erp-input w-full h-8 pr-8 pl-7 text-xs"
          />
          {placeLoading && (
            <Loader2 className="w-3.5 h-3.5 text-[#1b59a3] animate-spin absolute left-2 top-2.5 pointer-events-none" />
          )}
          {placeOpen && (
            <div className="absolute z-50 inset-x-0 mt-0.5 bg-white dark:bg-slate-900 border border-[#6f93bd] dark:border-slate-700 shadow-2xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {onlinePlaces.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-900">
                    نتائج مباشرة على الخريطة ({onlinePlaces.length})
                  </div>
                  {onlinePlaces.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectPlace(pl);
                      }}
                      className="w-full px-2.5 py-1.5 text-right hover:bg-[#1f70c7] hover:text-white flex items-start justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{pl.name}</div>
                        <div className="text-[10px] opacity-75 truncate">{pl.subtitle}</div>
                      </div>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-[2px] shrink-0">
                        {pl.category}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {offlinePlaces.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 bg-[#edf4fc] dark:bg-slate-800 text-[10px] font-bold text-[#154682] dark:text-sky-300 border-b border-[#cddbeb] dark:border-slate-700">
                    مدن وأحياء اليمن (يعمل أوفلاين بدون نت)
                  </div>
                  {offlinePlaces.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectPlace(pl);
                      }}
                      className="w-full px-2.5 py-1.5 text-right hover:bg-[#1f70c7] hover:text-white flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{pl.name}</div>
                        <div className="text-[10px] opacity-75 truncate">{pl.subtitle}</div>
                      </div>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded-[2px] shrink-0">
                        {pl.category}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {!placeLoading && onlinePlaces.length === 0 && offlinePlaces.length === 0 && (
                <div className="p-2.5 text-center text-slate-500">
                  {placeError || 'لا توجد نتائج مطابقة — جرّب اسم مدينة أو حي أو بقالة أو شارع.'}
                </div>
              )}
              {placeError && offlinePlaces.length > 0 && (
                <div className="px-2.5 py-1 text-[10px] text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300">
                  {placeError}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setTileMode((m) => (m === 'osm' ? 'satellite' : 'osm'))}
          className="erp-btn h-8 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5 text-[#1b59a3]" />
          <span>{tileMode === 'osm' ? 'قمر صناعي' : 'خريطة طرق'}</span>
        </button>

        <button
          type="button"
          onClick={locateMe}
          className="erp-btn h-8 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5 text-emerald-700" />
          <span>موقعي GPS</span>
        </button>

        <span className="text-[10px] font-bold px-2 py-1 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-400 rounded-[2px]">
          بحث مواقع مجاني بدون مفتاح
        </span>
      </div>

      {/* Governorate Quick Jump Strip */}
      <div className="px-2 py-1.5 bg-[#e7f0fa] dark:bg-slate-900 border-b border-[#8fb0d4] dark:border-slate-700 flex items-center gap-1 overflow-x-auto text-[11px]">
        {YEMEN_PRESETS.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => {
              setCenter({ lat: g.lat, lng: g.lng });
              setZoom(g.zoom);
            }}
            className="erp-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {g.label}
          </button>
        ))}
      </div>

      {/* Active Pinning Banner */}
      {pinTarget && (
        <div className="px-3 py-1.5 bg-amber-100 dark:bg-amber-950/60 border-b border-amber-400 text-amber-950 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
          <span className="font-bold">
            📍 وضع التثبيت نشط لـ «{pinTargetLabel || 'العنصر المحدد'}» — اضغط مباشرة على أي نقطة في الخريطة أو اضغط «موقعي GPS».
          </span>
          <button
            type="button"
            onClick={() => onSetPinTarget(null)}
            className="erp-btn px-2 py-0.5 text-[11px] font-bold cursor-pointer shrink-0"
          >
            إلغاء
          </button>
        </div>
      )}

      {gpsStatus && (
        <div className="px-3 py-1 bg-blue-50 dark:bg-slate-800 border-b border-[#b5cce6] text-[11px] text-[#154682] dark:text-sky-300 flex items-center justify-between">
          <span>{gpsStatus}</span>
          <button type="button" onClick={() => setGpsStatus('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Interactive Slippy Map Canvas (OpenStreetMap / Esri Satellite + Offline Grid Fallback) */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragState(null)}
        className={`relative w-full h-[520px] overflow-hidden select-none touch-none bg-[#d8e6f3] dark:bg-slate-900 ${
          pinTarget ? 'cursor-crosshair' : dragState?.active ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        dir="ltr"
      >
        {/* Subtle offline grid background visible when tiles fail offline */}
        <div
          className="absolute inset-0 opacity-35 pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, #84a5cc 1px, transparent 1px), linear-gradient(to bottom, #84a5cc 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Real Slippy Map Tiles */}
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.url}
            alt=""
            draggable={false}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
            className="absolute w-[256px] h-[256px] max-w-none pointer-events-none select-none"
            style={{ left: `${t.left}px`, top: `${t.top}px` }}
          />
        ))}

        {/* Branch Pins */}
        {pinnedBranches.map((b) => {
          if (!b.location) return null;
          const pt = latLngToWorld(b.location.lat, b.location.lng, zoom);
          const left = pt.x - centerWorld.x + viewW / 2;
          const top = pt.y - centerWorld.y + viewH / 2;
          if (left < -40 || left > viewW + 40 || top < -40 || top > viewH + 40) return null;
          return (
            <button
              key={`br-${b.id}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPin({ kind: 'branch', id: b.id });
              }}
              className="absolute -translate-x-1/2 -translate-y-full z-20 flex flex-col items-center group cursor-pointer"
              style={{ left: `${left}px`, top: `${top}px` }}
              title={b.name}
            >
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#154682] text-white rounded-[2px] shadow whitespace-nowrap mb-0.5">
                {b.name}
              </span>
              <span className="w-7 h-7 rounded-full bg-[#1b59a3] border-2 border-white shadow-md flex items-center justify-center text-white">
                <Building2 className="w-3.5 h-3.5" />
              </span>
            </button>
          );
        })}

        {/* Customer Pins */}
        {pinnedCustomers.map((c) => {
          if (!c.location) return null;
          const pt = latLngToWorld(c.location.lat, c.location.lng, zoom);
          const left = pt.x - centerWorld.x + viewW / 2;
          const top = pt.y - centerWorld.y + viewH / 2;
          if (left < -40 || left > viewW + 40 || top < -40 || top > viewH + 40) return null;
          const pinColor = c.balance > 0 ? 'bg-red-600' : 'bg-emerald-600';
          return (
            <button
              key={`cus-${c.id}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPin({ kind: 'customer', id: c.id });
              }}
              className="absolute -translate-x-1/2 -translate-y-full z-20 flex flex-col items-center cursor-pointer"
              style={{ left: `${left}px`, top: `${top}px` }}
              title={c.name}
            >
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-white/95 text-slate-900 border border-[#6f93bd] rounded-[2px] shadow whitespace-nowrap mb-0.5">
                {c.name}
              </span>
              <span className={`w-6 h-6 rounded-full ${pinColor} border-2 border-white shadow-md flex items-center justify-center text-white`}>
                <MapPin className="w-3.5 h-3.5" />
              </span>
            </button>
          );
        })}

        {/* Searched Place Temporary Pin */}
        {searchedMarker && (() => {
          const pt = latLngToWorld(searchedMarker.lat, searchedMarker.lng, zoom);
          const left = pt.x - centerWorld.x + viewW / 2;
          const top = pt.y - centerWorld.y + viewH / 2;
          if (left < -40 || left > viewW + 40 || top < -40 || top > viewH + 40) return null;
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPin(null);
              }}
              className="absolute -translate-x-1/2 -translate-y-full z-25 flex flex-col items-center cursor-pointer"
              style={{ left: `${left}px`, top: `${top}px` }}
              title={searchedMarker.name}
            >
              <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-500 text-slate-950 border border-amber-800 rounded-[2px] shadow-md whitespace-nowrap mb-0.5">
                {searchedMarker.name}
              </span>
              <span className="w-7 h-7 rounded-full bg-amber-500 border-2 border-white shadow-lg flex items-center justify-center text-slate-950">
                <Navigation className="w-3.5 h-3.5" />
              </span>
            </button>
          );
        })()}

        {/* Zoom Controls */}
        <div className="absolute top-3 left-3 z-30 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(18, z + 1))}
            aria-label="تكبير الخريطة"
            className="erp-btn w-8 h-8 flex items-center justify-center shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(5, z - 1))}
            aria-label="تصغير الخريطة"
            className="erp-btn w-8 h-8 flex items-center justify-center shadow cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        {/* Selected Pin Info Popup */}
        {(activePinCustomer || activePinBranch) && (
          <div
            dir="rtl"
            className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-80 z-30 bg-white dark:bg-slate-900 border-2 border-[#1b59a3] rounded-[3px] shadow-xl p-3 text-xs space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display font-bold text-slate-900 dark:text-slate-100">
                  {activePinCustomer ? activePinCustomer.name : activePinBranch?.name}
                </div>
                <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                  {activePinCustomer?.location
                    ? `${activePinCustomer.location.lat}, ${activePinCustomer.location.lng}`
                    : activePinBranch?.location
                      ? `${activePinBranch.location.lat}, ${activePinBranch.location.lng}`
                      : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPin(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activePinCustomer && (
              <>
                <div className="flex items-center justify-between text-[11px] bg-[#edf4fc] dark:bg-slate-800 px-2 py-1 rounded-[2px]">
                  <span>الرصيد:</span>
                  <span className={`font-mono font-bold ${activePinCustomer.balance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {formatMoney(activePinCustomer.balance, symbol)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={onGoSales}
                    className="erp-btn px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                  >
                    <Receipt className="w-3 h-3 text-emerald-700" /> فاتورة
                  </button>
                  <button
                    type="button"
                    onClick={onGoVouchers}
                    className="erp-btn px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                  >
                    <Wallet className="w-3 h-3 text-[#1b59a3]" /> سند قبض
                  </button>
                  {activePinCustomer.location && (
                    <a
                      href={`https://maps.google.com/?q=${activePinCustomer.location.lat},${activePinCustomer.location.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="erp-btn px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold"
                    >
                      <ExternalLink className="w-3 h-3" /> خرائط جوجل
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClearCustomerPin(activePinCustomer.id);
                      setSelectedPin(null);
                    }}
                    className="erp-btn-danger px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> إزالة
                  </button>
                </div>
              </>
            )}

            {activePinBranch && (
              <div className="flex flex-wrap gap-1.5">
                {activePinBranch.location && (
                  <a
                    href={`https://maps.google.com/?q=${activePinBranch.location.lat},${activePinBranch.location.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="erp-btn px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold"
                  >
                    <ExternalLink className="w-3 h-3" /> خرائط جوجل
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClearBranchPin(activePinBranch.id);
                    setSelectedPin(null);
                  }}
                  className="erp-btn-danger px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> إزالة الدبوس
                </button>
              </div>
            )}
          </div>
        )}

        {/* Searched Place Popup — 1-Click Pin to Active Target */}
        {searchedMarker && !activePinCustomer && !activePinBranch && (
          <div
            dir="rtl"
            className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-84 z-30 bg-white dark:bg-slate-900 border-2 border-amber-500 rounded-[3px] shadow-xl p-3 text-xs space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display font-bold text-slate-900 dark:text-slate-100 truncate">
                  📍 {searchedMarker.name}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{searchedMarker.subtitle}</div>
                <div className="text-[10px] text-slate-400 font-mono mt-0.5" dir="ltr">
                  {searchedMarker.lat}, {searchedMarker.lng} ({searchedMarker.category})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSearchedMarker(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pinTarget ? (
                <button
                  type="button"
                  onClick={() => {
                    onPinAtCoords(searchedMarker.lat, searchedMarker.lng, searchedMarker.name);
                    setSelectedPin(pinTarget);
                    setSearchedMarker(null);
                  }}
                  className="erp-btn-save px-2.5 py-1 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>تثبيت موقع «{pinTargetLabel || 'المحدد'}» هنا</span>
                </button>
              ) : (
                <span className="text-[11px] text-amber-800 dark:text-amber-300">
                  اختر عميلاً أو فرعاً من القائمة الجانبية لتثبيته هنا بضغطة واحدة.
                </span>
              )}
            </div>
          </div>
        )}

        {/* Coordinates & Attribution bar */}
        <div className="absolute bottom-1 left-1 z-10 px-2 py-0.5 bg-white/85 dark:bg-slate-900/85 text-[10px] font-mono text-slate-700 dark:text-slate-300 rounded-[2px] border border-[#9bb7d8]">
          {center.lat.toFixed(4)}, {center.lng.toFixed(4)} | Z{zoom} | © OpenStreetMap / Esri
        </div>
      </div>
    </div>
  );
}

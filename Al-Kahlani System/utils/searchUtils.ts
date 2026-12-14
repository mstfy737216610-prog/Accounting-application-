/**
 * أدوات البحث العربي الذكي، وتسمية قواعد البيانات، وبحث المواقع في اليمن (أوفلاين + Nominatim بدون مفتاح)
 */

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

/**
 * توحيد النص العربي والأرقام للبحث الدقيق (تجاهل الهمزات والتشكيل والتاء المربوطة والأرقام الهندية)
 */
export function normalizeArabic(input: string | null | undefined): string {
  if (!input) return '';
  return String(input)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * مطابقة ذكية متعددة الكلمات (مثال: "احمد 777" يطابق "أحمد محمد — ٧٧٧١٢٣")
 */
export function matchesSmartQuery(
  fields: Array<string | number | null | undefined>,
  query: string
): boolean {
  const normQuery = normalizeArabic(query);
  if (!normQuery) return true;
  const haystack = normalizeArabic(fields.filter((f) => f !== null && f !== undefined).join(' '));
  const tokens = normQuery.split(' ').filter(Boolean);
  return tokens.every((tok) => haystack.includes(tok));
}

/**
 * تنظيف اسم قاعدة البيانات ليكون آمناً كاسم ملف في Android و Windows و Google Drive
 */
export function sanitizeDatabaseName(raw: string | null | undefined, fallback = 'alkahlani_erp'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 42);
  return cleaned || fallback;
}

export interface MapPlaceResult {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  lat: number;
  lng: number;
  zoom: number;
  source: 'offline' | 'online';
}

/**
 * دليل المواقع اليمنية المدمج (يعمل أوفلاين 100% بدون إنترنت)
 */
export const YEMEN_OFFLINE_PLACES: MapPlaceResult[] = [
  { id: 'ye-sanaa', name: 'صنعاء', subtitle: 'أمانة العاصمة · اليمن', category: 'مدينة', lat: 15.3694, lng: 44.191, zoom: 12, source: 'offline' },
  { id: 'ye-sanaa-hadda', name: 'حي حدة', subtitle: 'صنعاء · أمانة العاصمة', category: 'حي', lat: 15.3208, lng: 44.1852, zoom: 14, source: 'offline' },
  { id: 'ye-sanaa-shamlan', name: 'شملان', subtitle: 'صنعاء · مديرية همدان', category: 'منطقة', lat: 15.4092, lng: 44.1325, zoom: 14, source: 'offline' },
  { id: 'ye-sanaa-shumaila', name: 'سوق شميلة', subtitle: 'صنعاء · حي شميلة التجاري', category: 'سوق / حي', lat: 15.3095, lng: 44.2135, zoom: 15, source: 'offline' },
  { id: 'ye-sanaa-tahrir', name: 'التحرير', subtitle: 'وسط صنعاء', category: 'حي', lat: 15.3522, lng: 44.2072, zoom: 15, source: 'offline' },
  { id: 'ye-sanaa-sabeen', name: 'السبعين', subtitle: 'صنعاء · ميدان السبعين', category: 'حي', lat: 15.3256, lng: 44.2054, zoom: 14, source: 'offline' },
  { id: 'ye-sanaa-asbahi', name: 'الأصبحي', subtitle: 'صنعاء · جنوب العاصمة', category: 'حي', lat: 15.2977, lng: 44.2022, zoom: 14, source: 'offline' },
  { id: 'ye-sanaa-hasaba', name: 'الحصبة', subtitle: 'صنعاء · شمال العاصمة', category: 'حي', lat: 15.3834, lng: 44.2078, zoom: 14, source: 'offline' },
  { id: 'ye-sanaa-dhahban', name: 'ذهبان', subtitle: 'صنعاء · مديرية بني الحارث', category: 'منطقة', lat: 15.4488, lng: 44.1795, zoom: 13, source: 'offline' },
  { id: 'ye-ibb', name: 'إب', subtitle: 'محافظة إب · اللواء الأخضر', category: 'مدينة', lat: 13.9667, lng: 44.1667, zoom: 13, source: 'offline' },
  { id: 'ye-ibb-qaida', name: 'القاعدة', subtitle: 'محافظة إب · مديرية ذي السفال', category: 'مدينة زراعية', lat: 13.7536, lng: 44.1375, zoom: 13, source: 'offline' },
  { id: 'ye-ibb-yarim', name: 'يريم', subtitle: 'محافظة إب · مديرية يريم', category: 'مدينة زراعية', lat: 14.298, lng: 44.3779, zoom: 13, source: 'offline' },
  { id: 'ye-ibb-saddah', name: 'السدة', subtitle: 'محافظة إب · مديرية السدة', category: 'مديرية', lat: 14.1342, lng: 44.3694, zoom: 13, source: 'offline' },
  { id: 'ye-ibb-jibla', name: 'جبلة', subtitle: 'محافظة إب · مديرية جبلة', category: 'مدينة', lat: 13.9242, lng: 44.1472, zoom: 14, source: 'offline' },
  { id: 'ye-ibb-udayn', name: 'العدين', subtitle: 'محافظة إب · مديرية العدين', category: 'مديرية', lat: 13.9647, lng: 43.9722, zoom: 13, source: 'offline' },
  { id: 'ye-taiz', name: 'تعز', subtitle: 'محافظة تعز', category: 'مدينة', lat: 13.5795, lng: 44.0209, zoom: 13, source: 'offline' },
  { id: 'ye-taiz-hawban', name: 'الحوبان', subtitle: 'تعز · المنطقة التجارية', category: 'سوق / حي', lat: 13.6062, lng: 44.0885, zoom: 14, source: 'offline' },
  { id: 'ye-taiz-turba', name: 'التربة', subtitle: 'تعز · الحجرية', category: 'مدينة', lat: 13.2136, lng: 44.1225, zoom: 13, source: 'offline' },
  { id: 'ye-aden', name: 'عدن', subtitle: 'محافظة عدن', category: 'مدينة', lat: 12.7855, lng: 45.0187, zoom: 12, source: 'offline' },
  { id: 'ye-aden-crater', name: 'كريتر (صيرة)', subtitle: 'عدن', category: 'حي', lat: 12.7797, lng: 45.0367, zoom: 14, source: 'offline' },
  { id: 'ye-aden-mansoura', name: 'المنصورة', subtitle: 'عدن', category: 'حي', lat: 12.8529, lng: 44.9781, zoom: 14, source: 'offline' },
  { id: 'ye-aden-sheikh', name: 'الشيخ عثمان', subtitle: 'عدن', category: 'حي / سوق', lat: 12.8781, lng: 44.9854, zoom: 14, source: 'offline' },
  { id: 'ye-dhamar', name: 'ذمار', subtitle: 'محافظة ذمار · حوض زراعي', category: 'مدينة', lat: 14.5426, lng: 44.4051, zoom: 13, source: 'offline' },
  { id: 'ye-dhamar-mabar', name: 'معبر', subtitle: 'محافظة ذمار · قاع جهران', category: 'مدينة زراعية', lat: 14.7918, lng: 44.2943, zoom: 13, source: 'offline' },
  { id: 'ye-hodeidah', name: 'الحديدة', subtitle: 'محافظة الحديدة · تهامة', category: 'مدينة', lat: 14.7978, lng: 42.9545, zoom: 12, source: 'offline' },
  { id: 'ye-hodeidah-bajil', name: 'باجل', subtitle: 'محافظة الحديدة · تهامة', category: 'مدينة زراعية', lat: 15.0584, lng: 43.2851, zoom: 13, source: 'offline' },
  { id: 'ye-hodeidah-zabid', name: 'زبيد', subtitle: 'محافظة الحديدة · وادي زبيد', category: 'مدينة زراعية', lat: 14.1951, lng: 43.3152, zoom: 13, source: 'offline' },
  { id: 'ye-hodeidah-beit', name: 'بيت الفقيه', subtitle: 'محافظة الحديدة', category: 'مدينة زراعية', lat: 14.5162, lng: 43.3245, zoom: 13, source: 'offline' },
  { id: 'ye-amran', name: 'عمران', subtitle: 'محافظة عمران', category: 'مدينة', lat: 15.6594, lng: 43.9438, zoom: 13, source: 'offline' },
  { id: 'ye-amran-raydah', name: 'ريدة', subtitle: 'محافظة عمران', category: 'مدينة', lat: 15.8211, lng: 44.0358, zoom: 13, source: 'offline' },
  { id: 'ye-marib', name: 'مأرب', subtitle: 'محافظة مأرب · السهل الزراعي', category: 'مدينة', lat: 15.4625, lng: 45.3258, zoom: 12, source: 'offline' },
  { id: 'ye-mukalla', name: 'المكلا', subtitle: 'محافظة حضرموت · الساحل', category: 'مدينة', lat: 14.5425, lng: 49.1242, zoom: 12, source: 'offline' },
  { id: 'ye-seiyun', name: 'سيئون', subtitle: 'محافظة حضرموت · الوادي', category: 'مدينة', lat: 15.9432, lng: 48.7873, zoom: 13, source: 'offline' },
  { id: 'ye-tarim', name: 'تريم', subtitle: 'محافظة حضرموت · الوادي', category: 'مدينة', lat: 16.0558, lng: 48.9994, zoom: 13, source: 'offline' },
  { id: 'ye-saada', name: 'صعدة', subtitle: 'محافظة صعدة', category: 'مدينة', lat: 16.9402, lng: 43.7639, zoom: 12, source: 'offline' },
  { id: 'ye-hajjah', name: 'حجة', subtitle: 'محافظة حجة', category: 'مدينة', lat: 15.6943, lng: 43.6058, zoom: 13, source: 'offline' },
  { id: 'ye-mahwit', name: 'المحويت', subtitle: 'محافظة المحويت', category: 'مدينة', lat: 15.4701, lng: 43.5448, zoom: 13, source: 'offline' },
  { id: 'ye-raymah', name: 'ريمة (الجبين)', subtitle: 'محافظة ريمة', category: 'مدينة', lat: 14.6828, lng: 43.6214, zoom: 12, source: 'offline' },
  { id: 'ye-bayda', name: 'البيضاء', subtitle: 'محافظة البيضاء', category: 'مدينة', lat: 13.9852, lng: 45.5727, zoom: 12, source: 'offline' },
  { id: 'ye-radaa', name: 'رداع', subtitle: 'محافظة البيضاء', category: 'مدينة', lat: 14.4121, lng: 44.8384, zoom: 13, source: 'offline' },
  { id: 'ye-dhale', name: 'الضالع', subtitle: 'محافظة الضالع', category: 'مدينة', lat: 13.6957, lng: 44.7314, zoom: 13, source: 'offline' },
  { id: 'ye-lahij', name: 'لحج (الحوطة)', subtitle: 'محافظة لحج', category: 'مدينة', lat: 13.0622, lng: 44.8819, zoom: 13, source: 'offline' },
  { id: 'ye-abyan', name: 'أبين (زنجبار)', subtitle: 'محافظة أبين', category: 'مدينة', lat: 13.1287, lng: 45.3807, zoom: 12, source: 'offline' },
  { id: 'ye-shabwah', name: 'شبوة (عتق)', subtitle: 'محافظة شبوة', category: 'مدينة', lat: 14.5377, lng: 46.8319, zoom: 12, source: 'offline' },
  { id: 'ye-jawf', name: 'الجوف (الحزم)', subtitle: 'محافظة الجوف', category: 'مدينة', lat: 16.1641, lng: 44.7769, zoom: 12, source: 'offline' },
  { id: 'ye-mahrah', name: 'المهرة (الغيضة)', subtitle: 'محافظة المهرة', category: 'مدينة', lat: 16.2079, lng: 52.176, zoom: 12, source: 'offline' },
];

export function searchOfflinePlaces(query: string, limit = 8): MapPlaceResult[] {
  const norm = normalizeArabic(query);
  if (!norm) return YEMEN_OFFLINE_PLACES.slice(0, limit);
  return YEMEN_OFFLINE_PLACES.filter((p) =>
    matchesSmartQuery([p.name, p.subtitle, p.category], norm)
  ).slice(0, limit);
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  type?: string;
  class?: string;
  lat: string;
  lon: string;
}

function mapNominatimCategory(cls?: string, type?: string): string {
  if (cls === 'shop' || type === 'supermarket' || type === 'convenience') return 'محل / بقالة';
  if (cls === 'amenity') {
    if (type === 'pharmacy' || type === 'hospital' || type === 'clinic') return 'صحة / صيدلية';
    if (type === 'school' || type === 'university') return 'تعليم';
    if (type === 'mosque' || type === 'place_of_worship') return 'مسجد';
    if (type === 'fuel') return 'محطة وقود';
    if (type === 'marketplace') return 'سوق';
    if (type === 'restaurant' || type === 'cafe') return 'مطعم / مقهى';
    return 'مرفق';
  }
  if (cls === 'highway') return 'شارع / طريق';
  if (type === 'city' || type === 'town') return 'مدينة';
  if (type === 'village' || type === 'hamlet') return 'قرية';
  if (type === 'suburb' || type === 'neighbourhood' || type === 'quarter') return 'حي';
  return 'موقع';
}

function pickNominatimZoom(cls?: string, type?: string): number {
  if (cls === 'shop' || cls === 'amenity' || cls === 'building') return 16;
  if (cls === 'highway' || type === 'neighbourhood' || type === 'quarter') return 15;
  if (type === 'suburb' || type === 'village') return 14;
  if (type === 'city' || type === 'town') return 12;
  return 13;
}

/**
 * بحث مباشر عن أي مدينة أو حي أو شارع أو بقالة أو معلم عبر OpenStreetMap Nominatim (مجاني بدون مفتاح)
 */
export async function searchOnlinePlacesNominatim(
  query: string,
  signal?: AbortSignal
): Promise<MapPlaceResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const fetchList = async (countryBias: boolean): Promise<NominatimItem[]> => {
    const params = new URLSearchParams({
      format: 'json',
      q,
      limit: '8',
      'accept-language': 'ar',
      addressdetails: '0',
    });
    if (countryBias) params.set('countrycodes', 'ye');
    const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as NominatimItem[]) : [];
  };

  let raw = await fetchList(true);
  if (raw.length === 0) {
    raw = await fetchList(false);
  }

  const out: MapPlaceResult[] = [];
  for (const item of raw) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const parts = item.display_name.split('،').length > 1
      ? item.display_name.split('،')
      : item.display_name.split(',');
    const title = (item.name || parts[0] || item.display_name).trim();
    const subtitle = parts.slice(1, 4).join('، ').trim() || item.display_name;
    out.push({
      id: `osm-${item.place_id}`,
      name: title,
      subtitle,
      category: mapNominatimCategory(item.class, item.type),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      zoom: pickNominatimZoom(item.class, item.type),
      source: 'online',
    });
  }
  return out;
}

/**
 * خدمة مراقبة الاتصال الفعلي بالإنترنت (ConnectivityService)
 * تحاكي connectivity_plus + فحص فعلي للشبكة، وتُطلق المزامنة التلقائية فور استعادة الاتصال.
 */

export interface ConnectivitySnapshot {
  isOnline: boolean;
  isReachable: boolean;
  checkedAt: number;
  latencyMs?: number;
  source: 'probe' | 'navigator';
}

export async function checkRealInternetConnectivity(params?: {
  probeUrl?: string;
  anonKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<ConnectivitySnapshot> {
  const navOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  if (!navOnline) {
    return {
      isOnline: false,
      isReachable: false,
      checkedAt: Date.now(),
      source: 'navigator',
    };
  }

  const probeUrl = (params?.probeUrl || '').trim();
  const fetchFn = params?.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!probeUrl || !fetchFn) {
    return {
      isOnline: navOnline,
      isReachable: navOnline,
      checkedAt: Date.now(),
      source: 'navigator',
    };
  }

  const startedAt = Date.now();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), params?.timeoutMs ?? 4500) : null;
  try {
    const cleanUrl = probeUrl.replace(/\/+$/, '');
    const isSupabaseRoot = cleanUrl.includes('supabase.co') && !cleanUrl.includes('/rest/v1');
    const target = isSupabaseRoot
      ? `${cleanUrl}/auth/v1/settings`
      : cleanUrl.includes('/rest/v1')
        ? cleanUrl
        : `${cleanUrl}/rest/v1/`;
    const headers: Record<string, string> = {};
    if (params?.anonKey) {
      headers.apikey = params.anonKey;
      if (params.anonKey.startsWith('eyJ')) {
        headers.Authorization = `Bearer ${params.anonKey}`;
      }
    }
    const resp = await fetchFn(target, {
      method: isSupabaseRoot ? 'GET' : 'HEAD',
      headers,
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);
    const reachable = resp.status < 500;
    return {
      isOnline: true,
      isReachable: reachable,
      checkedAt: Date.now(),
      latencyMs: Date.now() - startedAt,
      source: 'probe',
    };
  } catch {
    if (timer) clearTimeout(timer);
    return {
      isOnline: navOnline,
      isReachable: false,
      checkedAt: Date.now(),
      source: 'probe',
    };
  }
}

export function subscribeConnectivityEvents(params: {
  onStatusChange: (snap: ConnectivitySnapshot) => void;
  onReconnect: () => void;
  probeUrl?: string;
  anonKey?: string;
}): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let wasOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

  const handleOnline = async () => {
    const snap = await checkRealInternetConnectivity({
      probeUrl: params.probeUrl,
      anonKey: params.anonKey,
    });
    params.onStatusChange(snap);
    if (!wasOnline && snap.isReachable) {
      params.onReconnect();
    }
    wasOnline = snap.isReachable;
  };

  const handleOffline = () => {
    wasOnline = false;
    params.onStatusChange({
      isOnline: false,
      isReachable: false,
      checkedAt: Date.now(),
      source: 'navigator',
    });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}

/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

// Get Supabase credentials using direct static import.meta.env references so Vite bundles Vercel env vars in production
const supabaseUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_URL : '') ||
  '';
const supabaseAnonKey =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_ANON_KEY : '') ||
  '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl && 
  supabaseAnonKey && 
  supabaseUrl !== 'https://your-project.supabase.co' &&
  !supabaseUrl.includes('placeholder')
);

if (!isSupabaseConfigured) {
  console.warn("Supabase credentials (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are not fully configured. Using fallback local state mode.");
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

function normalizeHeadersToRecord(
  inputHeaders?: HeadersInit,
  extraHeaders?: HeadersInit
): Record<string, string> {
  const merged = new Headers(inputHeaders || undefined);
  if (extraHeaders) {
    new Headers(extraHeaders).forEach((value, key) => {
      merged.set(key, value);
    });
  }
  const record: Record<string, string> = {};
  merged.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

async function fetchViaServerTcpRelay(
  urlObj: URL,
  method: string,
  headersRecord: Record<string, string>,
  body: string | undefined,
  signal?: AbortSignal | null
): Promise<Response> {
  const proxyRes = await fetch('/api/supabase-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      targetOrigin: urlObj.origin,
      path: `${urlObj.pathname}${urlObj.search}`,
      method,
      headers: headersRecord,
      body
    }),
    signal: signal || undefined
  });

  // If the proxy route itself didn't reach Supabase (e.g., 404/400/502/504 from local middleware), fall back cleanly to direct fetch
  if (proxyRes.headers.get('x-supabase-proxy-upstream') !== '1') {
    throw new Error('SUPABASE_PROXY_UNAVAILABLE');
  }

  const responseBody = NULL_BODY_STATUSES.has(proxyRes.status)
    ? null
    : await proxyRes.arrayBuffer();

  return new Response(responseBody, {
    status: proxyRes.status,
    statusText: proxyRes.statusText,
    headers: proxyRes.headers
  });
}

/**
 * Custom Supabase fetch wrapper that prevents Chrome HTTP/3 (net::ERR_QUIC_PROTOCOL_ERROR)
 * on heavy REST payloads (orders/documents/vehicles/products) by relaying via same-origin
 * HTTP/TCP `/api/supabase-proxy`, with transparent direct fallback and automatic retry on
 * any network/QUIC stream failure.
 */
const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const isBrowser = typeof window !== 'undefined';
  let urlObj: URL | null = null;
  try {
    urlObj = new URL(rawUrl);
  } catch {
    urlObj = null;
  }

  const isSupabaseRestCall =
    Boolean(isBrowser && urlObj && /^\/rest\/v1\//.test(urlObj.pathname));

  if (!isSupabaseRestCall || !urlObj) {
    return fetch(input, init);
  }

  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headersRecord = normalizeHeadersToRecord(
    input instanceof Request ? input.headers : undefined,
    init?.headers
  );

  let bodyStr: string | undefined = undefined;
  if (typeof init?.body === 'string') {
    bodyStr = init.body;
  } else if (init?.body instanceof URLSearchParams) {
    bodyStr = init.body.toString();
  } else if (input instanceof Request && method !== 'GET' && method !== 'HEAD') {
    try {
      bodyStr = await input.clone().text();
    } catch {
      bodyStr = undefined;
    }
  }

  // Proactively route REST GET/HEAD reads via server HTTP/TCP relay so Chrome never opens
  // multi-stream or heavy-payload QUIC connections directly to *.supabase.co.
  const canRelayFirst =
    (method === 'GET' || method === 'HEAD') &&
    (typeof init?.body === 'undefined' || bodyStr !== undefined);

  if (canRelayFirst) {
    try {
      return await fetchViaServerTcpRelay(
        urlObj,
        method,
        headersRecord,
        undefined,
        init?.signal
      );
    } catch (relayErr: any) {
      if (init?.signal?.aborted) throw relayErr;
      // Fall through to direct browser fetch if relay endpoint is unavailable
    }
  }

  try {
    return await fetch(input, init);
  } catch (networkErr: any) {
    if (init?.signal?.aborted) throw networkErr;
    // Retry failed/QUIC-dropped mutations or reads via same-origin TCP relay when body is serializable
    if (bodyStr !== undefined || method === 'GET' || method === 'HEAD' || method === 'DELETE') {
      try {
        return await fetchViaServerTcpRelay(
          urlObj,
          method,
          headersRecord,
          bodyStr,
          init?.signal
        );
      } catch {
        throw networkErr;
      }
    }
    throw networkErr;
  }
};

// Instantiate Supabase client with HTTP/3 QUIC-resilient fetch wrapper
export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key',
  {
    global: {
      fetch: resilientSupabaseFetch
    }
  }
);

let lastSupabaseError: string | null = null;
export function getLastSupabaseError() {
  return lastSupabaseError;
}

function recordError(context: string, error: any) {
  const msg = error?.message || String(error || 'Unknown error');
  if (error?.code === 'PGRST204' || /Could not find the table/i.test(msg) || (error as any)?.status === 404 || (error as any)?.status === 400) {
    return;
  }
  if (error?.code === '42501' || (error as any)?.status === 401 || /row-level security|permission denied/i.test(msg)) {
    lastSupabaseError = `RLS/Permission blocked on ${context}. Run the SQL recovery script in Admin Settings -> Database.`;
  } else if (error?.code === '22P02') {
    lastSupabaseError = `Column type mismatch on ${context} (${msg}). Ensure 'id' is TEXT, not UUID/BIGINT.`;
  } else {
    lastSupabaseError = `${context}: ${msg}`;
  }
  console.warn(`[Supabase] ${lastSupabaseError}`, error?.hint || '');
}

function parseMissingColumn(error: any): string | null {
  if (!error) return null;
  const msg = error.message || '';
  const pgrstMatch = msg.match(/Could not find the '([^']+)' column/);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = msg.match(/column "([^"]+)" of relation/);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgSelectMatch = msg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i);
  if (pgSelectMatch?.[1]) return pgSelectMatch[1];
  return null;
}

function entityToTable(entity: string): string {
  if (entity === 'emi') return 'emi_records';
  if (entity === 'offlineTransactions' || entity === 'offline-transactions') return 'offline_transactions';
  if (entity === 'staff' || entity === 'staffMembers') return 'staff_members';
  if (entity === 'support_tickets' || entity === 'supportTickets' || entity === 'support-tickets') return 'support_tickets';
  if (entity === 'payment_transactions' || entity === 'paymentTransactions' || entity === 'payment-transactions') return 'payment_transactions';
  if (entity === 'offline_inventory' || entity === 'offlineInventory' || entity === 'offline-inventory') return 'offline_inventory';
  return entity;
}

/**
 * Adaptive upsert that strips ONLY unknown schema-cache columns (PGRST204) instead of discarding unrelated fields.
 */
async function upsertWithSchemaRetry(table: string, rawPayload: Record<string, any>, onConflict = 'id'): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const payload: Record<string, any> = { ...rawPayload };
  for (let attempt = 0; attempt < 50; attempt++) {
    const { data, error } = await supabase
      .from(table)
      .upsert(payload, { onConflict })
      .select('id');

    if (!error) {
      if (Array.isArray(data) && data.length > 0) {
        lastSupabaseError = null;
        return true;
      }
      // PostgREST returned 200/204 with 0 rows (possible silent RLS policy)
      recordError(`${table} upsert`, 'No rows affected (check Supabase RLS policies)');
      return false;
    }

    const missingCol = parseMissingColumn(error);
    if (missingCol && missingCol in payload && missingCol !== 'id') {
      console.warn(`[Supabase] Stripping missing column '${missingCol}' from ${table} payload and retrying.`);
      delete payload[missingCol];
      continue;
    }

    if (error.code === '22P02' || (error.message || '').includes('uuid') || (error.message || '').includes('invalid input syntax for type uuid')) {
      if (payload.id && typeof payload.id === 'string' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id)) {
        payload.id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
          var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
          return v.toString(16);
        });
        console.warn(`[Supabase] Converted non-UUID id to UUID v4 for ${table} upsert and retrying.`);
        continue;
      }
    }

    if (error.code === '23502') {
      const notNullMatch = (error.message || '').match(/null value in column "([^"]+)"/);
      const nnCol = notNullMatch?.[1];
      if (nnCol && payload[nnCol] === null) {
        payload[nnCol] = '';
        continue;
      }
    }

    recordError(`${table} upsert`, error);
    return false;
  }
  return false;
}

/**
 * Adaptive soft-delete / update helper that verifies affected rows and diagnoses RLS silent blocks.
 */
async function updateWithSchemaRetry(
  table: string,
  matchCols: Array<{ col: string; val: string }>,
  rawUpdates: Record<string, any>,
  fallbackInsertData?: Record<string, any>
): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  for (const { col, val } of matchCols) {
    // First check if the row actually exists in Supabase
    const { data: existing, error: selErr } = await supabase
      .from(table)
      .select('id')
      .eq(col, val)
      .maybeSingle();

    if (selErr && selErr.code !== 'PGRST204' && !selErr.message?.includes('column')) {
      recordError(`${table} lookup`, selErr);
    }

    if (!existing) {
      continue;
    }

    const updates: Record<string, any> = { ...rawUpdates };
    for (let attempt = 0; attempt < 30; attempt++) {
      const { data, error } = await supabase
        .from(table)
        .update(updates)
        .eq(col, val)
        .select('id');

      if (!error) {
        if (Array.isArray(data) && data.length > 0) {
          lastSupabaseError = null;
          return true;
        }
        // Row exists in DB, UPDATE returned 0 rows with no error => RLS silently blocked UPDATE!
        recordError(`${table} update`, 'Row exists but 0 rows updated — RLS policy is blocking UPDATE.');
        return false;
      }

      const missingCol = parseMissingColumn(error);
      if (missingCol && missingCol in updates && missingCol !== 'is_deleted') {
        delete updates[missingCol];
        continue;
      }

      recordError(`${table} update`, error);
      return false;
    }
  }

  // Row does not exist in Supabase yet; if fallback data is provided (e.g. soft deleting an item seeded in db.json/localStorage),
  // insert it directly with the trashed state so Recycle Bin persists across refreshes.
  if (fallbackInsertData) {
    return upsertWithSchemaRetry(table, { ...fallbackInsertData, ...rawUpdates });
  }

  // Row simply wasn't stored in Supabase (no stale Supabase copy will resurrect it)
  lastSupabaseError = null;
  return true;
}

async function deleteWithVerify(table: string, matchCols: Array<{ col: string; val: string }>): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  for (const { col, val } of matchCols) {
    const { data: existing } = await supabase
      .from(table)
      .select('id')
      .eq(col, val)
      .maybeSingle();

    if (!existing) continue;

    const { data, error } = await supabase
      .from(table)
      .delete()
      .eq(col, val)
      .select('id');

    if (error) {
      recordError(`${table} delete`, error);
      return false;
    }
    if (!data || data.length === 0) {
      recordError(`${table} delete`, 'Row exists but 0 rows deleted — RLS policy is blocking DELETE.');
      return false;
    }
    lastSupabaseError = null;
    return true;
  }
  lastSupabaseError = null;
  return true;
}

/**
 * Settings Helper
 */
let lastSettingsFetchOk = false;
export function wasLastSettingsFetchSuccessful() {
  return lastSettingsFetchOk;
}

export async function getSettingsFromSupabase() {
  if (!isSupabaseConfigured) {
    lastSettingsFetchOk = false;
    return null;
  }
  try {
    const resById = await supabase
      .from('settings')
      .select('*')
      .eq('id', 'global_settings')
      .maybeSingle();

    if (!resById.error && resById.data && (resById.data.value || resById.data.data)) {
      lastSettingsFetchOk = true;
      return resById.data.value || resById.data.data;
    }

    const resByKey = await supabase
      .from('settings')
      .select('*')
      .eq('key', 'global_settings')
      .maybeSingle();

    if (!resByKey.error && resByKey.data && (resByKey.data.value || resByKey.data.data)) {
      lastSettingsFetchOk = true;
      return resByKey.data.value || resByKey.data.data;
    }

    const resApp = await supabase
      .from('app_settings')
      .select('*')
      .eq('id', 'global_settings')
      .maybeSingle();

    if (!resApp.error && resApp.data && (resApp.data.data || resApp.data.value)) {
      lastSettingsFetchOk = true;
      return resApp.data.data || resApp.data.value;
    }

    // Confirm whether at least one settings query succeeded cleanly (even if 0 rows exist yet)
    lastSettingsFetchOk = !resById.error || !resByKey.error || !resApp.error;
    return null;
  } catch (err) {
    lastSettingsFetchOk = false;
    return null;
  }
}

export async function saveSettingsToSupabase(settingsData: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  try {
    let existingSettings: Record<string, any> = {};
    try {
      const current = await getSettingsFromSupabase();
      if (current && typeof current === 'object') {
        existingSettings = current;
      }
    } catch (_) {}

    const incomingPasscode =
      typeof settingsData.erpPasscode === 'string' ? settingsData.erpPasscode.trim() : '';

    const mergedSettings = {
      ...existingSettings,
      ...settingsData,
      erpPasscode: incomingPasscode || existingSettings.erpPasscode || ''
    };

    const payload = {
      id: 'global_settings',
      key: 'global_settings',
      value: mergedSettings,
      data: mergedSettings,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('settings')
      .upsert(payload, { onConflict: 'id' });

    if (!error) {
      lastSupabaseError = null;
      return true;
    }

    if (error.code === 'PGRST116' || error.message?.includes('key') || error.message?.includes('conflict')) {
      const { error: keyErr } = await supabase
        .from('settings')
        .upsert(payload, { onConflict: 'key' });
      if (!keyErr) {
        lastSupabaseError = null;
        return true;
      }
    }

    // Fallback if 'data' or 'value' column differs on settings table
    const minimalPayload = {
      id: 'global_settings',
      value: mergedSettings,
      updated_at: new Date().toISOString()
    };
    const { error: minErr } = await supabase
      .from('settings')
      .upsert(minimalPayload, { onConflict: 'id' });
    if (!minErr) {
      lastSupabaseError = null;
      return true;
    }

    try {
      const { error: appErr } = await supabase
        .from('app_settings')
        .upsert({
          id: 'global_settings',
          data: mergedSettings,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      if (!appErr) {
        lastSupabaseError = null;
        return true;
      }
    } catch (_) {}

    recordError('settings save', error);
    return false;
  } catch (err) {
    console.error("Error saving settings to Supabase:", err);
    return false;
  }
}

/**
 * Vehicles / Showroom Helper
 */
export async function getVehiclesFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('vehicles')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      recordError('vehicles fetch', error);
      return null;
    }
    return (data || [])
      .filter((v: any) => !v.is_deleted && !v.isDeleted && v.status !== 'deleted')
      .map((v: any) => {
        const imgList = Array.isArray(v.images) && v.images.length > 0 
          ? v.images 
          : (v.image ? [v.image] : ["https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=800"]);
        
        return {
          id: v.id,
          brand: v.brand || '',
          model: v.model || v.name || '',
          name: v.model || v.name || '',
          price: Number(v.price || 0),
          offerPrice: Number(v.offerPrice ?? v.offer_price ?? v.price ?? 0),
          offer_price: Number(v.offer_price ?? v.offerPrice ?? v.price ?? 0),
          emiPrice: Number(v.emiPrice ?? v.emi_price ?? 0),
          emi_price: Number(v.emi_price ?? v.emiPrice ?? 0),
          purchasePrice: Number(v.purchasePrice ?? v.purchase_price ?? v.costPrice ?? v.cost_price ?? 0),
          costPrice: Number(v.costPrice ?? v.cost_price ?? v.purchasePrice ?? v.purchase_price ?? 0),
          stock: Number(v.stock ?? v.stock_quantity ?? 0),
          stockQuantity: Number(v.stockQuantity ?? v.stock_quantity ?? v.stock ?? 0),
          stock_quantity: Number(v.stock_quantity ?? v.stockQuantity ?? v.stock ?? 0),
          stockStatus: v.stockStatus || v.stock_status || (Number(v.stock ?? 0) > 0 ? "In Stock" : "Out of Stock"),
          stock_status: v.stock_status || v.stockStatus || (Number(v.stock ?? 0) > 0 ? "In Stock" : "Out of Stock"),
          status: v.status || 'Available',
          color: v.color || v.colors_eng || '',
          colorsEng: v.colorsEng || v.colors_eng || v.color || '',
          colorsBen: v.colorsBen || v.colors_ben || v.color || '',
          battery: v.battery || v.battery_type_eng || '',
          batteryTypeEng: v.batteryTypeEng || v.battery_type_eng || v.battery || '',
          batteryTypeBen: v.batteryTypeBen || v.battery_type_ben || v.battery || '',
          motor: v.motor || v.motor_power || '',
          motorPower: v.motorPower || v.motor_power || v.motor || '',
          range: v.range || '',
          chargingTime: v.chargingTime || v.charging_time || '4-5 Hours',
          topSpeed: v.topSpeed || v.top_speed || '',
          top_speed: v.top_speed || v.topSpeed || '',
          warrantyEng: v.warrantyEng || v.warranty_eng || '3 Years Battery Warranty',
          warrantyBen: v.warrantyBen || v.warranty_ben || '৩ বছরের ব্যাটারি ওয়ারেন্টি',
          image: v.image || imgList[0],
          images: imgList,
          videoUrl: v.videoUrl || v.video_url || '',
          video_url: v.video_url || v.videoUrl || '',
          videoPromoUrl: v.videoPromoUrl || v.video_promo_url || v.video_url || '',
          spin360Url: v.spin360Url || v.spin360_url || '',
          descriptionEng: v.descriptionEng || v.description_eng || v.description || '',
          descriptionBen: v.descriptionBen || v.description_ben || v.description || '',
          description: v.description || v.descriptionEng || v.description_eng || '',
          createdAt: v.createdAt || v.created_at || new Date().toISOString()
        };
      });
  } catch (err) {
    console.error("Error fetching vehicles from Supabase:", err);
    return null;
  }
}

export async function saveVehicleToSupabase(vehicle: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const payload: Record<string, any> = {
    id: vehicle.id || `v_${Date.now()}`,
    brand: vehicle.brand || '',
    model: vehicle.model || vehicle.name || '',
    price: Number(vehicle.price || 0),
    offer_price: Number(vehicle.offerPrice ?? vehicle.offer_price ?? 0),
    emi_price: Number(vehicle.emiPrice ?? vehicle.emi_price ?? 0),
    purchase_price: Number(vehicle.purchasePrice ?? vehicle.purchase_price ?? vehicle.costPrice ?? vehicle.cost_price ?? 0),
    cost_price: Number(vehicle.costPrice ?? vehicle.cost_price ?? vehicle.purchasePrice ?? vehicle.purchase_price ?? 0),
    stock: Number(vehicle.stock ?? vehicle.stockQuantity ?? vehicle.stock_quantity ?? 0),
    stock_quantity: Number(vehicle.stockQuantity ?? vehicle.stock_quantity ?? vehicle.stock ?? 0),
    stock_status: vehicle.stockStatus || vehicle.stock_status || 'In Stock',
    status: vehicle.status || 'Available',
    color: vehicle.color || vehicle.colorsEng || '',
    colors_eng: vehicle.colorsEng || vehicle.colors_eng || vehicle.color || '',
    colors_ben: vehicle.colorsBen || vehicle.colors_ben || '',
    battery: vehicle.battery || vehicle.batteryTypeEng || '',
    battery_type_eng: vehicle.batteryTypeEng || vehicle.battery_type_eng || vehicle.battery || '',
    battery_type_ben: vehicle.batteryTypeBen || vehicle.battery_type_ben || '',
    motor: vehicle.motor || vehicle.motorPower || '',
    motor_power: vehicle.motorPower || vehicle.motor_power || vehicle.motor || '',
    range: vehicle.range || '',
    charging_time: vehicle.chargingTime || vehicle.charging_time || '4-5 Hours',
    top_speed: vehicle.top_speed || vehicle.topSpeed || '',
    warranty_eng: vehicle.warrantyEng || vehicle.warranty_eng || '',
    warranty_ben: vehicle.warrantyBen || vehicle.warranty_ben || '',
    image: vehicle.image || (vehicle.images && vehicle.images[0]) || '',
    images: Array.isArray(vehicle.images) ? vehicle.images : (vehicle.image ? [vehicle.image] : []),
    video_url: vehicle.videoUrl || vehicle.video_url || '',
    video_promo_url: vehicle.videoPromoUrl || vehicle.video_promo_url || '',
    spin360_url: vehicle.spin360Url || vehicle.spin360_url || '',
    description: vehicle.description || vehicle.descriptionEng || '',
    description_eng: vehicle.descriptionEng || vehicle.description_eng || vehicle.description || '',
    description_ben: vehicle.descriptionBen || vehicle.description_ben || '',
    is_deleted: Boolean(vehicle.is_deleted ?? vehicle.isDeleted ?? false),
    created_at: vehicle.created_at || vehicle.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  return upsertWithSchemaRetry('vehicles', payload);
}

export async function softDeleteVehicleInSupabase(id: string, vehicleData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = vehicleData ? { id, brand: vehicleData.brand || '', model: vehicleData.model || '', price: Number(vehicleData.price || 0) } : undefined;
  return updateWithSchemaRetry('vehicles', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function restoreVehicleInSupabase(id: string) {
  return updateWithSchemaRetry('vehicles', [{ col: 'id', val: id }], {
    is_deleted: false,
    status: 'Available',
    deleted_at: null,
    updated_at: new Date().toISOString()
  });
}

export async function permanentDeleteVehicleFromSupabase(id: string) {
  return deleteWithVerify('vehicles', [{ col: 'id', val: id }]);
}

export async function deleteVehicleFromSupabase(id: string) {
  return softDeleteVehicleInSupabase(id);
}

/**
 * Products & Spare Parts Helper
 */
export async function getProductsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      recordError('products fetch', error);
      return null;
    }
    return (data || [])
      .filter((p: any) => !p.is_deleted && !p.isDeleted && p.status !== 'deleted')
      .map((p: any) => {
        const engTitle = p.titleEng || p.title_eng || p.name || p.title || '';
        const benTitle = p.titleBen || p.title_ben || engTitle;
        const imgList = Array.isArray(p.images) && p.images.length > 0
          ? p.images
          : (p.image ? [p.image] : ["https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?w=800"]);

        const regPrice = Number(p.price || 0);
        const rawOffer = Number(p.offerPrice !== undefined ? p.offerPrice : (p.offer_price !== undefined ? p.offer_price : 0));
        const finalOffer = (rawOffer > 0) ? rawOffer : regPrice;
        const finalPrice = (regPrice > 0) ? regPrice : finalOffer;

        return {
          id: p.id,
          titleEng: engTitle,
          titleBen: benTitle,
          title_eng: engTitle,
          title_ben: benTitle,
          name: engTitle,
          title: engTitle,
          category: p.category || 'General',
          brand: p.brand || 'Sudipta Power',
          price: finalPrice,
          offerPrice: finalOffer,
          offer_price: finalOffer,
          purchasePrice: Number(p.purchasePrice !== undefined ? p.purchasePrice : (p.purchase_price !== undefined ? p.purchase_price : 0)),
          purchase_price: Number(p.purchase_price !== undefined ? p.purchase_price : (p.purchasePrice !== undefined ? p.purchasePrice : 0)),
          costPrice: Number(p.costPrice ?? p.cost_price ?? p.purchasePrice ?? p.purchase_price ?? 0),
          stock: Number(p.stock || 0),
          status: p.status || 'Active',
          images: imgList,
          image: p.image || imgList[0],
          descriptionEng: p.descriptionEng || p.description_eng || p.description || '',
          descriptionBen: p.descriptionBen || p.description_ben || p.description || '',
          description_eng: p.description_eng || p.descriptionEng || p.description || '',
          description_ben: p.description_ben || p.descriptionBen || p.description || '',
          description: p.description || p.descriptionEng || p.description_eng || '',
          deliveryCharge: Number(p.deliveryCharge ?? p.delivery_charge ?? 0),
          delivery_charge: Number(p.delivery_charge ?? p.deliveryCharge ?? 0),
          createdAt: p.createdAt || p.created_at || new Date().toISOString()
        };
      });
  } catch (err) {
    console.error("Error fetching products from Supabase:", err);
    return null;
  }
}

export async function saveProductToSupabase(product: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const regPrice = Number(product.price || 0);
  const rawOffer = Number(product.offerPrice !== undefined ? product.offerPrice : (product.offer_price !== undefined ? product.offer_price : 0));
  const offerPriceToSave = rawOffer > 0 ? rawOffer : regPrice;
  const finalPriceToSave = regPrice > 0 ? regPrice : offerPriceToSave;

  const payload: Record<string, any> = {
    id: product.id || `p_${Date.now()}`,
    name: product.name || product.titleEng || product.title || '',
    title_eng: product.titleEng || product.title_eng || product.name || '',
    title_ben: product.titleBen || product.title_ben || '',
    category: product.category || 'General',
    brand: product.brand || 'Sudipta Power',
    price: finalPriceToSave,
    offer_price: offerPriceToSave,
    purchase_price: Number(product.purchasePrice ?? product.purchase_price ?? 0),
    cost_price: Number(product.costPrice ?? product.cost_price ?? product.purchasePrice ?? product.purchase_price ?? 0),
    stock: Number(product.stock || 0),
    status: product.status || 'Active',
    image: (product.images && product.images[0]) || product.image || '',
    images: Array.isArray(product.images) ? product.images : (product.image ? [product.image] : []),
    description: product.description || product.descriptionEng || '',
    description_eng: product.descriptionEng || product.description_eng || product.description || '',
    description_ben: product.descriptionBen || product.description_ben || '',
    delivery_charge: Number(product.deliveryCharge ?? product.delivery_charge ?? 0),
    is_deleted: Boolean(product.is_deleted ?? product.isDeleted ?? false),
    created_at: product.created_at || product.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  return upsertWithSchemaRetry('products', payload);
}

export async function softDeleteProductInSupabase(id: string, productData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = productData ? { id, name: productData.titleEng || productData.name || 'Product', price: Number(productData.price || 0) } : undefined;
  return updateWithSchemaRetry('products', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function restoreProductInSupabase(id: string) {
  return updateWithSchemaRetry('products', [{ col: 'id', val: id }], {
    is_deleted: false,
    status: 'Active',
    deleted_at: null,
    updated_at: new Date().toISOString()
  });
}

export async function permanentDeleteProductFromSupabase(id: string) {
  return deleteWithVerify('products', [{ col: 'id', val: id }]);
}

export async function deleteProductFromSupabase(id: string) {
  return softDeleteProductInSupabase(id);
}

/**
 * Client-side image compression before base64 persistence to prevent multi-MB DB payloads
 */
export function compressImageFileToDataUrl(
  file: File,
  maxDim = 1280,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!file.type.startsWith('image/') || typeof document === 'undefined') {
        resolve(rawDataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Orders Helper
 */
const LIGHTWEIGHT_ORDER_COLUMNS_LIST = [
  'id',
  'order_id',
  'customer_name',
  'customer_phone',
  'customer_email',
  'customer_address',
  'shipping_address',
  'items',
  'total_amount',
  'status',
  'order_status',
  'previous_status',
  'payment_method',
  'utr_number',
  'payment_phone',
  'expected_delivery_date',
  'expected_delivery_time',
  'delivery_partner_name',
  'delivery_partner_phone',
  'delivery_partner_info',
  'is_verified',
  'partner_assigned',
  'notes',
  'awb_number',
  'tracking_id',
  'carrier',
  'delivery_method',
  'selected_carrier',
  'delivery_log_status',
  'weight',
  'dimensions',
  'pickup_scheduled',
  'tracking_checkpoints',
  'is_deleted',
  'created_at',
  'updated_at'
];

const SAFE_FALLBACK_ORDER_COLUMNS = [
  'id',
  'order_id',
  'customer_name',
  'customer_phone',
  'total_amount',
  'status',
  'payment_method',
  'utr_number',
  'is_verified',
  'is_deleted',
  'created_at',
  'updated_at'
];

export async function getOrdersFromSupabase(options?: { includeMedia?: boolean }) {
  if (!isSupabaseConfigured) return null;
  const includeMedia = options?.includeMedia === true;

  try {
    let currentCols = [...LIGHTWEIGHT_ORDER_COLUMNS_LIST];
    let useOrderByCreatedAt = true;
    let data: any[] | null = null;
    let error: any = null;

    if (includeMedia) {
      const res = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);
      data = res.data as any[] | null;
      error = res.error;
    } else {
      for (let attempt = 0; attempt < 12; attempt++) {
        let query = supabase
          .from('orders')
          .select(currentCols.join(', ') as '*');
        if (useOrderByCreatedAt && currentCols.includes('created_at')) {
          query = query.order('created_at', { ascending: false });
        }
        const res = await query.limit(20);
        data = res.data as any[] | null;
        error = res.error;

        if (!error) break;

        const isSchemaIssue =
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          /does not exist/i.test(error.message || '') ||
          /Could not find/i.test(error.message || '');

        if (!isSchemaIssue) break;

        const missingCol = parseMissingColumn(error);
        if (missingCol && currentCols.includes(missingCol)) {
          currentCols = currentCols.filter(c => c !== missingCol);
          if (missingCol === 'created_at') useOrderByCreatedAt = false;
          continue;
        }

        if (useOrderByCreatedAt && /created_at/i.test(error.message || '')) {
          useOrderByCreatedAt = false;
          currentCols = currentCols.filter(c => c !== 'created_at');
          continue;
        }

        // Last-resort lightweight column projection (NEVER select('*') to avoid multi-MB TOAST timeouts)
        if (currentCols.length > SAFE_FALLBACK_ORDER_COLUMNS.length) {
          currentCols = SAFE_FALLBACK_ORDER_COLUMNS.filter(c => useOrderByCreatedAt || c !== 'created_at');
          continue;
        }

        break;
      }
    }

    if (error) {
      recordError('orders fetch', error);
      return null;
    }

    const activeRows = (data || []).filter((o: any) => !o.is_deleted && !o.isDeleted && o.status !== 'deleted');

    // Lightweight PK-scoped check to flag which orders have stored payment proofs without fetching base64 blobs
    const proofIdSet = new Set<string>();
    if (!includeMedia && activeRows.length > 0) {
      const rowIds = activeRows.map((o: any) => o.id).filter(Boolean);
      if (rowIds.length > 0) {
        try {
          const [ssRes, ppRes] = await Promise.allSettled([
            supabase.from('orders').select('id').in('id', rowIds).neq('payment_screenshot', ''),
            supabase.from('orders').select('id').in('id', rowIds).neq('payment_proof', '')
          ]);
          if (ssRes.status === 'fulfilled' && !ssRes.value.error && Array.isArray(ssRes.value.data)) {
            ssRes.value.data.forEach((r: any) => {
              if (r?.id) proofIdSet.add(String(r.id));
            });
          }
          if (ppRes.status === 'fulfilled' && !ppRes.value.error && Array.isArray(ppRes.value.data)) {
            ppRes.value.data.forEach((r: any) => {
              if (r?.id) proofIdSet.add(String(r.id));
            });
          }
        } catch (_) {}
      }
    }

    const orders = activeRows.map((o: any) => {
      const proof = o.paymentScreenshot || o.payment_screenshot || o.paymentProof || o.payment_proof || '';
      const addr = o.customerAddress || o.customer_address || o.shippingAddress || o.shipping_address || '';
      const resolvedId = o.id || o.order_id;
      const hasProof = Boolean(proof) || proofIdSet.has(String(resolvedId));
      return {
        id: resolvedId,
        orderId: o.orderId || o.order_id || o.id,
        order_id: o.order_id || o.orderId || o.id,
        customerId: o.customerId || o.customer_id || o.customerPhone || o.customer_phone || '',
        customerName: o.customerName || o.customer_name || '',
        customer_name: o.customer_name || o.customerName || '',
        customerPhone: o.customerPhone || o.customer_phone || '',
        customer_phone: o.customer_phone || o.customerPhone || '',
        customerEmail: o.customerEmail || o.customer_email || null,
        customerAddress: addr,
        shippingAddress: o.shippingAddress || o.shipping_address || addr,
        items: Array.isArray(o.items) ? o.items : [],
        totalAmount: Number(o.totalAmount ?? o.total_amount ?? 0),
        total_amount: Number(o.total_amount ?? o.totalAmount ?? 0),
        status: o.status || o.order_status || 'Pending Verification',
        order_status: o.order_status || o.status || 'Pending Verification',
        previousStatus: o.previousStatus || o.previous_status || null,
        paymentMethod: o.paymentMethod || o.payment_method || 'UPI',
        utrNumber: o.utrNumber || o.utr_number || '',
        paymentPhone: o.paymentPhone || o.payment_phone || '',
        paymentScreenshot: proof,
        paymentProof: proof,
        hasPaymentProof: hasProof,
        expectedDeliveryDate: o.expectedDeliveryDate || o.expected_delivery_date || '',
        expectedDeliveryTime: o.expectedDeliveryTime || o.expected_delivery_time || '',
        deliveryPartnerName: o.deliveryPartnerName || o.delivery_partner_name || o.delivery_partner_info?.name || '',
        deliveryPartnerPhone: o.deliveryPartnerPhone || o.delivery_partner_phone || o.delivery_partner_info?.phone || '',
        delivery_partner_info: o.delivery_partner_info || undefined,
        isVerified: o.isVerified ?? o.is_verified ?? false,
        is_verified: o.is_verified ?? o.isVerified ?? false,
        partnerAssigned: o.partnerAssigned ?? o.partner_assigned ?? false,
        partner_assigned: o.partner_assigned ?? o.partnerAssigned ?? false,
        notes: o.notes || '',
        awbNumber: o.awbNumber || o.awb_number || '',
        trackingId: o.trackingId || o.tracking_id || o.awbNumber || o.awb_number || '',
        carrier: o.carrier || '',
        deliveryMethod: o.deliveryMethod || o.delivery_method || 'Self',
        selectedCarrier: o.selectedCarrier || o.selected_carrier || 'Delhivery',
        deliveryLogStatus: o.deliveryLogStatus || o.delivery_log_status || 'Pending Assignment',
        shippingLabelUrl: o.shippingLabelUrl || o.shipping_label_url || '',
        weight: o.weight || '',
        dimensions: o.dimensions || '',
        pickupScheduled: Boolean(o.pickupScheduled ?? o.pickup_scheduled ?? false),
        trackingCheckpoints: Array.isArray(o.trackingCheckpoints)
          ? o.trackingCheckpoints
          : (Array.isArray(o.tracking_checkpoints) ? o.tracking_checkpoints : []),
        createdAt: o.createdAt || o.created_at || new Date().toISOString(),
        updatedAt: o.updatedAt || o.updated_at || o.createdAt || o.created_at || ''
      };
    });

    orders.sort((a: any, b: any) => {
      const timeA = new Date(a.createdAt || a.created_at || a.date || 0).getTime();
      const timeB = new Date(b.createdAt || b.created_at || b.date || 0).getTime();
      return timeB - timeA;
    });
    return orders;
  } catch (err) {
    console.error("Error fetching orders from Supabase:", err);
    return null;
  }
}

export async function getOrderMediaFromSupabase(orderId: string): Promise<{
  paymentScreenshot: string;
  paymentProof: string;
  shippingLabelUrl: string;
} | null> {
  if (!isSupabaseConfigured || !orderId) return null;
  try {
    let mediaCols = ['id', 'payment_screenshot', 'payment_proof', 'shipping_label_url'];
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase
        .from('orders')
        .select(mediaCols.join(', ') as '*')
        .eq('id', orderId)
        .maybeSingle();

      if (!error) {
        if (!data) return null;
        const row = data as Record<string, any>;
        const screenshot = row.payment_screenshot || row.payment_proof || '';
        return {
          paymentScreenshot: screenshot,
          paymentProof: row.payment_proof || screenshot,
          shippingLabelUrl: row.shipping_label_url || ''
        };
      }

      const missingCol = parseMissingColumn(error);
      if (missingCol && mediaCols.includes(missingCol) && missingCol !== 'id') {
        mediaCols = mediaCols.filter(c => c !== missingCol);
        continue;
      }

      recordError('order media fetch', error);
      return null;
    }
    return null;
  } catch (err) {
    console.error('Error fetching single order media from Supabase:', err);
    return null;
  }
}

export async function saveOrderToSupabase(order: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const orderId = order.id || order.orderId || order.order_id || `ord_${Date.now()}`;
  const proof = order.paymentScreenshot || order.payment_screenshot || order.paymentProof || order.payment_proof || '';
  const shippingLabel = order.shippingLabelUrl || order.shipping_label_url || '';
  const addr = order.shippingAddress || order.shipping_address || order.customerAddress || order.customer_address || '';
  const partnerName = order.deliveryPartnerName || order.delivery_partner_name || '';
  const partnerPhone = order.deliveryPartnerPhone || order.delivery_partner_phone || '';
  const statusVal = order.status || order.order_status || 'Pending Verification';

  const payload: Record<string, any> = {
    id: orderId,
    order_id: order.orderId || order.order_id || orderId,
    customer_name: order.customerName || order.customer_name || '',
    customer_phone: order.customerPhone || order.customer_phone || '',
    customer_email: order.customerEmail || order.customer_email || null,
    customer_address: order.customerAddress || order.customer_address || addr,
    items: Array.isArray(order.items) ? order.items : [],
    total_amount: Number(order.totalAmount !== undefined ? order.totalAmount : (order.total_amount !== undefined ? order.total_amount : 0)),
    status: statusVal,
    order_status: statusVal,
    previous_status: order.previousStatus || order.previous_status || null,
    payment_method: order.paymentMethod || order.payment_method || 'UPI',
    shipping_address: addr,
    utr_number: order.utrNumber || order.utr_number || '',
    payment_phone: order.paymentPhone || order.payment_phone || '',
    expected_delivery_date: order.expectedDeliveryDate || order.expected_delivery_date || '',
    expected_delivery_time: order.expectedDeliveryTime || order.expected_delivery_time || '',
    delivery_partner_name: partnerName,
    delivery_partner_phone: partnerPhone,
    delivery_partner_info: order.delivery_partner_info || (partnerName ? { name: partnerName, phone: partnerPhone } : {}),
    is_verified: Boolean(order.isVerified ?? order.is_verified ?? (statusVal !== 'Pending Verification' && statusVal !== 'Pending Verify')),
    partner_assigned: Boolean(order.partnerAssigned ?? order.partner_assigned ?? (!!partnerName || !!partnerPhone)),
    notes: order.notes || '',
    awb_number: order.awbNumber || order.awb_number || '',
    tracking_id: order.trackingId || order.tracking_id || order.awbNumber || order.awb_number || '',
    carrier: order.carrier || '',
    delivery_method: order.deliveryMethod || order.delivery_method || 'Self',
    selected_carrier: order.selectedCarrier || order.selected_carrier || 'Delhivery',
    delivery_log_status: order.deliveryLogStatus || order.delivery_log_status || 'Pending Assignment',
    weight: order.weight || '',
    dimensions: order.dimensions || '',
    pickup_scheduled: Boolean(order.pickupScheduled ?? order.pickup_scheduled ?? false),
    tracking_checkpoints: Array.isArray(order.trackingCheckpoints) ? order.trackingCheckpoints : (order.tracking_checkpoints || []),
    is_deleted: Boolean(order.is_deleted ?? order.isDeleted ?? false),
    created_at: order.created_at || order.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  // Preserve existing media blobs when updating orders loaded via lightweight projection
  if (proof || order._explicitClearMedia === true) {
    payload.payment_screenshot = proof;
    payload.payment_proof = proof;
  }
  if (shippingLabel || order._explicitClearMedia === true) {
    payload.shipping_label_url = shippingLabel;
  }

  return upsertWithSchemaRetry('orders', payload);
}

export async function updateOrderStatusInSupabase(orderId: string, status: string) {
  return updateWithSchemaRetry(
    'orders',
    [{ col: 'id', val: orderId }, { col: 'order_id', val: orderId }],
    { status, order_status: status, updated_at: new Date().toISOString() }
  );
}

export async function softDeleteOrderInSupabase(orderId: string, orderData?: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const now = new Date().toISOString();

  // Preserve previous status if row exists in Supabase
  let prevStatus = orderData?.status && orderData.status !== 'deleted' ? orderData.status : 'Delivered';
  try {
    const { data: existing } = await supabase
      .from('orders')
      .select('status')
      .or(`id.eq.${orderId},order_id.eq.${orderId}`)
      .maybeSingle();
    if (existing?.status && existing.status !== 'deleted') {
      prevStatus = existing.status;
    }
  } catch (_) {}

  const fallback = orderData
    ? {
        id: orderId,
        order_id: orderData.orderId || orderId,
        customer_name: orderData.customerName || '',
        customer_phone: orderData.customerPhone || '',
        items: orderData.items || [],
        total_amount: Number(orderData.totalAmount || 0)
      }
    : undefined;

  return updateWithSchemaRetry(
    'orders',
    [{ col: 'id', val: orderId }, { col: 'order_id', val: orderId }],
    {
      is_deleted: true,
      previous_status: prevStatus,
      status: 'deleted',
      deleted_at: now,
      updated_at: now
    },
    fallback
  );
}

export async function restoreOrderInSupabase(orderId: string, status = 'Delivered') {
  return updateWithSchemaRetry(
    'orders',
    [{ col: 'id', val: orderId }, { col: 'order_id', val: orderId }],
    {
      is_deleted: false,
      status,
      order_status: status,
      deleted_at: null,
      updated_at: new Date().toISOString()
    }
  );
}

export async function permanentDeleteOrderFromSupabase(orderId: string) {
  return deleteWithVerify('orders', [{ col: 'id', val: orderId }, { col: 'order_id', val: orderId }]);
}

/**
 * Customers Helper
 */
export function normalizeCustomerPhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function mergeUniqueStrings(a: any[], b: any[]): any[] {
  const seen = new Set<string>();
  const result: any[] = [];
  for (const item of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    const key = typeof item === 'string' ? item : JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

export function dedupeCustomers<T extends Record<string, any>>(list: T[]): T[] {
  const byKey = new Map<string, T>();
  const orderKeys: string[] = [];

  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || raw.is_deleted || raw.isDeleted || raw.status === 'deleted') continue;
    const phoneKey = normalizeCustomerPhone(raw.phone);
    const key = phoneKey ? `phone:${phoneKey}` : `id:${raw.id || Math.random()}`;
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, raw);
      orderKeys.push(key);
      continue;
    }

    const existingTs = new Date(existing.updatedAt || existing.updated_at || existing.createdAt || existing.created_at || 0).getTime() || 0;
    const currentTs = new Date(raw.updatedAt || raw.updated_at || raw.createdAt || raw.created_at || 0).getTime() || 0;
    const primary = currentTs >= existingTs ? raw : existing;
    const secondary = currentTs >= existingTs ? existing : raw;

    byKey.set(key, {
      ...secondary,
      ...primary,
      name: primary.name || secondary.name || '',
      phone: primary.phone || secondary.phone || '',
      email: primary.email || secondary.email || '',
      address: primary.address || secondary.address || '',
      photo: primary.photo || secondary.photo || '',
      vehicleDetails: primary.vehicleDetails || secondary.vehicleDetails || '',
      serviceHistory: mergeUniqueStrings(primary.serviceHistory, secondary.serviceHistory),
      paymentHistory: mergeUniqueStrings(primary.paymentHistory, secondary.paymentHistory),
      emiRecords: mergeUniqueStrings(primary.emiRecords, secondary.emiRecords),
      callLogs: mergeUniqueStrings(primary.callLogs, secondary.callLogs),
      callStatus:
        primary.callStatus && primary.callStatus !== 'pending'
          ? primary.callStatus
          : (secondary.callStatus || primary.callStatus || 'pending')
    } as T);
  }

  return orderKeys.map((k) => byKey.get(k)!).filter(Boolean);
}

export async function getCustomersFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      recordError('customers fetch', error);
      return null;
    }
    const mapped = (data || [])
      .filter((c: any) => !c.is_deleted && !c.isDeleted && c.status !== 'deleted')
      .map((c: any) => ({
        id: c.id,
        name: String(c.name || '').trim(),
        phone: String(c.phone || '').trim(),
        email: c.email || '',
        address: c.address || '',
        status: c.status || 'Active',
        photo: c.photo || '',
        vehicleDetails: c.vehicleDetails || c.vehicle_details || c.vehicleModel || '',
        serviceHistory: Array.isArray(c.serviceHistory) ? c.serviceHistory : (Array.isArray(c.service_history) ? c.service_history : []),
        paymentHistory: Array.isArray(c.paymentHistory) ? c.paymentHistory : (Array.isArray(c.payment_history) ? c.payment_history : []),
        emiRecords: Array.isArray(c.emiRecords) ? c.emiRecords : (Array.isArray(c.emi_records) ? c.emi_records : []),
        callStatus: (c.callStatus || c.call_status || 'pending') as 'pending' | 'will_visit' | 'call_later',
        callLogs: Array.isArray(c.callLogs) ? c.callLogs : (Array.isArray(c.call_logs) ? c.call_logs : []),
        createdAt: c.createdAt || c.created_at || c.updated_at || c.updatedAt || '',
        updatedAt: c.updatedAt || c.updated_at || c.createdAt || c.created_at || ''
      }));
    return dedupeCustomers(mapped);
  } catch (err) {
    console.error("Error fetching customers from Supabase:", err);
    return null;
  }
}

export async function saveCustomerToSupabase(customer: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const trimmedName = String(customer.name || '').trim();
  const trimmedPhone = String(customer.phone || '').trim();
  const phoneKey = normalizeCustomerPhone(trimmedPhone);
  let targetId = customer.id || `c_${Date.now()}`;

  // Reuse an existing active row matching the same normalized phone number so duplicates are never created
  if (phoneKey) {
    try {
      const { data: matches } = await supabase
        .from('customers')
        .select('id, phone, is_deleted, status')
        .ilike('phone', `%${phoneKey.slice(-10)}%`)
        .limit(10);
      if (Array.isArray(matches)) {
        const activeMatch = matches.find(
          (row: any) =>
            row?.id &&
            !row.is_deleted &&
            row.status !== 'deleted' &&
            normalizeCustomerPhone(row.phone) === phoneKey
        );
        if (activeMatch?.id) {
          targetId = activeMatch.id;
        }
      }
    } catch (_) {}
  }

  const payload: Record<string, any> = {
    id: targetId,
    name: trimmedName,
    phone: trimmedPhone,
    email: customer.email || null,
    address: customer.address || '',
    status: customer.status || 'Active',
    photo: customer.photo || '',
    vehicle_details: customer.vehicleDetails || customer.vehicle_details || '',
    service_history: customer.serviceHistory || customer.service_history || [],
    payment_history: customer.paymentHistory || customer.payment_history || [],
    emi_records: customer.emiRecords || customer.emi_records || [],
    call_status: customer.callStatus || customer.call_status || 'pending',
    call_logs: Array.isArray(customer.callLogs) ? customer.callLogs : (Array.isArray(customer.call_logs) ? customer.call_logs : []),
    is_deleted: Boolean(customer.is_deleted ?? customer.isDeleted ?? false),
    created_at: customer.created_at || customer.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  return upsertWithSchemaRetry('customers', payload);
}

export async function softDeleteCustomerInSupabase(id: string, customerData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = customerData ? { id, name: customerData.name || 'Customer', phone: customerData.phone || '' } : undefined;
  return updateWithSchemaRetry('customers', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function restoreCustomerInSupabase(id: string) {
  return updateWithSchemaRetry('customers', [{ col: 'id', val: id }], {
    is_deleted: false,
    status: 'Active',
    deleted_at: null,
    updated_at: new Date().toISOString()
  });
}

export async function permanentDeleteCustomerFromSupabase(id: string) {
  return deleteWithVerify('customers', [{ col: 'id', val: id }]);
}

export async function deleteCustomerFromSupabase(id: string) {
  return softDeleteCustomerInSupabase(id);
}

/**
 * Service Bookings / Job Cards Helper
 */
export async function getBookingsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      recordError('bookings fetch', error);
      return null;
    }
    return (data || [])
      .filter((b: any) => !b.is_deleted && !b.isDeleted && b.status !== 'deleted')
      .map((b: any) => ({
        id: b.id,
        customerName: b.customerName || b.customer_name || '',
        customerPhone: b.customerPhone || b.customer_phone || '',
        vehicleDetails: b.vehicleDetails || b.vehicle_details || b.vehicle_model || b.vehicleModel || '',
        vehicleNumber: b.vehicleNumber || b.vehicle_number || '',
        bookingDate: b.bookingDate || b.booking_date || (b.created_at ? String(b.created_at).split('T')[0] : ''),
        serviceType: b.serviceType || b.service_type || 'General Service',
        repairDetails: b.repairDetails || b.repair_details || b.issue_description || b.issueDescription || '',
        technicianName: b.technicianName || b.technician_name || 'Unassigned',
        partsUsed: Array.isArray(b.partsUsed) ? b.partsUsed : (Array.isArray(b.parts_used) ? b.parts_used : []),
        serviceCharge: Number(b.serviceCharge ?? b.service_charge ?? 0),
        totalAmount: Number(b.totalAmount ?? b.total_amount ?? b.estimated_cost ?? 0),
        paymentStatus: b.paymentStatus || b.payment_status || 'Unpaid',
        status: b.status || 'Pending',
        customerGstin: b.customerGstin || b.customer_gstin || '',
        createdAt: b.createdAt || b.created_at || new Date().toISOString()
      }));
  } catch (err) {
    console.error("Error fetching bookings from Supabase:", err);
    return null;
  }
}

export async function saveBookingToSupabase(booking: Record<string, any>) {
  if (!isSupabaseConfigured) return false;
  const vehicleText = booking.vehicleDetails || booking.vehicle_details || booking.vehicle_model || booking.vehicleModel || '';
  const repairText = booking.repairDetails || booking.repair_details || booking.issue_description || booking.issueDescription || '';
  const parts = Array.isArray(booking.partsUsed) ? booking.partsUsed : (Array.isArray(booking.parts_used) ? booking.parts_used : []);
  const total = Number(booking.totalAmount ?? booking.total_amount ?? booking.estimated_cost ?? booking.estimatedCost ?? 0);

  const payload: Record<string, any> = {
    id: booking.id || `s_${Date.now()}`,
    customer_name: booking.customer_name || booking.customerName || '',
    customer_phone: booking.customer_phone || booking.customerPhone || '',
    vehicle_model: vehicleText,
    vehicle_details: vehicleText,
    vehicle_number: booking.vehicle_number || booking.vehicleNumber || '',
    booking_date: booking.bookingDate || booking.booking_date || '',
    service_type: booking.service_type || booking.serviceType || 'General Service',
    issue_description: repairText,
    repair_details: repairText,
    technician_name: booking.technicianName || booking.technician_name || 'Unassigned',
    parts_used: parts,
    service_charge: Number(booking.serviceCharge ?? booking.service_charge ?? 0),
    estimated_cost: total,
    total_amount: total,
    payment_status: booking.paymentStatus || booking.payment_status || 'Unpaid',
    customer_gstin: booking.customerGstin || booking.customer_gstin || '',
    status: booking.status || 'Pending',
    is_deleted: Boolean(booking.is_deleted ?? booking.isDeleted ?? false),
    created_at: booking.created_at || booking.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  return upsertWithSchemaRetry('bookings', payload);
}

export async function softDeleteBookingInSupabase(id: string, bookingData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = bookingData ? { id, customer_name: bookingData.customerName || '', customer_phone: bookingData.customerPhone || '' } : undefined;
  return updateWithSchemaRetry('bookings', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function restoreBookingInSupabase(id: string) {
  return updateWithSchemaRetry('bookings', [{ col: 'id', val: id }], {
    is_deleted: false,
    status: 'Pending',
    deleted_at: null,
    updated_at: new Date().toISOString()
  });
}

export async function permanentDeleteBookingFromSupabase(id: string) {
  return deleteWithVerify('bookings', [{ col: 'id', val: id }]);
}

/**
 * EMI, Expenses, Enquiries, Announcements, Invoices Helpers
 */
export async function getEmiFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.from('emi_records').select('*').order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((e: any) => !e.is_deleted && !e.isDeleted && e.status !== 'deleted')
      .map((e: any) => ({
        id: e.id,
        customerId: e.customerId || e.customer_id || '',
        customerName: e.customerName || e.customer_name || '',
        customerPhone: e.customerPhone || e.customer_phone || '',
        batteryOrVehicleName: e.batteryOrVehicleName || e.battery_or_vehicle_name || '',
        totalPrice: Number(e.totalPrice ?? e.total_price ?? 0),
        downPayment: Number(e.downPayment ?? e.down_payment ?? 0),
        monthlyEmi: Number(e.monthlyEmi ?? e.monthly_emi ?? 0),
        remainingBalance: Number(e.remainingBalance ?? e.remaining_balance ?? 0),
        paidAmount: Number(e.paidAmount ?? e.paid_amount ?? 0),
        dueAmount: Number(e.dueAmount ?? e.due_amount ?? 0),
        nextDueDate: e.nextDueDate || e.next_due_date || '',
        paymentHistory: Array.isArray(e.paymentHistory) ? e.paymentHistory : (Array.isArray(e.payment_history) ? e.payment_history : []),
        status: e.status || 'Active',
        createdAt: e.createdAt || e.created_at || new Date().toISOString()
      }));
  } catch {
    return null;
  }
}

export async function saveEmiToSupabase(emi: Record<string, any>) {
  return upsertWithSchemaRetry('emi_records', {
    id: emi.id,
    customer_id: emi.customerId || emi.customer_id || '',
    customer_name: emi.customerName || emi.customer_name || '',
    customer_phone: emi.customerPhone || emi.customer_phone || '',
    battery_or_vehicle_name: emi.batteryOrVehicleName || emi.battery_or_vehicle_name || '',
    total_price: Number(emi.totalPrice ?? emi.total_price ?? 0),
    down_payment: Number(emi.downPayment ?? emi.down_payment ?? 0),
    monthly_emi: Number(emi.monthlyEmi ?? emi.monthly_emi ?? 0),
    remaining_balance: Number(emi.remainingBalance ?? emi.remaining_balance ?? 0),
    paid_amount: Number(emi.paidAmount ?? emi.paid_amount ?? 0),
    due_amount: Number(emi.dueAmount ?? emi.due_amount ?? 0),
    next_due_date: emi.nextDueDate || emi.next_due_date || '',
    payment_history: emi.paymentHistory || emi.payment_history || [],
    status: emi.status || 'Active',
    is_deleted: Boolean(emi.is_deleted ?? emi.isDeleted ?? false),
    created_at: emi.created_at || emi.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteEmiInSupabase(id: string, emiData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = emiData ? { id, customer_name: emiData.customerName || '', customer_phone: emiData.customerPhone || '' } : undefined;
  return updateWithSchemaRetry('emi_records', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getExpensesFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.from('expenses').select('*').order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((e: any) => !e.is_deleted && !e.isDeleted && e.status !== 'deleted')
      .map((e: any) => ({
        id: e.id,
        description: e.description || '',
        amount: Number(e.amount || 0),
        category: e.category || 'General',
        date: e.date || '',
        createdAt: e.createdAt || e.created_at || ''
      }));
  } catch {
    return null;
  }
}

export async function saveExpenseToSupabase(exp: Record<string, any>) {
  return upsertWithSchemaRetry('expenses', {
    id: exp.id,
    description: exp.description || '',
    amount: Number(exp.amount || 0),
    category: exp.category || 'General',
    date: exp.date || new Date().toISOString().split('T')[0],
    status: exp.status || 'Active',
    is_deleted: Boolean(exp.is_deleted ?? exp.isDeleted ?? false),
    created_at: exp.created_at || exp.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteExpenseInSupabase(id: string, expData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = expData ? { id, description: expData.description || '', amount: Number(expData.amount || 0) } : undefined;
  return updateWithSchemaRetry('expenses', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getEnquiriesFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.from('enquiries').select('*').order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((e: any) => !e.is_deleted && !e.isDeleted && e.status !== 'deleted')
      .map((e: any) => ({
        id: e.id,
        name: e.name || '',
        phone: e.phone || '',
        email: e.email || '',
        vehicleId: e.vehicleId || e.vehicle_id || '',
        type: e.type || 'General Enquiry',
        message: e.message || '',
        status: e.status || 'New',
        createdAt: e.createdAt || e.created_at || new Date().toISOString()
      }));
  } catch {
    return null;
  }
}

export async function saveEnquiryToSupabase(enq: Record<string, any>) {
  return upsertWithSchemaRetry('enquiries', {
    id: enq.id,
    name: enq.name || '',
    phone: enq.phone || '',
    email: enq.email || '',
    vehicle_id: enq.vehicleId || enq.vehicle_id || '',
    type: enq.type || 'General Enquiry',
    message: enq.message || '',
    status: enq.status || 'New',
    is_deleted: Boolean(enq.is_deleted ?? enq.isDeleted ?? false),
    created_at: enq.created_at || enq.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteEnquiryInSupabase(id: string, enqData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = enqData ? { id, name: enqData.name || '', phone: enqData.phone || '' } : undefined;
  return updateWithSchemaRetry('enquiries', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getAnnouncementsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.from('announcements').select('*').order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((a: any) => !a.is_deleted && !a.isDeleted && a.status !== 'deleted')
      .map((a: any) => ({
        id: a.id,
        titleEng: a.titleEng || a.title_eng || '',
        titleBen: a.titleBen || a.title_ben || '',
        contentEng: a.contentEng || a.content_eng || '',
        contentBen: a.contentBen || a.content_ben || '',
        date: a.date || '',
        isActive: Boolean(a.isActive ?? a.is_active ?? false),
        createdAt: a.createdAt || a.created_at || ''
      }));
  } catch {
    return null;
  }
}

export async function saveAnnouncementToSupabase(ann: Record<string, any>) {
  return upsertWithSchemaRetry('announcements', {
    id: ann.id,
    title_eng: ann.titleEng || ann.title_eng || '',
    title_ben: ann.titleBen || ann.title_ben || '',
    content_eng: ann.contentEng || ann.content_eng || '',
    content_ben: ann.contentBen || ann.content_ben || '',
    date: ann.date || new Date().toISOString().split('T')[0],
    is_active: Boolean(ann.isActive ?? ann.is_active ?? false),
    status: ann.status || 'Active',
    is_deleted: Boolean(ann.is_deleted ?? ann.isDeleted ?? false),
    created_at: ann.created_at || ann.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteAnnouncementInSupabase(id: string, annData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = annData ? { id, title_eng: annData.titleEng || '', content_eng: annData.contentEng || '' } : undefined;
  return updateWithSchemaRetry('announcements', [{ col: 'id', val: id }], {
    is_deleted: true,
    is_active: false,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getInvoicesFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.from('invoices').select('*').order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((inv: any) => !inv.is_deleted && !inv.isDeleted && inv.status !== 'deleted')
      .map((inv: any) => ({
        id: inv.id,
        date: inv.date || '',
        customerName: inv.customerName || inv.customer_name || '',
        customerPhone: inv.customerPhone || inv.customer_phone || '',
        vehicleModel: inv.vehicleModel || inv.vehicle_model || '',
        serviceCharge: Number(inv.serviceCharge ?? inv.service_charge ?? 0),
        parts: Array.isArray(inv.parts) ? inv.parts : [],
        grandTotal: Number(inv.grandTotal ?? inv.grand_total ?? 0),
        customerGstin: inv.customerGstin || inv.customer_gstin || ''
      }));
  } catch {
    return null;
  }
}

export async function saveInvoiceToSupabase(inv: Record<string, any>) {
  return upsertWithSchemaRetry('invoices', {
    id: inv.id,
    date: inv.date || new Date().toISOString().split('T')[0],
    customer_name: inv.customerName || inv.customer_name || '',
    customer_phone: inv.customerPhone || inv.customer_phone || '',
    vehicle_model: inv.vehicleModel || inv.vehicle_model || '',
    service_charge: Number(inv.serviceCharge ?? inv.service_charge ?? 0),
    parts: Array.isArray(inv.parts) ? inv.parts : [],
    grand_total: Number(inv.grandTotal ?? inv.grand_total ?? 0),
    customer_gstin: inv.customerGstin || inv.customer_gstin || '',
    status: inv.status || 'Active',
    is_deleted: Boolean(inv.is_deleted ?? inv.isDeleted ?? false),
    created_at: inv.created_at || inv.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteInvoiceInSupabase(id: string, invData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = invData ? { id, customer_name: invData.customerName || '', grand_total: Number(invData.grandTotal || 0) } : undefined;
  return updateWithSchemaRetry('invoices', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getOfflineTransactionsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('offline_transactions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((tx: any) => !tx.is_deleted && !tx.isDeleted && tx.status !== 'deleted')
      .map((tx: any) => ({
        id: tx.id,
        date: tx.date || '',
        customerName: tx.customerName || tx.customer_name || '',
        description: tx.description || '',
        amount: Number(tx.amount ?? 0),
        type: (tx.type === 'expense' ? 'expense' : 'income') as 'income' | 'expense',
        productId: tx.productId || tx.product_id || undefined
      }));
  } catch {
    return null;
  }
}

export async function saveOfflineTransactionToSupabase(tx: Record<string, any>) {
  return upsertWithSchemaRetry('offline_transactions', {
    id: tx.id,
    date: tx.date || new Date().toISOString().split('T')[0],
    customer_name: tx.customerName || tx.customer_name || '',
    description: tx.description || '',
    amount: Number(tx.amount ?? 0),
    type: tx.type || 'income',
    product_id: tx.productId || tx.product_id || null,
    status: tx.status || 'Active',
    is_deleted: Boolean(tx.is_deleted ?? tx.isDeleted ?? false),
    created_at: tx.created_at || tx.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteOfflineTransactionInSupabase(id: string, txData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = txData
    ? {
        id,
        date: txData.date || '',
        customer_name: txData.customerName || '',
        description: txData.description || '',
        amount: Number(txData.amount ?? 0),
        type: txData.type || 'income'
      }
    : undefined;
  return updateWithSchemaRetry('offline_transactions', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

export async function getTestimonialsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('testimonials')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return null;
    return (data || [])
      .filter((item: any) => !item.is_deleted && !item.isDeleted && item.status !== 'deleted')
      .map((item: any) => ({
        id: item.id,
        name: item.name || '',
        role: item.role || 'Customer',
        avatar: item.avatar || (item.name ? item.name.substring(0, 2).toUpperCase() : 'C'),
        textEng: item.textEng || item.text_eng || item.comment || '',
        textBen: item.textBen || item.text_ben || item.comment || '',
        rating: Number(item.rating ?? 5),
        date: item.date || item.created_at || '',
        isPending: Boolean(item.isPending ?? item.is_pending ?? false)
      }));
  } catch {
    return null;
  }
}

export async function saveTestimonialToSupabase(item: Record<string, any>) {
  return upsertWithSchemaRetry('testimonials', {
    id: item.id,
    name: item.name || '',
    role: item.role || 'Customer',
    avatar: item.avatar || (item.name ? item.name.substring(0, 2).toUpperCase() : 'C'),
    text_eng: item.textEng || item.text_eng || '',
    text_ben: item.textBen || item.text_ben || '',
    comment: item.comment || item.textEng || item.textBen || '',
    rating: Number(item.rating ?? 5),
    date: item.date || new Date().toISOString(),
    is_pending: Boolean(item.isPending ?? item.is_pending ?? false),
    is_deleted: Boolean(item.is_deleted ?? item.isDeleted ?? false),
    created_at: item.created_at || item.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function approveTestimonialInSupabase(id: string, itemData?: Record<string, any>) {
  const fallback = itemData
    ? {
        id,
        name: itemData.name || '',
        role: itemData.role || 'Customer',
        avatar: itemData.avatar || '',
        text_eng: itemData.textEng || '',
        text_ben: itemData.textBen || '',
        rating: Number(itemData.rating ?? 5),
        date: itemData.date || new Date().toISOString()
      }
    : undefined;
  return updateWithSchemaRetry('testimonials', [{ col: 'id', val: id }], {
    is_pending: false,
    updated_at: new Date().toISOString()
  }, fallback);
}

export async function softDeleteTestimonialInSupabase(id: string, itemData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = itemData
    ? {
        id,
        name: itemData.name || '',
        role: itemData.role || 'Customer',
        text_eng: itemData.textEng || '',
        text_ben: itemData.textBen || ''
      }
    : undefined;
  return updateWithSchemaRetry('testimonials', [{ col: 'id', val: id }], {
    is_deleted: true,
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Staff Members Helpers (staff_members)
 */
export async function getStaffFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('staff_members')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('staff_members fetch', error);
      return null;
    }
    return (data || [])
      .filter((s: any) => !s.is_deleted && !s.isDeleted && s.status !== 'deleted')
      .map((s: any) => ({
        id: s.id,
        name: s.name || '',
        role: s.role || 'Technician',
        email: s.email || '',
        phone: s.phone || '',
        password: s.password || '',
        status: s.status === 'suspended' ? 'suspended' : 'active',
        assignedTasksCount: Number(s.assignedTasksCount ?? s.assigned_tasks_count ?? 0)
      }));
  } catch {
    return null;
  }
}

export async function saveStaffToSupabase(member: Record<string, any>) {
  return upsertWithSchemaRetry('staff_members', {
    id: member.id || `STF-${Date.now()}`,
    name: member.name || '',
    role: member.role || 'Technician',
    email: member.email || '',
    phone: member.phone || '',
    password: member.password || '',
    status: member.status || 'active',
    assigned_tasks_count: Number(member.assignedTasksCount ?? member.assigned_tasks_count ?? 0),
    is_deleted: Boolean(member.is_deleted ?? member.isDeleted ?? false),
    created_at: member.created_at || member.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteStaffInSupabase(id: string, memberData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = memberData ? { id, name: memberData.name || 'Staff', phone: memberData.phone || '' } : undefined;
  return updateWithSchemaRetry('staff_members', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Support Tickets Helpers (support_tickets)
 */
export async function getSupportTicketsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('support_tickets')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('support_tickets fetch', error);
      return null;
    }
    return (data || [])
      .filter((t: any) => !t.is_deleted && !t.isDeleted && t.status !== 'deleted')
      .map((t: any) => ({
        id: t.id,
        customerName: t.customerName || t.customer_name || '',
        phone: t.phone || '',
        category: t.category || 'general',
        description: t.description || '',
        priority: t.priority || 'medium',
        status: t.status || 'open',
        createdAt: t.createdAt || t.created_at || new Date().toISOString(),
        screenshotUrl: t.screenshotUrl || t.screenshot_url || '',
        assignedEngineer: t.assignedEngineer || t.assigned_engineer || '',
        chatLog: Array.isArray(t.chatLog) ? t.chatLog : (Array.isArray(t.chat_log) ? t.chat_log : [])
      }));
  } catch {
    return null;
  }
}

export async function saveSupportTicketToSupabase(ticket: Record<string, any>) {
  return upsertWithSchemaRetry('support_tickets', {
    id: ticket.id || `TKT-${Date.now()}`,
    customer_name: ticket.customerName || ticket.customer_name || '',
    phone: ticket.phone || '',
    category: ticket.category || 'general',
    description: ticket.description || '',
    priority: ticket.priority || 'medium',
    status: ticket.status || 'open',
    screenshot_url: ticket.screenshotUrl || ticket.screenshot_url || '',
    assigned_engineer: ticket.assignedEngineer || ticket.assigned_engineer || '',
    chat_log: Array.isArray(ticket.chatLog) ? ticket.chatLog : (Array.isArray(ticket.chat_log) ? ticket.chat_log : []),
    is_deleted: Boolean(ticket.is_deleted ?? ticket.isDeleted ?? false),
    created_at: ticket.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteSupportTicketInSupabase(id: string, ticketData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = ticketData ? { id, customer_name: ticketData.customerName || '', phone: ticketData.phone || '', description: ticketData.description || '' } : undefined;
  return updateWithSchemaRetry('support_tickets', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * EV Academy Courses Helpers (courses)
 */
export async function getCoursesFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('courses')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('courses fetch', error);
      return null;
    }
    return (data || [])
      .filter((c: any) => !c.is_deleted && !c.isDeleted && c.status !== 'deleted')
      .map((c: any) => ({
        id: c.id,
        titleEng: c.titleEng || c.title_eng || '',
        titleBen: c.titleBen || c.title_ben || '',
        descriptionEng: c.descriptionEng || c.description_eng || '',
        descriptionBen: c.descriptionBen || c.description_ben || '',
        price: Number(c.price ?? 0),
        videoLink: c.videoLink || c.video_link || '',
        statusBadge: c.statusBadge || c.status_badge || 'Coming Soon',
        thumbnailUrl: c.thumbnailUrl || c.thumbnail_url || ''
      }));
  } catch {
    return null;
  }
}

export async function saveCourseToSupabase(course: Record<string, any>) {
  return upsertWithSchemaRetry('courses', {
    id: course.id || `course_${Date.now()}`,
    title_eng: course.titleEng || course.title_eng || '',
    title_ben: course.titleBen || course.title_ben || '',
    description_eng: course.descriptionEng || course.description_eng || '',
    description_ben: course.descriptionBen || course.description_ben || '',
    price: Number(course.price ?? 0),
    video_link: course.videoLink || course.video_link || '',
    status_badge: course.statusBadge || course.status_badge || 'Coming Soon',
    thumbnail_url: course.thumbnailUrl || course.thumbnail_url || '',
    status: course.status || 'Active',
    is_deleted: Boolean(course.is_deleted ?? course.isDeleted ?? false),
    created_at: course.created_at || course.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteCourseInSupabase(id: string, courseData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = courseData ? { id, title_eng: courseData.titleEng || '', title_ben: courseData.titleBen || '' } : undefined;
  return updateWithSchemaRetry('courses', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Coupons & Promos Helpers (coupons)
 */
export async function getCouponsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('coupons fetch', error);
      return null;
    }
    return (data || [])
      .filter((c: any) => !c.is_deleted && !c.isDeleted && c.status !== 'deleted')
      .map((c: any) => ({
        id: c.id,
        code: c.code || '',
        discountType: (c.discountType || c.discount_type || 'percentage') as 'percentage' | 'flat',
        value: Number(c.value ?? 0),
        minPurchase: Number(c.minPurchase ?? c.min_purchase ?? 0),
        maxDiscount: c.maxDiscount !== undefined ? Number(c.maxDiscount) : (c.max_discount !== undefined ? Number(c.max_discount) : undefined),
        expiryDate: c.expiryDate || c.expiry_date || '',
        isActive: Boolean(c.isActive ?? c.is_active ?? true),
        usageCount: Number(c.usageCount ?? c.usage_count ?? 0),
        maxUsage: c.maxUsage !== undefined && c.maxUsage !== null ? Number(c.maxUsage) : (c.max_usage !== undefined && c.max_usage !== null ? Number(c.max_usage) : undefined),
        description: c.description || ''
      }));
  } catch {
    return null;
  }
}

export async function saveCouponToSupabase(coupon: Record<string, any>) {
  return upsertWithSchemaRetry('coupons', {
    id: coupon.id || `cpn_${Date.now()}`,
    code: (coupon.code || '').toUpperCase(),
    discount_type: coupon.discountType || coupon.discount_type || 'percentage',
    value: Number(coupon.value ?? 0),
    min_purchase: Number(coupon.minPurchase ?? coupon.min_purchase ?? 0),
    max_discount: coupon.maxDiscount ?? coupon.max_discount ?? 0,
    expiry_date: coupon.expiryDate || coupon.expiry_date || '',
    is_active: Boolean(coupon.isActive ?? coupon.is_active ?? true),
    usage_count: Number(coupon.usageCount ?? coupon.usage_count ?? 0),
    max_usage: coupon.maxUsage ?? coupon.max_usage ?? null,
    description: coupon.description || '',
    status: coupon.status || 'Active',
    is_deleted: Boolean(coupon.is_deleted ?? coupon.isDeleted ?? false),
    created_at: coupon.created_at || coupon.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteCouponInSupabase(id: string, couponData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = couponData ? { id, code: couponData.code || '', description: couponData.description || '' } : undefined;
  return updateWithSchemaRetry('coupons', [{ col: 'id', val: id }], {
    is_deleted: true,
    is_active: false,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Documents & Cloud Drive Storage Helpers (documents)
 */
export async function getDocumentsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('documents')
      .select('id, name, type, size, uploaded_at, is_synced_to_drive, drive_file_id, drive_web_view_link, status, is_deleted, deleted_at, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('documents fetch', error);
      return null;
    }
    return (data || [])
      .filter((d: any) => !d.is_deleted && !d.isDeleted && d.status !== 'deleted')
      .map((d: any) => ({
        id: d.id,
        name: d.name || '',
        type: d.type || 'application/pdf',
        size: Number(d.size ?? 0),
        uploadedAt: d.uploadedAt || d.uploaded_at || d.created_at || new Date().toISOString(),
        isSyncedToDrive: Boolean(d.isSyncedToDrive ?? d.is_synced_to_drive ?? false),
        driveFileId: d.driveFileId || d.drive_file_id || '',
        driveWebViewLink: d.driveWebViewLink || d.drive_web_view_link || ''
      }));
  } catch {
    return null;
  }
}

export async function getDocumentByIdFromSupabase(id: string) {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('documents')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) return null;
    return {
      id: data.id,
      name: data.name || '',
      type: data.type || 'application/pdf',
      size: Number(data.size ?? 0),
      dataUrl: data.dataUrl || data.data_url || '',
      uploadedAt: data.uploadedAt || data.uploaded_at || data.created_at || '',
      isSyncedToDrive: Boolean(data.isSyncedToDrive ?? data.is_synced_to_drive ?? false),
      driveFileId: data.driveFileId || data.drive_file_id || '',
      driveWebViewLink: data.driveWebViewLink || data.drive_web_view_link || ''
    };
  } catch {
    return null;
  }
}

export async function saveDocumentToSupabase(doc: Record<string, any>) {
  return upsertWithSchemaRetry('documents', {
    id: doc.id || `doc_${Date.now()}`,
    name: doc.name || '',
    type: doc.type || 'application/pdf',
    size: Number(doc.size ?? 0),
    data_url: doc.dataUrl || doc.data_url || '',
    uploaded_at: doc.uploadedAt || doc.uploaded_at || new Date().toISOString(),
    is_synced_to_drive: Boolean(doc.isSyncedToDrive ?? doc.is_synced_to_drive ?? false),
    drive_file_id: doc.driveFileId || doc.drive_file_id || '',
    drive_web_view_link: doc.driveWebViewLink || doc.drive_web_view_link || '',
    status: doc.status || 'Active',
    is_deleted: Boolean(doc.is_deleted ?? doc.isDeleted ?? false),
    created_at: doc.created_at || doc.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteDocumentInSupabase(id: string, docData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = docData ? { id, name: docData.name || 'Document', type: docData.type || 'application/pdf', size: Number(docData.size ?? 0) } : undefined;
  return updateWithSchemaRetry('documents', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Payment Transactions Helpers (payment_transactions)
 */
export async function getPaymentTransactionsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('payment_transactions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('payment_transactions fetch', error);
      return null;
    }
    return (data || [])
      .filter((t: any) => !t.is_deleted && !t.isDeleted && t.status !== 'deleted')
      .map((t: any) => ({
        id: t.id,
        orderId: t.orderId || t.order_id || '',
        customerName: t.customerName || t.customer_name || '',
        amount: Number(t.amount ?? 0),
        paymentMethod: (t.paymentMethod || t.payment_method || 'UPI_QR') as 'UPI_QR' | 'Cash' | 'Bank_Transfer' | 'Card_Swipe',
        gatewayStatus: (t.gatewayStatus || t.gateway_status || 'pending') as 'success' | 'pending' | 'failed',
        timestamp: t.timestamp || t.created_at || '',
        refId: t.refId || t.ref_id || ''
      }));
  } catch {
    return null;
  }
}

export async function savePaymentTransactionToSupabase(txn: Record<string, any>) {
  return upsertWithSchemaRetry('payment_transactions', {
    id: txn.id || `TXN-${Date.now()}`,
    order_id: txn.orderId || txn.order_id || '',
    customer_name: txn.customerName || txn.customer_name || '',
    amount: Number(txn.amount ?? 0),
    payment_method: txn.paymentMethod || txn.payment_method || 'UPI_QR',
    gateway_status: txn.gatewayStatus || txn.gateway_status || 'pending',
    timestamp: txn.timestamp || new Date().toISOString(),
    ref_id: txn.refId || txn.ref_id || '',
    status: txn.status || 'Active',
    is_deleted: Boolean(txn.is_deleted ?? txn.isDeleted ?? false),
    created_at: txn.created_at || txn.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeletePaymentTransactionInSupabase(id: string, txnData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = txnData ? { id, customer_name: txnData.customerName || '', amount: Number(txnData.amount ?? 0) } : undefined;
  return updateWithSchemaRetry('payment_transactions', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Offline & Custom Inventory Helpers (offline_inventory)
 */
export async function getOfflineInventoryFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('offline_inventory')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      recordError('offline_inventory fetch', error);
      return null;
    }
    return (data || [])
      .filter((i: any) => !i.is_deleted && !i.isDeleted && i.status !== 'deleted')
      .map((i: any) => {
        const minVal = Number(i.min_stock ?? i.minStock ?? i.min_threshold ?? i.minThreshold ?? 5);
        return {
          id: i.id,
          itemType: (i.itemType || i.item_type || 'offline') as 'offline' | 'custom',
          name: i.name || '',
          category: i.category || 'General',
          sku: i.sku || '',
          location: i.location || 'Rack A',
          cost: Number(i.cost ?? 0),
          mrp: Number(i.mrp ?? 0),
          retail: Number(i.retail ?? 0),
          b2b: Number(i.b2b ?? 0),
          fittingCharge: Number(i.fittingCharge ?? i.fitting_charge ?? 0),
          qty: Number(i.qty ?? 0),
          minStock: minVal,
          minThreshold: minVal,
          sellingPrice: Number(i.sellingPrice ?? i.selling_price ?? 0),
          notes: i.notes || '',
          lastUpdated: i.lastUpdated || i.last_updated || ''
        };
      });
  } catch {
    return null;
  }
}

export async function saveOfflineInventoryToSupabase(item: Record<string, any>) {
  const minVal = Number(item.minStock ?? item.min_stock ?? item.minThreshold ?? item.min_threshold ?? 5);
  return upsertWithSchemaRetry('offline_inventory', {
    id: item.id || `inv_${Date.now()}`,
    item_type: item.itemType || item.item_type || 'offline',
    name: item.name || '',
    category: item.category || 'General',
    sku: item.sku || '',
    location: item.location || 'Rack A',
    cost: Number(item.cost ?? item.costPrice ?? 0),
    mrp: Number(item.mrp ?? 0),
    retail: Number(item.retail ?? 0),
    b2b: Number(item.b2b ?? 0),
    fitting_charge: Number(item.fittingCharge ?? item.fitting_charge ?? 0),
    qty: Number(item.qty ?? item.quantity ?? 0),
    min_stock: minVal,
    min_threshold: minVal,
    selling_price: Number(item.sellingPrice ?? item.selling_price ?? 0),
    notes: item.notes || '',
    last_updated: item.lastUpdated || item.last_updated || new Date().toISOString().split('T')[0],
    status: item.status || 'Active',
    is_deleted: Boolean(item.is_deleted ?? item.isDeleted ?? false),
    created_at: item.created_at || item.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

export async function softDeleteOfflineInventoryInSupabase(id: string, itemData?: Record<string, any>) {
  const now = new Date().toISOString();
  const fallback = itemData ? { id, name: itemData.name || 'Inventory Item', qty: Number(itemData.qty ?? 0) } : undefined;
  return updateWithSchemaRetry('offline_inventory', [{ col: 'id', val: id }], {
    is_deleted: true,
    status: 'deleted',
    deleted_at: now,
    updated_at: now
  }, fallback);
}

/**
 * Audit Logs Helpers (audit_logs)
 */
export async function getAuditLogsFromSupabase() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) {
      recordError('audit_logs fetch', error);
      return null;
    }
    return (data || []).map((l: any) => ({
      id: l.id,
      timestamp: l.timestamp || l.created_at || new Date().toISOString(),
      actor: l.actor || 'SUDIPTA DAS',
      role: (l.role || 'Admin') as 'Admin' | 'Staff' | 'System',
      action: l.action || '',
      ipAddress: l.ipAddress || l.ip_address || '',
      severity: (l.severity || 'info') as 'info' | 'warning' | 'critical',
      module: l.module || 'System'
    }));
  } catch {
    return null;
  }
}

export async function saveAuditLogToSupabase(log: Record<string, any>) {
  return upsertWithSchemaRetry('audit_logs', {
    id: log.id || `LOG-${Date.now()}`,
    timestamp: log.timestamp || new Date().toISOString(),
    actor: log.actor || 'SUDIPTA DAS',
    role: log.role || 'Admin',
    action: log.action || '',
    ip_address: log.ipAddress || log.ip_address || '',
    severity: log.severity || 'info',
    module: log.module || 'System',
    created_at: log.created_at || new Date().toISOString()
  });
}

/**
 * Universal Trash & Recycle Bin Helpers for Supabase
 */
export async function getTrashFromSupabase() {
  if (!isSupabaseConfigured) return [];
  const trash: any[] = [];

  const fetchTableTrash = async (
    table: string,
    entity: string,
    getName: (item: any) => string
  ) => {
    try {
      const selectCols = table === 'documents'
        ? 'id, name, type, size, uploaded_at, status, is_deleted, deleted_at, updated_at'
        : table === 'orders'
          ? 'id, order_id, customer_name, customer_phone, total_amount, status, previous_status, is_deleted, deleted_at, created_at, updated_at'
          : '*';
      let query = supabase
        .from(table)
        .select(selectCols);
      if (table === 'orders') {
        query = query.or('is_deleted.eq.true,status.eq.deleted').order('created_at', { ascending: false }).limit(50);
      }
      const initialRes = await query;
      let data: any[] | null = initialRes.data as any[] | null;
      let error: any = initialRes.error;
      if (error && table === 'orders' && (error.code === '42703' || error.code === 'PGRST204')) {
        const fallbackOrdersTrash = await supabase
          .from('orders')
          .select('id, status, is_deleted, updated_at, created_at')
          .or('is_deleted.eq.true,status.eq.deleted')
          .limit(50);
        data = fallbackOrdersTrash.data as any[] | null;
        error = fallbackOrdersTrash.error;
      }
      if (!error && Array.isArray(data)) {
        data.forEach((item: any) => {
          if (item.is_deleted === true || item.isDeleted === true || item.status === 'deleted') {
            trash.push({
              id: item.id || item.order_id,
              entity,
              name: getName(item),
              deletedAt: item.deletedAt || item.deleted_at || item.updated_at || new Date().toISOString(),
              originalData: item
            });
          }
        });
      }
    } catch (e) {
      console.warn(`Error fetching trash for ${table} from Supabase:`, e);
    }
  };

  await Promise.all([
    fetchTableTrash('vehicles', 'vehicles', (v) => `${v.brand || ''} ${v.model || ''}`.trim() || v.name || v.id),
    fetchTableTrash('products', 'products', (p) => p.titleEng || p.title_eng || p.name || p.title || p.id),
    fetchTableTrash('orders', 'orders', (o) => `Order #${o.id || o.order_id} - ${o.customerName || o.customer_name || 'Customer'}`),
    fetchTableTrash('customers', 'customers', (c) => c.name || c.id),
    fetchTableTrash('bookings', 'bookings', (b) => `Job Card #${b.id} - ${b.customerName || b.customer_name || 'Customer'}`),
    fetchTableTrash('emi_records', 'emi', (e) => `EMI - ${e.customer_name || e.customerName || e.customer_phone || 'Customer'}`),
    fetchTableTrash('expenses', 'expenses', (ex) => `Expense: ${ex.description || 'Details'} (₹${ex.amount || 0})`),
    fetchTableTrash('offline_transactions', 'offlineTransactions', (ot) => `Offline Entry: ${ot.description || ot.customer_name || ot.id} (₹${ot.amount || 0})`),
    fetchTableTrash('enquiries', 'enquiries', (e) => `Enquiry - ${e.name || 'Visitor'}`),
    fetchTableTrash('invoices', 'invoices', (inv) => `Invoice #${inv.id} - ${inv.customer_name || inv.customerName || 'Customer'}`),
    fetchTableTrash('announcements', 'announcements', (a) => a.title_eng || a.titleEng || a.title_ben || a.id),
    fetchTableTrash('testimonials', 'testimonials', (t) => `Review - ${t.name || t.id}`),
    fetchTableTrash('staff_members', 'staff', (s) => `${s.name || 'Staff'} (${s.role || 'Staff'})`),
    fetchTableTrash('support_tickets', 'support_tickets', (t) => `Ticket #${t.id} - ${t.customer_name || t.customerName || 'Customer'}`),
    fetchTableTrash('courses', 'courses', (c) => c.title_eng || c.titleEng || c.title_ben || c.id),
    fetchTableTrash('coupons', 'coupons', (c) => `Coupon ${c.code || c.id}`),
    fetchTableTrash('documents', 'documents', (d) => d.name || d.id),
    fetchTableTrash('payment_transactions', 'payment_transactions', (p) => `Payment #${p.id} - ${p.customer_name || p.customerName || 'Customer'} (₹${p.amount || 0})`),
    fetchTableTrash('offline_inventory', 'offline_inventory', (i) => `${i.name || 'Inventory Item'} (Qty: ${i.qty ?? 0})`)
  ]);

  return trash;
}

export async function restoreItemInSupabase(entity: string, id: string, originalData?: any) {
  if (!isSupabaseConfigured) return false;
  const table = entityToTable(entity);
  const updatePayload: any = {
    is_deleted: false,
    deleted_at: null,
    updated_at: new Date().toISOString()
  };

  if (entity === 'orders') {
    const prev = originalData?.previousStatus || originalData?.previous_status;
    updatePayload.status = (prev && prev !== 'deleted') ? prev : 'Delivered';
    updatePayload.order_status = updatePayload.status;
  } else if (entity === 'vehicles') {
    updatePayload.status = 'Available';
  } else if (entity === 'bookings') {
    updatePayload.status = 'Pending';
  } else if (entity === 'enquiries') {
    updatePayload.status = 'New';
  } else if (entity === 'staff' || entity === 'staffMembers') {
    updatePayload.status = 'active';
  } else if (entity === 'support_tickets' || entity === 'supportTickets') {
    updatePayload.status = 'open';
  } else if (entity === 'coupons') {
    updatePayload.status = 'Active';
    updatePayload.is_active = true;
  } else if (entity !== 'testimonials') {
    updatePayload.status = 'Active';
  }

  const matchCols = entity === 'orders'
    ? [{ col: 'id', val: id }, { col: 'order_id', val: id }]
    : [{ col: 'id', val: id }];

  return updateWithSchemaRetry(table, matchCols, updatePayload);
}

export async function permanentDeleteItemFromSupabase(entity: string, id: string) {
  if (!isSupabaseConfigured) return false;
  const table = entityToTable(entity);
  const matchCols = entity === 'orders'
    ? [{ col: 'id', val: id }, { col: 'order_id', val: id }]
    : [{ col: 'id', val: id }];

  return deleteWithVerify(table, matchCols);
}


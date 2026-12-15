export interface OfflineDraftItem {
  id: string;
  shopId: string;
  kind: 'quotation' | 'expense' | 'customer';
  payload: Record<string, unknown>;
  createdAtIso: string;
  baseVersionIso?: string;
  status: 'queued' | 'conflict' | 'synced';
  conflictReason?: string;
}

const QUEUE_STORAGE_KEY = 'aurelia_offline_draft_queue_v1';

export function loadOfflineQueue(shopId?: string): OfflineDraftItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineDraftItem[];
    if (!Array.isArray(parsed)) return [];
    return shopId ? parsed.filter((item) => item.shopId === shopId) : parsed;
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items: OfflineDraftItem[]): void {
  try {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function enqueueOfflineDraft(item: OfflineDraftItem): OfflineDraftItem[] {
  const all = loadOfflineQueue();
  const next = [item, ...all.filter((x) => x.id !== item.id)];
  saveOfflineQueue(next);
  return next.filter((x) => x.shopId === item.shopId);
}

export function removeOfflineDraft(id: string, shopId?: string): OfflineDraftItem[] {
  const all = loadOfflineQueue();
  const next = all.filter((x) => x.id !== id);
  saveOfflineQueue(next);
  return shopId ? next.filter((x) => x.shopId === shopId) : next;
}

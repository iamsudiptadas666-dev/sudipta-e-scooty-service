import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Package,
  AlertTriangle,
  TrendingUp,
  Layers,
  Edit,
  ShieldAlert,
  BadgeAlert,
  Check,
  Trash2,
  Search,
  Download,
  Plus,
  RefreshCw,
  CheckCircle2,
  X
} from 'lucide-react';
import { Vehicle, Product } from '../types';
import {
  isSupabaseConfigured,
  saveVehicleToSupabase,
  saveProductToSupabase,
  getOfflineInventoryFromSupabase,
  saveOfflineInventoryToSupabase,
  softDeleteOfflineInventoryInSupabase,
  getLastSupabaseError
} from '../lib/supabase';
import { useDashboardRefresh } from '../hooks/useDashboardRefresh';
import { useUI } from '../context/UIContext';

const OFFLINE_CATEGORIES = ['Motor', 'Controller', 'Sensor', 'Battery', 'General'] as const;
type OfflineCategory = (typeof OFFLINE_CATEGORIES)[number];

interface OfflineInventoryRow {
  id: string;
  name: string;
  category: OfflineCategory;
  location: string;
  cost: number;
  mrp: number;
  retail: number;
  b2b: number;
  fittingCharge: number;
  qty: number;
  minStock: number;
  notes: string;
  lastUpdated?: string;
}

interface CustomStockItem {
  id: string;
  name: string;
  category: 'scooter' | 'spare_parts';
  sku: string;
  quantity: number;
  minThreshold: number;
  costPrice: number;
  sellingPrice: number;
  lastUpdated: string;
}

interface AdminInventoryProps {
  lang: 'bn' | 'en';
  vehicles?: Vehicle[];
  setVehicles?: React.Dispatch<React.SetStateAction<Vehicle[]>>;
  products?: Product[];
  setProducts?: React.Dispatch<React.SetStateAction<Product[]>>;
  onUpdateVehicle?: (id: string, data: Partial<Vehicle>) => Promise<any>;
  onUpdateProduct?: (id: string, data: Partial<Product>) => Promise<any>;
}

const normalizeCategory = (cat?: string): OfflineCategory => {
  const match = OFFLINE_CATEGORIES.find(c => c.toLowerCase() === (cat || '').trim().toLowerCase());
  return match || 'General';
};

export const AdminInventory: React.FC<AdminInventoryProps> = ({
  lang,
  vehicles = [],
  setVehicles,
  products = [],
  setProducts,
  onUpdateVehicle,
  onUpdateProduct
}) => {
  const isBng = lang === 'bn';

  const [customStock, setCustomStock] = useState<CustomStockItem[]>([]);
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const { showToast, confirmDelete } = useUI();
  const [offlineStock, setOfflineStock] = useState<OfflineInventoryRow[]>([]);
  const [loadingOffline, setLoadingOffline] = useState<boolean>(false);
  const [savingRowIds, setSavingRowIds] = useState<Record<string, boolean>>({});

  const [activeTab, setActiveTab] = useState<'all' | 'low_stock' | 'scooters' | 'spares' | 'offline'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editThreshold, setEditThreshold] = useState('');

  // Offline Spreadsheet Filters
  const [offlineSearch, setOfflineSearch] = useState('');
  const [offlineCategoryFilter, setOfflineCategoryFilter] = useState<'All' | OfflineCategory>('All');

  // Track latest rows in a ref so blur/Enter saves never read stale React state
  const offlineRef = useRef<OfflineInventoryRow[]>([]);
  offlineRef.current = offlineStock;

  const showBanner = (msg: string, type: 'success' | 'error' = 'success') => {
    showToast(msg, type);
  };

  const loadOfflineInventory = async () => {
    setLoadingOffline(true);
    try {
      if (isSupabaseConfigured) {
        const remote = await getOfflineInventoryFromSupabase();
        if (Array.isArray(remote)) {
          const offlineItems: OfflineInventoryRow[] = remote
            .filter((i: any) => i.itemType !== 'custom')
            .map((i: any) => ({
              id: i.id,
              name: i.name || '',
              category: normalizeCategory(i.category),
              location: i.location || 'Rack A',
              cost: Number(i.cost ?? 0),
              mrp: Number(i.mrp ?? 0),
              retail: Number(i.retail ?? 0),
              b2b: Number(i.b2b ?? 0),
              fittingCharge: Number(i.fittingCharge ?? i.fitting_charge ?? 0),
              qty: Number(i.qty ?? 0),
              minStock: Number(i.minStock ?? i.min_stock ?? i.minThreshold ?? 5),
              notes: i.notes || '',
              lastUpdated: i.lastUpdated || ''
            }));
          const customItems: CustomStockItem[] = remote
            .filter((i: any) => i.itemType === 'custom')
            .map((i: any) => ({
              id: i.id,
              name: i.name || '',
              category: i.category === 'scooter' ? 'scooter' : 'spare_parts',
              sku: i.sku || `CUS-${String(i.id).slice(-4)}`,
              quantity: Number(i.qty ?? 0),
              minThreshold: Number(i.minStock ?? i.minThreshold ?? 5),
              costPrice: Number(i.cost ?? 0),
              sellingPrice: Number(i.sellingPrice ?? 0),
              lastUpdated: i.lastUpdated || new Date().toISOString().split('T')[0]
            }));
          setOfflineStock(offlineItems);
          setCustomStock(customItems);
        }
      }
    } catch (err) {
      console.error('Failed to fetch offline inventory from Supabase:', err);
    } finally {
      setLoadingOffline(false);
    }
  };

  useEffect(() => {
    // Purge legacy localStorage inventory caches to free browser quota permanently
    try {
      localStorage.removeItem('sudipta_offline_inventory');
      localStorage.removeItem('sudipta_custom_inventory');
      localStorage.removeItem('sudipta_inventory_thresholds');
    } catch (_) {}
    loadOfflineInventory();
  }, []);

  useDashboardRefresh(loadOfflineInventory);

  // Save a single offline inventory row directly to Supabase
  const persistOfflineRow = async (row: OfflineInventoryRow) => {
    setSavingRowIds(prev => ({ ...prev, [row.id]: true }));
    try {
      if (isSupabaseConfigured) {
        const ok = await saveOfflineInventoryToSupabase({
          id: row.id,
          itemType: 'offline',
          name: row.name,
          category: row.category,
          location: row.location,
          cost: row.cost,
          mrp: row.mrp,
          retail: row.retail,
          b2b: row.b2b,
          fittingCharge: row.fittingCharge,
          qty: row.qty,
          minStock: row.minStock,
          minThreshold: row.minStock,
          notes: row.notes,
          lastUpdated: new Date().toISOString().split('T')[0]
        });
        if (!ok) {
          showBanner(
            getLastSupabaseError() || (isBng ? 'সুপাবেসে সংরক্ষণ করতে ব্যর্থ হয়েছে' : 'Failed to save item to Supabase'),
            'error'
          );
          return false;
        }
      }
      return true;
    } finally {
      setSavingRowIds(prev => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }
  };

  // Update cell locally in React state (instant typing without firing DB write per keystroke)
  const handleCellChange = (id: string, field: keyof OfflineInventoryRow, value: any) => {
    setOfflineStock(prev =>
      prev.map(item => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  // Auto-save on blur or Enter key
  const handleCellCommit = async (id: string) => {
    const target = offlineRef.current.find(item => item.id === id);
    if (!target) return;
    await persistOfflineRow(target);
  };

  // Immediate change + save for discrete controls (<select>, +/- qty buttons)
  const handleImmediateUpdate = async (id: string, field: keyof OfflineInventoryRow, value: any) => {
    const target = offlineRef.current.find(item => item.id === id);
    if (!target) return;
    const updatedRow = { ...target, [field]: value };
    setOfflineStock(prev => prev.map(item => (item.id === id ? updatedRow : item)));
    await persistOfflineRow(updatedRow);
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, id: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      (e.currentTarget as HTMLInputElement).blur();
      handleCellCommit(id);
    }
  };

  const addOfflineItem = async () => {
    const newItem: OfflineInventoryRow = {
      id: `inv_${Date.now()}`,
      name: 'New Spare Part',
      category: offlineCategoryFilter !== 'All' ? offlineCategoryFilter : 'General',
      location: 'Rack A',
      cost: 0,
      mrp: 0,
      retail: 0,
      b2b: 0,
      fittingCharge: 0,
      qty: 0,
      minStock: 5,
      notes: '',
      lastUpdated: new Date().toISOString().split('T')[0]
    };
    setOfflineStock(prev => [newItem, ...prev]);
    const ok = await persistOfflineRow(newItem);
    if (ok) {
      showBanner(isBng ? 'নতুন রো সুপাবেসে যুক্ত হয়েছে!' : 'New row added to Supabase!', 'success');
    }
  };

  const requestDeleteOffline = (target: OfflineInventoryRow) => {
    confirmDelete({
      lang,
      title: isBng ? 'আইটেমটি ডিলিট করতে চান?' : 'Delete Offline Inventory Item?',
      itemName: `${target.name} (${target.location})`,
      message: isBng
        ? 'এই আইটেমটি রিসাইকেল বিনে পাঠানো হবে। পরে চাইলে ফিরিয়ে আনা যাবে।'
        : 'This item will be moved to the Recycle Bin. You can restore it anytime.',
      confirmLabel: isBng ? 'হ্যাঁ, ডিলিট করুন' : 'Delete Item',
      onConfirm: async () => {
        setOfflineStock(prev => prev.filter(item => item.id !== target.id));
        if (isSupabaseConfigured) {
          const ok = await softDeleteOfflineInventoryInSupabase(target.id, target);
          if (!ok) {
            setOfflineStock(prev => [target, ...prev]);
            showBanner(
              getLastSupabaseError() || (isBng ? 'সুপাবেস থেকে মুছতে ব্যর্থ হয়েছে' : 'Failed to delete from Supabase'),
              'error'
            );
            return false;
          }
        }
        showBanner(isBng ? `"${target.name}" ডিলিট করা হয়েছে!` : `"${target.name}" deleted!`, 'success');
        return true;
      }
    });
  };

  // Filtered Offline Rows
  const filteredOfflineStock = useMemo(() => {
    const q = offlineSearch.trim().toLowerCase();
    return offlineStock.filter(item => {
      const catMatch = offlineCategoryFilter === 'All' || item.category === offlineCategoryFilter;
      const searchMatch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q);
      return catMatch && searchMatch;
    });
  }, [offlineStock, offlineSearch, offlineCategoryFilter]);

  // Export Offline Inventory to CSV/Excel
  const handleExportCSV = () => {
    const rows = filteredOfflineStock;
    const headers = [
      'ID',
      'Name',
      'Category',
      'Rack Location',
      'Cost (INR)',
      'MRP (INR)',
      'Retail (INR)',
      'B2B (INR)',
      'Fitting Charge (INR)',
      'Qty',
      'Min Stock',
      'Stock Valuation (INR)',
      'Notes'
    ];
    const escapeCsv = (val: any) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };
    const csvLines = [
      headers.map(escapeCsv).join(','),
      ...rows.map(r =>
        [
          r.id,
          r.name,
          r.category,
          r.location,
          r.cost,
          r.mrp,
          r.retail,
          r.b2b,
          r.fittingCharge,
          r.qty,
          r.minStock,
          (r.qty || 0) * (r.cost || 0),
          r.notes
        ]
          .map(escapeCsv)
          .join(',')
      )
    ];
    const bom = '\uFEFF';
    const blob = new Blob([bom + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Offline_Inventory_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showBanner(isBng ? 'এক্সেল/CSV ফাইল ডাউনলোড হয়েছে!' : 'Exported Offline Inventory to CSV!', 'success');
  };

  // Combine online showroom vehicles, spare parts, and custom stock
  const stock = [
    ...vehicles.map(v => ({
      id: v.id,
      itemType: 'vehicle' as const,
      name: `${v.brand} ${v.model}`,
      category: 'scooter' as const,
      sku: `EV-${(v.brand || 'ECO').slice(0, 3)}-${(v.model || 'MOD').slice(0, 3)}`.toUpperCase(),
      quantity: v.stockQuantity ?? 0,
      minThreshold: thresholds[v.id] ?? 5,
      costPrice: v.costPrice || v.purchasePrice || v.offerPrice || v.price || 0,
      sellingPrice: v.price || 0,
      lastUpdated: new Date().toISOString().split('T')[0]
    })),
    ...products.map(p => ({
      id: p.id,
      itemType: 'product' as const,
      name: p.titleEng || (p as any).name || (p as any).title_eng || p.titleBen || (p as any).title || 'Product',
      category: 'spare_parts' as const,
      sku: `SP-${(p.category || 'PART').slice(0, 3)}-${p.id.slice(-4)}`.toUpperCase(),
      quantity: p.stock ?? 0,
      minThreshold: thresholds[p.id] ?? 5,
      costPrice: p.purchasePrice || p.costPrice || Math.round((p.price || 0) * 0.7),
      sellingPrice: p.offerPrice || p.price || 0,
      lastUpdated: new Date().toISOString().split('T')[0]
    })),
    ...customStock.map(c => ({
      id: c.id,
      itemType: 'custom' as const,
      name: c.name,
      category: c.category,
      sku: c.sku,
      quantity: c.quantity,
      minThreshold: c.minThreshold,
      costPrice: c.costPrice,
      sellingPrice: c.sellingPrice,
      lastUpdated: c.lastUpdated
    }))
  ];

  const handleUpdateStock = async (id: string, qty: number, thresh: number) => {
    const target = stock.find(s => s.id === id);
    if (!target) return;

    const clampedQty = Math.max(0, qty);
    setThresholds(prev => ({ ...prev, [id]: thresh }));

    if (target.itemType === 'vehicle') {
      const existing = vehicles.find(v => v.id === id);
      const nextStatus: Vehicle['stockStatus'] = clampedQty <= 0 ? 'Out of Stock' : clampedQty <= 5 ? 'Low Stock' : 'In Stock';
      if (setVehicles) {
        setVehicles(prev => prev.map(v => (v.id === id ? { ...v, stockQuantity: clampedQty, stockStatus: nextStatus } : v)));
      }
      if (onUpdateVehicle) {
        await onUpdateVehicle(id, { stockQuantity: clampedQty, stockStatus: nextStatus });
      } else if (existing && isSupabaseConfigured) {
        await saveVehicleToSupabase({ ...existing, stockQuantity: clampedQty, stockStatus: nextStatus });
      }
    } else if (target.itemType === 'product') {
      const existing = products.find(p => p.id === id);
      if (setProducts) {
        setProducts(prev => prev.map(p => (p.id === id ? { ...p, stock: clampedQty } : p)));
      }
      if (onUpdateProduct) {
        await onUpdateProduct(id, { stock: clampedQty });
      } else if (existing && isSupabaseConfigured) {
        await saveProductToSupabase({ ...existing, stock: clampedQty });
      }
    } else if (target.itemType === 'custom') {
      const todayStr = new Date().toISOString().split('T')[0];
      let updatedCustom: CustomStockItem | null = null;
      setCustomStock(prev =>
        prev.map(c => {
          if (c.id === id) {
            updatedCustom = { ...c, quantity: clampedQty, minThreshold: thresh, lastUpdated: todayStr };
            return updatedCustom;
          }
          return c;
        })
      );
      if (updatedCustom && isSupabaseConfigured) {
        const cItem: CustomStockItem = updatedCustom;
        await saveOfflineInventoryToSupabase({
          id: cItem.id,
          itemType: 'custom',
          name: cItem.name,
          category: cItem.category,
          sku: cItem.sku,
          qty: cItem.quantity,
          minStock: cItem.minThreshold,
          minThreshold: cItem.minThreshold,
          cost: cItem.costPrice,
          sellingPrice: cItem.sellingPrice,
          lastUpdated: cItem.lastUpdated
        });
      }
    }
    setEditingId(null);
  };

  const incrementQty = async (id: string, amount: number) => {
    const target = stock.find(s => s.id === id);
    if (!target) return;

    const newQty = Math.max(0, target.quantity + amount);

    if (target.itemType === 'vehicle') {
      const existing = vehicles.find(v => v.id === id);
      const nextStatus: Vehicle['stockStatus'] = newQty <= 0 ? 'Out of Stock' : newQty <= 5 ? 'Low Stock' : 'In Stock';
      if (setVehicles) {
        setVehicles(prev => prev.map(v => (v.id === id ? { ...v, stockQuantity: newQty, stockStatus: nextStatus } : v)));
      }
      if (onUpdateVehicle) {
        await onUpdateVehicle(id, { stockQuantity: newQty, stockStatus: nextStatus });
      } else if (existing && isSupabaseConfigured) {
        await saveVehicleToSupabase({ ...existing, stockQuantity: newQty, stockStatus: nextStatus });
      }
    } else if (target.itemType === 'product') {
      const existing = products.find(p => p.id === id);
      if (setProducts) {
        setProducts(prev => prev.map(p => (p.id === id ? { ...p, stock: newQty } : p)));
      }
      if (onUpdateProduct) {
        await onUpdateProduct(id, { stock: newQty });
      } else if (existing && isSupabaseConfigured) {
        await saveProductToSupabase({ ...existing, stock: newQty });
      }
    } else if (target.itemType === 'custom') {
      const todayStr = new Date().toISOString().split('T')[0];
      let updatedCustom: CustomStockItem | null = null;
      setCustomStock(prev =>
        prev.map(c => {
          if (c.id === id) {
            updatedCustom = { ...c, quantity: newQty, lastUpdated: todayStr };
            return updatedCustom;
          }
          return c;
        })
      );
      if (updatedCustom && isSupabaseConfigured) {
        const cItem: CustomStockItem = updatedCustom;
        await saveOfflineInventoryToSupabase({
          id: cItem.id,
          itemType: 'custom',
          name: cItem.name,
          category: cItem.category,
          sku: cItem.sku,
          qty: cItem.quantity,
          minStock: cItem.minThreshold,
          minThreshold: cItem.minThreshold,
          cost: cItem.costPrice,
          sellingPrice: cItem.sellingPrice,
          lastUpdated: cItem.lastUpdated
        });
      }
    }
  };

  const filteredStock = stock.filter(item => {
    if (activeTab === 'low_stock') return item.quantity <= item.minThreshold;
    if (activeTab === 'scooters') return item.category === 'scooter';
    if (activeTab === 'spares') return item.category === 'spare_parts';
    return true;
  });

  // Live Summary Calculations
  const offlineLowStockCount = offlineStock.filter(i => (i.qty || 0) <= (i.minStock ?? 5)).length;
  const offlineValuation = offlineStock.reduce((acc, i) => acc + (i.qty || 0) * (i.cost || 0), 0);

  const onlineLowStockCount = stock.filter(item => item.quantity <= item.minThreshold).length;
  const onlineValuation = stock.reduce((acc, curr) => acc + (curr.quantity || 0) * (curr.costPrice || 0), 0);

  const displaySkuCount =
    activeTab === 'offline' ? filteredOfflineStock.length : stock.length + offlineStock.length;
  const displayLowStockCount =
    activeTab === 'offline'
      ? filteredOfflineStock.filter(i => (i.qty || 0) <= (i.minStock ?? 5)).length
      : onlineLowStockCount + offlineLowStockCount;
  const displayValuation =
    activeTab === 'offline'
      ? filteredOfflineStock.reduce((acc, i) => acc + (i.qty || 0) * (i.cost || 0), 0)
      : onlineValuation + offlineValuation;

  return (
    <div className="space-y-6">
      {/* Overview stats layout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-gradient-to-br from-indigo-500/10 to-indigo-600/5 dark:from-indigo-950/20 dark:to-slate-900/40 p-4 rounded-2xl border border-indigo-100/50 dark:border-indigo-900/30">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            {isBng ? 'মোট স্টক আইটেম (SKU)' : 'Total SKU Count'}
          </span>
          <div className="flex items-center gap-3 mt-1">
            <Package className="w-5 h-5 text-indigo-500" />
            <strong className="text-xl font-black font-mono text-slate-800 dark:text-white">
              {displaySkuCount}
            </strong>
          </div>
          <span className="text-[10px] text-slate-500 block mt-1.5">
            {activeTab === 'offline'
              ? isBng
                ? 'অফলাইন র‍্যাক ইনভেন্টরি'
                : 'Offline spreadsheet SKUs'
              : isBng
                ? 'শোরুম, স্পেয়ার পার্টস ও অফলাইন স্টক'
                : 'Vehicles, parts & offline rack items'}
          </span>
        </div>

        <div className="bg-gradient-to-br from-rose-500/10 to-rose-600/5 dark:from-rose-950/20 dark:to-slate-900/40 p-4 rounded-2xl border border-rose-100/40 dark:border-rose-900/30 relative overflow-hidden">
          <span className="text-[10px] uppercase font-bold text-rose-500 dark:text-rose-400 block tracking-wider">
            {isBng ? 'জরুরী কম স্টক এলার্ট' : 'Low Stock Critical Alerts'}
          </span>
          <div className="flex items-center gap-3 mt-1">
            <AlertTriangle className="w-5 h-5 text-rose-500 animate-pulse" />
            <strong className="text-xl font-black font-mono text-rose-600 dark:text-rose-400">
              {displayLowStockCount}
            </strong>
          </div>
          <span className="text-[10px] text-slate-500 block mt-1.5">
            {isBng ? 'অতিসত্বর রিঅর্ডার করুন' : 'Requires immediate purchase reorder'}
          </span>
        </div>

        <div className="bg-gradient-to-br from-emerald-500/10 to-emerald-600/5 dark:from-emerald-950/20 dark:to-slate-900/40 p-4 rounded-2xl border border-emerald-100/45 dark:border-emerald-900/30">
          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
            {isBng ? 'স্টক সম্পদের মূল্যায়ন' : 'Estimated Stock Valuation'}
          </span>
          <div className="flex items-center gap-3 mt-1">
            <TrendingUp className="w-5 h-5 text-emerald-500" />
            <strong className="text-xl font-black font-mono text-emerald-600 dark:text-emerald-400">
              ₹{displayValuation.toLocaleString()}
            </strong>
          </div>
          <span className="text-[10px] text-slate-500 block mt-1.5">
            {isBng ? 'ক্রয়মূল্যের ভিত্তিতে হিসাবকৃত' : 'Calculated at warehouse cost prices'}
          </span>
        </div>
      </div>

      {/* Tabs navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-2">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
              activeTab === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {isBng ? 'সব আইটেম' : 'All Items'}
          </button>
          <button
            onClick={() => setActiveTab('low_stock')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'low_stock'
                ? 'bg-rose-500 text-white shadow-xs'
                : 'text-rose-500 dark:text-rose-400 hover:bg-rose-50/50 dark:hover:bg-rose-950/20'
            }`}
          >
            <BadgeAlert className="w-3.5 h-3.5" />
            <span>{isBng ? 'জরুরী রিঅর্ডার' : 'Low Stock'}</span>
            <span className="bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 text-[9px] font-bold px-1.5 py-0.5 rounded-full">
              {onlineLowStockCount}
            </span>
          </button>
          <button
            onClick={() => setActiveTab('scooters')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
              activeTab === 'scooters'
                ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {isBng ? 'শোরুম গাড়ি' : 'Scooters'}
          </button>
          <button
            onClick={() => setActiveTab('spares')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
              activeTab === 'spares'
                ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {isBng ? 'খুচরা যন্ত্রাংশ' : 'Spare Parts'}
          </button>
          <button
            onClick={() => setActiveTab('offline')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'offline'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>{isBng ? 'অফলাইন স্টক শীট' : 'Offline Inventory'}</span>
            <span
              className={`text-[9px] font-black px-1.5 py-0.5 rounded-full ${
                activeTab === 'offline' ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {offlineStock.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 font-bold">
          <Layers className="w-4 h-4 text-slate-400" />
          <span>{isBng ? 'সুপাবেস ক্লাউড সিঙ্ক অ্যাক্টিভ' : 'Supabase Live Sync Active'}</span>
        </div>
      </div>

      {/* Offline Spreadsheet Grid vs Online Stock Table */}
      {activeTab === 'offline' ? (
        <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
          {/* Spreadsheet Toolbar */}
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{isBng ? 'অফলাইন ইনভেন্টরি স্প্রেডশীট' : 'Offline Inventory Spreadsheet'}</span>
                  {Object.keys(savingRowIds).length > 0 && (
                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      {isBng ? 'সেভ হচ্ছে...' : 'Auto-saving...'}
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isBng
                    ? 'যেকোনো সেলে ক্লিক করে এডিট করুন — Enter চাপলে বা বাইরে ক্লিক করলে সরাসরি Supabase-এ সেভ হবে।'
                    : 'Click any cell to edit inline — press Enter or click outside (blur) to auto-save directly to Supabase.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadOfflineInventory}
                  disabled={loadingOffline}
                  className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingOffline ? 'animate-spin' : ''}`} />
                  <span>{isBng ? 'রিফ্রেশ' : 'Refresh'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isBng ? 'এক্সেল / CSV এক্সপোর্ট' : 'Export CSV / Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={addOfflineItem}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBng ? 'নতুন রো যোগ করুন' : 'Add Row'}</span>
                </button>
              </div>
            </div>

            {/* Search + Category Filter Row */}
            <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={offlineSearch}
                  onChange={e => setOfflineSearch(e.target.value)}
                  placeholder={
                    isBng
                      ? 'আইটেমের নাম বা র‍্যাক লোকেশন দিয়ে খুঁজুন...'
                      : 'Search by item name or rack location...'
                  }
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['All', ...OFFLINE_CATEGORIES] as const).map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setOfflineCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                      offlineCategoryFilter === cat
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Excel-Style Spreadsheet Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/80 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 text-center w-9">#</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 min-w-[170px]">Name</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[125px]">Category</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[110px]">Rack Location</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[85px] text-right">Cost (₹)</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[85px] text-right">MRP (₹)</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[85px] text-right">Retail (₹)</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[85px] text-right">B2B (₹)</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[90px] text-right">Fitting (₹)</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[115px] text-center">Qty</th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[80px] text-center">Min Stock</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 min-w-[150px]">Notes</th>
                  <th className="py-2.5 px-2.5 text-center w-16">{isBng ? 'অ্যাকশন' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loadingOffline && offlineStock.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="p-10 text-center text-slate-400 font-semibold">
                      {isBng ? 'সুপাবেস থেকে অফলাইন ইনভেন্টরি লোড হচ্ছে...' : 'Loading offline inventory from Supabase...'}
                    </td>
                  </tr>
                ) : filteredOfflineStock.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="p-10 text-center text-slate-400 font-medium">
                      {isBng
                        ? 'কোনো অফলাইন আইটেম পাওয়া যায়নি। "+ নতুন রো যোগ করুন" বাটনে ক্লিক করুন।'
                        : 'No offline inventory items found. Click "+ Add Row" to create one.'}
                    </td>
                  </tr>
                ) : (
                  filteredOfflineStock.map((item, idx) => {
                    const isLow = (item.qty || 0) <= (item.minStock ?? 5);
                    const isSavingRow = !!savingRowIds[item.id];
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isLow
                            ? 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/70'
                            : idx % 2 === 0
                              ? 'bg-white dark:bg-slate-900 hover:bg-indigo-50/30 dark:hover:bg-slate-800/40'
                              : 'bg-slate-50/40 dark:bg-slate-900/50 hover:bg-indigo-50/30 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="p-1.5 border-r border-slate-200 dark:border-slate-800 text-center font-mono text-[10px] text-slate-400">
                          {isSavingRow ? (
                            <RefreshCw className="w-3 h-3 animate-spin text-indigo-500 mx-auto" />
                          ) : (
                            idx + 1
                          )}
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={item.name}
                            onChange={e => handleCellChange(item.id, 'name', e.target.value)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            placeholder="Item name..."
                            className="w-full px-2 py-1.5 bg-transparent font-semibold text-slate-800 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <select
                            value={item.category}
                            onChange={e => handleImmediateUpdate(item.id, 'category', e.target.value as OfflineCategory)}
                            className="w-full px-1.5 py-1.5 bg-transparent font-semibold text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded cursor-pointer"
                          >
                            {OFFLINE_CATEGORIES.map(cat => (
                              <option key={cat} value={cat} className="dark:bg-slate-900">
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={item.location}
                            onChange={e => handleCellChange(item.id, 'location', e.target.value)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            placeholder="Rack A"
                            className="w-full px-2 py-1.5 bg-transparent font-mono text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.cost}
                            onChange={e => handleCellChange(item.id, 'cost', Number(e.target.value) || 0)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-2 py-1.5 bg-transparent text-right font-mono text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.mrp}
                            onChange={e => handleCellChange(item.id, 'mrp', Number(e.target.value) || 0)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-2 py-1.5 bg-transparent text-right font-mono text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.retail}
                            onChange={e => handleCellChange(item.id, 'retail', Number(e.target.value) || 0)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-2 py-1.5 bg-transparent text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.b2b}
                            onChange={e => handleCellChange(item.id, 'b2b', Number(e.target.value) || 0)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-2 py-1.5 bg-transparent text-right font-mono text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.fittingCharge}
                            onChange={e => handleCellChange(item.id, 'fittingCharge', Number(e.target.value) || 0)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-2 py-1.5 bg-transparent text-right font-mono text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleImmediateUpdate(item.id, 'qty', Math.max(0, (item.qty || 0) - 1))}
                              className="w-5 h-6 bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 hover:text-rose-700 rounded font-bold cursor-pointer flex items-center justify-center"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={item.qty}
                              onChange={e => handleCellChange(item.id, 'qty', Math.max(0, Number(e.target.value) || 0))}
                              onBlur={() => handleCellCommit(item.id)}
                              onKeyDown={e => handleCellKeyDown(e, item.id)}
                              className={`w-11 text-center font-mono font-black py-1 bg-transparent outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded ${
                                isLow ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => handleImmediateUpdate(item.id, 'qty', (item.qty || 0) + 1)}
                              className="w-5 h-6 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 hover:text-emerald-700 rounded font-bold cursor-pointer flex items-center justify-center"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            min={0}
                            value={item.minStock}
                            onChange={e => handleCellChange(item.id, 'minStock', Math.max(0, Number(e.target.value) || 0))}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            className="w-full px-1.5 py-1.5 bg-transparent text-center font-mono text-slate-600 dark:text-slate-300 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={item.notes}
                            onChange={e => handleCellChange(item.id, 'notes', e.target.value)}
                            onBlur={() => handleCellCommit(item.id)}
                            onKeyDown={e => handleCellKeyDown(e, item.id)}
                            placeholder="Notes..."
                            className="w-full px-2 py-1.5 bg-transparent text-slate-600 dark:text-slate-300 outline-none focus:bg-white dark:focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500 rounded"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => requestDeleteOffline(item)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition cursor-pointer"
                            title={isBng ? 'মুছে ফেলুন' : 'Delete Item'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">
                  <th className="p-4">{isBng ? 'আইটেমের বিবরণ' : 'Item Details'}</th>
                  <th className="p-4">SKU Code</th>
                  <th className="p-4">{isBng ? 'স্টক সংখ্যা' : 'In Stock'}</th>
                  <th className="p-4">{isBng ? 'মিনিমাম এলার্ট লিমিট' : 'Alert Limit'}</th>
                  <th className="p-4">{isBng ? 'মূল্য (Cost / Sell)' : 'Pricing'}</th>
                  <th className="p-4">{isBng ? 'আপডেট সময়' : 'Last Sync'}</th>
                  <th className="p-4 text-center">{isBng ? 'স্টক কন্ট্রোল' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                {filteredStock.map(item => {
                  const isCritical = item.quantity <= item.minThreshold;
                  const isEditing = editingId === item.id;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/50 dark:hover:bg-slate-850/20 transition-colors ${
                        isCritical ? 'bg-rose-50/20 dark:bg-rose-950/5' : ''
                      }`}
                    >
                      <td className="p-4">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`p-2 rounded-xl border ${
                              isCritical
                                ? 'bg-rose-100/30 border-rose-200'
                                : 'bg-slate-100 dark:bg-slate-800 border-slate-200/50 dark:border-slate-700'
                            }`}
                          >
                            <Package
                              className={`w-4 h-4 ${isCritical ? 'text-rose-500' : 'text-slate-500 dark:text-slate-400'}`}
                            />
                          </div>
                          <div>
                            <strong className="text-slate-850 dark:text-white block font-bold leading-normal">
                              {item.name}
                            </strong>
                            <span className="text-[10px] text-slate-400 capitalize bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded mt-1 inline-block">
                              {item.category === 'scooter'
                                ? isBng
                                  ? 'ই-স্কুটি'
                                  : 'Scooter'
                                : isBng
                                  ? 'পার্টস'
                                  : 'Spare Part'}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="p-4 font-mono text-slate-500 dark:text-slate-400 select-all">{item.sku}</td>

                      <td className="p-4 font-mono">
                        {isEditing ? (
                          <input
                            type="number"
                            className="w-16 p-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-center text-xs font-bold"
                            value={editQty}
                            onChange={e => setEditQty(e.target.value)}
                          />
                        ) : (
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-sm font-black ${
                                isCritical ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {item.quantity} {isBng ? 'টি' : 'units'}
                            </span>
                            {isCritical && (
                              <span className="bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter">
                                {isBng ? 'অল্প স্টক!' : 'Low Stock'}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-4 font-mono">
                        {isEditing ? (
                          <input
                            type="number"
                            className="w-16 p-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-center text-xs font-bold"
                            value={editThreshold}
                            onChange={e => setEditThreshold(e.target.value)}
                          />
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">
                            {item.minThreshold} {isBng ? 'টি' : 'units'}
                          </span>
                        )}
                      </td>

                      <td className="p-4 font-mono text-slate-600 dark:text-slate-400">
                        <div className="space-y-0.5">
                          <div className="text-[10px]">
                            <span className="text-slate-400">Cost:</span> ₹{(item.costPrice || 0).toLocaleString()}
                          </div>
                          <div className="text-emerald-600 dark:text-emerald-400 font-bold">
                            <span className="text-slate-500 font-medium">Sell:</span> ₹
                            {(item.sellingPrice || 0).toLocaleString()}
                          </div>
                        </div>
                      </td>

                      <td className="p-4 font-mono text-slate-400">{item.lastUpdated}</td>

                      <td className="p-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {isEditing ? (
                            <button
                              onClick={() =>
                                handleUpdateStock(item.id, parseInt(editQty) || 0, parseInt(editThreshold) || 1)
                              }
                              className="p-1.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition cursor-pointer"
                              title={isBng ? 'সংরক্ষণ' : 'Save'}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => {
                                  setEditingId(item.id);
                                  setEditQty(item.quantity.toString());
                                  setEditThreshold(item.minThreshold.toString());
                                }}
                                className="p-1.5 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-500 dark:text-slate-300 rounded-xl transition cursor-pointer"
                                title={isBng ? 'সম্পাদনা' : 'Quick Edit Alert'}
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => incrementQty(item.id, 1)}
                                className="p-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 rounded-xl transition cursor-pointer font-bold text-[11px]"
                                title={isBng ? 'স্টক ১ বাড়ান' : 'Quick Add +1'}
                              >
                                +1
                              </button>

                              <button
                                onClick={() => incrementQty(item.id, -1)}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 text-rose-600 rounded-xl transition cursor-pointer font-bold text-[11px]"
                                title={isBng ? 'স্টক ১ কমান' : 'Quick Deduct -1'}
                              >
                                -1
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reorder recommendations */}
      <div className="bg-amber-500/5 dark:bg-amber-950/10 p-5 rounded-3xl border border-amber-500/20 flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
        <div className="flex gap-3 items-start">
          <div className="p-2.5 bg-amber-500/10 text-amber-500 rounded-2xl shrink-0">
            <ShieldAlert className="w-5.5 h-5.5" />
          </div>
          <div>
            <strong className="text-slate-900 dark:text-amber-400 font-bold text-sm block">
              {isBng ? 'স্বয়ংক্রিয় রিঅর্ডার শিডিউলার অ্যাক্টিভ' : 'Automated Purchase Recommendation Active'}
            </strong>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-normal mt-1">
              {isBng
                ? 'আপনার ইনভেন্টরি থ্রেশহোল্ড অনুযায়ী কাস্টম ব্রেকিং এলার্ট এবং অটোমেটিক পার্টস সাপ্লায়ার রিকমেন্ডেশন তালিকা জেনারেট করা হয়েছে।'
                : 'Smart triggers suggest initiating purchasing orders with our approved EV components supplier.'}
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            window.print();
          }}
          className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs transition cursor-pointer shrink-0"
        >
          {isBng ? 'রিকমেন্ডেশন অর্ডার রিলিজ করুন' : 'Export Auto-PO Slip'}
        </button>
      </div>
    </div>
  );
};

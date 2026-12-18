import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
  ArrowRight,
  ChevronLeft,
} from 'lucide-react';
import type { MenuItem, OrderRecord } from '../shared/types.ts';
import { MenuArtwork } from './MenuArtwork.tsx';

interface CustomerOrderingViewProps {
  onOpenAdmin: () => void;
}

interface PlateEntry {
  item: MenuItem;
  quantity: number;
}

const LAST_ORDER_STORAGE_KEY = 'pbm6_last_customer_order';

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function CustomerOrderingView({ onOpenAdmin }: CustomerOrderingViewProps) {
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);

  const [activeCategory, setActiveCategory] = useState<string>('All Items');
  const [plate, setPlate] = useState<Record<string, number>>({});
  const [fusionDraft, setFusionDraft] = useState<Record<string, number>>({});

  const [plateDrawerOpen, setPlateDrawerOpen] = useState(false);
  const [viewStage, setViewStage] = useState<'browse' | 'checkout' | 'confirmed'>('browse');

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createUuid());
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(() => {
    try {
      const saved = sessionStorage.getItem(LAST_ORDER_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as OrderRecord) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let active = true;
    async function loadMenu() {
      setMenuLoading(true);
      setMenuError(null);
      try {
        const res = await fetch('/api/menu');
        const data = (await res.json()) as { items?: MenuItem[]; error?: string };
        if (!res.ok || !data.items) {
          throw new Error(data.error || 'Failed to load stall menu.');
        }
        if (active) {
          setMenu(data.items);
        }
      } catch (err) {
        if (active) {
          setMenuError(err instanceof Error ? err.message : 'Unable to reach stall menu.');
        }
      } finally {
        if (active) setMenuLoading(false);
      }
    }
    void loadMenu();
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const item of menu) {
      if (item.category) seen.add(item.category);
    }
    return ['All Items', ...Array.from(seen)];
  }, [menu]);

  const menuMap = useMemo(() => {
    const map = new Map<string, MenuItem>();
    for (const item of menu) {
      map.set(item.id, item);
    }
    return map;
  }, [menu]);

  const filteredMenu = useMemo(() => {
    if (activeCategory === 'All Items') return menu;
    return menu.filter((item) => item.category === activeCategory);
  }, [menu, activeCategory]);

  const plateEntries = useMemo<PlateEntry[]>(() => {
    const entries: PlateEntry[] = [];
    for (const [itemId, qty] of Object.entries(plate)) {
      const item = menuMap.get(itemId);
      if (item && qty > 0) {
        entries.push({ item, quantity: qty });
      }
    }
    return entries.sort((a, b) => a.item.displayOrder - b.item.displayOrder);
  }, [plate, menuMap]);

  const plateCount = useMemo(
    () => plateEntries.reduce((sum, entry) => sum + entry.quantity, 0),
    [plateEntries],
  );

  const plateTotal = useMemo(
    () => plateEntries.reduce((sum, entry) => sum + entry.item.price * entry.quantity, 0),
    [plateEntries],
  );

  const fusionEntries = useMemo<PlateEntry[]>(() => {
    const entries: PlateEntry[] = [];
    for (const [itemId, qty] of Object.entries(fusionDraft)) {
      const item = menuMap.get(itemId);
      if (item && qty > 0 && item.isAvailable) {
        entries.push({ item, quantity: qty });
      }
    }
    return entries.sort((a, b) => a.item.displayOrder - b.item.displayOrder);
  }, [fusionDraft, menuMap]);

  const fusionTotal = useMemo(
    () => fusionEntries.reduce((sum, entry) => sum + entry.item.price * entry.quantity, 0),
    [fusionEntries],
  );

  function addToPlate(itemId: string, delta = 1) {
    setIdempotencyKey(createUuid());
    setPlate((prev) => {
      const nextQty = Math.min(50, Math.max(0, (prev[itemId] ?? 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: nextQty };
    });
  }

  function removeFromPlate(itemId: string) {
    setIdempotencyKey(createUuid());
    setPlate((prev) => {
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  }

  function toggleFusionItem(itemId: string) {
    setFusionDraft((prev) => {
      if (prev[itemId]) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: 1 };
    });
  }

  function adjustFusionQty(itemId: string, delta: number) {
    setFusionDraft((prev) => {
      const next = Math.min(20, Math.max(0, (prev[itemId] ?? 0) + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  }

  function commitFusionToPlate() {
    if (fusionEntries.length === 0) return;
    setIdempotencyKey(createUuid());
    setPlate((prev) => {
      const next = { ...prev };
      for (const entry of fusionEntries) {
        next[entry.item.id] = Math.min(50, (next[entry.item.id] ?? 0) + entry.quantity);
      }
      return next;
    });
    setFusionDraft({});
    setPlateDrawerOpen(true);
  }

  function startCheckout() {
    if (plateEntries.length === 0) return;
    setFormError(null);
    setPlateDrawerOpen(false);
    setViewStage('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const cleanName = customerName.trim();
    const cleanMobile = customerMobile.trim();

    if (cleanName.length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      setFormError('Please enter a valid 10-digit Indian mobile number (starting with 6–9).');
      return;
    }
    if (plateEntries.length === 0) {
      setFormError('Your plate is empty. Please add at least one item.');
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      // Reuse the same UUID idempotencyKey if retrying this exact checkout attempt
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: cleanName,
          customerMobile: cleanMobile,
          items: plateEntries.map((entry) => ({
            itemId: entry.item.id,
            quantity: entry.quantity,
          })),
          idempotencyKey,
        }),
      });

      const data = (await response.json()) as { order?: OrderRecord; error?: string };
      if (!response.ok || !data.order) {
        throw new Error(data.error || 'Could not save your order. Please try again.');
      }

      setConfirmedOrder(data.order);
      try {
        sessionStorage.setItem(LAST_ORDER_STORAGE_KEY, JSON.stringify(data.order));
      } catch {
        // ignore storage quota errors
      }
      setPlate({});
      setCustomerName('');
      setCustomerMobile('');
      setIdempotencyKey(createUuid());
      setViewStage('confirmed');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Order failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function startNewOrder() {
    setConfirmedOrder(null);
    try {
      sessionStorage.removeItem(LAST_ORDER_STORAGE_KEY);
    } catch {
      // ignore
    }
    setIdempotencyKey(createUuid());
    setViewStage('browse');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==================== ORDER CONFIRMATION SCREEN ====================
  if (viewStage === 'confirmed' && confirmedOrder) {
    return (
      <div className="min-h-screen bg-[#FFFBF5] text-stone-900">
        <header className="sticky top-0 z-30 bg-[#FFFBF5]/95 backdrop-blur-md border-b border-stone-200/80">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <span className="font-display font-bold text-lg tracking-tight text-stone-900 whitespace-nowrap shrink-0">
              Pushp Baal Mela 6.0
            </span>
            <button
              type="button"
              onClick={startNewOrder}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
            >
              Order More Items
            </button>
          </div>
        </header>

        <main className="max-w-xl mx-auto px-4 py-8 sm:py-12 animate-slide-up-soft">
          <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-sm">
            <div className="flex flex-col items-center text-center pb-6 border-b border-stone-200">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <p className="text-xs font-semibold tracking-wider uppercase text-emerald-700 mb-1">
                ORDER PLACED SUCCESSFULLY
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight font-mono tabular-nums text-stone-900 mt-1">
                {confirmedOrder.orderNumber}
              </h1>
              <p className="text-sm text-stone-600 mt-3">
                Customer: <strong className="text-stone-900">{confirmedOrder.customerName}</strong>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{confirmedOrder.customerMobile}</span>
              </p>
            </div>

            <div className="py-6 border-b border-stone-200">
              <h2 className="text-sm font-semibold text-stone-700 mb-3">Items Ordered</h2>
              <ul className="space-y-2.5">
                {confirmedOrder.items.map((item, idx) => (
                  <li
                    key={item.id ?? `${item.menuItemId}-${idx}`}
                    className="flex items-center justify-between text-sm gap-4"
                  >
                    <span className="text-stone-800">
                      <span className="font-semibold font-mono tabular-nums text-stone-900">
                        {item.quantity} ×
                      </span>{' '}
                      {item.itemName}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-stone-900 shrink-0">
                      ₹{item.lineTotal}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 pt-4 border-t border-dashed border-stone-200 flex items-center justify-between">
                <span className="text-base font-semibold text-stone-800">Total Payable Amount</span>
                <span className="text-2xl font-bold font-mono tabular-nums text-orange-600">
                  ₹{confirmedOrder.totalAmount}
                </span>
              </div>
            </div>

            <div className="mt-6 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-950 leading-relaxed">
              <p className="font-semibold mb-1">Counter Collection & Payment</p>
              <p>
                Please collect your order from the stall counter. Payment can be made by Cash or UPI at the counter.
              </p>
            </div>

            <button
              type="button"
              onClick={startNewOrder}
              className="mt-6 w-full h-12 rounded-xl bg-stone-900 text-white font-semibold text-sm hover:bg-stone-800 transition-colors"
            >
              Start Another Order
            </button>
          </div>
        </main>
      </div>
    );
  }

  // ==================== CHECKOUT SCREEN ====================
  if (viewStage === 'checkout') {
    return (
      <div className="min-h-screen bg-[#FFFBF5] text-stone-900 pb-12">
        <header className="sticky top-0 z-30 bg-[#FFFBF5]/95 backdrop-blur-md border-b border-stone-200/80">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setViewStage('browse')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-700 hover:text-stone-900 min-h-[44px] px-1 whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              Back to Menu
            </button>
            <span className="font-display font-bold text-base sm:text-lg text-stone-900 whitespace-nowrap">
              Pushp Baal Mela 6.0
            </span>
          </div>
        </header>

        <main className="max-w-3xl mx-auto px-4 py-6 sm:py-10 animate-slide-up-soft">
          <div className="mb-6">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
              Checkout & Order Review
            </h1>
            <p className="text-sm text-stone-600 mt-1">
              Enter your name and 10-digit mobile number to send your order straight to the stall counter.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handlePlaceOrder}
              className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 space-y-5"
              noValidate
            >
              <div>
                <label htmlFor="customer-name" className="block text-sm font-semibold text-stone-800 mb-1.5">
                  Customer Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="customer-name"
                  type="text"
                  required
                  maxLength={60}
                  autoComplete="name"
                  placeholder="Enter your full name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border border-stone-300 bg-white text-stone-900 text-base focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                />
              </div>

              <div>
                <label htmlFor="customer-mobile" className="block text-sm font-semibold text-stone-800 mb-1.5">
                  Mobile Number (10-digit Indian) <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center">
                  <span className="h-12 px-3.5 inline-flex items-center rounded-l-xl border border-r-0 border-stone-300 bg-stone-50 text-sm font-mono text-stone-600">
                    +91
                  </span>
                  <input
                    id="customer-mobile"
                    type="tel"
                    inputMode="numeric"
                    pattern="[6-9][0-9]{9}"
                    required
                    maxLength={10}
                    autoComplete="tel-national"
                    placeholder="9876543210"
                    value={customerMobile}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setCustomerMobile(digits);
                    }}
                    className="w-full h-12 px-4 rounded-r-xl border border-stone-300 bg-white text-stone-900 text-base font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>
                <p className="text-xs text-stone-500 mt-1.5">
                  Used only to call out your order at the stall counter.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
                >
                  {formError}
                </div>
              )}

              <div className="rounded-xl bg-stone-50 border border-stone-200 p-4 text-xs text-stone-700 leading-relaxed">
                Payment is collected at the stall counter via <strong>Cash</strong> or <strong>UPI</strong> when you collect your order.
              </div>

              <button
                type="submit"
                disabled={submitting || plateEntries.length === 0}
                className="w-full h-12 rounded-xl bg-orange-600 text-white font-bold text-base hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              >
                {submitting ? 'Placing Order...' : `PLACE ORDER · ₹${plateTotal}`}
              </button>
            </form>

            <aside className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold text-stone-900 mb-4">
                Order Summary ({plateCount} {plateCount === 1 ? 'item' : 'items'})
              </h2>

              {customerName.trim() && (
                <div className="mb-4 pb-3 border-b border-stone-100 text-sm text-stone-700 space-y-1">
                  <p>
                    Name: <strong className="text-stone-900">{customerName.trim()}</strong>
                  </p>
                  {customerMobile && (
                    <p>
                      Mobile: <strong className="font-mono tabular-nums text-stone-900">{customerMobile}</strong>
                    </p>
                  )}
                </div>
              )}

              <ul className="divide-y divide-stone-100">
                {plateEntries.map(({ item, quantity }) => (
                  <li key={item.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-stone-900">{item.name}</p>
                      <p className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
                        ₹{item.price} × {quantity}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-stone-900">
                      ₹{item.price * quantity}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 pt-4 border-t border-stone-200 flex items-center justify-between">
                <span className="text-base font-semibold text-stone-800">Total Payable</span>
                <span className="text-2xl font-extrabold font-mono tabular-nums text-orange-600">
                  ₹{plateTotal}
                </span>
              </div>
            </aside>
          </div>
        </main>
      </div>
    );
  }

  // ==================== MAIN CUSTOMER BROWSE + MENU + FUSION BUILDER ====================
  return (
    <div className="min-h-screen bg-[#FFFBF5] text-stone-900 pb-24 lg:pb-16">
      <header className="sticky top-0 z-30 bg-[#FFFBF5]/95 backdrop-blur-md border-b border-stone-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display font-extrabold text-base sm:text-lg tracking-tight text-stone-900 whitespace-nowrap shrink-0"
          >
            Pushp Baal Mela 6.0
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
            <a href="#menu" className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0">
              Menu
            </a>
            <a href="#fusion" className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0">
              Create Combo
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0"
            >
              Stall Admin
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setPlateDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl bg-stone-900 text-white text-xs sm:text-sm font-semibold hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>My Plate</span>
              <span className="font-mono tabular-nums text-orange-300">
                {plateCount > 0 ? `(${plateCount}) · ₹${plateTotal}` : '(0)'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <section id="top" className="border-b border-stone-200/80 bg-gradient-to-b from-[#FFF4E4] to-[#FFFBF5]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <div className="max-w-3xl">
            <p className="text-xs sm:text-sm font-semibold text-orange-700 tracking-wide mb-2">
              Pushp Baal Mela 6.0 · Live Stall Menu & Counter Pickup
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900 leading-[1.1] [text-wrap:balance]">
              Freshly Made Carnival Bites, Brownies & Chilled Coolers
            </h1>
            <p className="text-sm sm:text-base text-stone-600 mt-3 max-w-2xl leading-relaxed">
              Pick individual favourites or build your own custom food & drink fusion. No login needed — place your order and pay by Cash or UPI when collecting at the counter.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="#menu"
                className="inline-flex items-center justify-center px-5 py-3 min-h-[44px] rounded-xl bg-orange-600 text-white font-semibold text-sm hover:bg-orange-700 transition-colors whitespace-nowrap"
              >
                Browse Full Menu
              </a>
              <a
                href="#fusion"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-3 min-h-[44px] rounded-xl bg-white border border-stone-300 text-stone-900 font-semibold text-sm hover:bg-stone-50 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-orange-600" />
                Make Your Own Fusion
              </a>
              {confirmedOrder && (
                <button
                  type="button"
                  onClick={() => setViewStage('confirmed')}
                  className="inline-flex items-center justify-center px-4 py-3 min-h-[44px] rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-sm hover:bg-emerald-100 transition-colors whitespace-nowrap"
                >
                  View Receipt ({confirmedOrder.orderNumber})
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAdmin}
                className="md:hidden inline-flex items-center justify-center px-4 py-3 min-h-[44px] rounded-xl text-stone-600 hover:text-stone-900 text-sm font-medium whitespace-nowrap"
              >
                Stall Admin
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-12">
          <section id="menu" aria-labelledby="menu-heading">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <h2 id="menu-heading" className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                  Stall Menu
                </h2>
                <p className="text-sm text-stone-600 mt-1">
                  {menu.length} fresh carnival items · Instant total calculation
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-6" role="tablist" aria-label="Menu categories">
              {categories.map((category) => {
                const active = activeCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveCategory(category)}
                    className={`px-4 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-stone-900 text-white'
                        : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            {menuLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="bg-white border border-stone-200 rounded-2xl overflow-hidden animate-pulse">
                    <div className="aspect-[4/3] bg-stone-200" />
                    <div className="p-4 space-y-3">
                      <div className="h-5 bg-stone-200 rounded w-2/3" />
                      <div className="h-4 bg-stone-100 rounded w-full" />
                      <div className="h-10 bg-stone-200 rounded-xl w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : menuError ? (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-800">
                {menuError}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {filteredMenu.map((item) => {
                  const qty = plate[item.id] ?? 0;
                  return (
                    <article
                      key={item.id}
                      className={`group bg-white border border-stone-200 rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-200 ${
                        item.isAvailable ? 'hover:-translate-y-0.5' : 'opacity-65'
                      }`}
                    >
                      <div>
                        <MenuArtwork item={item} className="aspect-[4/3] w-full" />
                        <div className="p-4 pb-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs text-stone-500 font-medium">{item.category}</p>
                              <h3 className="font-display text-lg font-bold text-stone-900 leading-snug mt-0.5">
                                {item.name}
                              </h3>
                            </div>
                            <span className="font-mono tabular-nums text-xl font-extrabold text-orange-600 shrink-0">
                              ₹{item.price}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-stone-600 mt-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="px-4 pb-4 pt-2">
                        {!item.isAvailable ? (
                          <div className="w-full h-11 rounded-xl bg-stone-100 text-stone-500 text-sm font-semibold flex items-center justify-center">
                            Currently Sold Out
                          </div>
                        ) : qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => addToPlate(item.id, 1)}
                            className="w-full h-11 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                          >
                            <Plus className="w-4 h-4" />
                            ADD TO PLATE
                          </button>
                        ) : (
                          <div className="flex items-center justify-between gap-2 h-11 rounded-xl bg-stone-900 text-white px-2">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${item.name}`}
                              onClick={() => addToPlate(item.id, -1)}
                              className="w-9 h-9 rounded-lg hover:bg-stone-700 flex items-center justify-center transition-colors"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="text-sm font-semibold font-mono tabular-nums">
                              {qty} on plate · ₹{qty * item.price}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${item.name}`}
                              onClick={() => addToPlate(item.id, 1)}
                              className="w-9 h-9 rounded-lg hover:bg-stone-700 flex items-center justify-center transition-colors"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section
            id="fusion"
            aria-labelledby="fusion-heading"
            className="bg-[#F6EFE6] border border-[#E5D9C8] rounded-3xl p-5 sm:p-7"
          >
            <div className="mb-5">
              <p className="text-xs font-semibold text-orange-700 tracking-wide uppercase mb-1">
                Custom Combinations · Any Mix You Like
              </p>
              <h2 id="fusion-heading" className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                MAKE YOUR OWN FUSION
              </h2>
              <p className="text-sm text-stone-700 mt-1.5 leading-relaxed">
                Pair any snack, dessert, coffee, cocoa, or mojito together — like Brownie + Cold Coffee or Khakra Pizza + Mint Mojito. Every item adds to My Plate separately at exact menu prices.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {menu.map((item) => {
                const selectedQty = fusionDraft[item.id] ?? 0;
                const isSelected = selectedQty > 0;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                      !item.isAvailable
                        ? 'bg-stone-100 border-stone-200 opacity-60'
                        : isSelected
                          ? 'bg-white border-orange-500 ring-1 ring-orange-500'
                          : 'bg-white/90 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!item.isAvailable}
                      onClick={() => toggleFusionItem(item.id)}
                      className="flex-1 text-left min-h-[40px] flex flex-col justify-center"
                    >
                      <span className="text-sm font-semibold text-stone-900 leading-tight">
                        {item.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-stone-600 mt-0.5">
                        ₹{item.price} · {item.category}
                      </span>
                    </button>

                    {item.isAvailable && (
                      <div className="shrink-0">
                        {isSelected ? (
                          <div className="flex items-center gap-1 bg-stone-900 text-white rounded-lg px-1 py-1">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name} in fusion`}
                              onClick={() => adjustFusionQty(item.id, -1)}
                              className="w-7 h-7 rounded flex items-center justify-center hover:bg-stone-700"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono tabular-nums font-bold">
                              {selectedQty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${item.name} in fusion`}
                              onClick={() => adjustFusionQty(item.id, 1)}
                              className="w-7 h-7 rounded flex items-center justify-center hover:bg-stone-700"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleFusionItem(item.id)}
                            className="px-3 py-1.5 min-h-[36px] rounded-lg border border-stone-300 text-xs font-semibold text-stone-800 hover:bg-stone-100 whitespace-nowrap"
                          >
                            Select
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-[#E5D9C8] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-stone-600">
                  {fusionEntries.length === 0
                    ? 'Select 2 or more items above to build your custom fusion'
                    : `Selected Fusion: ${fusionEntries.map((e) => `${e.item.name} × ${e.quantity}`).join(' + ')}`}
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
                  Combo Total: ₹{fusionTotal}
                </p>
              </div>
              <button
                type="button"
                disabled={fusionEntries.length === 0}
                onClick={commitFusionToPlate}
                className="px-5 py-3 min-h-[44px] rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                ADD COMBINATION TO PLATE
              </button>
            </div>
          </section>
        </div>

        <aside className="hidden lg:block lg:col-span-4 sticky top-20 bg-white border border-stone-200 rounded-2xl p-5">
          <div className="flex items-center justify-between pb-4 border-b border-stone-200">
            <h2 className="font-display text-xl font-bold text-stone-900">My Plate</h2>
            <span className="text-xs font-mono tabular-nums font-semibold text-stone-600">
              {plateCount} {plateCount === 1 ? 'item' : 'items'}
            </span>
          </div>

          {plateEntries.length === 0 ? (
            <div className="py-10 text-center">
              <ShoppingBag className="w-8 h-8 text-stone-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-stone-600">Your plate is empty</p>
              <p className="text-xs text-stone-500 mt-1">
                Tap ADD TO PLATE on any dish or drink to begin your order.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-stone-100 max-h-[52vh] overflow-y-auto pr-1">
                {plateEntries.map(({ item, quantity }) => (
                  <li key={item.id} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-stone-900 leading-snug">{item.name}</p>
                      <p className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
                        ₹{item.price} each · Subtotal ₹{item.price * quantity}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="inline-flex items-center border border-stone-300 rounded-lg">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.name}`}
                            onClick={() => addToPlate(item.id, -1)}
                            className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-l-lg"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center text-xs font-mono tabular-nums font-bold">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.name}`}
                            onClick={() => addToPlate(item.id, 1)}
                            className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-r-lg"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item.name}`}
                          onClick={() => removeFromPlate(item.id)}
                          className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-red-600 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-sm text-stone-900 shrink-0">
                      ₹{item.price * quantity}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 pt-4 border-t border-stone-200 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-stone-700">Grand Total</span>
                  <span className="text-2xl font-extrabold font-mono tabular-nums text-orange-600">
                    ₹{plateTotal}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={startCheckout}
                  className="w-full h-12 rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-700 transition-colors flex items-center justify-center gap-2"
                >
                  CHECKOUT
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      {plateCount > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-stone-200 px-4 py-2.5">
          <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-stone-600 font-medium">
                My Plate · <span className="font-mono tabular-nums">{plateCount}</span> {plateCount === 1 ? 'item' : 'items'}
              </p>
              <p className="text-lg font-extrabold font-mono tabular-nums text-stone-900 leading-tight">
                ₹{plateTotal}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlateDrawerOpen(true)}
                className="px-3.5 h-11 rounded-xl border border-stone-300 text-xs font-semibold text-stone-800 bg-white whitespace-nowrap"
              >
                Edit Plate
              </button>
              <button
                type="button"
                onClick={startCheckout}
                className="px-4 h-11 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                CHECKOUT
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {plateDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white h-full flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-stone-900">My Plate</h2>
                <p className="text-xs text-stone-500 font-mono tabular-nums">
                  {plateCount} {plateCount === 1 ? 'item' : 'items'} selected
                </p>
              </div>
              <button
                type="button"
                aria-label="Close My Plate"
                onClick={() => setPlateDrawerOpen(false)}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {plateEntries.length === 0 ? (
                <div className="py-16 text-center">
                  <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto mb-3" />
                  <p className="text-base font-semibold text-stone-700">Your plate is empty</p>
                  <p className="text-sm text-stone-500 mt-1">
                    Add items from the menu or create your own custom fusion.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {plateEntries.map(({ item, quantity }) => (
                    <li key={item.id} className="py-4 flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-stone-900">{item.name}</p>
                        <p className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
                          ₹{item.price} each
                        </p>
                        <div className="mt-2.5 flex items-center gap-2">
                          <div className="inline-flex items-center border border-stone-300 rounded-lg">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name}`}
                              onClick={() => addToPlate(item.id, -1)}
                              className="w-9 h-9 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-l-lg"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-mono tabular-nums font-bold">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${item.name}`}
                              onClick={() => addToPlate(item.id, 1)}
                              className="w-9 h-9 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-r-lg"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() => removeFromPlate(item.id)}
                            className="w-9 h-9 flex items-center justify-center text-stone-400 hover:text-red-600 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-base text-stone-900">
                        ₹{item.price * quantity}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {plateEntries.length > 0 && (
              <div className="p-5 border-t border-stone-200 bg-stone-50 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-base font-semibold text-stone-800">Grand Total</span>
                  <span className="text-2xl font-extrabold font-mono tabular-nums text-orange-600">
                    ₹{plateTotal}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={startCheckout}
                  className="w-full h-12 rounded-xl bg-orange-600 text-white font-bold text-base hover:bg-orange-700 transition-colors flex items-center justify-center gap-2"
                >
                  PROCEED TO CHECKOUT
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

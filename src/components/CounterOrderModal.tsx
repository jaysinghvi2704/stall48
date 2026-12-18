import { useMemo, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import type { MenuItem, OrderRecord, PaymentStatus } from '../shared/types.ts';

interface CounterOrderModalProps {
  menu: MenuItem[];
  authToken: string;
  onClose: () => void;
  onCreated: (order: OrderRecord) => void;
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function CounterOrderModal({
  menu,
  authToken,
  onClose,
  onCreated,
}: CounterOrderModalProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerMobile, setCustomerMobile] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi'>('cash');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createUuid());

  const selectedItems = useMemo(
    () =>
      menu
        .filter((item) => (quantities[item.id] ?? 0) > 0)
        .map((item) => ({ item, quantity: quantities[item.id] })),
    [menu, quantities],
  );

  const totalAmount = useMemo(
    () => selectedItems.reduce((sum, row) => sum + row.item.price * row.quantity, 0),
    [selectedItems],
  );

  function adjustQty(itemId: string, delta: number) {
    setIdempotencyKey(createUuid());
    setQuantities((prev) => {
      const next = Math.min(50, Math.max(0, (prev[itemId] ?? 0) + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const cleanName = customerName.trim();
    const cleanMobile = customerMobile.trim();
    if (cleanName.length < 2) {
      setError('Customer name must be at least 2 characters.');
      return;
    }
    if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
      setError('Mobile must be a valid 10-digit Indian number (or leave blank for walk-in).');
      return;
    }
    if (selectedItems.length === 0) {
      setError('Select at least one menu item.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/admin/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          customerName: cleanName,
          customerMobile: cleanMobile,
          items: selectedItems.map((row) => ({ itemId: row.item.id, quantity: row.quantity })),
          paymentMethod,
          paymentStatus,
          idempotencyKey,
        }),
      });
      const data = (await res.json()) as { order?: OrderRecord; error?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.error || 'Could not create counter order.');
      }
      onCreated(data.order);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create counter order.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">Create Counter Order</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Walk-in POS · Calls create_counter_order RPC for sequential PBM numbering
            </p>
          </div>
          <button
            type="button"
            aria-label="Close counter order modal"
            onClick={onClose}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-5 border-b lg:border-b-0 lg:border-r border-slate-200 space-y-2.5 overflow-y-auto max-h-[55vh] lg:max-h-[68vh]">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Select Items & Custom Combinations
            </p>
            {menu.map((item) => {
              const qty = quantities[item.id] ?? 0;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                    qty > 0
                      ? 'border-orange-500 bg-orange-50/50'
                      : 'border-slate-200 bg-white'
                  } ${!item.isAvailable ? 'opacity-50' : ''}`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs font-mono tabular-nums text-slate-600">
                      ₹{item.price} · {item.category}
                      {!item.isAvailable ? ' · Sold Out' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!item.isAvailable || qty === 0}
                      onClick={() => adjustQty(item.id, -1)}
                      className="w-8 h-8 rounded-lg border border-slate-300 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-sm font-mono tabular-nums font-bold text-slate-900">
                      {qty}
                    </span>
                    <button
                      type="button"
                      disabled={!item.isAvailable}
                      onClick={() => adjustQty(item.id, 1)}
                      className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-5 p-5 flex flex-col justify-between space-y-4 bg-slate-50">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number (Optional for walk-in)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="10-digit Indian mobile"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'upi')}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Status
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="paid">Paid (Verified)</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs font-semibold text-slate-500 mb-2">Selected Items</p>
                {selectedItems.length === 0 ? (
                  <p className="text-xs text-slate-400">No items selected yet.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {selectedItems.map(({ item, quantity }) => (
                      <li key={item.id} className="flex justify-between gap-2">
                        <span className="text-slate-800 truncate">
                          {item.name} × {quantity}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          ₹{item.price * quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">Total</span>
                  <span className="text-xl font-extrabold font-mono tabular-nums text-orange-600">
                    ₹{totalAmount}
                  </span>
                </div>
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {error}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || selectedItems.length === 0}
              className="w-full h-11 rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-700 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Saving Order...' : `Save Counter Order · ₹${totalAmount}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Eye,
  LogOut,
  Plus,
  QrCode,
  Search,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  RefreshCw,
} from 'lucide-react';
import type {
  AuthStatusResponse,
  ConnectionState,
  DashboardMetrics,
  MenuItem,
  OrderRecord,
  PaymentMethod,
  PaymentStatus,
} from '../shared/types.ts';
import { getSupabaseClient } from '../lib/supabaseClient.ts';
import { orderSoundEngine } from '../utils/orderSound.ts';
import { CounterOrderModal } from './CounterOrderModal.tsx';

interface AdminDashboardViewProps {
  onBackToCustomer: () => void;
}

const SOUND_ON_STORAGE_KEY = 'pbm6_sound_on';
const SOUND_MUTED_STORAGE_KEY = 'pbm6_sound_muted';
const ACK_IDS_STORAGE_KEY = 'pbm6_acknowledged_order_ids';

function loadPersistedAckIds(): Set<string> {
  try {
    const raw = localStorage.getItem(ACK_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function savePersistedAckIds(ids: Set<string>) {
  try {
    const recent = Array.from(ids).slice(-500);
    localStorage.setItem(ACK_IDS_STORAGE_KEY, JSON.stringify(recent));
  } catch {
    // ignore storage errors
  }
}

function formatOrderDateTime(iso: string): { date: string; time: string } {
  const dt = new Date(iso);
  return {
    date: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };
}

function formatMethodLabel(method: PaymentMethod): string {
  if (method === 'cash') return 'Cash';
  if (method === 'upi') return 'UPI';
  return 'Not Selected';
}

function formatStatusLabel(status: PaymentStatus): string {
  return status === 'paid' ? 'Paid' : 'Pending';
}

export function AdminDashboardView({ onBackToCustomer }: AdminDashboardViewProps) {
  // Supabase Auth state
  const [authLoading, setAuthLoading] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  // Live orders & menu state
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'RECONNECTING',
  );
  const [missedWhileOfflineIds, setMissedWhileOfflineIds] = useState<string[]>([]);

  // Sound notification state
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SOUND_ON_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Pop-up queue for newly incoming orders
  const [popupQueue, setPopupQueue] = useState<OrderRecord[]>([]);

  // Search, filter & modals
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'cash' | 'upi' | 'none'>('ALL');
  const [activeTab, setActiveTab] = useState<'orders' | 'menu'>('orders');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [showCounterModal, setShowCounterModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Deduplication & acknowledgement refs
  const notifiedOrderIdsRef = useRef<Set<string>>(new Set());
  const acknowledgedIdsRef = useRef<Set<string>>(loadPersistedAckIds());
  const initialSyncedRef = useRef(false);
  const hadDisconnectRef = useRef(false);

  const verifySessionWithServer = useCallback(async (accessToken: string | null) => {
    if (!accessToken) {
      setAuthToken(null);
      setAuthStatus({ authenticated: false, authorized: false, email: null, userId: null });
      return;
    }
    try {
      const res = await fetch('/api/auth/status', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const status = (await res.json()) as AuthStatusResponse;
      if (!status.authenticated || !status.authorized) {
        const sb = await getSupabaseClient();
        await sb.auth.signOut();
        setAuthToken(null);
        setAuthStatus({
          authenticated: false,
          authorized: false,
          email: null,
          userId: null,
          reason: status.reason,
        });
        if (status.reason) setLoginError(status.reason);
        return;
      }
      setAuthToken(accessToken);
      setAuthStatus(status);
    } catch {
      setAuthToken(null);
      setAuthStatus({ authenticated: false, authorized: false, email: null, userId: null });
    }
  }, []);

  // Initialize Supabase Auth listener on mount
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    async function initAuth() {
      setAuthLoading(true);
      try {
        const sb = await getSupabaseClient();
        const { data } = await sb.auth.getSession();
        if (active) {
          await verifySessionWithServer(data.session?.access_token ?? null);
        }

        const { data: listener } = sb.auth.onAuthStateChange((_event, session) => {
          if (!active) return;
          void verifySessionWithServer(session?.access_token ?? null);
        });
        unsubscribe = () => listener.subscription.unsubscribe();
      } catch (err) {
        if (active) {
          setLoginError(err instanceof Error ? err.message : 'Unable to initialize Supabase Auth.');
          setAuthStatus({ authenticated: false, authorized: false, email: null, userId: null });
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }

    void initAuth();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [verifySessionWithServer]);

  // Sync sound engine preferences
  useEffect(() => {
    orderSoundEngine.setMuted(isMuted);
    try {
      localStorage.setItem(SOUND_MUTED_STORAGE_KEY, String(isMuted));
    } catch {
      // ignore
    }
  }, [isMuted]);

  useEffect(() => {
    orderSoundEngine.setEnabledPreference(soundOn && audioUnlocked);
    try {
      localStorage.setItem(SOUND_ON_STORAGE_KEY, String(soundOn));
    } catch {
      // ignore
    }
  }, [soundOn, audioUnlocked]);

  // Load menu once authorized
  useEffect(() => {
    if (!authStatus?.authorized) return;
    fetch('/api/menu')
      .then((res) => res.json())
      .then((data: { items?: MenuItem[] }) => {
        if (data.items) setMenu(data.items);
      })
      .catch(() => undefined);
  }, [authStatus?.authorized]);

  const applyAckFlag = useCallback((order: OrderRecord): OrderRecord => {
    const isAck =
      order.orderSource === 'counter' || acknowledgedIdsRef.current.has(order.id);
    return { ...order, acknowledged: isAck };
  }, []);

  const mergeOrdersSorted = useCallback((list: OrderRecord[]): OrderRecord[] => {
    const byId = new Map<string, OrderRecord>();
    for (const item of list) {
      byId.set(item.id, applyAckFlag(item));
    }
    return Array.from(byId.values()).sort((a, b) => b.orderSequence - a.orderSequence);
  }, [applyAckFlag]);

  const syncAllOrders = useCallback(
    async (token: string, isReconnectSync: boolean) => {
      const res = await fetch('/api/admin/orders', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { orders?: OrderRecord[]; error?: string };
      if (!res.ok || !data.orders) {
        throw new Error(data.error || 'Failed to fetch orders.');
      }

      const incoming = data.orders.map(applyAckFlag);

      if (!initialSyncedRef.current) {
        // Initial load / page refresh: mark all historical orders as already notified (NO sound)
        for (const o of incoming) {
          notifiedOrderIdsRef.current.add(o.id);
          acknowledgedIdsRef.current.add(o.id);
        }
        savePersistedAckIds(acknowledgedIdsRef.current);
        initialSyncedRef.current = true;
        setOrders(mergeOrdersSorted(incoming.map((o) => ({ ...o, acknowledged: true }))));
      } else if (isReconnectSync) {
        const missed: OrderRecord[] = [];
        for (const o of incoming) {
          if (!notifiedOrderIdsRef.current.has(o.id)) {
            notifiedOrderIdsRef.current.add(o.id);
            if (!o.acknowledged) {
              missed.push(o);
            }
          }
        }
        if (missed.length > 0) {
          setMissedWhileOfflineIds((prev) =>
            Array.from(new Set([...prev, ...missed.map((m) => m.id)])),
          );
          setPopupQueue((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            return [...prev, ...missed.filter((m) => !existingIds.has(m.id))];
          });
        }
        setOrders(mergeOrdersSorted(incoming));
      } else {
        setOrders(mergeOrdersSorted(incoming));
      }
    },
    [applyAckFlag, mergeOrdersSorted],
  );

  // Supabase Realtime Postgres Changes subscription for authorized admins ONLY
  useEffect(() => {
    if (!authStatus?.authorized || !authToken) return;

    let unmounted = false;
    let channelCleanup: (() => void) | null = null;

    async function setupRealtime() {
      try {
        await syncAllOrders(authToken!, false);
      } catch (err) {
        if (!unmounted) {
          setActionError(err instanceof Error ? err.message : 'Unable to sync initial orders.');
        }
      }

      if (unmounted) return;

      const sb = await getSupabaseClient();
      sb.realtime.setAuth(authToken!);

      const channel = sb
        .channel(`admin-orders-${Date.now()}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'orders' },
          async (payload) => {
            if (unmounted) return;
            const newId = (payload.new as { id?: string })?.id;
            if (!newId) return;

            try {
              const res = await fetch(`/api/admin/orders/${newId}`, {
                headers: { Authorization: `Bearer ${authToken}` },
              });
              const data = (await res.json()) as { order?: OrderRecord };
              if (!res.ok || !data.order || unmounted) return;

              const fullOrder = applyAckFlag(data.order);
              setOrders((prev) => mergeOrdersSorted([fullOrder, ...prev]));

              if (!notifiedOrderIdsRef.current.has(fullOrder.id)) {
                notifiedOrderIdsRef.current.add(fullOrder.id);
                if (!fullOrder.acknowledged) {
                  orderSoundEngine.enqueueOrderChime(fullOrder.id);
                  setPopupQueue((prev) =>
                    prev.some((p) => p.id === fullOrder.id) ? prev : [...prev, fullOrder],
                  );
                }
              }
            } catch {
              // On transient fetch failure, mark for reconnect sync
              hadDisconnectRef.current = true;
            }
          },
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'orders' },
          async (payload) => {
            if (unmounted) return;
            const updatedId = (payload.new as { id?: string })?.id;
            if (!updatedId) return;

            try {
              const res = await fetch(`/api/admin/orders/${updatedId}`, {
                headers: { Authorization: `Bearer ${authToken}` },
              });
              const data = (await res.json()) as { order?: OrderRecord };
              if (!res.ok || !data.order || unmounted) return;

              const updated = applyAckFlag(data.order);
              setOrders((prev) => mergeOrdersSorted(prev.map((o) => (o.id === updated.id ? updated : o))));
              setSelectedOrder((prev) => (prev?.id === updated.id ? updated : prev));
            } catch {
              // ignore transient error
            }
          },
        )
        .subscribe((status) => {
          if (unmounted) return;
          if (!navigator.onLine) {
            hadDisconnectRef.current = true;
            setConnectionState('OFFLINE');
            return;
          }
          if (status === 'SUBSCRIBED') {
            setConnectionState('CONNECTED');
            if (hadDisconnectRef.current) {
              hadDisconnectRef.current = false;
              void syncAllOrders(authToken!, true);
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            hadDisconnectRef.current = true;
            setConnectionState('RECONNECTING');
          } else if (status === 'CLOSED') {
            hadDisconnectRef.current = true;
            setConnectionState(navigator.onLine ? 'RECONNECTING' : 'OFFLINE');
          }
        });

      channelCleanup = () => {
        void sb.removeChannel(channel);
      };
    }

    void setupRealtime();

    const handleOnline = () => {
      setConnectionState('RECONNECTING');
      hadDisconnectRef.current = true;
      void syncAllOrders(authToken, true).then(() => {
        setConnectionState('CONNECTED');
        hadDisconnectRef.current = false;
      });
    };

    const handleOffline = () => {
      hadDisconnectRef.current = true;
      setConnectionState('OFFLINE');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncAllOrders(authToken, true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unmounted = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      channelCleanup?.();
    };
  }, [authStatus?.authorized, authToken, applyAckFlag, mergeOrdersSorted, syncAllOrders]);

  async function handleEnableSound() {
    const result = await orderSoundEngine.unlockAudio();
    if (result.ok) {
      setAudioUnlocked(true);
      setSoundOn(true);
      setIsMuted(false);
      orderSoundEngine.setEnabledPreference(true);
      orderSoundEngine.setMuted(false);
      setAudioNotice(null);
      await orderSoundEngine.playThreeToneChime(true);
    } else {
      setAudioUnlocked(false);
      setAudioNotice(result.message);
    }
  }

  async function handleTestSound() {
    if (!audioUnlocked) {
      await handleEnableSound();
      return;
    }
    const played = await orderSoundEngine.playThreeToneChime(true);
    if (!played) {
      setAudioUnlocked(false);
      setAudioNotice('Browser suspended audio playback. Click ENABLE ORDER SOUND to reactivate.');
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loginBusy) return;
    setLoginError(null);
    setLoginBusy(true);

    try {
      const sb = await getSupabaseClient();
      const { data, error } = await sb.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });

      if (error || !data.session) {
        throw new Error(error?.message || 'Invalid Supabase email or password.');
      }

      setLoginPassword('');
      await verifySessionWithServer(data.session.access_token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    const sb = await getSupabaseClient();
    await sb.auth.signOut();
    setAuthToken(null);
    initialSyncedRef.current = false;
    notifiedOrderIdsRef.current.clear();
    setOrders([]);
    setPopupQueue([]);
    setAuthStatus({ authenticated: false, authorized: false, email: null, userId: null });
  }

  function acknowledgeOrder(orderId: string) {
    acknowledgedIdsRef.current.add(orderId);
    savePersistedAckIds(acknowledgedIdsRef.current);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, acknowledged: true } : o)));
    setPopupQueue((prev) => prev.filter((p) => p.id !== orderId));
    setMissedWhileOfflineIds((prev) => prev.filter((id) => id !== orderId));
  }

  async function updatePaymentStatus(
    orderId: string,
    paymentMethod: 'cash' | 'upi',
    paymentStatus: PaymentStatus,
  ) {
    if (!authToken) return;
    setActionBusyId(orderId);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/payment`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ paymentMethod, paymentStatus }),
      });
      const data = (await res.json()) as { order?: OrderRecord; error?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.error || 'Unable to update payment status.');
      }
      acknowledgeOrder(orderId);
      const updated = applyAckFlag(data.order);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setSelectedOrder((prev) => (prev?.id === updated.id ? updated : prev));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Payment update failed.');
    } finally {
      setActionBusyId(null);
    }
  }

  async function toggleMenuAvailability(item: MenuItem) {
    if (!authToken) return;
    setActionBusyId(item.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/menu/${item.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      });
      const data = (await res.json()) as { item?: MenuItem; error?: string };
      if (!res.ok || !data.item) {
        throw new Error(data.error || 'Unable to update item availability.');
      }
      setMenu((prev) => prev.map((m) => (m.id === data.item!.id ? data.item! : m)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Menu update failed.');
    } finally {
      setActionBusyId(null);
    }
  }

  async function manualRefreshOrders() {
    if (!authToken) return;
    try {
      await syncAllOrders(authToken, false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Sync failed.');
    }
  }

  // Dashboard 8 live metrics
  const metrics = useMemo<DashboardMetrics>(() => {
    let totalOrders = orders.length;
    let newOrders = 0;
    let paidOrders = 0;
    let pendingOrders = 0;
    let totalSales = 0;
    let cashCollection = 0;
    let upiCollection = 0;
    let pendingPaymentAmount = 0;

    for (const order of orders) {
      totalSales += order.totalAmount;
      if (!order.acknowledged) newOrders += 1;
      if (order.paymentStatus === 'paid') {
        paidOrders += 1;
        if (order.paymentMethod === 'cash') cashCollection += order.totalAmount;
        if (order.paymentMethod === 'upi') upiCollection += order.totalAmount;
      } else {
        pendingOrders += 1;
        pendingPaymentAmount += order.totalAmount;
      }
    }

    return {
      totalOrders,
      newOrders,
      paidOrders,
      pendingOrders,
      totalSales,
      cashCollection,
      upiCollection,
      pendingPaymentAmount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'ALL' && order.paymentStatus !== statusFilter) return false;
      if (methodFilter === 'none' && order.paymentMethod !== null) return false;
      if (methodFilter !== 'ALL' && methodFilter !== 'none' && order.paymentMethod !== methodFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerMobile.toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, statusFilter, methodFilter]);

  const activePopupOrder = popupQueue[0] ?? null;

  // ==================== AUTH LOADING / LOGIN SCREEN ====================
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <p className="text-sm font-medium text-slate-300">Verifying Supabase admin session...</p>
      </div>
    );
  }

  if (!authStatus?.authorized || !authToken) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-semibold text-orange-400 uppercase tracking-wider">
                Pushp Baal Mela 6.0
              </p>
              <h1 className="font-display text-2xl font-bold text-white mt-1">
                Admin Dashboard Login
              </h1>
            </div>
            <button
              type="button"
              onClick={onBackToCustomer}
              className="text-xs font-medium text-slate-400 hover:text-white underline whitespace-nowrap"
            >
              Customer Menu
            </button>
          </div>

          <p className="text-sm text-slate-300 mb-6 leading-relaxed">
            Sign in with your Supabase Auth admin email and password. Access requires your UUID in <code className="text-xs bg-slate-800 px-1 py-0.5 rounded">public.admin_users</code> and matching server <code className="text-xs bg-slate-800 px-1 py-0.5 rounded">ADMIN_EMAIL</code>.
          </p>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Admin Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                placeholder="admin@stall.in"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                placeholder="••••••••"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            {loginError && (
              <div className="rounded-xl bg-red-950/70 border border-red-800 px-3.5 py-2.5 text-xs text-red-200">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full h-11 rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-500 disabled:opacity-50 transition-colors"
            >
              {loginBusy ? 'Signing in...' : 'Sign In to Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const customerOrderingUrl = typeof window !== 'undefined' ? window.location.origin : '';

  // ==================== AUTHENTICATED ADMIN DASHBOARD ====================
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <span className="font-display font-bold text-lg tracking-tight text-white whitespace-nowrap shrink-0">
              Pushp Baal Mela 6.0 · Admin
            </span>

            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 ${
                connectionState === 'CONNECTED'
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                  : connectionState === 'RECONNECTING'
                    ? 'bg-amber-950 text-amber-300 border border-amber-700'
                    : 'bg-red-950 text-red-300 border border-red-700'
              }`}
            >
              {connectionState === 'OFFLINE' ? (
                <WifiOff className="w-3.5 h-3.5" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              <span>{connectionState}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              <span className="hidden sm:inline">Stall QR</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCounterModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold text-white whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              CREATE COUNTER ORDER
            </button>

            <button
              type="button"
              onClick={onBackToCustomer}
              className="hidden md:inline-flex items-center px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
            >
              Customer View
            </button>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {connectionState === 'OFFLINE' && (
          <div className="rounded-xl bg-red-600 text-white px-4 py-3 flex items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-3">
              <WifiOff className="w-5 h-5 shrink-0" />
              <div className="text-sm">
                <strong>OFFLINE — Internet connection lost.</strong> Live incoming alerts cannot ring until connectivity returns. Missed orders will sync automatically upon reconnect.
              </div>
            </div>
          </div>
        )}

        {missedWhileOfflineIds.length > 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-amber-950">
            <div className="flex items-center gap-2.5 text-sm">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                <strong>{missedWhileOfflineIds.length} order(s) arrived while offline / backgrounded</strong> — recovered and marked as <strong>NEW SINCE RECONNECT</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMissedWhileOfflineIds([])}
              className="text-xs font-semibold underline hover:no-underline"
            >
              Dismiss notice
            </button>
          </div>
        )}

        {actionError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 flex items-center justify-between gap-3 text-sm text-red-800">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}

        {/* SOUND CONTROLS BAR */}
        <section
          aria-label="Order sound notification controls"
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start sm:items-center gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                !audioUnlocked
                  ? 'bg-amber-100 text-amber-700'
                  : isMuted || !soundOn
                    ? 'bg-slate-100 text-slate-600'
                    : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {isMuted || !soundOn ? <VolumeX className="w-5 h-5" /> : <BellRing className="w-5 h-5" />}
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Laptop Order Sound Alerts
                </h2>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded ${
                    !audioUnlocked
                      ? 'bg-amber-100 text-amber-800'
                      : isMuted
                        ? 'bg-slate-200 text-slate-800'
                        : soundOn
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {!audioUnlocked
                    ? 'AUDIO LOCKED'
                    : isMuted
                      ? 'MUTED'
                      : soundOn
                        ? 'SOUND ENABLED'
                        : 'SOUND OFF'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                {audioNotice ||
                  (!audioUnlocked
                    ? 'Click ENABLE ORDER SOUND so your laptop automatically rings a loud 3-tone chime when customers place QR orders.'
                    : 'Supabase Realtime active — new QR orders ring automatically without refreshing.')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!audioUnlocked && (
              <button
                type="button"
                onClick={handleEnableSound}
                className="px-4 h-10 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
              >
                <Volume2 className="w-4 h-4" />
                ENABLE ORDER SOUND
              </button>
            )}

            <button
              type="button"
              onClick={handleTestSound}
              className="px-3.5 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bell className="w-4 h-4" />
              TEST SOUND
            </button>

            <button
              type="button"
              onClick={() => {
                if (!audioUnlocked) {
                  void handleEnableSound();
                } else {
                  setSoundOn((v) => !v);
                }
              }}
              className={`px-3.5 h-10 rounded-xl border text-xs font-semibold whitespace-nowrap ${
                soundOn && audioUnlocked
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              Sound: {soundOn && audioUnlocked ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              className={`px-3.5 h-10 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                isMuted
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {isMuted ? 'UNMUTE' : 'MUTE'}
            </button>

            <div className="px-3.5 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap">
              <span>New Orders</span>
              <span className="font-mono tabular-nums px-1.5 py-0.5 rounded bg-orange-500 text-white">
                {metrics.newOrders}
              </span>
            </div>
          </div>
        </section>

        {/* NEW ORDER POP-UP */}
        {activePopupOrder && (
          <section
            role="alertdialog"
            aria-label="New Order Notification"
            className="bg-orange-50 border-2 border-orange-500 rounded-2xl p-5 sm:p-6 shadow-lg animate-slide-up-soft"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-orange-700">
                    <BellRing className="w-4 h-4" />
                    {missedWhileOfflineIds.includes(activePopupOrder.id)
                      ? 'MISSED WHILE OFFLINE · NEW SINCE RECONNECT'
                      : 'NEW ORDER RECEIVED!'}
                  </span>
                  {popupQueue.length > 1 && (
                    <span className="text-xs font-mono tabular-nums font-semibold text-orange-900 bg-orange-200 px-2 py-0.5 rounded">
                      1 of {popupQueue.length} pending alerts
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                  <p className="font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-slate-900">
                    Order No: {activePopupOrder.orderNumber}
                  </p>
                  <p className="text-sm sm:text-base text-slate-800">
                    Customer: <strong>{activePopupOrder.customerName}</strong> · Mobile:{' '}
                    <strong className="font-mono tabular-nums">{activePopupOrder.customerMobile}</strong>
                  </p>
                </div>

                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800 pt-1">
                  {activePopupOrder.items.map((item, idx) => (
                    <li key={item.id ?? `${item.menuItemId}-${idx}`} className="font-medium">
                      • {item.itemName} × <span className="font-mono tabular-nums font-bold">{item.quantity}</span>
                    </li>
                  ))}
                </ul>

                <p className="text-base font-bold text-slate-900 pt-1">
                  Total: <span className="font-mono tabular-nums text-orange-700">₹{activePopupOrder.totalAmount}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  Payment: <span className="text-amber-800">{formatStatusLabel(activePopupOrder.paymentStatus)}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => acknowledgeOrder(activePopupOrder.id)}
                  className="px-5 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  ACKNOWLEDGE ORDER
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 8 LIVE KPI CARDS */}
        <section aria-label="Live stall metrics" className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Total Orders</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              {metrics.totalOrders}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">New Orders</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-orange-600 mt-1">
              {metrics.newOrders}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Paid Orders</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
              {metrics.paidOrders}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Pending Orders</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-amber-600 mt-1">
              {metrics.pendingOrders}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Total Sales</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              ₹{metrics.totalSales}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Cash Collection</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
              ₹{metrics.cashCollection}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">UPI Collection</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
              ₹{metrics.upiCollection}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Pending Payment Amount</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-amber-600 mt-1">
              ₹{metrics.pendingPaymentAmount}
            </p>
          </div>
        </section>

        {/* ORDERS / MENU AVAILABILITY TABS & FILTERS */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                  activeTab === 'orders'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Live Incoming Orders ({orders.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('menu')}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                  activeTab === 'menu'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Menu Availability ({menu.length})
              </button>
            </div>

            {activeTab === 'orders' && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[210px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    placeholder="Search PBM no, name, or mobile..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <select
                  aria-label="Filter by payment status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PaymentStatus)}
                  className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="pending">Pending Only</option>
                  <option value="paid">Paid Only</option>
                </select>

                <select
                  aria-label="Filter by payment method"
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as 'ALL' | 'cash' | 'upi' | 'none')}
                  className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800"
                >
                  <option value="ALL">All Methods</option>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="none">Not Selected</option>
                </select>

                <button
                  type="button"
                  onClick={manualRefreshOrders}
                  aria-label="Sync orders now"
                  className="h-10 px-3 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync
                </button>
              </div>
            )}
          </div>

          {activeTab === 'orders' ? (
            filteredOrders.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <p className="text-base font-semibold text-slate-700">
                  {orders.length === 0 ? 'Waiting for first order' : 'No matching orders found'}
                </p>
                <p className="text-sm text-slate-500 mt-1">
                  {orders.length === 0
                    ? 'QR customer orders and walk-in counter orders will appear here in real time.'
                    : 'Try clearing your search or status filters.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 whitespace-nowrap">Order No</th>
                      <th className="py-3 px-4 whitespace-nowrap">Customer</th>
                      <th className="py-3 px-4">Items & Quantities</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                      <th className="py-3 px-4 whitespace-nowrap">Method</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 whitespace-nowrap">Date & Time</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredOrders.map((order) => {
                      const { date, time } = formatOrderDateTime(order.createdAt);
                      const isNew = !order.acknowledged;
                      const isMissed = missedWhileOfflineIds.includes(order.id);
                      return (
                        <tr
                          key={order.id}
                          className={`transition-colors ${
                            isNew
                              ? 'bg-orange-50/70 hover:bg-orange-50'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="font-mono tabular-nums text-base font-extrabold text-slate-900">
                              {order.orderNumber}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 uppercase">
                              {order.orderSource}
                              {isNew && (
                                <span className="ml-1.5 font-bold text-orange-700">
                                  · {isMissed ? 'NEW SINCE RECONNECT' : 'NEW'}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <p className="font-semibold text-slate-900">{order.customerName}</p>
                            <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                              {order.customerMobile || 'Walk-in'}
                            </p>
                          </td>

                          <td className="py-3.5 px-4 align-top min-w-[230px]">
                            <ul className="space-y-0.5 text-xs sm:text-sm text-slate-800">
                              {order.items.map((item, idx) => (
                                <li key={item.id ?? `${item.menuItemId}-${idx}`}>
                                  <span className="font-mono tabular-nums font-bold text-slate-900">
                                    {item.quantity}×
                                  </span>{' '}
                                  {item.itemName}
                                </li>
                              ))}
                            </ul>
                          </td>

                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap font-mono tabular-nums font-bold text-base text-slate-900">
                            ₹{order.totalAmount}
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap text-xs font-semibold text-slate-700">
                            {formatMethodLabel(order.paymentMethod)}
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold ${
                                order.paymentStatus === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {order.paymentStatus === 'paid' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : null}
                              {formatStatusLabel(order.paymentStatus)}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap text-xs text-slate-600 font-mono tabular-nums">
                            <div>{date}</div>
                            <div>{time}</div>
                          </td>

                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {!order.acknowledged && (
                                <button
                                  type="button"
                                  onClick={() => acknowledgeOrder(order.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                                >
                                  Ack
                                </button>
                              )}

                              {order.paymentStatus === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionBusyId === order.id}
                                    onClick={() => updatePaymentStatus(order.id, 'cash', 'paid')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                                  >
                                    Paid Cash
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusyId === order.id}
                                    onClick={() => updatePaymentStatus(order.id, 'upi', 'paid')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                                  >
                                    Paid UPI
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={actionBusyId === order.id}
                                  onClick={() =>
                                    updatePaymentStatus(
                                      order.id,
                                      order.paymentMethod ?? 'cash',
                                      'pending',
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-medium"
                                >
                                  Reopen
                                </button>
                              )}

                              <button
                                type="button"
                                aria-label={`View details for ${order.orderNumber}`}
                                onClick={() => setSelectedOrder(order)}
                                className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {menu.map((item) => (
                <div
                  key={item.id}
                  className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{item.name}</p>
                    <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                      ₹{item.price} · {item.category}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusyId === item.id}
                    onClick={() => toggleMenuAvailability(item)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                      item.isAvailable
                        ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                        : 'bg-red-100 text-red-800 hover:bg-red-200'
                    }`}
                  >
                    {item.isAvailable ? 'Available' : 'Sold Out'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500 font-medium uppercase">
                  {selectedOrder.orderSource} Order · {formatOrderDateTime(selectedOrder.createdAt).date}{' '}
                  {formatOrderDateTime(selectedOrder.createdAt).time}
                </p>
                <h3 className="font-mono tabular-nums text-2xl font-extrabold text-slate-900 mt-0.5">
                  {selectedOrder.orderNumber}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelectedOrder(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-4">
              <div className="text-sm text-slate-800 space-y-1">
                <p>
                  Customer: <strong>{selectedOrder.customerName}</strong>
                </p>
                <p>
                  Mobile: <strong className="font-mono tabular-nums">{selectedOrder.customerMobile || 'Walk-in'}</strong>
                </p>
                <p>
                  Payment Status:{' '}
                  <strong
                    className={
                      selectedOrder.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                    }
                  >
                    {formatStatusLabel(selectedOrder.paymentStatus)}
                  </strong>{' '}
                  ({formatMethodLabel(selectedOrder.paymentMethod)})
                </p>
              </div>

              <ul className="border-t border-b border-slate-200 py-3 space-y-2 text-sm">
                {selectedOrder.items.map((item, idx) => (
                  <li key={item.id ?? `${item.menuItemId}-${idx}`} className="flex justify-between gap-3">
                    <span>
                      {item.itemName} × <strong className="font-mono tabular-nums">{item.quantity}</strong>
                    </span>
                    <span className="font-mono tabular-nums font-semibold">₹{item.lineTotal}</span>
                  </li>
                ))}
              </ul>

              <div className="flex items-center justify-between text-lg font-bold">
                <span>Total Amount</span>
                <span className="font-mono tabular-nums text-orange-600">
                  ₹{selectedOrder.totalAmount}
                </span>
              </div>

              {selectedOrder.paymentStatus === 'pending' && (
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    type="button"
                    disabled={actionBusyId === selectedOrder.id}
                    onClick={() => updatePaymentStatus(selectedOrder.id, 'cash', 'paid')}
                    className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
                  >
                    Verify & Mark Paid (Cash)
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === selectedOrder.id}
                    onClick={() => updatePaymentStatus(selectedOrder.id, 'upi', 'paid')}
                    className="h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm"
                  >
                    Verify & Mark Paid (UPI)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showCounterModal && (
        <CounterOrderModal
          menu={menu}
          authToken={authToken}
          onClose={() => setShowCounterModal(false)}
          onCreated={(order) => {
            notifiedOrderIdsRef.current.add(order.id);
            acknowledgedIdsRef.current.add(order.id);
            savePersistedAckIds(acknowledgedIdsRef.current);
            setOrders((prev) => mergeOrdersSorted([order, ...prev]));
          }}
        />
      )}

      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-6 text-center shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Customer Ordering QR
              </h3>
              <button
                type="button"
                aria-label="Close QR modal"
                onClick={() => setShowQrModal(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#FFFBF5] border border-stone-200 rounded-2xl p-6 inline-flex flex-col items-center">
              <QRCodeSVG value={customerOrderingUrl} size={200} />
              <p className="font-display font-bold text-stone-900 mt-4">Pushp Baal Mela 6.0</p>
              <p className="text-xs text-stone-600 mt-1">Scan to view menu & order</p>
            </div>
            <p className="text-xs text-slate-500 break-all mt-4">{customerOrderingUrl}</p>
          </div>
        </div>
      )}
    </div>
  );
}

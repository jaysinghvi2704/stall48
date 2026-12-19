import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  MenuItem,
  OrderItem,
  OrderRecord,
  OrderSource,
  PaymentMethod,
  PaymentStatus,
} from '../shared/types.js';

interface DbMenuRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
  display_order: number;
}

interface DbOrderRow {
  id: string;
  order_number: string;
  order_sequence: number;
  customer_name: string;
  customer_mobile: string | null;
  order_source: string;
  payment_method: string | null;
  payment_status: string;
  subtotal: number;
  total_amount: number;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

interface DbOrderItemRow {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  item_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export class ValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function normalizeSource(val: string | null | undefined): OrderSource {
  return String(val ?? '').toLowerCase() === 'counter' ? 'counter' : 'qr';
}

function normalizePaymentStatus(val: string | null | undefined): PaymentStatus {
  return String(val ?? '').toLowerCase() === 'paid' ? 'paid' : 'pending';
}

function normalizePaymentMethod(val: string | null | undefined): PaymentMethod {
  const lower = String(val ?? '').toLowerCase();
  if (lower === 'cash') return 'cash';
  if (lower === 'upi') return 'upi';
  return null;
}

function mapMenuRow(row: DbMenuRow): MenuItem {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    price: Number(row.price),
    category: row.category,
    imageUrl: row.image_url,
    isAvailable: Boolean(row.is_available),
    displayOrder: Number(row.display_order ?? 0),
  };
}

function mapOrderItemRow(row: DbOrderItemRow): OrderItem {
  return {
    id: row.id,
    menuItemId: row.menu_item_id ?? row.id,
    itemName: row.item_name,
    unitPrice: Number(row.unit_price),
    quantity: Number(row.quantity),
    lineTotal: Number(row.line_total),
  };
}

function mapOrderRow(row: DbOrderRow, items: OrderItem[] = []): OrderRecord {
  const source = normalizeSource(row.order_source);
  return {
    id: row.id,
    orderSequence: Number(row.order_sequence ?? 0),
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerMobile: row.customer_mobile ?? '',
    items,
    subtotal: Number(row.subtotal ?? row.total_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    orderSource: source,
    paymentMethod: normalizePaymentMethod(row.payment_method),
    paymentStatus: normalizePaymentStatus(row.payment_status),
    acknowledged: source === 'counter',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StallStore {
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;
  private readonly supabaseServiceKey: string;
  private readonly adminEmail: string;

  private supabaseAnon: SupabaseClient;
  private supabaseService: SupabaseClient;

  constructor() {
    this.supabaseUrl = process.env['SUPABASE_URL']?.trim() ?? '';
    this.supabaseAnonKey = (
      process.env['SUPABASE_PUBLISHABLE_KEY'] ||
      process.env['SUPABASE_ANON_KEY'] ||
      ''
    ).trim();
    this.supabaseServiceKey = (
      process.env['SUPABASE_SECRET_KEY'] ||
      process.env['SUPABASE_SERVICE_ROLE_KEY'] ||
      ''
    ).trim();
    this.adminEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase() ?? '';

    if (!this.supabaseUrl || !this.supabaseAnonKey || !this.supabaseServiceKey) {
      throw new Error(
        'Missing required Supabase environment variables (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY / SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY).',
      );
    }

    this.supabaseAnon = createClient(this.supabaseUrl, this.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    this.supabaseService = createClient(this.supabaseUrl, this.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  getPublicConfig() {
    return {
      supabaseUrl: this.supabaseUrl,
      supabaseAnonKey: this.supabaseAnonKey,
    };
  }

  private createUserClient(token: string): SupabaseClient {
    return createClient(this.supabaseUrl, this.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
  }

  async verifyAdminAccess(token: string): Promise<{
    authenticated: boolean;
    authorized: boolean;
    userId: string | null;
    email: string | null;
    reason?: string;
  }> {
    if (!token) {
      return { authenticated: false, authorized: false, userId: null, email: null };
    }

    const { data, error } = await this.supabaseService.auth.getUser(token);
    if (error || !data.user) {
      return {
        authenticated: false,
        authorized: false,
        userId: null,
        email: null,
        reason: 'Invalid or expired session.',
      };
    }

    const userId = data.user.id;
    const email = (data.user.email ?? '').toLowerCase();

    if (!this.adminEmail) {
      return {
        authenticated: true,
        authorized: false,
        userId,
        email,
        reason: 'ADMIN_EMAIL secret is not configured on the server.',
      };
    }

    if (email !== this.adminEmail) {
      return {
        authenticated: true,
        authorized: false,
        userId,
        email,
        reason: 'Signed-in account does not match the authorized ADMIN_EMAIL.',
      };
    }

    const { data: adminRow, error: adminErr } = await this.supabaseService
      .from('admin_users')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();

    if (adminErr) {
      return {
        authenticated: true,
        authorized: false,
        userId,
        email,
        reason: `Unable to verify admin_users membership: ${adminErr.message}`,
      };
    }

    if (!adminRow) {
      return {
        authenticated: true,
        authorized: false,
        userId,
        email,
        reason: 'Authenticated user UUID is not registered in public.admin_users.',
      };
    }

    return {
      authenticated: true,
      authorized: true,
      userId,
      email,
    };
  }

  async getMenu(): Promise<MenuItem[]> {
    const { data, error } = await this.supabaseAnon
      .from('menu_items')
      .select('*')
      .order('display_order', { ascending: true });

    if (error) {
      throw new Error(`Supabase menu query failed: ${error.message}`);
    }

    return ((data as DbMenuRow[]) ?? []).map(mapMenuRow);
  }

  async setMenuAvailability(token: string, itemId: string, isAvailable: boolean): Promise<MenuItem> {
    if (!UUID_REGEX.test(itemId)) {
      throw new ValidationError('Invalid menu item ID.', 400);
    }
    const userClient = this.createUserClient(token);
    const { data, error } = await userClient
      .from('menu_items')
      .update({ is_available: isAvailable, updated_at: new Date().toISOString() })
      .eq('id', itemId)
      .select('*')
      .single();

    if (error || !data) {
      throw new ValidationError(error?.message || 'Unable to update menu item.', 400);
    }
    return mapMenuRow(data as DbMenuRow);
  }

  async placeCustomerOrder(input: {
    customerName: string;
    customerMobile: string;
    items: Array<{ itemId: string; quantity: number }>;
    idempotencyKey: string;
  }): Promise<OrderRecord> {
    const cleanName = typeof input.customerName === 'string' ? input.customerName.trim() : '';
    const cleanMobile = typeof input.customerMobile === 'string' ? input.customerMobile.trim() : '';
    const cleanKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';

    if (cleanName.length < 2 || cleanName.length > 60) {
      throw new ValidationError('Please enter a valid customer name (2–60 characters).', 400);
    }
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      throw new ValidationError('Please enter a valid 10-digit Indian mobile number.', 400);
    }
    if (!UUID_REGEX.test(cleanKey)) {
      throw new ValidationError('Valid UUID idempotency key is required.', 400);
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new ValidationError('Please add at least one item to your plate.', 400);
    }

    const qtyByItem = new Map<string, number>();
    for (const row of input.items) {
      const id = typeof row?.itemId === 'string' ? row.itemId.trim() : '';
      const qty = Number(row?.quantity);
      if (!UUID_REGEX.test(id) || !Number.isInteger(qty) || qty < 1 || qty > 50) {
        throw new ValidationError('Invalid menu item or quantity.', 400);
      }
      const next = (qtyByItem.get(id) ?? 0) + qty;
      if (next > 50) {
        throw new ValidationError('Maximum quantity per item is 50.', 400);
      }
      qtyByItem.set(id, next);
    }

    const rpcItems = Array.from(qtyByItem.entries()).map(([itemId, quantity]) => ({
      item_id: itemId,
      quantity,
    }));

    const { data, error } = await this.supabaseAnon.rpc('place_customer_order', {
      p_customer_name: cleanName,
      p_customer_mobile: cleanMobile,
      p_items: rpcItems,
      p_idempotency_key: cleanKey,
    });

    if (error || !data) {
      throw new ValidationError(error?.message || 'Unable to place order in Supabase.', 400);
    }

    const rawRow = Array.isArray(data) ? data[0] : data;
    const orderId = String(rawRow.id ?? rawRow.order_id ?? '');
    if (!orderId) {
      throw new Error('Unexpected response from place_customer_order RPC.');
    }

    // Read only this single newly created order & its items for the customer confirmation screen
    const [{ data: orderData }, { data: itemRows }] = await Promise.all([
      this.supabaseService.from('orders').select('*').eq('id', orderId).single(),
      this.supabaseService
        .from('order_items')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
    ]);

    if (orderData) {
      const mappedItems = ((itemRows as DbOrderItemRow[]) ?? []).map(mapOrderItemRow);
      return mapOrderRow(orderData as DbOrderRow, mappedItems);
    }

    return mapOrderRow(rawRow as DbOrderRow, []);
  }

  async listAdminOrders(token: string): Promise<OrderRecord[]> {
    const userClient = this.createUserClient(token);
    const { data: orderRows, error: ordersErr } = await userClient
      .from('orders')
      .select('*')
      .order('order_sequence', { ascending: false })
      .limit(500);

    if (ordersErr) {
      throw new Error(`Failed to load orders: ${ordersErr.message}`);
    }

    const orders = (orderRows as DbOrderRow[]) ?? [];
    if (orders.length === 0) return [];

    const orderIds = orders.map((o) => o.id);
    const { data: itemRows, error: itemsErr } = await userClient
      .from('order_items')
      .select('*')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true });

    if (itemsErr) {
      throw new Error(`Failed to load order items: ${itemsErr.message}`);
    }

    const itemsByOrderId = new Map<string, OrderItem[]>();
    for (const row of (itemRows as DbOrderItemRow[]) ?? []) {
      const list = itemsByOrderId.get(row.order_id) ?? [];
      list.push(mapOrderItemRow(row));
      itemsByOrderId.set(row.order_id, list);
    }

    return orders.map((row) => mapOrderRow(row, itemsByOrderId.get(row.id) ?? []));
  }

  async getAdminOrderById(token: string, orderId: string): Promise<OrderRecord> {
    if (!UUID_REGEX.test(orderId)) {
      throw new ValidationError('Invalid order ID.', 400);
    }
    const userClient = this.createUserClient(token);
    const [{ data: orderRow, error: orderErr }, { data: itemRows, error: itemsErr }] =
      await Promise.all([
        userClient.from('orders').select('*').eq('id', orderId).single(),
        userClient
          .from('order_items')
          .select('*')
          .eq('order_id', orderId)
          .order('created_at', { ascending: true }),
      ]);

    if (orderErr || !orderRow) {
      throw new ValidationError(orderErr?.message || 'Order not found.', 404);
    }
    if (itemsErr) {
      throw new Error(`Failed to load order items: ${itemsErr.message}`);
    }

    const items = ((itemRows as DbOrderItemRow[]) ?? []).map(mapOrderItemRow);
    return mapOrderRow(orderRow as DbOrderRow, items);
  }

  async createCounterOrder(
    token: string,
    input: {
      customerName: string;
      customerMobile: string;
      items: Array<{ itemId: string; quantity: number }>;
      paymentMethod: 'cash' | 'upi';
      paymentStatus?: PaymentStatus;
      idempotencyKey: string;
    },
  ): Promise<OrderRecord> {
    const cleanName = typeof input.customerName === 'string' ? input.customerName.trim() : '';
    const cleanMobile = typeof input.customerMobile === 'string' ? input.customerMobile.trim() : '';
    const cleanKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';

    if (cleanName.length < 2 || cleanName.length > 60) {
      throw new ValidationError('Customer name must be 2–60 characters.', 400);
    }
    if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
      throw new ValidationError('Mobile must be a valid 10-digit Indian number (or blank).', 400);
    }
    if (!UUID_REGEX.test(cleanKey)) {
      throw new ValidationError('Valid UUID idempotency key is required.', 400);
    }
    if (input.paymentMethod !== 'cash' && input.paymentMethod !== 'upi') {
      throw new ValidationError('Payment method must be cash or upi.', 400);
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new ValidationError('Select at least one menu item.', 400);
    }

    const qtyByItem = new Map<string, number>();
    for (const row of input.items) {
      const id = typeof row?.itemId === 'string' ? row.itemId.trim() : '';
      const qty = Number(row?.quantity);
      if (!UUID_REGEX.test(id) || !Number.isInteger(qty) || qty < 1 || qty > 50) {
        throw new ValidationError('Invalid menu item or quantity.', 400);
      }
      qtyByItem.set(id, (qtyByItem.get(id) ?? 0) + qty);
    }

    const rpcItems = Array.from(qtyByItem.entries()).map(([itemId, quantity]) => ({
      item_id: itemId,
      quantity,
    }));

    const userClient = this.createUserClient(token);
    const { data, error } = await userClient.rpc('create_counter_order', {
      p_customer_name: cleanName,
      p_customer_mobile: cleanMobile || 'Walk-in',
      p_items: rpcItems,
      p_payment_method: input.paymentMethod,
      p_idempotency_key: cleanKey,
    });

    if (error || !data) {
      throw new ValidationError(error?.message || 'Failed to create counter order.', 400);
    }

    const rawRow = Array.isArray(data) ? data[0] : data;
    const orderId = String(rawRow.id ?? rawRow.order_id ?? '');

    if (input.paymentStatus === 'paid' && normalizePaymentStatus(rawRow.payment_status) !== 'paid') {
      await userClient.rpc('admin_update_order_payment', {
        p_order_id: orderId,
        p_payment_method: input.paymentMethod,
        p_payment_status: 'paid',
      });
    }

    return this.getAdminOrderById(token, orderId);
  }

  async updateOrderPayment(
    token: string,
    orderId: string,
    paymentMethod: 'cash' | 'upi',
    paymentStatus: PaymentStatus,
  ): Promise<OrderRecord> {
    if (!UUID_REGEX.test(orderId)) {
      throw new ValidationError('Invalid order ID.', 400);
    }
    if (paymentMethod !== 'cash' && paymentMethod !== 'upi') {
      throw new ValidationError('Payment method must be cash or upi.', 400);
    }
    if (paymentStatus !== 'pending' && paymentStatus !== 'paid') {
      throw new ValidationError('Payment status must be pending or paid.', 400);
    }

    const userClient = this.createUserClient(token);
    const { error } = await userClient.rpc('admin_update_order_payment', {
      p_order_id: orderId,
      p_payment_method: paymentMethod,
      p_payment_status: paymentStatus,
    });

    if (error) {
      throw new ValidationError(error.message || 'Unable to update payment status.', 400);
    }

    return this.getAdminOrderById(token, orderId);
  }
}

import type { IncomingMessage, ServerResponse } from 'node:http';
import { StallStore, ValidationError } from './store.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
}

let cachedStore: StallStore | null = null;

function getStore(): StallStore {
  if (!cachedStore) {
    cachedStore = new StallStore();
  }
  return cachedStore;
}

export function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getHeaderString(req: ApiRequest, name: string): string {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function extractBearerToken(req: ApiRequest): string {
  const authHeader = getHeaderString(req, 'authorization');
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return '';
}

export function getRouteParam(req: ApiRequest, key: string): string {
  const fromParams = req.params?.[key];
  if (typeof fromParams === 'string' && fromParams.trim()) {
    return fromParams.trim();
  }
  const fromQuery = req.query?.[key];
  if (typeof fromQuery === 'string' && fromQuery.trim()) {
    return fromQuery.trim();
  }
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') {
    return fromQuery[0].trim();
  }
  return '';
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        throw new ValidationError('Invalid JSON request body.', 400);
      }
      throw new ValidationError('Request body must be a JSON object.', 400);
    }
    if (typeof req.body === 'object' && !Array.isArray(req.body)) {
      return req.body as Record<string, unknown>;
    }
    throw new ValidationError('Request body must be a JSON object.', 400);
  }

  if (req.readableEnded) {
    return {};
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    throw new ValidationError('Invalid JSON request body.', 400);
  }
  throw new ValidationError('Request body must be a JSON object.', 400);
}

function handleError(res: ApiResponse, err: unknown, fallbackMessage: string): void {
  if (err instanceof ValidationError) {
    sendJson(res, err.statusCode, { error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  console.error(fallbackMessage, err);
  sendJson(res, 500, { error: message || fallbackMessage });
}

async function authenticateAdmin(
  req: ApiRequest,
  res: ApiResponse,
): Promise<{ token: string; email: string | null; userId: string | null } | null> {
  const token = extractBearerToken(req);
  if (!token) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return null;
  }

  const store = getStore();
  const authResult = await store.verifyAdminAccess(token);
  if (!authResult.authenticated) {
    sendJson(res, 401, { error: authResult.reason || 'Invalid or expired session.' });
    return null;
  }
  if (!authResult.authorized) {
    sendJson(res, 403, { error: authResult.reason || 'Admin authorization denied.' });
    return null;
  }

  return {
    token,
    email: authResult.email,
    userId: authResult.userId,
  };
}

export async function handlePublicConfig(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    sendJson(res, 200, getStore().getPublicConfig());
  } catch (err) {
    handleError(res, err, 'Supabase configuration is missing on the server.');
  }
}

export async function handleGetMenu(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const items = await getStore().getMenu();
    sendJson(res, 200, { items });
  } catch (err) {
    handleError(res, err, 'Unable to load menu items.');
  }
}

export async function handlePlaceOrder(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? '').toUpperCase() !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const body = await readJsonBody(req);
    const order = await getStore().placeCustomerOrder({
      customerName: body['customerName'] as string,
      customerMobile: body['customerMobile'] as string,
      items: body['items'] as Array<{ itemId: string; quantity: number }>,
      idempotencyKey: body['idempotencyKey'] as string,
    });

    sendJson(res, 201, {
      order: {
        id: order.id,
        orderSequence: order.orderSequence,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerMobile: order.customerMobile,
        items: order.items,
        subtotal: order.subtotal,
        totalAmount: order.totalAmount,
        orderSource: order.orderSource,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
      },
    });
  } catch (err) {
    handleError(res, err, 'Could not place order. Please try again.');
  }
}

export async function handleAuthStatus(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const token = extractBearerToken(req);
    const status = await getStore().verifyAdminAccess(token);
    sendJson(res, 200, status);
  } catch (err) {
    handleError(res, err, 'Unable to verify admin status.');
  }
}

export async function handleAdminOrdersCollection(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    const admin = await authenticateAdmin(req, res);
    if (!admin) return;

    const store = getStore();
    if (method === 'GET') {
      const orders = await store.listAdminOrders(admin.token);
      sendJson(res, 200, { orders });
      return;
    }

    const body = await readJsonBody(req);
    const order = await store.createCounterOrder(admin.token, {
      customerName: body['customerName'] as string,
      customerMobile: body['customerMobile'] as string,
      items: body['items'] as Array<{ itemId: string; quantity: number }>,
      paymentMethod: body['paymentMethod'] as 'cash' | 'upi',
      paymentStatus: body['paymentStatus'] as 'pending' | 'paid' | undefined,
      idempotencyKey: body['idempotencyKey'] as string,
    });
    sendJson(res, 201, { order });
  } catch (err) {
    handleError(res, err, method === 'GET' ? 'Failed to fetch orders.' : 'Failed to create counter order.');
  }
}

export async function handleAdminOrderById(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const admin = await authenticateAdmin(req, res);
    if (!admin) return;

    const orderId = getRouteParam(req, 'id');
    const order = await getStore().getAdminOrderById(admin.token, orderId);
    sendJson(res, 200, { order });
  } catch (err) {
    handleError(res, err, 'Failed to fetch order details.');
  }
}

export async function handleAdminUpdatePayment(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? '').toUpperCase() !== 'PATCH') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const admin = await authenticateAdmin(req, res);
    if (!admin) return;

    const orderId = getRouteParam(req, 'id');
    const body = await readJsonBody(req);
    const order = await getStore().updateOrderPayment(
      admin.token,
      orderId,
      body['paymentMethod'] as 'cash' | 'upi',
      body['paymentStatus'] as 'pending' | 'paid',
    );
    sendJson(res, 200, { order });
  } catch (err) {
    handleError(res, err, 'Failed to update order payment.');
  }
}

export async function handleAdminUpdateMenu(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method ?? '').toUpperCase() !== 'PATCH') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try {
    const admin = await authenticateAdmin(req, res);
    if (!admin) return;

    const itemId = getRouteParam(req, 'id');
    const body = await readJsonBody(req);
    if (typeof body['isAvailable'] !== 'boolean') {
      sendJson(res, 400, { error: 'isAvailable boolean is required.' });
      return;
    }

    const item = await getStore().setMenuAvailability(admin.token, itemId, body['isAvailable']);
    sendJson(res, 200, { item });
  } catch (err) {
    handleError(res, err, 'Failed to update menu availability.');
  }
}

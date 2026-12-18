import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { StallStore, ValidationError } from './src/server/store.ts';

const PORT = 3000;
const store = new StallStore();

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return '';
}

interface AuthedRequest extends Request {
  adminToken?: string;
  adminEmail?: string;
  adminUserId?: string;
}

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const authResult = await store.verifyAdminAccess(token);
    if (!authResult.authenticated) {
      res.status(401).json({ error: authResult.reason || 'Invalid or expired session.' });
      return;
    }
    if (!authResult.authorized) {
      res.status(403).json({ error: authResult.reason || 'Admin authorization denied.' });
      return;
    }
    req.adminToken = token;
    req.adminEmail = authResult.email ?? undefined;
    req.adminUserId = authResult.userId ?? undefined;
    next();
  } catch (err) {
    console.error('Admin verification error:', err);
    res.status(401).json({ error: 'Authentication failed.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);

  // ==================== PUBLIC CONFIG & CUSTOMER ENDPOINTS ====================

  app.get('/api/public-config', (_req, res) => {
    res.json(store.getPublicConfig());
  });

  app.get('/api/menu', async (_req, res) => {
    try {
      const items = await store.getMenu();
      res.json({ items });
    } catch (err) {
      console.error('Error loading menu:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load menu items.' });
    }
  });

  app.post('/api/orders', async (req, res) => {
    try {
      const { customerName, customerMobile, items, idempotencyKey } = req.body ?? {};
      const order = await store.placeCustomerOrder({
        customerName,
        customerMobile,
        items,
        idempotencyKey,
      });

      res.status(201).json({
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
      if (err instanceof ValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Customer order placement failed:', err);
      res.status(500).json({ error: 'Could not place order. Please try again.' });
    }
  });

  // ==================== ADMIN AUTH VERIFICATION ====================

  app.get('/api/auth/status', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      const status = await store.verifyAdminAccess(token);
      res.json(status);
    } catch (err) {
      console.error('Auth status check failed:', err);
      res.status(500).json({ error: 'Unable to verify admin status.' });
    }
  });

  // ==================== ADMIN ORDER & MENU ENDPOINTS ====================

  app.get('/api/admin/orders', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const orders = await store.listAdminOrders(req.adminToken!);
      res.json({ orders });
    } catch (err) {
      console.error('Admin fetch orders failed:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch orders.' });
    }
  });

  app.get('/api/admin/orders/:id', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const order = await store.getAdminOrderById(req.adminToken!, req.params.id);
      res.json({ order });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Admin fetch single order failed:', err);
      res.status(500).json({ error: 'Failed to fetch order details.' });
    }
  });

  app.post('/api/admin/orders', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const {
        customerName,
        customerMobile,
        items,
        paymentMethod,
        paymentStatus,
        idempotencyKey,
      } = req.body ?? {};

      const order = await store.createCounterOrder(req.adminToken!, {
        customerName,
        customerMobile,
        items,
        paymentMethod,
        paymentStatus,
        idempotencyKey,
      });

      res.status(201).json({ order });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Counter order creation failed:', err);
      res.status(500).json({ error: 'Failed to create counter order.' });
    }
  });

  app.patch('/api/admin/orders/:id/payment', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const { paymentMethod, paymentStatus } = req.body ?? {};
      const order = await store.updateOrderPayment(
        req.adminToken!,
        req.params.id,
        paymentMethod,
        paymentStatus,
      );
      res.json({ order });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Order payment update failed:', err);
      res.status(500).json({ error: 'Failed to update order payment.' });
    }
  });

  app.patch('/api/admin/menu/:id', requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const { isAvailable } = req.body ?? {};
      if (typeof isAvailable !== 'boolean') {
        res.status(400).json({ error: 'isAvailable boolean is required.' });
        return;
      }
      const item = await store.setMenuAvailability(req.adminToken!, req.params.id, isAvailable);
      res.json({ item });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Menu availability update failed:', err);
      res.status(500).json({ error: 'Failed to update menu availability.' });
    }
  });

  // ==================== VITE / STATIC SPA SERVING ====================

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pushp Baal Mela 6.0 server running on http://0.0.0.0:${PORT} (Supabase connected)`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

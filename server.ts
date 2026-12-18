import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  handleAdminOrderById,
  handleAdminOrdersCollection,
  handleAdminUpdateMenu,
  handleAdminUpdatePayment,
  handleAuthStatus,
  handleGetMenu,
  handlePlaceOrder,
  handlePublicConfig,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './src/server/apiHandlers.js';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);

  // ==================== PUBLIC CONFIG & CUSTOMER ENDPOINTS ====================

  app.get('/api/public-config', (req, res) => {
    void handlePublicConfig(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.get('/api/menu', (req, res) => {
    void handleGetMenu(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.post('/api/orders', (req, res) => {
    void handlePlaceOrder(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  // ==================== ADMIN AUTH VERIFICATION ====================

  app.get('/api/auth/status', (req, res) => {
    void handleAuthStatus(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  // ==================== ADMIN ORDER & MENU ENDPOINTS ====================

  app.get('/api/admin/orders', (req, res) => {
    void handleAdminOrdersCollection(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.post('/api/admin/orders', (req, res) => {
    void handleAdminOrdersCollection(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.get('/api/admin/orders/:id', (req, res) => {
    void handleAdminOrderById(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.patch('/api/admin/orders/:id/payment', (req, res) => {
    void handleAdminUpdatePayment(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.patch('/api/admin/menu/:id', (req, res) => {
    void handleAdminUpdateMenu(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  // Ensure unknown /api/* paths always return JSON 404 (never HTML)
  app.all('/api/*', (_req, res) => {
    sendJson(res as unknown as ApiResponse, 404, { error: 'API endpoint not found.' });
  });

  // Ensure JSON parse / API middleware errors always return JSON (never Express HTML error pages)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed'
    ) {
      sendJson(res as unknown as ApiResponse, 400, { error: 'Invalid JSON request body.' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    sendJson(res as unknown as ApiResponse, 500, { error: message });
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

export interface MenuItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: number;
  category: string;
  imageUrl: string | null;
  isAvailable: boolean;
  displayOrder: number;
}

export interface OrderItem {
  id?: string;
  menuItemId: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export type OrderSource = 'qr' | 'counter';
export type PaymentMethod = 'cash' | 'upi' | null;
export type PaymentStatus = 'pending' | 'paid';

export interface OrderRecord {
  id: string;
  orderSequence: number;
  orderNumber: string;
  customerName: string;
  customerMobile: string;
  items: OrderItem[];
  subtotal: number;
  totalAmount: number;
  orderSource: OrderSource;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  acknowledged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardMetrics {
  totalOrders: number;
  newOrders: number;
  paidOrders: number;
  pendingOrders: number;
  totalSales: number;
  cashCollection: number;
  upiCollection: number;
  pendingPaymentAmount: number;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  authorized: boolean;
  email: string | null;
  userId: string | null;
  reason?: string;
}

export type ConnectionState = 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';

import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Users,
  Truck,
  BellRing,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export type PageId = 'dashboard' | 'pos' | 'products' | 'clients' | 'suppliers' | 'alerts' | 'settings';

export interface NavItem {
  id: PageId;
  label: string;
  short: string; // للشريط السفلي على الهاتف
  icon: LucideIcon;
  mobile: boolean; // ضمن تبويبات الشريط السفلي الخمسة
  adminOnly?: boolean; // الموردين والمشتريات — للمسؤول فقط
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'لوحة التحكم', short: 'الرئيسية', icon: LayoutDashboard, mobile: true },
  { id: 'pos', label: 'نقطة البيع', short: 'البيع', icon: ShoppingCart, mobile: true },
  { id: 'products', label: 'المنتجات والمخزون', short: 'المنتجات', icon: Package, mobile: true },
  { id: 'clients', label: 'العملاء والديون', short: 'العملاء', icon: Users, mobile: true },
  { id: 'suppliers', label: 'الموردون والمشتريات', short: 'الموردون', icon: Truck, mobile: false, adminOnly: true },
  { id: 'alerts', label: 'التنبيهات', short: 'التنبيهات', icon: BellRing, mobile: true },
  { id: 'settings', label: 'الإعدادات', short: 'الإعدادات', icon: Settings, mobile: false },
];

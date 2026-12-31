'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { 
  LayoutDashboard, 
  Cpu, 
  ShoppingCart, 
  Layers, 
  Activity, 
  BarChart3, 
  Users, 
  QrCode,
  Building2,
  Settings2,
  Truck,
  Lock,
  ArrowRight,
  X,
  Warehouse,
  ClipboardCheck,
  Package,
  ArrowLeftRight,
  Clock,
  Trash2,
  FileText,
  Gauge,
  ShoppingBag,
  Boxes
} from 'lucide-react';
import { ERP_MODULE_META, ErpModuleMode, getActiveModule, setActiveModule } from '@/lib/active-module';
import { getUserAvatar } from '@/lib/user-avatar';

export const Sidebar: React.FC = () => {
  const pathname = usePathname();
  const router = useRouter();
  const [userRole, setUserRole] = React.useState('Super Admin');
  const [userEmail, setUserEmail] = React.useState('admin@rfelectro.com');

  const [isMobileOpen, setIsMobileOpen] = React.useState(false);
  const [isMobileScreen, setIsMobileScreen] = React.useState(false);
  const [isSwitcherOpen, setIsSwitcherOpen] = React.useState(false);

  const [assignedStage, setAssignedStage] = React.useState<string | null>(null);
  const [activeModule, setActiveModuleState] = React.useState<ErpModuleMode>('ALL');

  React.useEffect(() => {
    const role = localStorage.getItem('userRole');
    const email = localStorage.getItem('userEmail');
    const stage = localStorage.getItem('assignedStage');
    if (role) setUserRole(role);
    if (email) setUserEmail(email);
    if (stage) setAssignedStage(stage);
    setActiveModuleState(getActiveModule());

    const handleModuleChange = (ev: Event) => {
      const detail = (ev as CustomEvent<ErpModuleMode>).detail;
      setActiveModuleState(detail || getActiveModule());
    };
    window.addEventListener('erp-module-changed', handleModuleChange);

    const handleResize = () => {
      setIsMobileScreen(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    const handleToggle = () => setIsMobileOpen(prev => !prev);
    window.addEventListener('toggle-mobile-sidebar', handleToggle);
    return () => {
      window.removeEventListener('erp-module-changed', handleModuleChange);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('toggle-mobile-sidebar', handleToggle);
    };
  }, []);

  // Close mobile sidebar on route change
  React.useEffect(() => {
    setIsMobileOpen(false);
  }, [pathname]);
  
  const allNavItems = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector', 'Dispatch Manager'] },
    { label: assignedStage ? `Job Cards (${assignedStage.replace(/^\d+\.\s*/, '')})` : 'Job Cards & Split', href: '/job-cards', icon: Layers, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector', 'Stage Operator', 'PROCESS_OPERATOR', 'NORMAL'] },
    { label: 'Job Movement & Update', href: '/job-cards/movement', icon: Activity, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector', 'Stage Operator', 'PROCESS_OPERATOR', 'NORMAL'] },
    { label: 'Floor Monitor', href: '/floor', icon: Activity, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector'] },
    { label: 'Customer Master', href: '/customers', icon: Building2, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner'] },
    { label: 'Product Master (Specs)', href: '/products', icon: Cpu, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner'] },
    { label: 'Process Master', href: '/processes', icon: Settings2, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner'] },
    { label: 'Customer POs', href: '/pos', icon: ShoppingCart, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Dispatch Manager'] },
    { label: 'Production Reports', href: '/reports', icon: BarChart3, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector'] },
    { label: 'Floor PWA Scanner', href: '/scan', icon: QrCode, roles: ['Super Admin', 'SUPER_ADMIN', 'Quality Head', 'Quality Inspector', 'Production Manager', 'Production Planner', 'Stage Operator', 'PROCESS_OPERATOR', 'NORMAL', 'Dispatch Manager'] },
    { label: 'Rejection & Rework', href: '/rejections', icon: Activity, roles: ['Super Admin', 'SUPER_ADMIN', 'Quality Head', 'Quality Inspector', 'Production Manager', 'Production Planner'] },
    { label: 'Dispatch & Delivery', href: '/dispatches', icon: Truck, roles: ['Super Admin', 'SUPER_ADMIN', 'Dispatch Manager'] },
    { label: 'RM Store & Inventory', href: '/rm-store', icon: Warehouse, roles: ['Super Admin', 'SUPER_ADMIN', 'Production Manager', 'Production Planner', 'Quality Head', 'Quality Inspector', 'Dispatch Manager', 'SECURITY_GUARD', 'STORE_KEEPER', 'IQC_INSPECTOR', 'PURCHASE_OFFICER', 'STORE_DISPATCH'] },
    { label: 'User & Stage Linkage', href: '/users', icon: Users, roles: ['Super Admin', 'SUPER_ADMIN'] },
  ];

  const rmStoreNavItems = [
    { label: 'RM Dashboard', href: '/rm-store', icon: LayoutDashboard },
    { label: 'Gate Entry (Receipt)', href: '/rm-store/gate-entry', icon: Warehouse },
    { label: 'IQC Inspection', href: '/rm-store/iqc', icon: ClipboardCheck },
    { label: 'Inventory & Ledger', href: '/rm-store/inventory', icon: Boxes },
    { label: 'Issue & Return', href: '/rm-store/issue-return', icon: ArrowLeftRight },
    { label: 'Shelf Life & Expiry', href: '/rm-store/shelf-life', icon: Clock },
    { label: 'Scrap Management', href: '/rm-store/scrap', icon: Trash2 },
    { label: 'Item Master', href: '/rm-store/items', icon: Package },
    { label: 'Supplier Master', href: '/rm-store/suppliers', icon: Building2 },
    { label: 'SOP / TDS / MSDS', href: '/rm-store/documents', icon: FileText },
    { label: 'Consumption (SQM)', href: '/rm-store/consumption', icon: Gauge },
    { label: 'Purchase Requests', href: '/rm-store/purchase-requests', icon: ShoppingBag },
    { label: 'RM Reports (12)', href: '/rm-store/reports', icon: BarChart3 },
  ];

  const isSuperAdmin = userRole === 'Super Admin' || userRole === 'SUPER_ADMIN';
  const isOperator = userRole.toLowerCase().includes('operator') || Boolean(assignedStage && assignedStage.toUpperCase() !== 'ALL') || userRole === 'NORMAL' || userRole === 'PROCESS_OPERATOR';

  const navItems = allNavItems.filter(item => {
    if (isSuperAdmin) return true;
    if (isOperator) {
      return item.roles.some(r => r === 'Stage Operator' || r === 'PROCESS_OPERATOR' || r === 'NORMAL');
    }
    const currentRoleUpper = userRole.toUpperCase().replace(/\s+/g, '_');
    return item.roles.some(r => {
      const rUpper = r.toUpperCase().replace(/\s+/g, '_');
      return r === userRole || rUpper === currentRoleUpper || (userRole.includes('Quality') && r.includes('Quality')) || (userRole.includes('Production') && r.includes('Production'));
    });
  });

  const qaAllowedHrefs = new Set(['/rejections', '/reports', '/scan']);
  const isRmRole = ['SECURITY_GUARD', 'STORE_KEEPER', 'IQC_INSPECTOR', 'PURCHASE_OFFICER'].includes(userRole.toUpperCase().replace(/\s+/g, '_'));
  const displayedNavItems =
    activeModule === 'RM_STORE' || isRmRole
      ? rmStoreNavItems
      : activeModule === 'QA'
        ? navItems.filter((item) => qaAllowedHrefs.has(item.href))
        : navItems;

  const initials = userRole.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div 
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs md:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Sidebar Component: Desktop (static md:flex) + Mobile Drawer (fixed z-50 md:hidden) */}
      <aside 
        className={`bg-[#0f172a] flex-col text-slate-400 h-full shrink-0 ${
          isMobileOpen 
            ? 'fixed inset-y-0 left-0 z-50 w-72 flex shadow-2xl animate-in slide-in-from-left duration-200' 
            : 'hidden md:flex w-64'
        }`}
        data-purpose="main-sidebar"
      >
        <div className="p-5 flex items-center justify-between border-b border-slate-800/80">
          <Image src="/Assets/logo-1.png" alt="RF Electrotech Logo" width={160} height={40} className="object-contain opacity-90" />
          <button
            onClick={() => setIsMobileOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-1 relative">
            <div className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-[10px] font-mono font-bold tracking-wider ${activeModule === 'ALL' ? 'bg-slate-800/80 border-slate-600 text-slate-200' : ERP_MODULE_META[activeModule].badgeClass}`}>
              <span>{activeModule === 'ALL' ? 'ALL MODULES' : ERP_MODULE_META[activeModule].shortLabel}</span>
              <button
                type="button"
                onClick={() => setIsSwitcherOpen((prev) => !prev)}
                className="underline opacity-85 hover:opacity-100 whitespace-nowrap cursor-pointer"
              >
                {isSwitcherOpen ? 'Close' : 'Switch'}
              </button>
            </div>
            {isSwitcherOpen && (
              <div className="mt-1.5 bg-slate-900 border border-slate-700/90 rounded-xl p-1.5 shadow-xl space-y-1">
                {(
                  [
                    { mode: 'S' as ErpModuleMode, label: 'S-JOB (Single Side)', dot: 'bg-emerald-400' },
                    { mode: 'D' as ErpModuleMode, label: 'D-JOB (Double Side)', dot: 'bg-blue-400' },
                    { mode: 'M' as ErpModuleMode, label: 'M-JOB (Multilayer PCB)', dot: 'bg-purple-400' },
                    { mode: 'QA' as ErpModuleMode, label: 'QA (Quality)', dot: 'bg-teal-400' },
                    { mode: 'RM_STORE' as ErpModuleMode, label: 'RM Store (Inventory)', dot: 'bg-amber-400' },
                    { mode: 'ALL' as ErpModuleMode, label: 'Full ERP (All)', dot: 'bg-slate-400' },
                  ] as const
                ).map((opt) => {
                  const isCurrent = activeModule === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() => {
                        setActiveModule(opt.mode);
                        setActiveModuleState(opt.mode);
                        setIsSwitcherOpen(false);
                        setIsMobileOpen(false);
                        if (opt.mode === 'QA') {
                          router.push('/rejections');
                        } else if (opt.mode === 'RM_STORE') {
                          router.push('/rm-store');
                        } else if (activeModule === 'QA' || activeModule === 'RM_STORE') {
                          router.push('/dashboard');
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dot}`} />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {isCurrent && (
                        <span className="text-[9px] font-mono text-emerald-400 shrink-0">ACTIVE</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

        <nav className="flex-1 px-4 py-4 space-y-1 overflow-y-auto">
          {displayedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/job-cards'
                ? pathname === '/job-cards' || (pathname?.startsWith('/job-cards/') && !pathname.startsWith('/job-cards/movement'))
                : item.href === '/rm-store'
                  ? pathname === '/rm-store'
                  : pathname?.startsWith(item.href);

            if (isActive) {
              if (activeModule === 'RM_STORE' || isRmRole) {
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-md shadow-blue-950/50 transition-all"
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-[13px] font-semibold">{item.label}</span>
                  </Link>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center space-x-3 px-3 py-2 rounded-lg bg-blue-600/10 text-blue-500 border-r-4 border-blue-600 transition-colors"
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-sm font-medium">{item.label}</span>
                </Link>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center space-x-3 px-3 py-2 rounded-lg hover:bg-slate-800 hover:text-white transition-colors"
              >
                <Icon className="w-5 h-5" />
                <span className="text-sm font-medium">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-slate-800/80">
          <Link
            href="/profile"
            className="group flex items-center gap-3 px-2.5 py-2 rounded-lg transition-all duration-200 ease-out hover:bg-slate-800/70 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-600"
            title={`${userRole} — Profile`}
          >
            {/* Crisp lossless avatar with single status dot */}
            <div className="relative shrink-0">
              <div className="w-9 h-9 rounded-full bg-slate-800 ring-1 ring-slate-700/80 overflow-hidden transition-all duration-200 group-hover:ring-slate-500">
                <Image
                  src={getUserAvatar(userEmail, userRole)}
                  alt={userRole}
                  width={256}
                  height={256}
                  unoptimized
                  priority
                  className="w-full h-full object-cover object-center"
                />
              </div>
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[#0f172a]"
              />
            </div>

            {/* Name & understated status */}
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-slate-100 truncate leading-tight transition-colors duration-150 group-hover:text-white">
                {userRole}
              </p>
              <p className="text-[11px] text-slate-400 leading-tight mt-0.5 truncate">
                Online
              </p>
            </div>

            {/* Quiet arrow revealed on hover */}
            <ArrowRight
              aria-hidden="true"
              className="w-3.5 h-3.5 shrink-0 text-slate-400 opacity-0 -translate-x-1 transition-all duration-200 ease-out group-hover:opacity-100 group-hover:translate-x-0"
            />
          </Link>
        </div>
      </aside>
    </>
  );
};

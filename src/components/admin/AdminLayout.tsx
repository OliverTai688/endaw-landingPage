'use client';

import React, { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { AdminSidebar } from './AdminSidebar';
import FeedbackOverlay from './FeedbackOverlay';
import { usePathname } from 'next/navigation';

/**
 * 登入 12 小時會過期。後台很多畫面存檔後不看結果，過期時會看起來像有存到，
 * 所以在這裡統一看：任何後台介面回「沒登入」，就在最上面說清楚。
 */
function useSessionExpired() {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (response.status === 401) setExpired(true);
      return response;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  return expired;
}

function LogoutButton() {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');

  const logout = async () => {
    setState('busy');
    try {
      const res = await fetch('/api/admin/logout', { method: 'POST' });
      if (!res.ok) throw new Error();
      // 整頁換掉，畫面上和記憶體裡的後台資料才會一起清掉
      window.location.replace('/internal-access');
    } catch {
      setState('failed');
    }
  };

  return (
    <button
      type="button"
      onClick={logout}
      disabled={state === 'busy'}
      className="shrink-0 whitespace-nowrap flex items-center gap-2 px-3 min-h-[44px] rounded-xl text-sm text-gray-400 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50 touch-manipulation"
    >
      <LogOut size={16} />
      {state === 'failed' ? '沒登出成功，再按一次' : '登出'}
    </button>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const expired = useSessionExpired();
  
  // Define a page name for feedback context
  const getPageName = (path: string) => {
    if (path === '/admin') return 'Dashboard';
    if (path.startsWith('/admin/orders')) return 'Orders';
    if (path.startsWith('/admin/products')) return 'Products';
    if (path.startsWith('/admin/inventory')) return 'Inventory';
    if (path.startsWith('/admin/content')) return 'Content Management';
    if (path.startsWith('/admin/announcements')) return 'Announcements';
    return 'Admin';
  };

  return (
    <div className="min-h-screen bg-[#050505] text-white flex font-sans overflow-hidden">
      <AdminSidebar />

      {/* Main Content */}
      <main className="flex-1 min-w-0 transition-all duration-300 h-screen overflow-hidden relative flex flex-col">
        <div className="shrink-0 flex items-center justify-end gap-4 px-4 sm:px-6 lg:px-8 py-1 border-b border-white/5 bg-zinc-950">
          {expired && (
            <p role="alert" className="mr-auto text-sm text-amber-400">
              登入過期了，剛才的動作沒有成功。
              <a href={`/internal-access?from=${encodeURIComponent(pathname)}`} className="ml-2 underline underline-offset-4 text-gold">
                重新登入
              </a>
            </p>
          )}
          <LogoutButton />
        </div>
        <div className="flex-1 min-h-0 [&>div]:h-full">
          <FeedbackOverlay pageName={getPageName(pathname)}>
            <div className="h-full overflow-auto p-4 sm:p-6 lg:p-8">
                <div className="max-w-7xl mx-auto pb-20">
                    {children}
                </div>
            </div>
          </FeedbackOverlay>
        </div>
      </main>
    </div>
  );
}

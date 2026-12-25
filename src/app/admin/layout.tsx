import { redirect } from 'next/navigation';
import AdminLayout from '@/components/admin/AdminLayout';
import { isAdmin } from '@/lib/auth-server';

export default async function AdminRootLayout({ children }: { children: React.ReactNode }) {
  // src/proxy.ts 已經擋過一次，這裡再確認一次
  if (!(await isAdmin())) redirect('/internal-access');
  return <AdminLayout>{children}</AdminLayout>;
}

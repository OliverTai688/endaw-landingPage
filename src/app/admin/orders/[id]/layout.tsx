import { OrderProvider } from '@/components/providers/OrderProvider';

/** 訂單明細頁要從這裡拿資料；少了它，這一頁會打不開 */
export default function OrderDetailLayout({ children }: { children: React.ReactNode }) {
  return <OrderProvider>{children}</OrderProvider>;
}

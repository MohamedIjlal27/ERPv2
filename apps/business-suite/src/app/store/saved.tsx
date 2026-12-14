import { useI18n } from '@/i18n';
import { SavedItems } from '@/features/shop/StoreExtras';
import { StorePage } from '@/features/shop/Store';

export default function Route() {
  const { L } = useI18n();
  return <StorePage title={L({ en: 'Saved items', ar: 'العناصر المحفوظة' })}><SavedItems /></StorePage>;
}

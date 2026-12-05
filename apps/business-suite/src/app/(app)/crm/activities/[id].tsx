import { useLocalSearchParams } from 'expo-router';
import { RecordDetail } from '@/features/crm/RecordDetail';

export default function Detail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecordDetail object="activity" id={String(id)} />;
}

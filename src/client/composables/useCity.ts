import { onMounted, ref } from 'vue';
import type { MapCity } from '../../shared/mapCity';

export function useCity() {
  const cities = ref<MapCity[]>([]);
  const loading = ref(true);
  const error = ref<string | null>(null);

  onMounted(async () => {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: { cities: MapCity[]; error?: string } = await res.json();
      cities.value = data.cities;
      error.value = data.error ?? null;
    } catch (e) {
      console.error('Failed to load city config', e);
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      loading.value = false;
    }
  });

  return { cities, loading, error };
}

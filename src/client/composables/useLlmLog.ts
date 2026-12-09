import { ref } from 'vue';
import type { LlmLogOutcome, LlmLogResponse } from '../../shared/llmLog';

export type { LlmLogEntry, LlmLogOutcome, LlmLogResponse, LlmVenueLog } from '../../shared/llmLog';

export function useLlmLog() {
  const data = ref<LlmLogResponse | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function load(outcome?: LlmLogOutcome) {
    loading.value = true;
    error.value = null;
    try {
      const qs = outcome ? `?outcome=${encodeURIComponent(outcome)}` : '';
      const res = await fetch(`/api/llm-log${qs}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data.value = await res.json();
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      loading.value = false;
    }
  }

  return { data, loading, error, load };
}

import { onMounted, ref } from 'vue';

/**
 * Whether the viewer moderates this subreddit. Only decides if the debug
 * panel is offered; the server enforces the same check on the debug endpoints.
 */
export function useViewer() {
  const isModerator = ref(false);

  onMounted(async () => {
    try {
      const res = await fetch('/api/viewer', { cache: 'no-store' });
      if (!res.ok) return;
      const data: { isModerator?: boolean } = await res.json();
      isModerator.value = data.isModerator === true;
    } catch {
      isModerator.value = false;
    }
  });

  return { isModerator };
}

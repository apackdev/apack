import { ref, onMounted, onUnmounted } from 'vue';

interface SpeechRecognitionOptions {
  lang?: string;
  onResult?: (transcript: string) => void;
  onError?: (error: string) => void;
  /**
   * Maximum duration of a single listening session in milliseconds.
   * Accepts a number or a getter so callers can source the value reactively.
   * When the timer elapses, the session is stopped via api.stop().
   */
  maxDurationMs?: number | (() => number | undefined);
}

export function useSpeechRecognition(options: SpeechRecognitionOptions = {}) {
  const isSupported = ref(false);
  const isListening = ref(false);
  /** Whether what it was asked last was to listen, of which it says a moment later that it does */
  let isAsked = false;
  let removeListener: (() => void) | null = null;
  let durationTimeoutId: ReturnType<typeof setTimeout> | null = null;

  const api = window.electronAPI?.speechRecognition;

  function handleError(err: unknown, fallback: string) {
    isListening.value = false;
    clearDurationTimer();
    options.onError?.(err instanceof Error ? err.message : fallback);
  }

  function clearDurationTimer() {
    if (durationTimeoutId !== null) {
      clearTimeout(durationTimeoutId);
      durationTimeoutId = null;
    }
  }

  function scheduleDurationTimer() {
    clearDurationTimer();
    const raw = typeof options.maxDurationMs === 'function' ? options.maxDurationMs() : options.maxDurationMs;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return;
    durationTimeoutId = setTimeout(() => {
      durationTimeoutId = null;
      void stop();
    }, raw);
  }

  onMounted(async () => {
    if (!api) return;
    try {
      const result = await api.isAvailable();
      isSupported.value = result.available;

      if (result.available) {
        removeListener = api.onEvent((event) => {
          switch (event.event) {
            case 'final':
              if (event.text) options.onResult?.(event.text);
              break;
            case 'started':
              isListening.value = true;
              scheduleDurationTimer();
              break;
            // On a Mac it says so as it starts too, of what was before
            case 'stopped':
              isListening.value = false;
              clearDurationTimer();
              break;
            case 'error':
              options.onError?.(event.message || event.code || 'Unknown error');
              isListening.value = false;
              clearDurationTimer();
              break;
            case 'ready':
            case 'partial':
              break;
            default: {
              event satisfies never;
              break;
            }
          }
        });
      }
    } catch (err) {
      handleError(err, 'Speech recognition unavailable');
    }
  });

  async function start() {
    if (!api || !isSupported.value || (isAsked && isListening.value)) return;
    isAsked = true;
    try {
      await api.start(options.lang || 'en-US');
    } catch (err) {
      handleError(err, 'Speech recognition error');
    }
  }

  /** Also before it began to listen */
  async function stop() {
    if (!api || !isAsked) return;
    isAsked = false;
    try {
      await api.stop();
    } catch (err) {
      handleError(err, 'Failed to stop speech recognition');
    }
  }

  const toggle = () => (isListening.value ? stop() : start());

  onUnmounted(() => {
    void stop();
    clearDurationTimer();
    removeListener?.();
  });

  return { isSupported, isListening, toggle, start, stop };
}

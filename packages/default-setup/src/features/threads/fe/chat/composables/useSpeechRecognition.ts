import { onMounted, onUnmounted, ref } from 'vue';

interface Dictation {
  onResult(heard: string): void;
  /** Told why it doesn't listen while it is wanted to, and whether it had begun */
  onError(why: string, hadBegun: boolean): void;
  /** How long it may listen at a time */
  maxDurationMs(): number | undefined;
}

/** Speech to text, by the system's own recogniser */
export function useSpeechRecognition({ onResult, onError, maxDurationMs }: Dictation) {
  const isSupported = ref(false);
  const isListening = ref(false);
  /** Whether what it was asked last was to listen, of which it says a moment later that it does */
  let isAsked = false;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let removeListener: (() => void) | undefined;
  const api = window.electronAPI?.speechRecognition;

  function began() {
    isListening.value = true;
    clearTimeout(limit);
    const longest = maxDurationMs();
    if (longest) limit = setTimeout(() => void stop(), longest);
  }

  /** Stopped with nothing said, a Mac gives that as an error too, which nobody has to hear of */
  function ended(why?: string) {
    const hadBegun = isListening.value;
    isListening.value = false;
    clearTimeout(limit);
    if (why && isAsked) onError(why, hadBegun);
  }

  onMounted(async () => {
    if (!api) return;
    removeListener = api.onEvent((event) => {
      switch (event.event) {
        case 'started':
          return began();
        // On a Mac it says so as it starts too, of what was before
        case 'stopped':
          return ended();
        case 'error':
          return ended(event.message);
        case 'final':
          return onResult(event.text);
        case 'ready':
        case 'partial':
          return;
        default:
          event satisfies never;
      }
    });
    isSupported.value = (await api.isAvailable()).available;
  });

  async function start() {
    if (!api || !isSupported.value || (isAsked && isListening.value)) return;
    isAsked = true;
    await api.start('en-US');
  }

  /** Also before it began to listen */
  async function stop() {
    if (!api || !isAsked) return;
    isAsked = false;
    await api.stop();
  }

  const toggle = () => (isListening.value ? stop() : start());

  onUnmounted(() => {
    void stop();
    clearTimeout(limit);
    removeListener?.();
  });

  return { isSupported, isListening, toggle, start, stop };
}

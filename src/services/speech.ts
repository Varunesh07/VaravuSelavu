function speechProvider() {
  try {
    return (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
  } catch {
    throw Error('Voice entry requires a native Android build. In Expo Go, type your message instead.');
  }
}
export async function listen(
  lang: string,
  local: boolean,
  signal: AbortSignal,
  notify: (phase: string) => void,
  finish: (text: string, error?: string) => void,
) {
  const native = speechProvider();
  if (local && !native.supportsOnDeviceRecognition())
    throw Error('On-device speech unavailable. Try provider mode or type manually.');
  if (!local && !native.isRecognitionAvailable())
    throw Error('No Android speech service. Use manual entry.');
  const permission = await native.requestPermissionsAsync();
  if (signal.aborted) return;
  if (!permission.granted)
    throw Error(
      'Microphone denied. Enable microphone permission in Android settings or type manually.',
    );
  let done = false;
  const end = (text: string, error?: string) => {
    if (done) return;
    done = true;
    for (const sub of subscriptions) sub.remove();
    clearTimeout(timeout);
    if (!signal.aborted) finish(text, error);
  };
  const subscriptions = [
    native.addListener('result', (e) => {
      if (e.isFinal) {
        const text = e.results[0]?.transcript.trim() ?? '';
        end(text, text ? undefined : 'No speech detected. Try again.');
      }
    }),
    native.addListener('audioend', () => notify('Transcribing')),
    native.addListener('error', (e) =>
      end(
        '',
        e.error.startsWith('network')
          ? 'Speech network unavailable. Try again or type.'
          : 'Speech unavailable (' + e.error + '). Check language downloads or retry.',
      ),
    ),
    native.addListener('end', () => end('', 'No speech detected. Try again.')),
  ];
  const timeout = setTimeout(() => {
    end('', 'Speech timed out. Try again.');
    native.abort();
  }, 35000);
  signal.addEventListener(
    'abort',
    () => {
      if (!done) {
        end('');
        native.abort();
      }
    },
    { once: true },
  );
  try {
    native.start({
      lang,
      continuous: false,
      interimResults: false,
      requiresOnDeviceRecognition: local,
      recordingOptions: { persist: false },
    });
    notify('Listening');
  } catch {
    end('', 'Unable to start microphone.');
  }
}
export const stopListening = () => speechProvider().stop();

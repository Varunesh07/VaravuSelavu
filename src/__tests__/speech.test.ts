import { listen, stopListening } from '../services/speech';
import { ExpoSpeechRecognitionModule as provider } from 'expo-speech-recognition';
const mockListeners: Record<string, (event: any) => void> = {};
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => true,
    supportsOnDeviceRecognition: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    addListener: (name: string, callback: any) => {
      mockListeners[name] = callback;
      return { remove: () => delete mockListeners[name] };
    },
  },
}));
const native = provider as any;
beforeEach(() => jest.clearAllMocks());
const start = (controller = new AbortController(), finish = jest.fn()) =>
  listen('ta-IN', true, controller.signal, jest.fn(), finish);
test('permission denial', async () => {
  native.requestPermissionsAsync.mockResolvedValueOnce({ granted: false });
  await expect(start()).rejects.toThrow('denied');
  expect(native.start).not.toHaveBeenCalled();
});
test('unsupported local provider never silently falls back', async () => {
  native.supportsOnDeviceRecognition.mockReturnValueOnce(false);
  await expect(start()).rejects.toThrow('unavailable');
});
test('cancel removes listeners, disables audio persistence', async () => {
  const controller = new AbortController();
  await start(controller);
  expect(native.start.mock.calls[0][0]).toMatchObject({
    requiresOnDeviceRecognition: true,
    continuous: false,
    recordingOptions: { persist: false },
  });
  controller.abort();
  expect(native.abort).toHaveBeenCalled();
  expect(Object.keys(mockListeners)).toHaveLength(0);
});
test.each(['Lunch ku 120, bus ku 40', 'டீ 20', 'tea 20', ''])(
  'recognition returns editable text %s',
  async (text) => {
    const finish = jest.fn();
    await start(undefined, finish);
    stopListening();
    mockListeners.result({ isFinal: true, results: [{ transcript: text }] });
    expect(finish.mock.calls[0][0]).toBe(text);
    if (!text) expect(finish.mock.calls[0][1]).toMatch(/No speech/);
  },
);
test('network error', async () => {
  const finish = jest.fn();
  await start(undefined, finish);
  mockListeners.error({ error: 'network' });
  expect(finish.mock.calls[0][1]).toMatch(/network/);
});

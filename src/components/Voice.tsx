import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View, Text, Pressable, Modal, Button } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { listen, stopListening } from '../services/speech';
import { useTheme } from '../theme';

export function Voice({ open, onText }: { open: boolean; onText: (s: string) => void }) {
  const { colors } = useTheme();
  const [visible, show] = useState(open);
  const [phase, status] = useState('');
  const [error, fail] = useState('');
  const [seconds, tick] = useState(0);
  const [lang, language] = useState('en-IN');
  const active = useRef<AbortController | null>(null);
  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    show(false);
    status('');
    fail('');
  }, []);
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener('change', (state) => {
        if (state !== 'active') cancel();
      });
      return () => {
        sub.remove();
        cancel();
      };
    }, [cancel]),
  );
  useEffect(() => {
    if (phase !== 'Listening') return;
    const interval = setInterval(() => tick((n) => n + 1), 1000);
    const timer = setTimeout(stopListening, 25000);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [phase]);
  async function start(local: boolean) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    status('Checking microphone');
    tick(0);
    fail('');
    try {
      await listen(lang, local, controller.signal, status, (text, reason) => {
        active.current = null;
        status('');
        if (reason) fail(reason);
        else {
          show(false);
          onText(text);
        }
      });
    } catch (e) {
      if (!controller.signal.aborted) {
        active.current = null;
        status('');
        fail((e as Error).message);
      }
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dictate a message"
        style={{ padding: 11 }}
        onPress={() => show(true)}
      >
        <Ionicons name="mic" size={23} color={colors.primary} />
      </Pressable>
      <Modal visible={visible} transparent onRequestClose={cancel}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 22, backgroundColor: '#0007' }}>
          <View style={{ backgroundColor: colors.card, padding: 20, gap: 14, borderRadius: 18 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
              {phase || 'Voice entry'} {phase ? seconds + 's' : ''}
            </Text>
            <Text style={{ color: colors.text }}>
              Android provider mode may send speech online. Review the transcript before sending it
              to Groq. Manual Add works offline.
            </Text>
            {!!error && <Text style={{ color: colors.expense }}>{error}</Text>}
            {!phase && (
              <>
                <Button
                  title={
                    lang === 'en-IN' ? 'English · switch to Tamil' : 'Tamil · switch to English'
                  }
                  onPress={() => language(lang === 'en-IN' ? 'ta-IN' : 'en-IN')}
                />
                <Button
                  title={error ? 'Retry on device' : 'Record on device'}
                  onPress={() => start(true)}
                />
                <Button title="Use Android provider" onPress={() => start(false)} />
              </>
            )}
            {phase === 'Listening' && <Button title="Stop" onPress={stopListening} />}
            <Button title="Cancel" onPress={cancel} />
          </View>
        </View>
      </Modal>
    </>
  );
}

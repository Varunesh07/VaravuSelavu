import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

interface PhotoViewerModalProps {
  visible: boolean;
  uri: string | null;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export function PhotoViewerModal({
  visible,
  uri,
  title,
  subtitle,
  onClose,
}: PhotoViewerModalProps) {
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [uri, visible]);

  if (!uri) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <StatusBar barStyle="light-content" />
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topBar}>
            <View style={styles.captionWrap}>
              {title ? (
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
              ) : null}
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close photo viewer"
              hitSlop={12}
              style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.65 : 1 }]}
            >
              <Ionicons name="close" size={26} color="#FFFFFF" />
            </Pressable>
          </View>

          <Pressable style={styles.imageArea} onPress={onClose}>
            {loadFailed ? (
              <View style={styles.missingWrap}>
                <Ionicons name="image-outline" size={48} color="rgba(255, 255, 255, 0.55)" />
                <Text style={styles.missingTitle}>Photo not found on this device</Text>
                <Text style={styles.missingSubtitle}>
                  Make sure your backup folder is selected or re-attach it from Edit.
                </Text>
              </View>
            ) : (
              <Image
                source={{ uri }}
                style={styles.fullImage}
                resizeMode="contain"
                accessibilityLabel="Transaction memory photo"
                onError={() => setLoadFailed(true)}
              />
            )}
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 8, 14, 0.96)',
  },
  safeArea: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  captionWrap: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 13,
    marginTop: 2,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingBottom: 20,
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  missingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  missingTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
    textAlign: 'center',
  },
  missingSubtitle: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 13,
    marginTop: 6,
    textAlign: 'center',
  },
});

import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';

interface MemoryThumbnailProps {
  uri: string;
  onPress: () => void;
}

export function MemoryThumbnail({ uri, onPress }: MemoryThumbnailProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <Pressable
      onPress={(e) => {
        e.stopPropagation();
        onPress();
      }}
      hitSlop={6}
      accessibilityLabel={failed ? 'Missing memory photo' : 'View memory photo'}
      style={({ pressed }) => [
        styles.wrap,
        {
          borderColor: colors.border,
          backgroundColor: colors.cardAlt,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {failed ? (
        <View style={styles.fallback}>
          <Ionicons name="image-outline" size={16} color={colors.textMuted} />
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={styles.img}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 34,
    height: 34,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    marginLeft: 8,
  },
  img: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

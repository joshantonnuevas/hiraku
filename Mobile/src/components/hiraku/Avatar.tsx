import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';

interface AvatarProps {
  avatar?: string | null;
  displayName?: string;
  username?: string;
  size?: number;
}

export function Avatar({ avatar, displayName = '?', username = '?', size = 36 }: AvatarProps) {
  const validImg = avatar && /^(https?:\/\/|data:image\/|file:\/\/|content:\/\/)/.test(avatar);
  if (validImg) {
    return (
      <Image
        source={{ uri: avatar! }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    );
  }
  const hue = [...username].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const initial = [...displayName][0]?.toUpperCase() || '?';
  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: `hsl(${hue}, 52%, 48%)`,
        },
      ]}
    >
      <Text style={[styles.text, { fontSize: Math.round(size * 0.44) }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontWeight: '800' },
});

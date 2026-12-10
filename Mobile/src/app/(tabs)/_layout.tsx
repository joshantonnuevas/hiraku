import React from 'react';
import { View } from 'react-native';
import { Tabs, Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { ChatSheet } from '../../components/hiraku/ChatSheet';

export default function TabsLayout() {
  const { me, tokens, t } = useApp();

  if (!me) return <Redirect href="/auth" />;

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: tokens.surface,
            borderTopColor: tokens.line,
            height: 64,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarActiveTintColor: tokens.accent,
          tabBarInactiveTintColor: tokens.muted,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: t('Learn'),
            tabBarIcon: ({ color, size }) => <Ionicons name="book-outline" size={size} color={color as string} />,
          }}
        />
        <Tabs.Screen
          name="quizzes"
          options={{
            title: t('Quizzes'),
            tabBarIcon: ({ color, size }) => <Ionicons name="clipboard-outline" size={size} color={color as string} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: t('Profile'),
            tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color as string} />,
          }}
        />
      </Tabs>
      <ChatSheet />
    </View>
  );
}

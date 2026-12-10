import React from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../context/AppContext';

function RootNavigator() {
  const { booting, tokens } = useApp();

  if (booting) {
    return (
      <View style={{ flex: 1, backgroundColor: tokens.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={tokens.accent} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={tokens.isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: tokens.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="auth" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="flashcards" />
        <Stack.Screen name="challenge/[id]" />
        <Stack.Screen name="write" />
        <Stack.Screen name="quiz/[id]" />
        <Stack.Screen name="quiz-result/[id]" />
        <Stack.Screen name="quiz-edit/[id]" />
        <Stack.Screen name="quiz-results/[id]" />
        <Stack.Screen name="quiz-grade/[id]" />
        <Stack.Screen name="admin" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <RootNavigator />
      </AppProvider>
    </SafeAreaProvider>
  );
}

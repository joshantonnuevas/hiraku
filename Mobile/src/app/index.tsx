import React from 'react';
import { Redirect } from 'expo-router';
import { useApp } from '../context/AppContext';

export default function Index() {
  const { me } = useApp();
  return <Redirect href={me ? '/(tabs)' : '/auth'} />;
}

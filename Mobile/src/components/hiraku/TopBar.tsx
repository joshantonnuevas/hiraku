import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { Logo } from './Logo';
import { PALETTES } from '../../constants/palettes';
import { streaks } from '../../utils/hiraku';

export function TopBar() {
  const { be, me, lang, setLang, t, palette, setPalette, tokens, setThemeMode } = useApp();
  const [palOpen, setPalOpen] = useState(false);

  const s = me ? streaks(me.activity) : null;
  const curPal = PALETTES.find((p) => p.v === palette) || PALETTES[0];

  return (
    <View>
      {be.kind === 'demo' && (
        <View style={[styles.demoBanner, { backgroundColor: tokens.indigoSoft }]}>
          <Text style={[styles.demoText, { color: tokens.indigo }]}>
            {t('Demo mode · progress is saved on this device only')}
          </Text>
        </View>
      )}
      <View style={[styles.bar, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
        <View style={styles.brand}>
          <Logo size={32} />
          <Text style={[styles.brandText, { color: tokens.ink }]}>Hiraku</Text>
        </View>

        <View style={styles.right}>
          <TouchableOpacity
            style={[styles.pillBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
            onPress={() => setLang(lang === 'ja' ? 'en' : 'ja')}
            accessibilityLabel={t(lang === 'ja' ? 'Switch to English' : 'Switch to Japanese')}
          >
            <Ionicons name="globe-outline" size={15} color={tokens.ink} />
            <Text style={[styles.langTxt, { color: tokens.ink }]}>{lang === 'ja' ? 'EN' : '日本語'}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
            onPress={() => setPalOpen(true)}
            accessibilityLabel={t('Color Theme')}
          >
            <View style={[styles.palDot, { backgroundColor: curPal.a, borderColor: curPal.b }]} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: tokens.surface2, borderColor: tokens.line2 }]}
            onPress={() => setThemeMode(tokens.isDark ? 'light' : 'dark')}
            accessibilityLabel={t(tokens.isDark ? 'Switch to light mode' : 'Switch to dark mode')}
          >
            <Ionicons name={tokens.isDark ? 'sunny-outline' : 'moon-outline'} size={17} color={tokens.ink} />
          </TouchableOpacity>

          {s && (
            <View
              style={[
                styles.streakChip,
                {
                  backgroundColor: s.practicedToday ? tokens.accentSoft : tokens.surface2,
                  borderColor: s.practicedToday ? tokens.accent : tokens.line2,
                },
              ]}
            >
              <Ionicons name="flame" size={15} color={s.practicedToday ? tokens.accent : tokens.muted} />
              <Text style={[styles.streakTxt, { color: s.practicedToday ? tokens.accent : tokens.ink }]}>
                {s.current}
              </Text>
            </View>
          )}
        </View>
      </View>

      <Modal visible={palOpen} transparent animationType="fade" onRequestClose={() => setPalOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setPalOpen(false)}>
          <View style={[styles.palCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
            <Text style={[styles.palTitle, { color: tokens.ink }]}>{t('Color Theme')}</Text>
            <View style={styles.palGrid}>
              {PALETTES.map((p) => {
                const active = p.v === palette;
                return (
                  <TouchableOpacity
                    key={p.v}
                    style={[
                      styles.palItem,
                      {
                        backgroundColor: active ? tokens.accentSoft : tokens.surface2,
                        borderColor: active ? tokens.accent : tokens.line2,
                      },
                    ]}
                    onPress={() => {
                      setPalette(p.v, true);
                      setPalOpen(false);
                    }}
                  >
                    <View style={[styles.palSwatch, { backgroundColor: p.a, borderColor: p.b }]} />
                    <Text style={[styles.palName, { color: tokens.ink }]}>
                      {lang === 'ja' ? p.ja : p.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  demoBanner: { paddingVertical: 5, paddingHorizontal: 12, alignItems: 'center' },
  demoText: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { fontSize: 19, fontWeight: '900', letterSpacing: -0.3 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
  },
  langTxt: { fontSize: 12, fontWeight: '700' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  palDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 3 },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
  },
  streakTxt: { fontSize: 13, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  palCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
  },
  palTitle: { fontSize: 16, fontWeight: '800', marginBottom: 14 },
  palGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  palItem: {
    width: '30%',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    gap: 6,
  },
  palSwatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 4 },
  palName: { fontSize: 12, fontWeight: '700' },
});

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { CHAT_REACTIONS } from '../../services/backend';
import { ChatMessage } from '../../types/hiraku';
import { Avatar } from './Avatar';
import { timeAgo } from '../../utils/hiraku';

export function ChatSheet() {
  const { be, me, tokens, t, locale, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [online, setOnline] = useState(1);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  useEffect(() => {
    if (!me) return;
    let mounted = true;
    be.chatHistory()
      .then((rows) => {
        if (mounted) {
          setMessages(rows);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (mounted) setLoaded(true);
      });

    const unsub = be.subscribeChat(
      me.id,
      (msg) => {
        if (!mounted) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg].slice(-50);
        });
        setOpen((isOpen) => {
          if (!isOpen && msg.uid !== me.id) setUnread((u) => u + 1);
          return isOpen;
        });
      },
      (cnt) => {
        if (mounted) setOnline(Math.max(1, cnt));
      },
      (r) => {
        if (!mounted) return;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== r.mid) return m;
            const list = [...(m.reactions || [])];
            const idx = list.findIndex((x) => x.uid === r.uid && x.emoji === r.emoji);
            if (r.on && idx < 0) list.push({ uid: r.uid, emoji: r.emoji, name: r.name });
            else if (!r.on && idx >= 0) list.splice(idx, 1);
            return { ...m, reactions: list };
          })
        );
      }
    );

    return () => {
      mounted = false;
      unsub();
    };
  }, [be, me]);

  if (!me) return null;

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await be.sendChat(body, replyTo?.id || null);
      setText('');
      setReplyTo(null);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e: any) {
      toast(t(e.message || 'Could not load the chat.'), 'bad');
    } finally {
      setSending(false);
    }
  };

  const toggleReact = async (mid: string | number, emoji: string) => {
    setActionMsg(null);
    try {
      await be.react(mid, emoji);
    } catch (e: any) {
      toast(t(e.message), 'bad');
    }
  };

  const groupReactions = (reactions: ChatMessage['reactions']) => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
    for (const r of reactions || []) {
      const cur = map.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false };
      cur.count++;
      if (r.uid === me.id) cur.mine = true;
      map.set(r.emoji, cur);
    }
    return [...map.values()];
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.fab, { backgroundColor: tokens.accent }]}
        onPress={() => {
          setOpen(true);
          setUnread(0);
        }}
        accessibilityLabel={t('Open Live Chat')}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color={tokens.accentInk} />
        {unread > 0 && (
          <View style={[styles.badge, { backgroundColor: tokens.bad }]}>
            <Text style={styles.badgeTxt}>{unread > 9 ? '9+' : unread}</Text>
          </View>
        )}
      </TouchableOpacity>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView
          style={[styles.sheet, { backgroundColor: tokens.bg }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.header, { backgroundColor: tokens.surface, borderBottomColor: tokens.line }]}>
            <View>
              <Text style={[styles.title, { color: tokens.ink }]}>{t('Live Chat')}</Text>
              <Text style={[styles.online, { color: tokens.good }]}>● {online} {t('online')}</Text>
            </View>
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: tokens.surface2 }]}
              onPress={() => setOpen(false)}
              accessibilityLabel={t('Close Chat')}
            >
              <Ionicons name="close" size={22} color={tokens.ink} />
            </TouchableOpacity>
          </View>

          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.listContent}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <Text style={[styles.empty, { color: tokens.muted }]}>
                {loaded ? t('No messages yet. Say hello!') : t('Loading…')}
              </Text>
            }
            renderItem={({ item }) => {
              const isMe = item.uid === me.id;
              const groups = groupReactions(item.reactions);
              return (
                <Pressable
                  onLongPress={() => setActionMsg(item)}
                  onPress={() => setActionMsg(item)}
                  style={[styles.msgRow, isMe && styles.msgRowMe]}
                >
                  {!isMe && <Avatar avatar={item.avatar} displayName={item.name} username={item.username} size={32} />}
                  <View
                    style={[
                      styles.bubble,
                      {
                        backgroundColor: isMe ? tokens.accentSoft : tokens.surface,
                        borderColor: isMe ? tokens.accent : tokens.line,
                      },
                    ]}
                  >
                    <View style={styles.msgMeta}>
                      <Text style={[styles.msgName, { color: tokens.ink }]}>
                        {isMe ? t('Yourself') : item.name}
                      </Text>
                      <Text style={[styles.msgTime, { color: tokens.muted }]}>
                        {timeAgo(item.at, t, locale)}
                      </Text>
                    </View>
                    {item.reply && (
                      <View style={[styles.replyBox, { borderLeftColor: tokens.accent, backgroundColor: tokens.surface2 }]}>
                        <Text style={[styles.replyName, { color: tokens.accent }]} numberOfLines={1}>
                          {item.reply.name}
                        </Text>
                        <Text style={[styles.replyBody, { color: tokens.muted }]} numberOfLines={1}>
                          {item.reply.body}
                        </Text>
                      </View>
                    )}
                    <Text style={[styles.msgBody, { color: tokens.ink }]}>{item.body}</Text>
                    {groups.length > 0 && (
                      <View style={styles.reactsRow}>
                        {groups.map((g) => (
                          <TouchableOpacity
                            key={g.emoji}
                            onPress={() => toggleReact(item.id, g.emoji)}
                            style={[
                              styles.reactChip,
                              {
                                backgroundColor: g.mine ? tokens.accentSoft : tokens.surface2,
                                borderColor: g.mine ? tokens.accent : tokens.line2,
                              },
                            ]}
                          >
                            <Text style={{ fontSize: 12 }}>
                              {g.emoji} {g.count}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            }}
          />

          {replyTo && (
            <View style={[styles.replyingBar, { backgroundColor: tokens.surface2, borderTopColor: tokens.line }]}>
              <Text style={[styles.replyingText, { color: tokens.ink }]} numberOfLines={1}>
                {t('Replying to {name}', { name: replyTo.name })}: {replyTo.body}
              </Text>
              <TouchableOpacity onPress={() => setReplyTo(null)}>
                <Ionicons name="close-circle" size={18} color={tokens.muted} />
              </TouchableOpacity>
            </View>
          )}

          <View style={[styles.inputRow, { backgroundColor: tokens.surface, borderTopColor: tokens.line }]}>
            <TextInput
              style={[styles.input, { backgroundColor: tokens.surface2, color: tokens.ink, borderColor: tokens.line2 }]}
              value={text}
              onChangeText={setText}
              placeholder={t('Write a message')}
              placeholderTextColor={tokens.muted}
              maxLength={300}
              multiline
            />
            <TouchableOpacity
              style={[styles.sendBtn, { backgroundColor: text.trim() ? tokens.accent : tokens.surface2 }]}
              onPress={send}
              disabled={!text.trim() || sending}
              accessibilityLabel={t('Send')}
            >
              <Ionicons name="send" size={18} color={text.trim() ? tokens.accentInk : tokens.muted} />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>

        <Modal visible={!!actionMsg} transparent animationType="fade" onRequestClose={() => setActionMsg(null)}>
          <Pressable style={styles.actBackdrop} onPress={() => setActionMsg(null)}>
            <View style={[styles.actCard, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
              <Text style={[styles.actTitle, { color: tokens.muted }]}>{t('React or Reply')}</Text>
              <View style={styles.emojiBar}>
                {CHAT_REACTIONS.map((em) => (
                  <TouchableOpacity
                    key={em}
                    style={[styles.emojiBtn, { backgroundColor: tokens.surface2 }]}
                    onPress={() => actionMsg && toggleReact(actionMsg.id, em)}
                  >
                    <Text style={{ fontSize: 22 }}>{em}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity
                style={[styles.replyActionBtn, { backgroundColor: tokens.accent }]}
                onPress={() => {
                  if (actionMsg) setReplyTo(actionMsg);
                  setActionMsg(null);
                }}
              >
                <Ionicons name="arrow-undo" size={16} color={tokens.accentInk} />
                <Text style={[styles.replyActionTxt, { color: tokens.accentInk }]}>{t('Reply')}</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Modal>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 84,
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    zIndex: 50,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
  sheet: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 52,
    paddingBottom: 14,
    paddingHorizontal: 18,
    borderBottomWidth: 1,
  },
  title: { fontSize: 19, fontWeight: '900' },
  online: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 14, gap: 10, flexGrow: 1 },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 14 },
  msgRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end', maxWidth: '88%' },
  msgRowMe: { alignSelf: 'flex-end' },
  bubble: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, flexShrink: 1 },
  msgMeta: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 2 },
  msgName: { fontSize: 12, fontWeight: '800' },
  msgTime: { fontSize: 10 },
  replyBox: { borderLeftWidth: 3, paddingLeft: 8, paddingVertical: 4, borderRadius: 6, marginVertical: 4 },
  replyName: { fontSize: 11, fontWeight: '800' },
  replyBody: { fontSize: 11 },
  msgBody: { fontSize: 14, lineHeight: 20 },
  reactsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  reactChip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, borderWidth: 1 },
  replyingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  replyingText: { fontSize: 12, fontWeight: '600', flex: 1 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 12,
    paddingBottom: 26,
    gap: 8,
    borderTopWidth: 1,
  },
  input: { flex: 1, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, maxHeight: 100 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  actBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  actCard: { width: '100%', maxWidth: 340, borderRadius: 18, borderWidth: 1, padding: 16, gap: 14 },
  actTitle: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', textAlign: 'center' },
  emojiBar: { flexDirection: 'row', justifyContent: 'space-between' },
  emojiBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  replyActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 12 },
  replyActionTxt: { fontSize: 14, fontWeight: '800' },
});

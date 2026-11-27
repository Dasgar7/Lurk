import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Alert,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import { SymbolView } from 'expo-symbols';

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number };
const API = 'https://lurk-backend-od55.onrender.com';
const TOKEN_KEY = 'lurk.native.api-token.v1';
const CHAT_KEY = 'lurk.native.chat.v1';

async function getToken(): Promise<string> {
  const saved = await SecureStore.getItemAsync(TOKEN_KEY);
  if (saved) return saved;
  const response = await fetch(`${API}/api/auth/anonymous`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  if (!response.ok) throw new Error('Could not start a secure Lurk session. Please try again.');
  const data = await response.json();
  if (typeof data.token !== 'string') throw new Error('Lurk returned an invalid session.');
  await SecureStore.setItemAsync(TOKEN_KEY, data.token);
  return data.token;
}

async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || `Lurk server returned ${response.status}.`);
  return data as T;
}

export default function App() {
  const [token, setToken] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState('');
  const listRef = useRef<FlatList<Message>>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [session, saved] = await Promise.all([getToken(), AsyncStorage.getItem(CHAT_KEY)]);
        if (!alive) return;
        setToken(session);
        if (saved) setMessages(JSON.parse(saved));
      } catch (error) {
        Alert.alert('Lurk couldn’t start', error instanceof Error ? error.message : 'Please try again.');
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!booting) AsyncStorage.setItem(CHAT_KEY, JSON.stringify(messages)).catch(() => undefined);
  }, [messages, booting]);

  const newChat = useCallback(async () => {
    await Haptics.selectionAsync();
    setMessages([]);
    setDraft('');
    setStatus('');
    setMenuOpen(false);
  }, []);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || busy || !token) return;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMessage: Message = { id: `${Date.now()}-u`, role: 'user', content: text, createdAt: Date.now() };
    const next = [...messages, userMessage];
    setMessages(next);
    setDraft('');
    setBusy(true);
    setStatus('Thinking');
    try {
      const started = await api<{ jobId?: string; intent?: string; reply?: string }>('/api/agent/chat', token, {
        method: 'POST', body: JSON.stringify({ message: text, history: messages.slice(-16).map(({ role, content }) => ({ role, content })) }),
      });
      if (!started.jobId) {
        const reply = started.reply || (started.intent === 'build' ? 'I’ve got your build request. Open Lurk on the web workspace to continue this project while native build mode is being connected.' : 'I’m ready.');
        setMessages(current => [...current, { id: `${Date.now()}-a`, role: 'assistant', content: reply, createdAt: Date.now() }]);
        return;
      }
      let cursor = 0;
      let answer = '';
      let complete = false;
      const startedAt = Date.now();
      while (!complete && Date.now() - startedAt < 240000) {
        const result = await api<{ events?: Array<Record<string, any>>; next?: number; done?: boolean }>(`/api/agent/jobs/${started.jobId}?after=${cursor}`, token);
        cursor = result.next ?? cursor;
        for (const event of result.events || []) {
          if (event.type === 'status' && typeof event.message === 'string') setStatus(event.message);
          if (event.type === 'progress') setStatus(event.phase === 'waiting' ? 'Thinking' : 'Working');
          if (event.type === 'result' && typeof event.data?.reply === 'string') answer = event.data.reply;
          if (event.type === 'error') throw new Error(event.message || 'Lurk could not complete that response.');
        }
        complete = Boolean(result.done);
        if (!complete) await new Promise(resolve => setTimeout(resolve, 1100));
      }
      if (!complete) throw new Error('This response is taking longer than expected. Please try again.');
      setMessages(current => [...current, { id: `${Date.now()}-a`, role: 'assistant', content: answer || 'I couldn’t produce a response. Please try again.', createdAt: Date.now() }]);
      setStatus('');
    } catch (error) {
      setMessages(current => [...current, { id: `${Date.now()}-e`, role: 'assistant', content: error instanceof Error ? error.message : 'Something went wrong. Please try again.', createdAt: Date.now() }]);
      setStatus('');
    } finally {
      setBusy(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    }
  }, [draft, busy, token, messages]);

  if (booting) return <SafeAreaView style={styles.boot}><StatusBar barStyle="light-content" /><ActivityIndicator color="#A78BFA" size="large" /><Text style={styles.bootText}>Starting Lurk…</Text></SafeAreaView>;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Pressable onPress={() => setMenuOpen(v => !v)} style={({ pressed }) => [styles.headerButton, pressed && styles.controlPressed]} accessibilityLabel="Open navigation menu"><BlurView intensity={42} tint="dark" style={styles.headerButtonBlur}><SymbolView name={{ ios: 'line.3.horizontal', android: 'menu', web: 'menu' }} tintColor="#F4F4F5" size={19} weight="medium" /></BlurView></Pressable>
        <View style={styles.brand}><View style={styles.brandMark}><Text style={styles.brandMarkText}>L</Text></View><Text style={styles.brandName}>Lurk</Text><Text style={styles.nativeTag}>NATIVE</Text></View>
        <Pressable onPress={newChat} style={({ pressed }) => [styles.headerButton, pressed && styles.controlPressed]} accessibilityLabel="New chat"><BlurView intensity={42} tint="dark" style={styles.headerButtonBlur}><SymbolView name={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }} tintColor="#F4F4F5" size={18} weight="regular" /></BlurView></Pressable>
      </View>
      {menuOpen && <View style={styles.menu}><Pressable style={({ pressed }) => [styles.menuItem, pressed && styles.controlPressed]} onPress={newChat}><Text style={styles.menuItemText}>＋   New chat</Text></Pressable><View style={styles.menuDivider}/><Text style={styles.menuHint}>Your conversations are saved on this device.</Text><Text style={styles.menuVersion}>Lurk iOS · Preview</Text></View>}
      <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={8}>
        {messages.length === 0 ? (
          <View style={styles.welcome}>
            <View style={styles.heroMark}><Text style={styles.heroMarkText}>L</Text></View>
            <Text style={styles.title}>What can I help you build?</Text>
            <Text style={styles.subtitle}>Ask Lurk anything, or describe the app or game you want to create.</Text>
            <View style={styles.suggestions}>
              {['Build a beautiful 3D exploration game', 'Design a polished mobile app', 'Help me debug my code'].map((item) => <Pressable key={item} style={({ pressed }) => [styles.suggestion, pressed && styles.controlPressed]} onPress={() => setDraft(item)}><Text style={styles.suggestionText}>{item}</Text><Text style={styles.suggestionArrow}>↗</Text></Pressable>)}
            </View>
          </View>
        ) : (
          <FlatList ref={listRef} data={messages} keyExtractor={item => item.id} contentContainerStyle={styles.messageList} onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })} renderItem={({ item }) => (
            <View style={[styles.messageRow, item.role === 'user' ? styles.userRow : styles.assistantRow]}>
              {item.role === 'assistant' && <View style={styles.avatar}><Text style={styles.avatarText}>L</Text></View>}
              <View style={[styles.messageContent, item.role === 'user' && styles.userMessageBubble]}><Text style={[styles.messageText, item.role === 'user' && styles.userMessageText]}>{item.content}</Text></View>
            </View>
          )} ListFooterComponent={busy ? <View style={styles.typing}><View style={styles.avatar}><Text style={styles.avatarText}>L</Text></View><ActivityIndicator size="small" color="#A78BFA"/><Text style={styles.typingText}>{status || 'Thinking'}</Text></View> : undefined} />
        )}
        <View style={styles.composerWrap}>
          <BlurView intensity={Platform.OS === 'ios' ? 42 : 18} tint="dark" style={styles.composerBlur}>
            <View style={styles.composer}>
              <TextInput value={draft} onChangeText={setDraft} placeholder="Message Lurk…" placeholderTextColor="#85858E" multiline maxLength={12000} style={styles.input} editable={!busy} returnKeyType="default" accessibilityLabel="Message Lurk" />
              <View style={styles.composerFooter}>
                <Text style={styles.composerHint}>Lurk can make mistakes. Check important details.</Text>
                <Pressable onPress={send} disabled={!draft.trim() || busy} style={({ pressed }) => [styles.sendButton, (!draft.trim() || busy) && styles.sendDisabled, pressed && !!draft.trim() && !busy && styles.sendPressed]} accessibilityLabel="Send message">
                  {busy ? <ActivityIndicator color="#17171B" size="small"/> : <SymbolView name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }} tintColor="#17171B" size={19} weight="bold" />}
                </Pressable>
              </View>
            </View>
          </BlurView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#09090B' },
  boot: { flex: 1, backgroundColor: '#09090B', alignItems: 'center', justifyContent: 'center', gap: 14 },
  bootText: { color: '#A1A1AA', fontSize: 14 },
  header: { height: 60, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.055)' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 21, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.085)' },
  headerButtonBlur: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: 21, overflow: 'hidden' },
  controlPressed: { opacity: 0.68, transform: [{ scale: 0.94 }] },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandMark: { width: 27, height: 27, borderRadius: 9, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center' }, brandMarkText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' }, brandName: { color: '#F7F7F8', fontSize: 18, fontWeight: '600', letterSpacing: -0.45 }, nativeTag: { color: '#A99AD2', fontSize: 9, fontWeight: '700', letterSpacing: 1.05, marginLeft: 2 },
  menu: { position: 'absolute', zIndex: 10, top: 64, left: 12, width: 260, backgroundColor: '#202024', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 20, padding: 12, shadowColor: '#000', shadowOpacity: 0.24, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } }, menuItem: { padding: 13, borderRadius: 12 }, menuItemText: { color: '#F5F5F7', fontSize: 15, fontWeight: '500' }, menuDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.09)', marginVertical: 5 }, menuHint: { color: '#A1A1AA', fontSize: 12, lineHeight: 18, padding: 8 }, menuVersion: { color: '#77777F', fontSize: 11, padding: 8 },
  content: { flex: 1 }, welcome: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 28 }, heroMark: { width: 58, height: 58, borderRadius: 19, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 24 }, heroMarkText: { color: '#FFFFFF', fontSize: 36, fontWeight: '800' }, title: { color: '#F7F7F8', fontSize: 28, fontWeight: '600', letterSpacing: -0.95, textAlign: 'center' }, subtitle: { color: '#A0A0A8', fontSize: 15, lineHeight: 23, textAlign: 'center', marginTop: 10, marginBottom: 30, paddingHorizontal: 8 },
  suggestions: { gap: 9 }, suggestion: { minHeight: 54, paddingHorizontal: 16, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.075)', backgroundColor: 'rgba(255,255,255,0.035)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, suggestionText: { color: '#D5D5DA', fontSize: 13, flex: 1 }, suggestionArrow: { color: '#A99AD2', fontSize: 17, marginLeft: 10 },
  messageList: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 18, gap: 20 }, messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, userRow: { justifyContent: 'flex-end' }, assistantRow: { justifyContent: 'flex-start' }, avatar: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center', marginTop: 2 }, avatarText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' }, messageContent: { maxWidth: '100%', flexShrink: 1, paddingHorizontal: 0, paddingVertical: 0 }, userMessageBubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderTopRightRadius: 6, backgroundColor: '#25232B', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' }, messageText: { color: '#F2F2F4', fontSize: 15, lineHeight: 23 }, userMessageText: { textAlign: 'left' }, typing: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 2, paddingTop: 12 }, typingText: { color: '#A1A1AA', fontSize: 13 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 8 : 14 }, composerBlur: { borderRadius: 25, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.13)', backgroundColor: 'rgba(31,31,36,0.74)' }, composer: { backgroundColor: 'rgba(28,28,32,0.48)', borderRadius: 25, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 10 }, input: { color: '#F7F7F8', fontSize: 16, lineHeight: 23, minHeight: 34, maxHeight: 140, padding: 0, textAlignVertical: 'top' }, composerFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }, composerHint: { color: '#777780', fontSize: 10, flex: 1 }, sendButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' }, sendPressed: { opacity: 0.78, transform: [{ scale: 0.93 }] }, sendDisabled: { backgroundColor: '#F4F4F5', opacity: 0.48 },
});

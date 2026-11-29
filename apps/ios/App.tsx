import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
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

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number };
type BuildPreview = { title?: string; description?: string; url?: string; screenshotUrl?: string; status?: string };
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
  const [buildPreview, setBuildPreview] = useState<BuildPreview | null>(null);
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
    setBuildPreview(null);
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
          if (event.type === 'result' || event.type === 'artifact' || event.type === 'preview') {
            const data = event.data || event;
            const candidate = data.preview && typeof data.preview === 'object' ? data.preview : data;
            const url = candidate.url || candidate.previewUrl || data.previewUrl;
            const screenshotUrl = candidate.screenshotUrl || candidate.screenshot_url || candidate.thumbnailUrl || data.screenshotUrl;
            if (typeof url === 'string' || typeof screenshotUrl === 'string') {
              setBuildPreview({ title: candidate.title || candidate.name || data.projectName || 'Your project', description: candidate.description || 'Your generated project preview.', url: typeof url === 'string' ? url : undefined, screenshotUrl: typeof screenshotUrl === 'string' ? screenshotUrl : undefined, status: event.type === 'artifact' ? 'Artifact ready' : 'Preview available' });
            }
          }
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
        <Pressable onPress={() => setMenuOpen(v => !v)} style={styles.headerButton} accessibilityLabel="Open navigation menu"><Text style={styles.menuGlyph}>☰</Text></Pressable>
        <View style={styles.brand}><Image source={require("./assets/icon.png")} style={styles.brandLogo} resizeMode="contain" /><Text style={styles.brandName}>Lurk</Text><Text style={styles.nativeTag}>NATIVE</Text></View>
        <Pressable onPress={newChat} style={styles.headerButton} accessibilityLabel="New chat"><Text style={styles.plus}>＋</Text></Pressable>
      </View>
      {menuOpen && <View style={styles.menu}><Pressable style={styles.menuItem} onPress={newChat}><Text style={styles.menuItemText}>＋   New chat</Text></Pressable><View style={styles.menuDivider}/><Text style={styles.menuHint}>Your conversations are saved on this device.</Text><Text style={styles.menuVersion}>Lurk iOS · Preview</Text></View>}
      <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={8}>
        {messages.length === 0 ? (
          <View style={styles.welcome}>
            <Image source={require("./assets/icon.png")} style={styles.heroLogo} resizeMode="contain" />
            <Text style={styles.title}>What can I help you build?</Text>
            <Text style={styles.subtitle}>Ask Lurk anything, or describe the app or game you want to create.</Text>
            <View style={styles.suggestions}>
              {['Build a beautiful 3D exploration game', 'Design a polished mobile app', 'Help me debug my code'].map((item) => <Pressable key={item} style={styles.suggestion} onPress={() => setDraft(item)}><Text style={styles.suggestionText}>{item}</Text><Text style={styles.suggestionArrow}>↗</Text></Pressable>)}
            </View>
          </View>
        ) : (
          <FlatList ref={listRef} data={messages} keyExtractor={item => item.id} contentContainerStyle={styles.messageList} onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })} renderItem={({ item }) => (
            <View style={[styles.messageRow, item.role === 'user' ? styles.userRow : styles.assistantRow]}>
              {item.role === 'assistant' && <Image source={require("./assets/icon.png")} style={styles.avatarLogo} resizeMode="cover" />}
              <View style={[styles.bubble, item.role === 'user' ? styles.userBubble : styles.assistantBubble]}><Text style={styles.messageText}>{item.content}</Text></View>
            </View>
          )} ListFooterComponent={busy ? <View style={styles.typing}><Image source={require("./assets/icon.png")} style={styles.avatarLogo} resizeMode="cover" /><ActivityIndicator size="small" color="#A78BFA"/><Text style={styles.typingText}>{status || 'Thinking'}</Text></View> : undefined} />
        )}
        {buildPreview && <View style={styles.previewCard}>
          <View style={styles.previewTop}><View style={styles.previewStatus}><View style={styles.previewDot}/><Text style={styles.previewStatusText}>BUILD PREVIEW</Text></View><Text style={styles.previewTitle}>{buildPreview.title}</Text>
          {buildPreview.description ? <Text style={styles.previewDescription}>{buildPreview.description}</Text> : null}</View>
          {buildPreview.screenshotUrl ? <Image source={{ uri: buildPreview.screenshotUrl }} style={styles.previewImage} resizeMode="cover" /> : null}
          {buildPreview.url ? <Pressable onPress={() => Linking.openURL(buildPreview.url!).catch(() => Alert.alert('Could not open preview', 'Please try again.'))} style={styles.previewButton}><Text style={styles.previewButtonText}>Open live preview  ↗</Text></Pressable> : null}
        </View>}
        <View style={styles.composerWrap}>
          <View style={styles.composer}>
            <TextInput value={draft} onChangeText={setDraft} placeholder="Message Lurk…" placeholderTextColor="#71717A" multiline maxLength={12000} style={styles.input} editable={!busy} returnKeyType="default" accessibilityLabel="Message Lurk" />
            <View style={styles.composerFooter}><Text style={styles.composerHint}>Lurk can make mistakes. Check important details.</Text><Pressable onPress={send} disabled={!draft.trim() || busy} style={[styles.sendButton, (!draft.trim() || busy) && styles.sendDisabled]} accessibilityLabel="Send message">{busy ? <ActivityIndicator color="#FFFFFF" size="small"/> : <Text style={styles.sendGlyph}>↑</Text>}</Pressable></View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#09090B' },
  boot: { flex: 1, backgroundColor: '#09090B', alignItems: 'center', justifyContent: 'center', gap: 14 },
  bootText: { color: '#A1A1AA', fontSize: 14 },
  header: { height: 58, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#27272A' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#24242B', borderWidth: 1, borderColor: '#3C3C46', shadowColor: '#000000', shadowOpacity: 0.22, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  menuGlyph: { color: '#E4E4E7', fontSize: 19 }, plus: { color: '#E4E4E7', fontSize: 27, lineHeight: 30 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandLogo: { width: 29, height: 29, borderRadius: 9 }, brandName: { color: '#FAFAFA', fontSize: 18, fontWeight: '700', letterSpacing: -0.4 }, nativeTag: { color: '#A78BFA', fontSize: 9, fontWeight: '800', letterSpacing: 1.1, marginLeft: 2 },
  menu: { position: 'absolute', zIndex: 10, top: 64, left: 12, width: 260, backgroundColor: '#202024', borderWidth: 1, borderColor: '#45454D', borderRadius: 22, padding: 12 }, menuItem: { padding: 13 }, menuItemText: { color: '#FAFAFA', fontSize: 15, fontWeight: '600' }, menuDivider: { height: 1, backgroundColor: '#3F3F46', marginVertical: 5 }, menuHint: { color: '#A1A1AA', fontSize: 12, lineHeight: 18, padding: 8 }, menuVersion: { color: '#71717A', fontSize: 11, padding: 8 },
  content: { flex: 1 }, welcome: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 28 }, heroLogo: { width: 76, height: 76, borderRadius: 23, alignSelf: 'center', marginBottom: 25, shadowColor: '#8B5CF6', shadowOpacity: 0.22, shadowRadius: 20, shadowOffset: { width: 0, height: 7 } }, title: { color: '#FAFAFA', fontSize: 29, fontWeight: '700', letterSpacing: -1, textAlign: 'center' }, subtitle: { color: '#A1A1AA', fontSize: 15, lineHeight: 23, textAlign: 'center', marginTop: 10, marginBottom: 30, paddingHorizontal: 8 },
  suggestions: { gap: 10 }, suggestion: { minHeight: 56, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: '#383842', backgroundColor: '#1B1B22', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 }, suggestionText: { color: '#D4D4D8', fontSize: 13, flex: 1 }, suggestionArrow: { color: '#A78BFA', fontSize: 18, marginLeft: 10 },
  messageList: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 18, gap: 20 }, messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, userRow: { justifyContent: 'flex-end' }, assistantRow: { justifyContent: 'flex-start' }, avatar: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', marginTop: 2 }, avatarLogo: { width: 28, height: 28, borderRadius: 10, marginTop: 2 }, bubble: { maxWidth: '86%', paddingHorizontal: 15, paddingVertical: 12, borderRadius: 18 }, userBubble: { backgroundColor: '#29252F', borderBottomRightRadius: 6 }, assistantBubble: { backgroundColor: '#151518', borderBottomLeftRadius: 6 }, messageText: { color: '#F4F4F5', fontSize: 15, lineHeight: 23 }, typing: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 2, paddingTop: 12 }, typingText: { color: '#A1A1AA', fontSize: 13 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 8 : 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#303036' }, composer: { backgroundColor: '#202027', borderWidth: 1, borderColor: '#454550', borderRadius: 28, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 11, shadowColor: '#000000', shadowOpacity: 0.24, shadowRadius: 15, shadowOffset: { width: 0, height: 5 }, elevation: 5 }, input: { color: '#FAFAFA', fontSize: 16, lineHeight: 23, minHeight: 34, maxHeight: 140, padding: 0, textAlignVertical: 'top' }, composerFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }, composerHint: { color: '#71717A', fontSize: 10, flex: 1 }, sendButton: { width: 40, height: 40, borderRadius: 15, backgroundColor: '#8055E8', alignItems: 'center', justifyContent: 'center', shadowColor: '#8055E8', shadowOpacity: 0.32, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 4 }, sendDisabled: { backgroundColor: '#3F3F46' }, sendGlyph: { color: '#FFFFFF', fontSize: 23, fontWeight: '700', lineHeight: 27 },
});

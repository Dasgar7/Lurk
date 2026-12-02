import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  useWindowDimensions,
  FlatList,
  Image,
  Linking,
  Keyboard,
  LayoutAnimation,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Alert,
} from 'react-native';
import { GlassCircleButton, GlassIconButton, GlassMenu, GlassSurface, GlassTextButton, ModeMenu, type ChatMode } from './NativeControls';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number };
type BuildPreview = { title?: string; description?: string; url?: string; screenshotUrl?: string; status?: string };
const API = 'https://lurk-backend-od55.onrender.com';
const TOKEN_KEY = 'lurk.native.api-token.v1';
const CHAT_KEY = 'lurk.native.chat.v1';
const CHATS_KEY = 'lurk.native.chats.v2';
type Chat = { id: string; title: string; messages: Message[]; updatedAt: number };
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const titleFrom = (text: string) => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 42 ? `${t.slice(0, 42).trim()}…` : t || 'New chat'; };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function Icon({ name, glyph, size = 20, color = '#F4F4F5' }: { name: string; glyph: string; size?: number; color?: string }) {
  if (Platform.OS === 'ios') return <SymbolView name={name as any} size={size} tintColor={color} />;
  return <Text style={{ color, fontSize: size - 2, width: size, textAlign: 'center' }}>{glyph}</Text>;
}

async function getToken(): Promise<string> {
  let saved: string | null = null;
  try { saved = await SecureStore.getItemAsync(TOKEN_KEY); } catch { saved = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null); }
  if (saved) return saved;
  const response = await fetch(`${API}/api/auth/anonymous`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  if (!response.ok) throw new Error('Could not start a secure Lurk session. Please try again.');
  const data = await response.json();
  if (typeof data.token !== 'string') throw new Error('Lurk returned an invalid session.');
  try { await SecureStore.setItemAsync(TOKEN_KEY, data.token); } catch { await AsyncStorage.setItem(TOKEN_KEY, data.token).catch(() => {}); }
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
  return <SafeAreaProvider><LurkApp /></SafeAreaProvider>;
}

function LurkApp() {
  const insets = useSafeAreaInsets();
  const [token, setToken] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [busyChatId, setBusyChatId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const current = chats.find(c => c.id === currentId) || null;
  const messages = current?.messages ?? [];
  const appendMessage = useCallback((chatId: string, message: Message) => {
    setChats(list => list.map(c => c.id === chatId ? { ...c, messages: [...c.messages, message], updatedAt: Date.now() } : c));
  }, []);
  const [mode, setMode] = useState<ChatMode>('thinking');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [status, setStatus] = useState('');
  const [buildPreview, setBuildPreview] = useState<BuildPreview | null>(null);
  const listRef = useRef<FlatList<Message>>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [savedChats, legacy] = await Promise.all([AsyncStorage.getItem(CHATS_KEY), AsyncStorage.getItem(CHAT_KEY)]);
        let list: Chat[] = [];
        try { list = savedChats ? JSON.parse(savedChats) : []; } catch { list = []; }
        if (!Array.isArray(list)) list = [];
        if (list.length === 0 && legacy) {
          try {
            const old: Message[] = JSON.parse(legacy);
            if (Array.isArray(old) && old.length) {
              const first = old.find(m => m.role === 'user');
              list = [{ id: newId(), title: titleFrom(first?.content || 'Earlier chat'), messages: old, updatedAt: old[old.length - 1]?.createdAt || Date.now() }];
            }
          } catch { /* ignore broken legacy data */ }
        }
        if (!alive) return;
        setChats(list);
        const session = await getToken();
        if (!alive) return;
        setToken(session);
      } catch (error) {
        Alert.alert('Lurk couldn’t start', error instanceof Error ? error.message : 'Please try again.');
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!booting) AsyncStorage.setItem(CHATS_KEY, JSON.stringify(chats.filter(c => c.messages.length > 0))).catch(() => undefined);
  }, [chats, booting]);

  // ---- Swipeable sidebar (ChatGPT-style: content slides right, drawer underneath) ----
  const { width: screenW } = useWindowDimensions();
  const drawerW = Math.round(Math.min(screenW * 0.8, 360));
  const drawerX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);
  const dragStart = useRef(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const setDrawer = useCallback((open: boolean, velocity = 0) => {
    if (open !== openRef.current) Haptics.selectionAsync().catch(() => undefined);
    openRef.current = open;
    setDrawerOpen(open);
    if (open) Keyboard.dismiss(); else { setSearching(false); setSearch(''); }
    Animated.spring(drawerX, { toValue: open ? drawerW : 0, velocity, useNativeDriver: true, damping: 30, stiffness: 280, mass: 0.9, overshootClamping: true }).start();
  }, [drawerW, drawerX]);
  const pan = useMemo(() => {
    const finish = (dx: number, vx: number) => {
      const pos = clamp(dragStart.current + dx, 0, drawerW);
      const open = vx > 0.3 ? true : vx < -0.3 ? false : pos > drawerW / 2;
      setDrawer(open, vx);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => {
        if (Math.abs(g.dx) < 12 || Math.abs(g.dx) < Math.abs(g.dy) * 1.5) return false;
        return openRef.current ? g.dx < 0 : g.dx > 0;
      },
      onPanResponderGrant: () => { drawerX.stopAnimation(v => { dragStart.current = v; }); },
      onPanResponderMove: (_, g) => { drawerX.setValue(clamp(dragStart.current + g.dx, 0, drawerW)); },
      onPanResponderRelease: (_, g) => finish(g.dx, g.vx),
      onPanResponderTerminate: (_, g) => finish(g.dx, g.vx),
      onPanResponderTerminationRequest: () => false,
    });
  }, [drawerW, drawerX, setDrawer]);

  const openChat = useCallback((id: string) => {
    setCurrentId(id);
    setDraft('');
    setStatus('');
    setBuildPreview(null);
    setDrawer(false);
  }, [setDrawer]);

  const deleteChat = useCallback((chat: Chat) => {
    Alert.alert('Delete chat?', `“${chat.title}” will be removed from this device.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { setChats(list => list.filter(c => c.id !== chat.id)); setCurrentId(id => id === chat.id ? null : id); } },
    ]);
  }, []);

  const savedChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chats.filter(c => c.messages.length > 0 && (!q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q)))).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [chats, search]);

  const newChat = useCallback(async () => {
    Haptics.selectionAsync().catch(() => undefined);
    setCurrentId(null);
    setDraft('');
    setStatus('');
    setBuildPreview(null);
    if (openRef.current) setDrawer(false);
  }, [setDrawer]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || busy || !token) return;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMessage: Message = { id: `${Date.now()}-u`, role: 'user', content: text, createdAt: Date.now() };
    const history = messages;
    let chatId = currentId;
    if (!chatId) {
      chatId = newId();
      const created: Chat = { id: chatId, title: titleFrom(text), messages: [userMessage], updatedAt: Date.now() };
      setChats(list => [created, ...list]);
      setCurrentId(chatId);
    } else {
      appendMessage(chatId, userMessage);
    }
    const targetId = chatId;
    setDraft('');
    setBusy(true);
    setBusyChatId(targetId);
    setStatus('Thinking');
    try {
      const started = await api<{ jobId?: string; intent?: string; reply?: string }>('/api/agent/chat', token, {
        method: 'POST', body: JSON.stringify({ message: text, mode, history: history.slice(-16).map(({ role, content }) => ({ role, content })) }),
      });
      if (!started.jobId) {
        const reply = started.reply || (started.intent === 'build' ? 'I’ve got your build request. Open Lurk on the web workspace to continue this project while native build mode is being connected.' : 'I’m ready.');
        appendMessage(targetId, { id: `${Date.now()}-a`, role: 'assistant', content: reply, createdAt: Date.now() });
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
      appendMessage(targetId, { id: `${Date.now()}-a`, role: 'assistant', content: answer || 'I couldn’t produce a response. Please try again.', createdAt: Date.now() });
      setStatus('');
    } catch (error) {
      appendMessage(targetId, { id: `${Date.now()}-e`, role: 'assistant', content: error instanceof Error ? error.message : 'Something went wrong. Please try again.', createdAt: Date.now() });
      setStatus('');
    } finally {
      setBusy(false);
      setBusyChatId(null);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    }
  }, [draft, busy, token, messages, mode, currentId, appendMessage]);

  if (booting) return <SafeAreaView style={styles.boot}><StatusBar barStyle="light-content" /><ActivityIndicator color="#A78BFA" size="large" /><Text style={styles.bootText}>Starting Lurk…</Text></SafeAreaView>;

  const drawerShift = drawerX.interpolate({ inputRange: [0, drawerW], outputRange: [-drawerW * 0.25, 0], extrapolate: 'clamp' });
  const drawerFade = drawerX.interpolate({ inputRange: [0, drawerW], outputRange: [0.4, 1], extrapolate: 'clamp' });
  const dimOpacity = drawerX.interpolate({ inputRange: [0, drawerW], outputRange: [0, 0.45], extrapolate: 'clamp' });

  return (
    <View style={styles.root} {...pan.panHandlers}>
      <StatusBar barStyle="light-content" />
      <Animated.View style={[styles.drawer, { width: drawerW, paddingTop: insets.top + 10, paddingBottom: insets.bottom, opacity: drawerFade, transform: [{ translateX: drawerShift }] }]} pointerEvents={drawerOpen ? 'auto' : 'none'}>
        <View style={styles.drawerHeader}>
          {searching ? (
            <View style={styles.searchField}>
              <Icon name="magnifyingglass" glyph="⌕" size={17} color="#A1A1AA" />
              <TextInput autoFocus value={search} onChangeText={setSearch} placeholder="Search chats" placeholderTextColor="#71717A" style={styles.searchInput} keyboardAppearance="dark" returnKeyType="search" />
              <Pressable onPress={() => { setSearching(false); setSearch(''); }} hitSlop={10} accessibilityLabel="Close search"><Icon name="xmark.circle.fill" glyph="✕" size={18} color="#71717A" /></Pressable>
            </View>
          ) : (
            <>
              <View style={styles.drawerBrand}><Image source={require('./assets/logo.png')} style={styles.drawerLogo} resizeMode="contain" /><Text style={styles.drawerTitle}>Lurk</Text></View>
              <GlassCircleButton systemImage="magnifyingglass" glyph="⌕" label="Search chats" size={44} onPress={() => setSearching(true)} />
            </>
          )}
        </View>
        <Text style={styles.drawerSection}>Chats</Text>
        <FlatList
          data={savedChats}
          keyExtractor={c => c.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.drawerList}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={<Text style={styles.drawerEmpty}>{search ? 'No chats match your search.' : 'Your saved chats will appear here.'}</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => openChat(item.id)} onLongPress={() => deleteChat(item)} delayLongPress={350} style={({ pressed }) => [styles.chatRow, item.id === currentId && styles.chatRowActive, pressed && styles.chatRowPressed]}>
              <Icon name="bubble.left" glyph="◯" size={19} color="#D4D4D8" />
              <Text style={styles.chatRowText} numberOfLines={1}>{item.title}</Text>
            </Pressable>
          )}
        />
        <View style={styles.drawerFooter}>
          <Pressable onPress={newChat} style={({ pressed }) => [styles.newChatPill, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]} accessibilityLabel="New chat">
            <Icon name="square.and.pencil" glyph="✎" size={19} color="#FFFFFF" />
            <Text style={styles.newChatPillText}>New chat</Text>
          </Pressable>
        </View>
      </Animated.View>

      <Animated.View style={[styles.main, { transform: [{ translateX: drawerX }] }]}>
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <GlassCircleButton systemImage="line.3.horizontal" glyph="☰" label="Open chats" onPress={() => setDrawer(!openRef.current)} />
        <View style={styles.headerSpacer} />
        <GlassSurface style={styles.headerPill} glassStyle={styles.headerPillGlass}>
          <GlassIconButton plain systemImage="square.and.pencil" label="New chat" onPress={newChat} fallback={{ style: styles.headerActionButton, glyph: '✎', glyphStyle: styles.newChatGlyph }} />
          <GlassMenu plain items={[{ label: 'New chat', systemImage: 'square.and.pencil', onPress: newChat }, ...(current ? [{ label: 'Delete chat', systemImage: 'trash', destructive: true, onPress: () => deleteChat(current) }] : []), { label: 'About Lurk', systemImage: 'info.circle', onPress: () => Alert.alert('Lurk', 'Lurk iOS · Preview') }]} fallback={{ style: styles.headerActionButton, glyph: '•••', glyphStyle: styles.moreGlyph, onPress: () => Alert.alert('Lurk', 'More options') }} />
        </GlassSurface>
      </View>
      <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}>
        {messages.length === 0 ? (
          <ScrollView style={styles.content} contentContainerStyle={styles.welcome} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
            <Image source={require("./assets/logo.png")} style={styles.heroLogo} resizeMode="contain" />
            <Text style={styles.title}>What can I help you build?</Text>
            <Text style={styles.subtitle}>Ask Lurk anything, or describe the app or game you want to create.</Text>
            <View style={styles.suggestions}>
              {['Build a beautiful 3D exploration game', 'Design a polished mobile app', 'Help me debug my code'].map((item) => <Pressable key={item} style={styles.suggestion} onPress={() => setDraft(item)}><Text style={styles.suggestionText}>{item}</Text><Text style={styles.suggestionArrow}>↗</Text></Pressable>)}
            </View>
          </ScrollView>
        ) : (
          <FlatList ref={listRef} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" data={messages} keyExtractor={item => item.id} contentContainerStyle={styles.messageList} onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })} renderItem={({ item }) => (
            <View style={[styles.messageRow, item.role === 'user' ? styles.userRow : styles.assistantRow]}>
              {item.role === 'assistant' && <Image source={require("./assets/logo.png")} style={styles.avatarLogo} resizeMode="cover" />}
              <View style={[styles.bubble, item.role === 'user' ? styles.userBubble : styles.assistantBubble]}><Text style={styles.messageText}>{item.content}</Text></View>
            </View>
          )} ListFooterComponent={busy && busyChatId === currentId ? <View style={styles.typing}><Image source={require("./assets/logo.png")} style={styles.avatarLogo} resizeMode="cover" /><ActivityIndicator size="small" color="#A78BFA"/><Text style={styles.typingText}>{status || 'Thinking'}</Text></View> : undefined} />
        )}
        {buildPreview && <View style={styles.previewCard}>
          <View style={styles.previewTop}><View style={styles.previewStatus}><View style={styles.previewDot}/><Text style={styles.previewStatusText}>BUILD PREVIEW</Text></View><Text style={styles.previewTitle}>{buildPreview.title}</Text>
          {buildPreview.description ? <Text style={styles.previewDescription}>{buildPreview.description}</Text> : null}</View>
          {buildPreview.screenshotUrl ? <Image source={{ uri: buildPreview.screenshotUrl }} style={styles.previewImage} resizeMode="cover" /> : null}
          {buildPreview.url ? <View style={styles.previewButtonWrap}><GlassTextButton label="Open live preview" systemImage="arrow.up.right" onPress={() => { Linking.openURL(buildPreview.url!).catch(() => Alert.alert('Could not open preview', 'Please try again.')); }} fallback={{ style: styles.previewButton, glyph: 'Open live preview  ↗', glyphStyle: styles.previewButtonText }} /></View> : null}
        </View>}
        <View style={styles.composerWrap}>
          <GlassSurface style={styles.composerCard} glassStyle={styles.composerGlass}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message Lurk"
              placeholderTextColor="#8E8E93"
              multiline
              scrollEnabled
              maxLength={12000}
              style={styles.composerInput}
              editable={!busy}
              keyboardAppearance="dark"
              accessibilityLabel="Message Lurk"
            />
            <View style={styles.composerRow}>
              <GlassCircleButton systemImage="plus" glyph="＋" label="Add attachment" size={40} iconSize={18} onPress={() => Alert.alert('Add to message', 'Image and file attachments are not enabled in this native build yet.')} />
              <ModeMenu mode={mode} onChange={setMode} busyLabel={busy ? status : undefined} fallback={{ style: styles.thinkingPill, textStyle: styles.thinkingText }} />
              <View style={styles.composerSpacer}/>
              {busy ? <View style={[styles.sendButton, styles.sendDisabled]}><ActivityIndicator color="#FFFFFF" size="small"/></View> : <GlassIconButton systemImage="arrow.up" label="Send message" prominent isDisabled={!draft.trim()} size="regular" onPress={send} fallback={{ style: [styles.sendButton, !draft.trim() && styles.sendDisabled], glyph: '↑', glyphStyle: styles.sendGlyph }} />}
            </View>
          </GlassSurface>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
        <Animated.View pointerEvents={drawerOpen ? 'auto' : 'none'} style={[styles.dim, { opacity: dimOpacity }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDrawer(false)} accessibilityLabel="Close chats" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  main: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#09090B', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: -4, height: 0 } },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000000' },
  drawer: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: '#000000', paddingHorizontal: 14 },
  drawerHeader: { height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 6 },
  drawerBrand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  drawerLogo: { width: 30, height: 30 },
  drawerTitle: { color: '#FAFAFA', fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  searchField: { flex: 1, height: 46, borderRadius: 23, backgroundColor: '#1C1C1F', borderWidth: 1, borderColor: '#2E2E33', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 8 },
  searchInput: { flex: 1, color: '#FAFAFA', fontSize: 16, paddingVertical: 0 },
  drawerSection: { color: '#FAFAFA', fontSize: 17, fontWeight: '700', marginTop: 18, marginBottom: 6, paddingLeft: 8 },
  drawerList: { paddingBottom: 110 },
  drawerEmpty: { color: '#71717A', fontSize: 14, lineHeight: 20, paddingHorizontal: 8, paddingTop: 8 },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48, paddingHorizontal: 10, borderRadius: 14 },
  chatRowActive: { backgroundColor: '#1C1C1F' },
  chatRowPressed: { backgroundColor: '#242428' },
  chatRowText: { flex: 1, color: '#F4F4F5', fontSize: 17 },
  drawerFooter: { position: 'absolute', left: 18, right: 18, bottom: 0, paddingBottom: 18, flexDirection: 'row' },
  newChatPill: { height: 54, paddingHorizontal: 24, borderRadius: 27, backgroundColor: '#7C3AED', flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: '#7C3AED', shadowOpacity: 0.4, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  newChatPillText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  headerSpacer: { flex: 1 },
  headerPill: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, borderRadius: 24, overflow: 'hidden', backgroundColor: '#29292D', borderWidth: 1, borderColor: '#45454B' },
  headerPillGlass: { backgroundColor: 'transparent', borderColor: 'rgba(255,255,255,0.12)' },
  composerCard: { borderRadius: 26, borderWidth: 1, borderColor: '#3A3A40', backgroundColor: '#1C1C1F', paddingHorizontal: 12, paddingTop: 12, paddingBottom: 9 },
  composerInput: { color: '#FAFAFA', fontSize: 17, lineHeight: 22, minHeight: 26, maxHeight: 132, paddingTop: 2, paddingBottom: 2, paddingHorizontal: 6, textAlignVertical: 'top' },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  headerActionsIOS: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9 },
  composerGlass: { backgroundColor: 'transparent', borderColor: 'rgba(255,255,255,0.14)', shadowOpacity: 0 },
  modeWrap: { marginLeft: 10, justifyContent: 'center' },
  previewButtonWrap: { margin: 12, alignItems: 'center' },
  previewCard: { marginHorizontal: 16, marginBottom: 10, borderRadius: 22, backgroundColor: '#18181B', borderWidth: 1, borderColor: '#2E2E33', overflow: 'hidden' },
  previewTop: { padding: 14, gap: 6 },
  previewStatus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#A78BFA' },
  previewStatusText: { color: '#A78BFA', fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  previewTitle: { color: '#FAFAFA', fontSize: 16, fontWeight: '600' },
  previewDescription: { color: '#A1A1AA', fontSize: 13, lineHeight: 18 },
  previewImage: { width: '100%', aspectRatio: 16 / 10, backgroundColor: '#0F0F12' },
  previewButton: { margin: 12, height: 44, borderRadius: 22, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center' },
  previewButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  safe: { flex: 1, backgroundColor: '#09090B' },
  boot: { flex: 1, backgroundColor: '#09090B', alignItems: 'center', justifyContent: 'center', gap: 14 },
  bootText: { color: '#A1A1AA', fontSize: 14 },
  header: { height: 72, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#09090B' },
  headerGlassButton: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 28, backgroundColor: '#29292D', borderWidth: 1, borderColor: '#55555B', shadowColor: '#FFFFFF', shadowOpacity: 0.10, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 5 },
  menuGlyph: { color: '#F4F4F5', fontSize: 23, lineHeight: 27 },
  headerActions: { minWidth: 104, height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingHorizontal: 8, borderRadius: 28, backgroundColor: '#29292D', borderWidth: 1, borderColor: '#55555B', shadowColor: '#FFFFFF', shadowOpacity: 0.10, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 5 },
  headerActionButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  newChatGlyph: { color: '#F4F4F5', fontSize: 27, fontWeight: '500' },
  moreGlyph: { color: '#F4F4F5', fontSize: 19, letterSpacing: 2, fontWeight: '800' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandLogo: { width: 29, height: 29, borderRadius: 9 }, brandName: { color: '#FAFAFA', fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  menu: { position: 'absolute', zIndex: 10, top: 76, left: 12, width: 260, backgroundColor: '#202024', borderWidth: 1, borderColor: '#45454D', borderRadius: 22, padding: 12 }, menuItem: { padding: 13 }, menuItemText: { color: '#FAFAFA', fontSize: 15, fontWeight: '600' }, menuDivider: { height: 1, backgroundColor: '#3F3F46', marginVertical: 5 }, menuHint: { color: '#A1A1AA', fontSize: 12, lineHeight: 18, padding: 8 }, menuVersion: { color: '#71717A', fontSize: 11, padding: 8 },
  content: { flex: 1 }, welcome: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 28 }, heroLogo: { width: 76, height: 76, borderRadius: 23, alignSelf: 'center', marginBottom: 25, shadowColor: '#8B5CF6', shadowOpacity: 0.22, shadowRadius: 20, shadowOffset: { width: 0, height: 7 } }, title: { color: '#FAFAFA', fontSize: 29, fontWeight: '700', letterSpacing: -1, textAlign: 'center' }, subtitle: { color: '#A1A1AA', fontSize: 15, lineHeight: 23, textAlign: 'center', marginTop: 10, marginBottom: 30, paddingHorizontal: 8 },
  suggestions: { gap: 10 }, suggestion: { minHeight: 56, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: '#383842', backgroundColor: '#1B1B22', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 }, suggestionText: { color: '#D4D4D8', fontSize: 13, flex: 1 }, suggestionArrow: { color: '#A78BFA', fontSize: 18, marginLeft: 10 },
  messageList: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 18, gap: 20 }, messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, userRow: { justifyContent: 'flex-end' }, assistantRow: { justifyContent: 'flex-start' }, avatar: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', marginTop: 2 }, avatarLogo: { width: 28, height: 28, borderRadius: 10, marginTop: 2 }, bubble: { maxWidth: '86%', paddingHorizontal: 15, paddingVertical: 12, borderRadius: 18 }, userBubble: { backgroundColor: '#29252F', borderBottomRightRadius: 6 }, assistantBubble: { backgroundColor: '#151518', borderBottomLeftRadius: 6 }, messageText: { color: '#F4F4F5', fontSize: 15, lineHeight: 23 }, typing: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 2, paddingTop: 12 }, typingText: { color: '#A1A1AA', fontSize: 13 },
  composerWrap: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 12 : 16, backgroundColor: 'transparent' },
  composer: { minHeight: 66, flexDirection: 'row', alignItems: 'center', backgroundColor: '#252528', borderWidth: 1, borderColor: '#45454A', borderRadius: 34, paddingHorizontal: 10, paddingVertical: 9, shadowColor: '#FFFFFF', shadowOpacity: 0.07, shadowRadius: 18, shadowOffset: { width: 0, height: 2 }, elevation: 5 },
  composerExpanded: { minHeight: 154, alignItems: 'stretch', flexDirection: 'column', borderRadius: 28, paddingHorizontal: 15, paddingTop: 15, paddingBottom: 11 },
  input: { flex: 1, color: '#FAFAFA', fontSize: 17, lineHeight: 24, padding: 0, textAlignVertical: 'top' },
  inputCollapsed: { minHeight: 42, maxHeight: 42, paddingHorizontal: 10, textAlignVertical: 'center' },
  inputExpanded: { width: '100%', minHeight: 76, maxHeight: 150, paddingHorizontal: 2 },
  composerFooter: { width: '100%', flexDirection: 'row', alignItems: 'center', marginTop: 9 },
  composerFooterCollapsed: { marginTop: 0, width: 'auto', gap: 7 },
  composerPlus: { width: 44, height: 44, borderRadius: 23, borderWidth: 1, borderColor: '#4C4C52', alignItems: 'center', justifyContent: 'center', backgroundColor: '#303034' },
  composerPlusGlyph: { color: '#F4F4F5', fontSize: 29, lineHeight: 32, fontWeight: '300' },
  composerSpacer: { flex: 1 },
  thinkingPill: { minWidth: 112, height: 42, paddingHorizontal: 18, borderRadius: 24, borderWidth: 1, borderColor: '#4C4C52', alignItems: 'center', justifyContent: 'center', backgroundColor: '#303034', marginLeft: 10 },
  thinkingText: { color: '#F4F4F5', fontSize: 14, fontWeight: '600' },
  sendButton: { width: 44, height: 44, borderRadius: 23, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { backgroundColor: '#55555A' },
  sendGlyph: { color: '#111114', fontSize: 27, fontWeight: '600', lineHeight: 30 },
});

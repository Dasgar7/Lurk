import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Dimensions,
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
  Share,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import { SymbolView } from 'expo-symbols';
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { getApps, initializeApp } from 'firebase/app';
import { getAuth, initializeAuth, onAuthStateChanged, GoogleAuthProvider, signInWithCredential, signOut as firebaseSignOut, type User } from 'firebase/auth';
// Firebase exposes this persistence adapter through its React Native runtime entry.
// @ts-ignore - RN-only export resolved by Metro for native builds.
import { getReactNativePersistence } from 'firebase/auth';

type ProjectPreview = { name: string; summary: string; projectType: string; fileCount: number; previewUrl?: string; screenshotUri?: string };
type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; project?: ProjectPreview };
const API = 'https://lurk-backend-od55.onrender.com';
const TOKEN_KEY = 'lurk.native.api-token.v1';
const CHAT_KEY = 'lurk.native.chat.v1';
const DRAWER_WIDTH = Dimensions.get('window').width;
const firebaseConfig = { apiKey: 'AIzaSyB3x-c4R9AfJk43q6RviUnBn7nagLLvWZQ', authDomain: 'jovial-paratext-slsxp.firebaseapp.com', projectId: 'jovial-paratext-slsxp', storageBucket: 'jovial-paratext-slsxp.firebasestorage.app', messagingSenderId: '139560202933', appId: '1:139560202933:ios:ff3f365a53be7df70b44fc' };
const firebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const firebaseAuth = (() => { try { return initializeAuth(firebaseApp, { persistence: getReactNativePersistence(AsyncStorage) }); } catch { return getAuth(firebaseApp); } })();
GoogleSignin.configure({ webClientId: '139560202933-3glvdpj48vivhqo0p4ouor6m10tn30r6.apps.googleusercontent.com' });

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
  const [account, setAccount] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [privateChat, setPrivateChat] = useState(false);
  const drawerX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const drawerOpacity = useRef(new Animated.Value(0)).current;
  const normalMessages = useRef<Message[]>([]);
  const [status, setStatus] = useState('');
  const [processSteps, setProcessSteps] = useState<string[]>([]);
  const listRef = useRef<FlatList<Message>>(null);

  const openDrawer = useCallback(() => {
    setMenuOpen(true);
    Animated.parallel([
      Animated.spring(drawerX, { toValue: 0, damping: 28, stiffness: 260, mass: 0.9, useNativeDriver: true }),
      Animated.timing(drawerOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
  }, [drawerX, drawerOpacity]);

  const closeDrawer = useCallback(() => {
    Animated.parallel([
      Animated.spring(drawerX, { toValue: -DRAWER_WIDTH, damping: 30, stiffness: 280, mass: 0.9, useNativeDriver: true }),
      Animated.timing(drawerOpacity, { toValue: 0, duration: 160, useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) setMenuOpen(false); });
  }, [drawerX, drawerOpacity]);

  const drawerPan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderMove: (_, g) => { drawerX.setValue(Math.max(-DRAWER_WIDTH, Math.min(0, g.dx))); drawerOpacity.setValue(Math.max(0, Math.min(1, 1 + g.dx / DRAWER_WIDTH))); },
    onPanResponderRelease: (_, g) => { if (g.dx < -DRAWER_WIDTH * 0.22 || g.vx < -0.45) closeDrawer(); else openDrawer(); },
    onPanResponderTerminate: () => openDrawer(),
  })).current;

  const edgePan = useRef(PanResponder.create({
    // Do not claim touches at the edge: wait until a deliberate rightward
    // horizontal drag is detected so vertical chat scrolling remains native.
    onStartShouldSetPanResponder: () => false,
    onStartShouldSetPanResponderCapture: () => false,
    onMoveShouldSetPanResponder: (_, g) => g.dx > 9 && Math.abs(g.dx) > Math.abs(g.dy) * 1.25,
    onMoveShouldSetPanResponderCapture: (_, g) => g.dx > 9 && Math.abs(g.dx) > Math.abs(g.dy) * 1.25,
    onPanResponderMove: (_, g) => { drawerX.setValue(Math.max(-DRAWER_WIDTH, Math.min(0, -DRAWER_WIDTH + g.dx))); drawerOpacity.setValue(Math.max(0, Math.min(1, g.dx / DRAWER_WIDTH))); },
    onPanResponderRelease: (_, g) => { if (g.dx > DRAWER_WIDTH * 0.22 || g.vx > 0.45) openDrawer(); else closeDrawer(); },
    onPanResponderTerminate: () => closeDrawer(),
  })).current;

  useEffect(() => onAuthStateChanged(firebaseAuth, setAccount), []);

  const signInGoogle = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const result = await GoogleSignin.signIn();
      if (!isSuccessResponse(result)) return;
      const idToken = result.data.idToken;
      if (!idToken) throw new Error('Google did not return an ID token. Check the Firebase Google provider configuration.');
      const credential = GoogleAuthProvider.credential(idToken);
      const signedIn = await signInWithCredential(firebaseAuth, credential);
      const firebaseIdToken = await signedIn.user.getIdToken();
      const sessionResponse = await fetch(`${API}/api/auth/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: firebaseIdToken }) });
      if (!sessionResponse.ok) { const sessionError = await sessionResponse.json().catch(() => ({})); throw new Error(sessionError.error || 'Lurk could not create your account session.'); }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert('Google sign-in failed', error instanceof Error ? error.message : 'Please try again.');
    } finally { setAuthBusy(false); }
  }, [authBusy]);

  const signOut = useCallback(async () => {
    try { await firebaseSignOut(firebaseAuth); await GoogleSignin.signOut(); await fetch(`${API}/api/auth/logout`, { method: 'POST' }).catch(() => undefined); }
    catch (error) { Alert.alert('Could not sign out', error instanceof Error ? error.message : 'Please try again.'); }
  }, []);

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
    if (!booting && !privateChat) AsyncStorage.setItem(CHAT_KEY, JSON.stringify(messages)).catch(() => undefined);
  }, [messages, booting, privateChat]);

  const newChat = useCallback(async () => {
    await Haptics.selectionAsync();
    setMessages([]);
    setDraft('');
    setStatus('');
    setPrivateChat(false);
    closeDrawer();
  }, [closeDrawer]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || busy || !token) return;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMessage: Message = { id: `${Date.now()}-u`, role: 'user', content: text, createdAt: Date.now() };
    const next = [...messages, userMessage];
    setMessages(next);
    setDraft('');
    setProcessSteps([]);
    setBusy(true);
    setStatus('Thinking');
    try {
      const started = await api<{ jobId?: string; intent?: string; reply?: string }>('/api/agent/chat', token, {
        method: 'POST', body: JSON.stringify({ message: text, history: messages.slice(-16).map(({ role, content }) => ({ role, content })) }),
      });
      let jobId = started.jobId;
      let isBuild = started.intent === 'build';
      if (isBuild) {
        setStatus('Planning your website');
        setProcessSteps(['Understanding your request']);
        const generation = await api<{ jobId?: string; reply?: string }>('/api/agent/generate', token, {
          method: 'POST', body: JSON.stringify({ prompt: text }),
        });
        jobId = generation.jobId;
        if (!jobId) throw new Error(generation.reply || 'Lurk could not start the website build.');
      }
      if (!jobId) {
        const reply = started.reply || 'I’m ready.';
        setMessages(current => [...current, { id: `${Date.now()}-a`, role: 'assistant', content: reply, createdAt: Date.now() }]);
        return;
      }
      let cursor = 0;
      let answer = '';
      let project: ProjectPreview | undefined;
      let complete = false;
      const startedAt = Date.now();
      while (!complete && Date.now() - startedAt < 240000) {
        const result = await api<{ events?: Array<Record<string, any>>; next?: number; done?: boolean }>(`/api/agent/jobs/${jobId}?after=${cursor}`, token);
        cursor = result.next ?? cursor;
        for (const event of result.events || []) {
          if (event.type === 'status' && typeof event.message === 'string') {
            setStatus(event.message);
            setProcessSteps(current => [...current.slice(-7), event.message as string]);
          }
          if (event.type === 'progress') setStatus(event.phase === 'waiting' ? 'Thinking' : 'Working');
          if (event.type === 'tool') {
            const screenshot = typeof event.detail?.screenshot === 'string' ? event.detail.screenshot : undefined;
            const mimeType = typeof event.detail?.mimeType === 'string' ? event.detail.mimeType : 'image/png';
            if (screenshot) {
              const screenshotUri = screenshot.startsWith('data:') ? screenshot : `data:${mimeType};base64,${screenshot}`;
              project = { ...(project || { name: 'New website', summary: 'Generated website project', projectType: 'Website', fileCount: 0 }), screenshotUri };
            }
            const label = typeof event.detail?.message === 'string' ? event.detail.message : `${event.tool?.type || 'Tool'} ${event.status || ''}`;
            setProcessSteps(current => [...current.slice(-7), label]);
            setStatus(label);
          }
          if (event.type === 'result' && event.data) {
            const data = event.data as Record<string, any>;
            answer = typeof data.reply === 'string' ? data.reply : (typeof data.summary === 'string' ? data.summary : 'Your project files have been generated.');
            if (isBuild) project = {
              name: String(data.projectName || 'New website'),
              summary: String(data.summary || 'Generated website project'),
              projectType: String(data.projectType || data.kind || 'Website'),
              fileCount: Array.isArray(data.files) ? data.files.length : 0,
              ...(typeof data.previewUrl === 'string' ? { previewUrl: data.previewUrl } : {}),
              ...(project?.screenshotUri ? { screenshotUri: project.screenshotUri } : {}),
            };
          }
          if (event.type === 'error') throw new Error(event.message || 'Lurk could not complete that response.');
        }
        complete = Boolean(result.done);
        if (!complete) await new Promise(resolve => setTimeout(resolve, 1100));
      }
      if (!complete) throw new Error('This response is taking longer than expected. Please try again.');
      setMessages(current => [...current, { id: `${Date.now()}-a`, role: 'assistant', content: answer || 'I couldn’t produce a response. Please try again.', createdAt: Date.now(), ...(project ? { project } : {}) }]);
      setStatus('');
    } catch (error) {
      setMessages(current => [...current, { id: `${Date.now()}-e`, role: 'assistant', content: error instanceof Error ? error.message : 'Something went wrong. Please try again.', createdAt: Date.now() }]);
      setStatus('');
      setProcessSteps([]);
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
        <Pressable onPress={openDrawer} style={({ pressed }) => [styles.headerButton, pressed && styles.headerPressed]} accessibilityLabel="Open chats sidebar">
          <View style={styles.twoLineIcon}><View style={styles.twoLineTop}/><View style={styles.twoLineBottom}/></View>
        </Pressable>
        <View style={styles.brand}><View style={styles.brandMark}><Text style={styles.brandMarkText}>L</Text></View><Text style={styles.brandName}>Lurk</Text></View>
        <Pressable onPress={() => { if (!privateChat) { normalMessages.current = messages; setMessages([]); setDraft(''); setPrivateChat(true); } else { setPrivateChat(false); setMessages(normalMessages.current); } }} style={({ pressed }) => [styles.privateButton, privateChat && styles.privateButtonActive, pressed && styles.headerPressed]} accessibilityLabel="Toggle private chat">
          <SymbolView name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }} tintColor={privateChat ? '#FFFFFF' : '#D5D5DC'} size={14} />
          <Text style={[styles.privateButtonText, privateChat && styles.privateButtonTextActive]}>Private</Text>
        </Pressable>
      </View>
      {menuOpen && <View style={[StyleSheet.absoluteFill, styles.drawerLayer]} pointerEvents="box-none">
        <Pressable onPress={closeDrawer} style={StyleSheet.absoluteFill}><Animated.View style={[styles.drawerBackdrop, { opacity: drawerOpacity }]} /></Pressable>
        <Animated.View style={[styles.fullDrawer, { transform: [{ translateX: drawerX }] }]} {...drawerPan.panHandlers}>
          <SafeAreaView style={styles.drawerSafe}>
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerTitle}>Chats</Text>
              <Pressable onPress={closeDrawer} style={styles.drawerClose} accessibilityLabel="Close sidebar"><SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor="#E6E6EA" size={18}/></Pressable>
            </View>
            <Pressable onPress={() => { void newChat(); }} style={styles.drawerNewChat}>
              <SymbolView name={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }} tintColor="#F3F3F5" size={18}/><Text style={styles.drawerNewChatText}>New chat</Text>
            </Pressable>
            <View style={styles.accountPanel}>
              {account ? (
                <>
                  <View style={styles.accountAvatar}><Text style={styles.accountAvatarText}>{(account.displayName || account.email || 'L').slice(0, 1).toUpperCase()}</Text></View>
                  <View style={styles.accountDetails}><Text style={styles.accountName} numberOfLines={1}>{account.displayName || 'Lurk account'}</Text><Text style={styles.accountEmail} numberOfLines={1}>{account.email || 'Google account'}</Text></View>
                  <Pressable onPress={() => void signOut()} style={styles.accountAction}><Text style={styles.accountActionText}>Sign out</Text></Pressable>
                </>
              ) : (
                <Pressable disabled={authBusy} onPress={() => void signInGoogle()} style={styles.signInButton}>
                  {authBusy ? <ActivityIndicator size="small" color="#FFFFFF"/> : <SymbolView name={{ ios: 'person.crop.circle', android: 'account_circle', web: 'person' }} tintColor="#FFFFFF" size={18}/>}
                  <Text style={styles.signInButtonText}>{authBusy ? 'Connecting…' : 'Continue with Google'}</Text>
                </Pressable>
              )}
            </View>
            <View style={styles.drawerSection}><Text style={styles.drawerSectionTitle}>Your conversations</Text></View>
            <View style={styles.historyEmpty}>
              <View style={styles.historyIcon}><SymbolView name={{ ios: 'bubble.left.and.bubble.right', android: 'chat', web: 'chat' }} tintColor="#9B9BA5" size={21}/></View>
              <Text style={styles.historyEmptyTitle}>Your web chats aren’t synced yet</Text>
              <Text style={styles.historyEmptyText}>Lurk’s web history is currently stored in that browser. Account-wide chat sync needs to be connected before those conversations can appear here.</Text>
            </View>
            <View style={styles.drawerFooter}><Text style={styles.drawerFooterText}>Lurk · Native iOS</Text></View>
          </SafeAreaView>
        </Animated.View>
      </View>}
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
              <View style={[styles.messageContent, item.role === 'user' && styles.userMessageBubble]}>
                <Text style={[styles.messageText, item.role === 'user' && styles.userMessageText]}>{item.content}</Text>
                {item.project && <View style={styles.projectCard}>
                  <View style={styles.projectThumbnail}>
                    {item.project.screenshotUri ? <Image source={{ uri: item.project.screenshotUri }} style={styles.projectScreenshot} resizeMode="cover" /> : <View style={styles.projectThumbnailFallback}><SymbolView name={{ ios: 'globe', android: 'language', web: 'language' }} tintColor="#C8B7FF" size={34}/><Text style={styles.projectThumbnailLabel}>GENERATING PREVIEW</Text></View>}
                  </View>
                  <View style={styles.projectCardBody}>
                    <Text style={styles.projectName}>{item.project.name}</Text>
                    <Text style={styles.projectSummary} numberOfLines={2}>{item.project.summary}</Text>
                    <View style={styles.projectMeta}><Text style={styles.projectMetaText}>{item.project.projectType} · {item.project.fileCount} files</Text><Text style={styles.projectMetaText}>{item.project.screenshotUri ? 'Screenshot captured' : 'Preview processing'}</Text></View>
                    <View style={styles.projectActions}>
                      <Pressable onPress={() => void Share.share({ message: `${item.project!.name} — ${item.project!.summary}${item.project!.previewUrl ? ` ${item.project!.previewUrl}` : ''}` })} style={styles.projectAction}><SymbolView name={{ ios: 'square.and.arrow.up', android: 'share', web: 'share' }} tintColor="#E8E4F3" size={16}/><Text style={styles.projectActionText}>Share</Text></Pressable>
                      {item.project.previewUrl ? <Pressable onPress={() => void Linking.openURL(item.project!.previewUrl!)} style={styles.projectAction}><SymbolView name={{ ios: 'arrow.up.right.square', android: 'open_in_new', web: 'open_in_new' }} tintColor="#E8E4F3" size={16}/><Text style={styles.projectActionText}>Open website</Text></Pressable> : <View style={[styles.projectAction, styles.projectActionDisabled]}><SymbolView name={{ ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' }} tintColor="#77727F" size={16}/><Text style={styles.projectActionDisabledText}>Live link not provided</Text></View>}
                    </View>
                  </View>
                </View>}
              </View>
            </View>
          )} ListFooterComponent={busy ? <View style={styles.processing}><View style={styles.typing}><View style={styles.avatar}><Text style={styles.avatarText}>L</Text></View><ActivityIndicator size="small" color="#A78BFA"/><Text style={styles.typingText}>{status || 'Thinking'}</Text></View>{processSteps.slice(-4).map((step, index) => <View key={`${index}-${step}`} style={styles.processStep}><SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' }} tintColor="#8D83A8" size={13}/><Text style={styles.processStepText} numberOfLines={2}>{step}</Text></View>)}</View> : undefined} />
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
      {!menuOpen && <View style={styles.edgeGesture} {...edgePan.panHandlers} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#09090B' },
  boot: { flex: 1, backgroundColor: '#09090B', alignItems: 'center', justifyContent: 'center', gap: 14 },
  bootText: { color: '#A1A1AA', fontSize: 14 },
  header: { height: 62, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#09090B' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 21, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.085)' },
  headerButtonBlur: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: 21, overflow: 'hidden' },
  headerPressed: { opacity: 0.72 },
  twoLineIcon: { width: 21, height: 16, justifyContent: 'space-between', paddingVertical: 2 },
  twoLineTop: { width: 20, height: 1.7, borderRadius: 2, backgroundColor: '#E9E9ED' },
  twoLineBottom: { width: 14, height: 1.7, borderRadius: 2, backgroundColor: '#E9E9ED' },
  privateButton: { height: 38, paddingHorizontal: 13, borderRadius: 19, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' },
  privateButtonActive: { backgroundColor: '#6550A6', borderColor: 'rgba(255,255,255,0.20)' },
  privateButtonText: { color: '#D5D5DC', fontSize: 12, fontWeight: '600' },
  privateButtonTextActive: { color: '#FFFFFF' },
  drawerLayer: { zIndex: 50, elevation: 50 },
  drawerBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.56)' },
  fullDrawer: { position: 'absolute', top: 0, bottom: 0, left: 0, width: DRAWER_WIDTH, backgroundColor: '#101013', zIndex: 2, elevation: 2 },
  drawerSafe: { flex: 1, paddingHorizontal: 22, paddingTop: 10 },
  drawerHeader: { height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  drawerTitle: { color: '#F5F5F7', fontSize: 23, fontWeight: '600', letterSpacing: -0.5 },
  drawerClose: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  drawerNewChat: { height: 52, marginTop: 15, paddingHorizontal: 15, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.075)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)' },
  drawerNewChatText: { color: '#F1F1F4', fontSize: 15, fontWeight: '500' },
  accountPanel: { minHeight: 64, marginTop: 17, padding: 10, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center' },
  accountAvatarText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  accountDetails: { flex: 1, minWidth: 0 },
  accountName: { color: '#F1F1F4', fontSize: 13, fontWeight: '600' },
  accountEmail: { color: '#92929C', fontSize: 11, marginTop: 3 },
  accountAction: { paddingHorizontal: 8, paddingVertical: 7 },
  accountActionText: { color: '#B7A5EA', fontSize: 11, fontWeight: '600' },
  signInButton: { flex: 1, minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  signInButtonText: { color: '#F4F4F6', fontSize: 13, fontWeight: '600' },
  drawerSection: { marginTop: 25, marginBottom: 14 },
  drawerSectionTitle: { color: '#888891', fontSize: 12, fontWeight: '600', letterSpacing: 0.35 },
  historyEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, paddingBottom: 70 },
  historyIcon: { width: 54, height: 54, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.055)', alignItems: 'center', justifyContent: 'center', marginBottom: 17 },
  historyEmptyTitle: { color: '#E7E7EB', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  historyEmptyText: { color: '#8D8D97', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 9 },
  drawerFooter: { paddingVertical: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.07)' },
  drawerFooterText: { color: '#696972', fontSize: 11 },
  edgeGesture: { position: 'absolute', left: 0, top: 70, bottom: 0, width: 28, zIndex: 60, elevation: 60 },
  controlPressed: { opacity: 0.68, transform: [{ scale: 0.94 }] },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandMark: { width: 27, height: 27, borderRadius: 9, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center' }, brandMarkText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' }, brandName: { color: '#F7F7F8', fontSize: 18, fontWeight: '600', letterSpacing: -0.45 }, nativeTag: { color: '#A99AD2', fontSize: 9, fontWeight: '700', letterSpacing: 1.05, marginLeft: 2 },
  menu: { position: 'absolute', zIndex: 10, top: 64, left: 12, width: 260, backgroundColor: '#202024', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 20, padding: 12, shadowColor: '#000', shadowOpacity: 0.24, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } }, menuItem: { padding: 13, borderRadius: 12 }, menuItemText: { color: '#F5F5F7', fontSize: 15, fontWeight: '500' }, menuDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.09)', marginVertical: 5 }, menuHint: { color: '#A1A1AA', fontSize: 12, lineHeight: 18, padding: 8 }, menuVersion: { color: '#77777F', fontSize: 11, padding: 8 },
  content: { flex: 1 }, welcome: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 28 }, heroMark: { width: 58, height: 58, borderRadius: 19, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 24 }, heroMarkText: { color: '#FFFFFF', fontSize: 36, fontWeight: '800' }, title: { color: '#F7F7F8', fontSize: 28, fontWeight: '600', letterSpacing: -0.95, textAlign: 'center' }, subtitle: { color: '#A0A0A8', fontSize: 15, lineHeight: 23, textAlign: 'center', marginTop: 10, marginBottom: 30, paddingHorizontal: 8 },
  suggestions: { gap: 9 }, suggestion: { minHeight: 54, paddingHorizontal: 16, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.075)', backgroundColor: 'rgba(255,255,255,0.035)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, suggestionText: { color: '#D5D5DA', fontSize: 13, flex: 1 }, suggestionArrow: { color: '#A99AD2', fontSize: 17, marginLeft: 10 },
  messageList: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 18, gap: 20 }, messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, userRow: { justifyContent: 'flex-end' }, assistantRow: { justifyContent: 'flex-start' }, avatar: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#7650D8', alignItems: 'center', justifyContent: 'center', marginTop: 2 }, avatarText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' }, messageContent: { maxWidth: '100%', flexShrink: 1, paddingHorizontal: 0, paddingVertical: 0 }, userMessageBubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderTopRightRadius: 6, backgroundColor: '#25232B', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' }, messageText: { color: '#F2F2F4', fontSize: 15, lineHeight: 23 }, userMessageText: { textAlign: 'left' }, typing: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 2, paddingTop: 12 }, typingText: { color: '#A1A1AA', fontSize: 13 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 8 : 14 }, composerBlur: { borderRadius: 25, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.13)', backgroundColor: 'rgba(31,31,36,0.74)' }, composer: { backgroundColor: 'rgba(28,28,32,0.48)', borderRadius: 25, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 10 }, input: { color: '#F7F7F8', fontSize: 16, lineHeight: 23, minHeight: 34, maxHeight: 140, padding: 0, textAlignVertical: 'top' }, composerFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }, composerHint: { color: '#777780', fontSize: 10, flex: 1 }, sendButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' }, sendPressed: { opacity: 0.78, transform: [{ scale: 0.93 }] }, sendDisabled: { backgroundColor: '#F4F4F5', opacity: 0.48 },
  processing: { gap: 7, paddingTop: 8 }, processStep: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 39 }, processStepText: { color: '#92909A', fontSize: 11, flex: 1 },
  projectCard: { marginTop: 13, borderRadius: 19, overflow: 'hidden', backgroundColor: '#1C1B20', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.13)' }, projectThumbnail: { height: 172, backgroundColor: '#25212F', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, projectScreenshot: { width: '100%', height: '100%' }, projectThumbnailFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 9 }, projectThumbnailLabel: { color: '#AFA4C9', fontSize: 9, letterSpacing: 1.6, fontWeight: '700' }, projectCardBody: { padding: 14 }, projectName: { color: '#F4F2F8', fontSize: 16, fontWeight: '700' }, projectSummary: { color: '#A7A3AE', fontSize: 12, lineHeight: 18, marginTop: 4 }, projectMeta: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }, projectMetaText: { color: '#85808E', fontSize: 10 }, projectActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }, projectAction: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' }, projectActionText: { color: '#E8E4F3', fontSize: 12, fontWeight: '600' }, projectActionDisabled: { opacity: 0.6 }, projectActionDisabledText: { color: '#918B9B', fontSize: 11 },
});

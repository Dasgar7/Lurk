import React from 'react';
import { Platform, Pressable, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Host, Button, Menu } from '@expo/ui/swift-ui';
import { buttonStyle, controlSize, labelStyle, tint, disabled as disabledMod } from '@expo/ui/swift-ui/modifiers';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';

const isIOS = Platform.OS === 'ios';
const glass = isIOS && (() => { try { return isLiquidGlassAvailable(); } catch { return false; } })();
const tap = () => { Haptics.selectionAsync().catch(() => {}); };

type Fallback = { style?: StyleProp<ViewStyle>; glyph: string; glyphStyle?: StyleProp<TextStyle> };

/** Native SwiftUI icon button (Liquid Glass on iOS 26+, bordered on older iOS). */
export function GlassIconButton({ systemImage, label, onPress, prominent, accent = '#7C3AED', isDisabled, size = 'large', plain, fallback }: {
  systemImage: string; label: string; onPress: () => void; prominent?: boolean; accent?: string; isDisabled?: boolean;
  size?: 'small' | 'regular' | 'large'; plain?: boolean; fallback: Fallback;
}) {
  if (!isIOS) {
    return <Pressable onPress={onPress} disabled={isDisabled} style={fallback.style} accessibilityLabel={label}><Text style={fallback.glyphStyle}>{fallback.glyph}</Text></Pressable>;
  }
  const style = plain ? 'borderless' : prominent ? (glass ? 'glassProminent' : 'borderedProminent') : (glass ? 'glass' : 'bordered');
  return (
    <Host matchContents colorScheme="dark">
      <Button
        systemImage={systemImage as any}
        label={label}
        onPress={() => { tap(); onPress(); }}
        modifiers={[buttonStyle(style), labelStyle('iconOnly'), controlSize(size), ...(prominent ? [tint(accent)] : [tint('#FFFFFF')]), ...(isDisabled ? [disabledMod(true)] : [])]}
      />
    </Host>
  );
}

/** Native SwiftUI text button (e.g. "Open live preview"). */
export function GlassTextButton({ label, systemImage, onPress, accent = '#7C3AED', fallback }: {
  label: string; systemImage?: string; onPress: () => void; accent?: string; fallback: Fallback;
}) {
  if (!isIOS) {
    return <Pressable onPress={onPress} style={fallback.style} accessibilityLabel={label}><Text style={fallback.glyphStyle}>{fallback.glyph}</Text></Pressable>;
  }
  return (
    <Host matchContents colorScheme="dark">
      <Button systemImage={systemImage as any} label={label} onPress={() => { tap(); onPress(); }}
        modifiers={[buttonStyle(glass ? 'glassProminent' : 'borderedProminent'), controlSize('large'), tint(accent)]} />
    </Host>
  );
}

/** Native iOS pull-down menu behind a glass "•••" button. */
export function GlassMenu({ items, plain, fallback }: {
  items: { label: string; systemImage: string; onPress: () => void; destructive?: boolean }[]; plain?: boolean; fallback: Fallback & { onPress: () => void };
}) {
  if (!isIOS) {
    return <Pressable onPress={fallback.onPress} style={fallback.style} accessibilityLabel="More options"><Text style={fallback.glyphStyle}>{fallback.glyph}</Text></Pressable>;
  }
  return (
    <Host matchContents colorScheme="dark">
      <Menu label="More options" systemImage="ellipsis" modifiers={[buttonStyle(plain ? 'borderless' : glass ? 'glass' : 'bordered'), labelStyle('iconOnly'), controlSize('large'), tint('#FFFFFF')]}>
        {items.map(item => (
          <Button key={item.label} label={item.label} systemImage={item.systemImage as any} role={item.destructive ? 'destructive' : 'default'} onPress={() => { tap(); item.onPress(); }} />
        ))}
      </Menu>
    </Host>
  );
}

/** Message bar surface: real Liquid Glass on iOS 26+, existing soft style elsewhere. */
export function GlassSurface({ style, glassStyle, children }: { style: StyleProp<ViewStyle>; glassStyle?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  if (glass) return <GlassView glassEffectStyle="regular" colorScheme="dark" style={[style, glassStyle]}>{children}</GlassView>;
  return <View style={style}>{children}</View>;
}

export type ChatMode = 'thinking' | 'fast';
const MODE_LABEL: Record<ChatMode, string> = { thinking: 'Thinking', fast: 'Fast' };
const MODE_ICON: Record<ChatMode, string> = { thinking: 'brain', fast: 'bolt' };

/** Native mode picker pill (Thinking / Fast) in the message bar. */
export function ModeMenu({ mode, onChange, busyLabel, fallback }: {
  mode: ChatMode; onChange: (m: ChatMode) => void; busyLabel?: string; fallback: { style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> };
}) {
  const label = busyLabel || MODE_LABEL[mode];
  if (!isIOS) {
    return <Pressable onPress={() => onChange(mode === 'thinking' ? 'fast' : 'thinking')} style={fallback.style} accessibilityLabel="Change mode"><Text style={fallback.textStyle}>{label}</Text></Pressable>;
  }
  return (
    <Host matchContents colorScheme="dark">
      <Menu label={label} systemImage={MODE_ICON[mode]} modifiers={[buttonStyle(glass ? 'glass' : 'bordered'), controlSize('regular'), tint('#FFFFFF')]}>
        {(['thinking', 'fast'] as ChatMode[]).map(m => (
          <Button key={m} label={MODE_LABEL[m] + (m === mode ? '  ✓' : '')} systemImage={MODE_ICON[m] as any} onPress={() => { tap(); onChange(m); }} />
        ))}
      </Menu>
    </Host>
  );
}

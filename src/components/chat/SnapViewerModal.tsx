import React, { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  TextInput,
} from 'react-native';
import { ChatMessage } from '../../types';
import { SnapFlameIcon, LockShieldIcon, SendArrowIcon } from '../icons/VectorIcons';
import { Palette, Radius, Spacing } from '../../theme/tokens';

interface SnapViewerModalProps {
  snapMessage: ChatMessage | null;
  onCloseAndConsume: (message: ChatMessage) => void;
  onDoubleTapSaveToVault: (message: ChatMessage) => void;
  onReplyToSnap: (snapMessage: ChatMessage, replyText: string) => void;
}

export const SnapViewerModal: React.FC<SnapViewerModalProps> = ({
  snapMessage,
  onCloseAndConsume,
  onDoubleTapSaveToVault,
  onReplyToSnap,
}) => {
  const lastTapRef = useRef<number>(0);
  const [savedBannerVisible, setSavedBannerVisible] = useState(false);
  const [quickReply, setQuickReply] = useState('');

  if (!snapMessage) return null;

  const handleSurfacePress = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      onDoubleTapSaveToVault(snapMessage);
      setSavedBannerVisible(true);
    }
    lastTapRef.current = now;
  };

  const handleSendQuickReply = () => {
    const trimmed = quickReply.trim();
    if (!trimmed) return;
    onReplyToSnap(snapMessage, trimmed);
    setQuickReply('');
    onCloseAndConsume(snapMessage);
  };

  return (
    <Modal visible animationType="fade" onRequestClose={() => onCloseAndConsume(snapMessage)}>
      <View style={styles.container}>
        <Pressable style={styles.mediaCanvas} onPress={handleSurfacePress}>
          <View style={styles.topBar}>
            <View style={styles.ephemeralBadge}>
              <SnapFlameIcon size={16} color={Palette.snapCoral} />
              <Text style={styles.ephemeralText}>
                Disappears on close · Double-tap to save to personal vault
              </Text>
            </View>
            <Pressable
              onPress={() => onCloseAndConsume(snapMessage)}
              style={styles.closeCircle}
            >
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>

          <View style={styles.snapArtFrame}>
            <SnapFlameIcon size={54} color={Palette.snapCoral} />
            <Text style={styles.snapArtCaption}>
              {snapMessage.content.text || 'Encrypted Disappearing Snap'}
            </Text>
          </View>

          {savedBannerVisible && (
            <View style={styles.savedVaultToast}>
              <LockShieldIcon size={16} color={Palette.onlineEmerald} />
              <Text style={styles.savedVaultToastText}>
                Encrypted copy saved to your personal Media Vault
              </Text>
            </View>
          )}
        </Pressable>

        <View style={styles.snapReplyRow}>
          <TextInput
            style={styles.snapReplyInput}
            placeholder="Reply to this Snap..."
            placeholderTextColor={Palette.textMuted}
            value={quickReply}
            onChangeText={setQuickReply}
          />
          {quickReply.trim().length > 0 && (
            <Pressable onPress={handleSendQuickReply} style={styles.snapReplySendBtn}>
              <SendArrowIcon size={18} color="#07090E" />
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.obsidianBg,
  },
  mediaCanvas: {
    flex: 1,
    justifyContent: 'space-between',
    padding: Spacing.xl,
  },
  topBar: {
    marginTop: 28,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ephemeralBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.glassFillElevated,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    gap: 6,
  },
  ephemeralText: {
    color: Palette.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  closeCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.glassFillElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeText: { color: Palette.textPrimary, fontSize: 22 },
  snapArtFrame: {
    alignSelf: 'center',
    alignItems: 'center',
    padding: 36,
    borderRadius: Radius.lg,
    backgroundColor: Palette.obsidianSurface,
    borderWidth: 1,
    borderColor: Palette.glassHighlightBorder,
  },
  snapArtCaption: {
    color: Palette.textPrimary,
    fontSize: 17,
    fontWeight: '600',
    marginTop: 16,
    textAlign: 'center',
  },
  savedVaultToast: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: Palette.onlineEmerald,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.pill,
    gap: 8,
  },
  savedVaultToastText: {
    color: Palette.onlineEmerald,
    fontSize: 12,
    fontWeight: '600',
  },
  snapReplyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: 28,
    gap: 10,
  },
  snapReplyInput: {
    flex: 1,
    backgroundColor: Palette.glassFillElevated,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.glassHighlightBorder,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: Palette.textPrimary,
    fontSize: 14,
  },
  snapReplySendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Palette.accentCyan,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

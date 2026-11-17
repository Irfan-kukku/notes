import React, { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  ChatMessage,
  QuotedReplyMetadata,
  ReactionIconId,
  StickmanPose,
} from '../types';
import {
  ChevronLeftIcon,
  SearchVectorIcon,
  MoreVerticalIcon,
  LockShieldIcon,
} from '../components/icons/VectorIcons';
import { StickmanStage } from '../components/stickman/StickmanStage';
import { GlassComposer } from '../components/chat/GlassComposer';
import { MessageBubble } from '../components/chat/MessageBubble';
import { MessageContextSheet } from '../components/chat/MessageContextSheet';
import { SnapViewerModal } from '../components/chat/SnapViewerModal';
import { CameraFilterModal } from '../components/camera/CameraFilterModal';
import { VaultStorage } from '../security/VaultStorage';
import { Palette, Radius, Spacing } from '../theme/tokens';
import { MessagingService } from '../services/MessagingService';
import { FirebaseClient } from '../services/FirebaseClient';
import { SignalE2EEEngine } from '../crypto/SignalE2EEEngine';

interface MessengerScreenProps {
  roomId: string;
  vaultMasterKey: Buffer;
  onLockBackToNotes: () => void;
  onOpenMediaVault: () => void;
}

export const MessengerScreen: React.FC<MessengerScreenProps> = ({
  roomId,
  vaultMasterKey,
  onLockBackToNotes,
  onOpenMediaVault,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [localPose, setLocalPose] = useState<StickmanPose>('idle');
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const signalEngine = useMemo(() => new SignalE2EEEngine(), []);
  const messaging = useMemo(() => new MessagingService(roomId, signalEngine), [roomId, signalEngine]);
  const localUid = FirebaseClient.currentUserId;
  const [peerPose, setPeerPose] = useState<StickmanPose>('idle');
  const [replyingTo, setReplyingTo] = useState<QuotedReplyMetadata | null>(null);
  const [selectedMessageForMenu, setSelectedMessageForMenu] =
    useState<ChatMessage | null>(null);
  const [activeSnapMessage, setActiveSnapMessage] =
    useState<ChatMessage | null>(null);
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [moreMenuVisible, setMoreMenuVisible] = useState(false);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      try {
        if (!roomId) throw new Error('Private pairing is not ready.');
        if (!FirebaseClient.currentUserId) throw new Error('Folio Notes is not signed in on this device.');
        await messaging.preparePrivatePairSession();
        if (cancelled) return;
        setConnectionState('connected');
        setConnectionError(null);
        const unsubscribeMessages = messaging.subscribeToEncryptedMessages(
          (message) => setMessages((prev) => prev.some((m) => m.id === message.id) ? prev : [message, ...prev]),
          (error) => { setConnectionState('error'); setConnectionError(error.message); }
        );
        const unsubscribePresence = FirebaseClient.subscribeToPeerPresence(
          roomId,
          (pose) => setPeerPose(pose),
          (error) => setConnectionError(error.message)
        );
        unsubscribe = () => {
          unsubscribeMessages();
          unsubscribePresence();
          // Mark this device offline when leaving the messenger. This is
          // presence-only metadata; no message content is involved.
          void FirebaseClient.updatePresencePose(roomId, 'offline');
        };
      } catch (error) {
        if (cancelled) return;
        setConnectionState('error');
        setConnectionError(error instanceof Error ? error.message : String(error));
      }
    })();
    return () => { cancelled = true; unsubscribe?.(); };
  }, [messaging, roomId]);

  const sendEncryptedContent = async (content: ChatMessage['content']) => {
    try {
      const recipientId = await FirebaseClient.getPeerUid();
      const id = await messaging.sendEncryptedPayload(recipientId, content);
      setMessages((prev) => [{ id, senderId: localUid ?? '', recipientId, createdAt: content.sentAtClientTimestamp, deliveryStatus: 'sent', snapState: content.kind === 'snap' ? 'unopened' : undefined, content, reactions: {} }, ...prev]);
    } catch (error) {
      setConnectionState('error');
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleSendText = (text: string) => {
    const content = { kind: 'text' as const, text, replyTo: replyingTo || undefined, sentAtClientTimestamp: Date.now() };
    setReplyingTo(null);
    void sendEncryptedContent(content);
  };

  const handleSendVoice = (durationMs: number, waveformPeaks: number[]) => {
    const content = { kind: 'voice' as const, replyTo: replyingTo || undefined, sentAtClientTimestamp: Date.now(), media: { storagePath: `encrypted_media/voice_${Date.now()}.bin`, cipherKeyBase64: '', ivBase64: '', hmacBase64: '', mimeType: 'audio/m4a', byteSize: 32768, durationMs, waveformPeaks } };
    setReplyingTo(null);
    void sendEncryptedContent(content);
  };

  const handleCaptureSnap = (filterId: string, caption: string) => {
    setLocalPose('selfie');
    setTimeout(() => setLocalPose('idle'), 1900);
    const content = { kind: 'snap' as const, text: caption, replyTo: replyingTo || undefined, sentAtClientTimestamp: Date.now() };
    setReplyingTo(null);
    void sendEncryptedContent(content);
  };

  const handleSelectReaction = (
    target: ChatMessage,
    reaction: ReactionIconId
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === target.id
          ? { ...m, reactions: { ...m.reactions, local: reaction } }
          : m
      )
    );
  };

  const handleContextAction = async (
    action: 'reply' | 'copy' | 'save' | 'forward' | 'delete',
    target: ChatMessage
  ) => {
    if (action === 'reply') {
      setReplyingTo({
        messageId: target.id,
        senderId: target.senderId,
        kind: target.content.kind,
        previewText:
          target.content.kind === 'snap'
            ? 'Disappearing Snap'
            : target.content.text || target.content.kind.toUpperCase(),
      });
    } else if (action === 'delete') {
      setMessages((prev) => prev.filter((m) => m.id !== target.id));
    } else if (action === 'save') {
      const dummyBytes = Buffer.from(
        target.content.text || 'Encrypted Saved Media Payload',
        'utf8'
      );
      await VaultStorage.saveMediaToPersonalVault(vaultMasterKey, dummyBytes, {
        id: `vault-${target.id}`,
        sourceMessageId: target.id,
        category: target.content.kind === 'snap' ? 'snaps' : 'documents',
        mimeType: 'application/octet-stream',
        fileName: `${target.content.kind}_${target.id.slice(-4)}.enc`,
        byteSize: dummyBytes.length,
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topHeader}>
          <Pressable
            onPress={onLockBackToNotes}
            style={styles.headerIconButton}
            accessibilityLabel="Lock and return to Notes"
          >
            <ChevronLeftIcon size={22} color={Palette.textPrimary} />
          </Pressable>

          <View style={styles.contactCenter}>
            <View style={styles.contactNameRow}>
              <Text style={styles.contactName}>Ayla</Text>
              <LockShieldIcon size={15} color={Palette.onlineEmerald} />
            </View>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusDot,
                  peerPose !== 'offline' && styles.statusDotOnline,
                ]}
              />
              <Text style={styles.statusLabel}>
                {peerPose === 'typing'
                  ? 'typing...'
                  : peerPose === 'selfie'
                  ? 'capturing snap...'
                  : connectionState === 'connected'
                  ? 'E2EE Connected'
                  : connectionState === 'connecting'
                  ? 'Connecting securely…'
                  : 'Secure connection unavailable'}
              </Text>
            </View>
          </View>

          <View style={styles.headerRightActions}>
            <Pressable
              onPress={() => setMoreMenuVisible(false)}
              style={styles.headerIconButton}
              accessibilityLabel="Search messages"
            >
              <SearchVectorIcon size={19} color={Palette.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => setMoreMenuVisible((v) => !v)}
              style={styles.headerIconButton}
            >
              <MoreVerticalIcon size={19} color={Palette.textPrimary} />
            </Pressable>
          </View>
        </View>

        {connectionError && (
          <View style={styles.connectionError}>
            <Text style={styles.connectionErrorText}>{connectionError}</Text>
          </View>
        )}

        {moreMenuVisible && (
          <View style={styles.moreDropdown}>
            <Pressable
              onPress={() => {
                setMoreMenuVisible(false);
                onOpenMediaVault();
              }}
              style={styles.moreItem}
            >
              <Text style={styles.moreItemText}>Personal Encrypted Media Tab</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setMoreMenuVisible(false);
                setCameraModalVisible(true);
              }}
              style={styles.moreItem}
            >
              <Text style={styles.moreItemText}>Send Disappearing Snap</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setMoreMenuVisible(false);
                onLockBackToNotes();
              }}
              style={styles.moreItem}
            >
              <Text style={[styles.moreItemText, { color: Palette.snapCoral }]}>
                Lock to Notes Decoy Immediately
              </Text>
            </Pressable>
          </View>
        )}

        <StickmanStage localPose={localPose} peerPose={peerPose} />

        <View style={styles.chatBoxFrame}>
          <FlatList
            inverted
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messagesList}
            renderItem={({ item }) => (
              <MessageBubble
                message={item}
                isOutgoing={item.senderId === localUid}
                onLongPress={(m) => setSelectedMessageForMenu(m)}
                onOpenSnap={(m) => setActiveSnapMessage(m)}
              />
            )}
          />

          <GlassComposer
            replyingTo={replyingTo}
            onClearReply={() => setReplyingTo(null)}
            onTypingChanged={(typing) => {
              const pose = typing ? 'typing' : 'idle';
              setLocalPose(pose);
              void FirebaseClient.updatePresencePose(roomId, pose);
            }}
            onSendText={handleSendText}
            onSendVoiceRecording={handleSendVoice}
            onOpenAttachmentMenu={() => setCameraModalVisible(true)}
          />
        </View>

        <MessageContextSheet
          message={selectedMessageForMenu}
          onClose={() => setSelectedMessageForMenu(null)}
          onSelectReaction={handleSelectReaction}
          onAction={handleContextAction}
        />

        <SnapViewerModal
          snapMessage={activeSnapMessage}
          onCloseAndConsume={(msg) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === msg.id ? { ...m, snapState: 'opened' } : m
              )
            );
            setActiveSnapMessage(null);
          }}
          onDoubleTapSaveToVault={async (msg) => {
            const payload = Buffer.from(
              msg.content.text || 'Saved Snap Binary',
              'utf8'
            );
            await VaultStorage.saveMediaToPersonalVault(
              vaultMasterKey,
              payload,
              {
                id: `snap-vault-${msg.id}`,
                sourceMessageId: msg.id,
                category: 'snaps',
                mimeType: 'image/jpeg',
                fileName: `Snap_${msg.id.slice(-4)}.jpg`,
                byteSize: payload.length,
              }
            );
          }}
          onReplyToSnap={(snapMsg, replyText) => {
            const reply: ChatMessage = {
              id: `msg-${Date.now()}`,
              senderId: 'local',
              recipientId: 'peer',
              createdAt: Date.now(),
              deliveryStatus: 'sent',
              content: {
                kind: 'text',
                text: replyText,
                replyTo: {
                  messageId: snapMsg.id,
                  senderId: snapMsg.senderId,
                  kind: 'snap',
                  previewText: 'Disappearing Snap',
                },
                sentAtClientTimestamp: Date.now(),
              },
              reactions: {},
            };
            void sendEncryptedContent(reply.content);
          }}
        />

        <CameraFilterModal
          visible={cameraModalVisible}
          onClose={() => setCameraModalVisible(false)}
          onCaptureSnap={handleCaptureSnap}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.obsidianBg,
  },
  flexOne: { flex: 1 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  headerIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.glassFill,
    borderWidth: 1,
    borderColor: Palette.glassSubtleBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  contactCenter: {
    alignItems: 'center',
  },
  contactNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  contactName: {
    color: Palette.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 5,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.textMuted,
  },
  statusDotOnline: {
    backgroundColor: Palette.onlineEmerald,
  },
  statusLabel: {
    color: Palette.textSecondary,
    fontSize: 11,
  },
  headerRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  connectionError: { marginHorizontal: Spacing.md, marginTop: 8, padding: 10, borderRadius: Radius.md, backgroundColor: 'rgba(244, 63, 94, 0.12)', borderWidth: 1, borderColor: 'rgba(244, 63, 94, 0.28)' },
  connectionErrorText: { color: Palette.dangerRose, fontSize: 11, lineHeight: 16 },

  moreDropdown: {
    position: 'absolute',
    top: 62,
    right: 16,
    backgroundColor: Palette.glassFillElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.glassHighlightBorder,
    zIndex: 100,
    width: 235,
    overflow: 'hidden',
  },
  moreItem: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Palette.glassSubtleBorder,
  },
  moreItemText: {
    color: Palette.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  chatBoxFrame: {
    flex: 1,
    marginHorizontal: 10,
    marginBottom: 6,
    backgroundColor: Palette.obsidianSurface,
    borderRadius: 28,
    borderWidth: 1.2,
    borderColor: Palette.glassHighlightBorder,
    overflow: 'hidden',
  },
  messagesList: {
    paddingVertical: 16,
  },
});

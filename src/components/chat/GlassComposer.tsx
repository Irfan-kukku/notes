import React, { useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  MicVectorIcon,
  PlusVectorIcon,
  SendArrowIcon,
} from '../icons/VectorIcons';
import { QuotedReplyMetadata } from '../../types';
import { Palette, Radius, Spacing } from '../../theme/tokens';

interface GlassComposerProps {
  replyingTo: QuotedReplyMetadata | null;
  onClearReply: () => void;
  onTypingChanged: (isTyping: boolean) => void;
  onSendText: (text: string) => void;
  onSendVoiceRecording: (durationMs: number, waveformPeaks: number[]) => void;
  onOpenAttachmentMenu: () => void;
}

export const GlassComposer: React.FC<GlassComposerProps> = ({
  replyingTo,
  onClearReply,
  onTypingChanged,
  onSendText,
  onSendVoiceRecording,
  onOpenAttachmentMenu,
}) => {
  const [text, setText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTicks, setRecordingTicks] = useState(0);
  const [cancelledBySwipe, setCancelledBySwipe] = useState(false);
  const [livePeaks, setLivePeaks] = useState<number[]>([]);

  const recordIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleChangeText = (value: string) => {
    setText(value);
    onTypingChanged(value.trim().length > 0);

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    typingTimeoutRef.current = setTimeout(() => {
      onTypingChanged(false);
    }, 2200);
  };

  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    onSendText(trimmed);
    setText('');
    onTypingChanged(false);
  };

  const startVoiceRecording = () => {
    setIsRecording(true);
    setCancelledBySwipe(false);
    setRecordingTicks(0);
    setLivePeaks([0.28, 0.5, 0.36, 0.62]);

    recordIntervalRef.current = setInterval(() => {
      setRecordingTicks((current) => current + 1);
      setLivePeaks((previous) => [
        ...previous.slice(-30),
        Number((0.2 + Math.random() * 0.72).toFixed(2)),
      ]);
    }, 250);
  };

  const stopVoiceRecording = (shouldSend: boolean) => {
    if (recordIntervalRef.current) {
      clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }

    if (isRecording && shouldSend && !cancelledBySwipe) {
      const durationMs = Math.max(1000, recordingTicks * 250);
      onSendVoiceRecording(durationMs, livePeaks);
    }

    setIsRecording(false);
    setRecordingTicks(0);
    setLivePeaks([]);
  };

  const micPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => startVoiceRecording(),
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx < -75) {
          setCancelledBySwipe(true);
          stopVoiceRecording(false);
        }
      },
      onPanResponderRelease: () => stopVoiceRecording(true),
      onPanResponderTerminate: () => stopVoiceRecording(false),
    })
  ).current;

  const hasText = text.trim().length > 0;
  const recordingSeconds = Math.floor(recordingTicks / 4);

  return (
    <View style={styles.wrapper}>
      {replyingTo && (
        <View style={styles.replyCard}>
          <View style={styles.replyAccent} />

          <View style={styles.replyTextColumn}>
            <Text style={styles.replyTitle}>Replying</Text>
            <Text style={styles.replyPreview} numberOfLines={1}>
              {replyingTo.previewText}
            </Text>
          </View>

          <Pressable
            onPress={onClearReply}
            style={styles.replyCloseButton}
            accessibilityLabel="Cancel reply"
          >
            <Text style={styles.replyCloseText}>×</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.composerRow}>
        <Pressable
          onPress={onOpenAttachmentMenu}
          style={styles.roundIconButton}
          accessibilityLabel="Add attachment or Snap"
        >
          <PlusVectorIcon size={22} color="#2B2522" />
        </Pressable>

        <View style={styles.inputPill}>
          {isRecording ? (
            <View style={styles.recordingRow}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingTime}>
                {Math.floor(recordingSeconds / 60)}:
                {String(recordingSeconds % 60).padStart(2, '0')}
              </Text>
              <Text style={styles.recordingHint}>Slide left to cancel</Text>
            </View>
          ) : (
            <TextInput
              style={styles.input}
              placeholder="Message"
              placeholderTextColor="#8C827B"
              value={text}
              onChangeText={handleChangeText}
              multiline
              maxLength={4000}
              returnKeyType="default"
            />
          )}
        </View>

        {hasText ? (
          <Pressable
            onPress={handleSend}
            style={[styles.roundIconButton, styles.sendButton]}
            accessibilityLabel="Send message"
          >
            <SendArrowIcon size={19} color="#FFFFFF" />
          </Pressable>
        ) : (
          <View
            {...micPanResponder.panHandlers}
            style={[
              styles.roundIconButton,
              styles.micButton,
              isRecording && styles.micButtonRecording,
            ]}
            accessibilityLabel="Hold to record voice message"
          >
            <MicVectorIcon
              size={21}
              color={isRecording ? Palette.dangerRose : '#2B2522'}
            />
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: Spacing.md,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: Palette.obsidianBg,
  },
  replyCard: {
    minHeight: 48,
    marginHorizontal: 2,
    marginBottom: 8,
    borderRadius: 16,
    backgroundColor: '#FFF7EF',
    borderWidth: 1,
    borderColor: '#E2D1C4',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  replyAccent: {
    width: 4,
    alignSelf: 'stretch',
    backgroundColor: '#D99A36',
  },
  replyTextColumn: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  replyTitle: {
    color: '#6F3F31',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  replyPreview: {
    color: '#443A35',
    fontSize: 13,
    marginTop: 2,
  },
  replyCloseButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyCloseText: {
    color: '#6F625B',
    fontSize: 24,
    lineHeight: 26,
  },
  composerRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  roundIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3E8DE',
    borderWidth: 1,
    borderColor: '#DDC9BA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputPill: {
    flex: 1,
    minHeight: 38,
    maxHeight: 112,
    borderRadius: Radius.pill,
    backgroundColor: '#F8EFE7',
    borderWidth: 1,
    borderColor: '#DDC9BA',
    justifyContent: 'center',
    paddingHorizontal: 13,
  },
  input: {
    minHeight: 36,
    maxHeight: 104,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 0,
    color: '#211B18',
    fontSize: 16,
    lineHeight: 21,
  },
  sendButton: {
    backgroundColor: '#0084FF',
    borderColor: '#0084FF',
  },
  micButton: {
    backgroundColor: '#F3E8DE',
  },
  micButtonRecording: {
    backgroundColor: '#FCE4E1',
    borderColor: '#E7A29B',
  },
  recordingRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Palette.dangerRose,
    marginRight: 8,
  },
  recordingTime: {
    color: '#211B18',
    fontSize: 14,
    fontWeight: '700',
    marginRight: 10,
  },
  recordingHint: {
    flex: 1,
    color: '#8C827B',
    fontSize: 12,
  },
});

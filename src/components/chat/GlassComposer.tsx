import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  Pressable,
  Text,
  PanResponder,
} from 'react-native';
import {
  PlusVectorIcon,
  MicVectorIcon,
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
  const recordingActiveRef = useRef(false);
  const cancelledRef = useRef(false);
  const recordingTicksRef = useRef(0);
  const livePeaksRef = useRef<number[]>([]);
  const sendRecordingRef = useRef(onSendVoiceRecording);
  sendRecordingRef.current = onSendVoiceRecording;

  useEffect(() => {
    return () => {
      if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  const handleChangeText = (value: string) => {
    setText(value);
    onTypingChanged(value.trim().length > 0);

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (value.trim().length > 0) {
      typingTimeoutRef.current = setTimeout(() => {
        onTypingChanged(false);
      }, 2800);
    }
  };

  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    onSendText(trimmed);
    setText('');
    onTypingChanged(false);
  };

  const startVoiceRecording = () => {
    if (recordingActiveRef.current) return;

    recordingActiveRef.current = true;
    cancelledRef.current = false;
    recordingTicksRef.current = 0;
    livePeaksRef.current = [0.25, 0.5, 0.35];

    setIsRecording(true);
    setCancelledBySwipe(false);
    setRecordingTicks(0);
    setLivePeaks(livePeaksRef.current);

    recordIntervalRef.current = setInterval(() => {
      recordingTicksRef.current += 1;
      setRecordingTicks(recordingTicksRef.current);

      const nextPeaks = [
        ...livePeaksRef.current.slice(-26),
        Number((0.18 + Math.random() * 0.78).toFixed(2)),
      ];
      livePeaksRef.current = nextPeaks;
      setLivePeaks(nextPeaks);
    }, 250);
  };

  const stopVoiceRecording = (shouldSend: boolean) => {
    if (recordIntervalRef.current) {
      clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }

    const wasRecording = recordingActiveRef.current;
    recordingActiveRef.current = false;

    if (wasRecording && shouldSend && !cancelledRef.current) {
      const durationMs = Math.max(1000, recordingTicksRef.current * 250);
      sendRecordingRef.current(durationMs, livePeaksRef.current);
    }

    setIsRecording(false);
    setRecordingTicks(0);
    setLivePeaks([]);
    recordingTicksRef.current = 0;
    livePeaksRef.current = [];
  };

  const micPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => startVoiceRecording(),
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx < -75 && recordingActiveRef.current) {
          cancelledRef.current = true;
          setCancelledBySwipe(true);
          stopVoiceRecording(false);
        }
      },
      onPanResponderRelease: () => stopVoiceRecording(true),
      onPanResponderTerminate: () => stopVoiceRecording(false),
    })
  ).current;

  const recordingSeconds = Math.floor(recordingTicks / 4);
  const recordingCentiseconds = String(
    Math.floor((recordingTicks % 4) * 25)
  ).padStart(2, '0');

  return (
    <View style={styles.outerWrap}>
      {replyingTo && (
        <View style={styles.replyBanner}>
          <View style={styles.replyAccentBar} />
          <View style={styles.replyTextCol}>
            <Text style={styles.replyLabel}>
              Replying to {replyingTo.kind.toUpperCase()}
            </Text>
            <Text style={styles.replyPreview} numberOfLines={1}>
              {replyingTo.previewText}
            </Text>
          </View>
          <Pressable
            onPress={onClearReply}
            style={styles.replyCloseBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cancel reply"
          >
            <Text style={styles.replyCloseText}>×</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.composerRow}>
        <Pressable
          onPress={onOpenAttachmentMenu}
          style={({ pressed }) => [
            styles.attachmentButton,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Add attachment or Snap"
        >
          <PlusVectorIcon size={22} color="#07111B" />
        </Pressable>

        <View style={styles.inputPill}>
          {isRecording ? (
            <View style={styles.recordingCenterRow}>
              <View style={styles.recordingPulseDot} />
              <Text style={styles.recordingTimerText}>
                {recordingSeconds}:{recordingCentiseconds}
              </Text>
              <Text style={styles.swipeCancelHint}>
                {cancelledBySwipe ? 'Cancelled' : 'Slide left to cancel'}
              </Text>
            </View>
          ) : (
            <TextInput
              style={styles.textInput}
              placeholder="Message..."
              placeholderTextColor={Palette.textMuted}
              value={text}
              onChangeText={handleChangeText}
              multiline
              maxLength={4000}
              textAlignVertical="center"
              accessibilityLabel="Message"
            />
          )}

          {text.trim().length > 0 && !isRecording ? (
            <Pressable
              onPress={handleSend}
              style={({ pressed }) => [
                styles.sendButton,
                pressed && styles.buttonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Send encrypted message"
            >
              <SendArrowIcon size={19} color="#07111B" />
            </Pressable>
          ) : (
            <View
              {...micPanResponder.panHandlers}
              style={[
                styles.micButton,
                isRecording && styles.micButtonRecording,
              ]}
              accessibilityLabel="Hold to record a voice message"
              accessibilityRole="button"
            >
              <MicVectorIcon
                size={21}
                color={isRecording ? Palette.snapCoral : Palette.textSecondary}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  attachmentButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.accentCyan,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  inputPill: {
    flex: 1,
    minHeight: 48,
    maxHeight: 122,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(28, 36, 51, 0.96)',
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    paddingLeft: 15,
    paddingRight: 6,
    paddingVertical: 4,
  },
  textInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 108,
    color: Palette.textPrimary,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 8,
    paddingRight: 8,
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.accentCyan,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
  },
  micButtonRecording: {
    backgroundColor: 'rgba(251, 113, 133, 0.18)',
  },
  buttonPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(28, 36, 51, 0.92)',
    borderWidth: 1,
    borderColor: Palette.glassHighlightBorder,
    borderRadius: Radius.lg,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: Spacing.sm,
  },
  replyAccentBar: {
    width: 3,
    height: 30,
    borderRadius: 2,
    backgroundColor: Palette.accentCyan,
    marginRight: 10,
  },
  replyTextCol: {
    flex: 1,
  },
  replyLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.accentCyan,
    letterSpacing: 0.35,
  },
  replyPreview: {
    fontSize: 13,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  replyCloseBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  replyCloseText: {
    fontSize: 22,
    lineHeight: 24,
    color: Palette.textSecondary,
  },
  recordingCenterRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  recordingPulseDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: Palette.snapCoral,
    marginRight: 9,
  },
  recordingTimerText: {
    color: Palette.textPrimary,
    fontWeight: '700',
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    marginRight: 12,
  },
  swipeCancelHint: {
    flex: 1,
    color: Palette.textSecondary,
    fontSize: 12,
  },
});

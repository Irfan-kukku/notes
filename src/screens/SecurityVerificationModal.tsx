import React from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LockShieldIcon } from '../components/icons/VectorIcons';
import { Palette, Radius, Spacing } from '../theme/tokens';

interface SecurityVerificationModalProps {
  visible: boolean;
  verificationCode: string | null;
  loading: boolean;
  localApproved: boolean;
  waitingForPeer: boolean;
  errorMessage?: string | null;
  onApprove: () => void;
  onRetry: () => void;
}

export const SecurityVerificationModal: React.FC<SecurityVerificationModalProps> = ({
  visible,
  verificationCode,
  loading,
  localApproved,
  waitingForPeer,
  errorMessage,
  onApprove,
  onRetry,
}) => {
  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => undefined}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <LockShieldIcon size={22} color={Palette.onlineEmerald} />
            <Text style={styles.title}>Verify replacement device</Text>
          </View>

          <Text style={styles.description}>
            Compare all 60 digits with the other paired device through a separate trusted channel.
            This is a Folio Notes verification code, not Signal's official safety-number format.
            Both devices must approve the same code before messaging is unlocked.
          </Text>

          <View style={styles.digitsBox}>
            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={Palette.accentCyan} />
                <Text style={styles.waitingText}>Waiting for the other paired device to publish its identity…</Text>
              </View>
            ) : (
              <Text selectable style={styles.digitsText}>{verificationCode}</Text>
            )}
          </View>

          {errorMessage ? (
            <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text>
          ) : null}

          {waitingForPeer ? (
            <Text style={styles.waitingText}>
              Your approval is saved. Waiting for the other paired device to approve the same code.
            </Text>
          ) : (
            <Text style={styles.waitingText}>
              Do not approve if even one digit is different. Stop and contact the other user if the codes do not match.
            </Text>
          )}

          {errorMessage && loading ? (
            <Pressable onPress={onRetry} style={styles.retryButton}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={onApprove}
            disabled={localApproved || loading || !verificationCode}
            style={[styles.approveButton, (localApproved || loading || !verificationCode) && styles.approveButtonDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Approve this replacement device after comparing the code"
          >
            <Text style={styles.approveText}>
              {localApproved ? 'Approval saved' : 'I compared the code — approve'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 6, 11, 0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  card: {
    width: '100%',
    backgroundColor: Palette.obsidianSurface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.glassHighlightBorder,
    padding: Spacing.xl,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: Palette.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  description: {
    color: Palette.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  digitsBox: {
    backgroundColor: Palette.glassFill,
    padding: 16,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.glassSubtleBorder,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  retryButton: {
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.glassSubtleBorder,
    alignItems: 'center',
  },
  retryText: {
    color: Palette.accentCyan,
    fontWeight: '600',
    fontSize: 13,
  },
  digitsText: {
    color: Palette.accentCyan,
    fontFamily: 'monospace',
    fontSize: 14,
    letterSpacing: 1.5,
    lineHeight: 22,
    textAlign: 'center',
  },
  waitingText: {
    color: Palette.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  errorText: {
    color: Palette.dangerRose,
    fontSize: 12,
    lineHeight: 17,
  },
  approveButton: {
    paddingVertical: 13,
    borderRadius: Radius.md,
    backgroundColor: Palette.accentCyan,
    alignItems: 'center',
  },
  approveButtonDisabled: {
    opacity: 0.55,
  },
  approveText: {
    color: Palette.obsidianBg,
    fontWeight: '700',
    fontSize: 13,
  },
});

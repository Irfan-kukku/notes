import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { CameraFilterDefinition } from '../../types';
import { Palette, Radius, Spacing } from '../../theme/tokens';

export const BUILTIN_CAMERA_FILTERS: CameraFilterDefinition[] = [
  {
    id: 'raw_glass',
    name: 'Pure',
    colorMatrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    arOverlayType: 'none',
    accentColor: '#F3F6FC',
  },
  {
    id: 'cyber_cyan',
    name: 'Cyber Visor',
    colorMatrix: [0.8, 0, 0.2, 0, 0, 0, 1.1, 0.2, 0, 0, 0.1, 0.3, 1.3, 0, 0, 0, 0, 0, 1, 0],
    arOverlayType: 'cyber_visor',
    accentColor: '#38BDF8',
  },
  {
    id: 'dusk_amber',
    name: 'Halo Dusk',
    colorMatrix: [1.2, 0.1, 0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 1, 0],
    arOverlayType: 'halo_crown',
    accentColor: '#FB7185',
  },
  {
    id: 'noir_mono',
    name: 'Noir Frame',
    colorMatrix: [0.33, 0.59, 0.11, 0, 0, 0.33, 0.59, 0.11, 0, 0, 0.33, 0.59, 0.11, 0, 0, 0, 0, 0, 1, 0],
    arOverlayType: 'focus_brackets',
    accentColor: '#94A3B8',
  },
];

interface CameraFilterModalProps {
  visible: boolean;
  onClose: () => void;
  onCaptureSnap: (filterId: string, caption: string) => void;
}

export const CameraFilterModal: React.FC<CameraFilterModalProps> = ({
  visible,
  onClose,
  onCaptureSnap,
}) => {
  const [selectedFilter, setSelectedFilter] = useState<CameraFilterDefinition>(
    BUILTIN_CAMERA_FILTERS[1]
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View
          style={[
            styles.viewfinder,
            { borderColor: selectedFilter.accentColor },
          ]}
        >
          <View style={styles.topHeader}>
            <Text style={styles.lensBadge}>
              LENS · {selectedFilter.name.toUpperCase()}
            </Text>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>Cancel</Text>
            </Pressable>
          </View>

          <View style={styles.arOverlayStage}>
            <Svg width={240} height={240} viewBox="0 0 240 240" fill="none">
              {selectedFilter.arOverlayType === 'cyber_visor' && (
                <>
                  <Path
                    d="M40 95Q120 75 200 95L188 125Q120 110 52 125Z"
                    fill="rgba(56, 189, 248, 0.24)"
                    stroke="#38BDF8"
                    strokeWidth={2.5}
                  />
                  <Circle cx="82" cy="108" r="5" fill="#38BDF8" />
                  <Circle cx="158" cy="108" r="5" fill="#38BDF8" />
                </>
              )}
              {selectedFilter.arOverlayType === 'halo_crown' && (
                <Path
                  d="M55 60C55 42 185 42 185 60C185 78 55 78 55 60Z"
                  stroke="#FB7185"
                  strokeWidth={3}
                />
              )}
              {selectedFilter.arOverlayType === 'focus_brackets' && (
                <Rect
                  x="30"
                  y="30"
                  width="180"
                  height="180"
                  rx="24"
                  stroke="#94A3B8"
                  strokeWidth={2}
                  strokeDasharray="16 12"
                />
              )}
            </Svg>
          </View>

          <View style={styles.bottomControls}>
            <View style={styles.filterPillsRow}>
              {BUILTIN_CAMERA_FILTERS.map((f) => {
                const active = f.id === selectedFilter.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setSelectedFilter(f)}
                    style={[
                      styles.filterChip,
                      active && { borderColor: f.accentColor, backgroundColor: 'rgba(255,255,255,0.1)' },
                    ]}
                  >
                    <Text style={styles.filterChipText}>{f.name}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => {
                onCaptureSnap(selectedFilter.id, `Snap (${selectedFilter.name} Lens)`);
                onClose();
              }}
              style={[styles.shutterOuter, { borderColor: selectedFilter.accentColor }]}
            >
              <View
                style={[
                  styles.shutterInner,
                  { backgroundColor: selectedFilter.accentColor },
                ]}
              />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.obsidianBg,
    padding: Spacing.md,
  },
  viewfinder: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    backgroundColor: '#111624',
    justifyContent: 'space-between',
    padding: Spacing.lg,
  },
  topHeader: {
    marginTop: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  lensBadge: {
    color: Palette.textPrimary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: Palette.glassFill,
  },
  closeBtnText: { color: Palette.textPrimary, fontSize: 13 },
  arOverlayStage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomControls: {
    alignItems: 'center',
    gap: 18,
    marginBottom: 16,
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.glassSubtleBorder,
  },
  filterChipText: {
    color: Palette.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
});

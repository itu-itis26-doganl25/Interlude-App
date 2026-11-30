import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';

interface Props {
  title: string;
  onClose: () => void;
  /** Gives the sheet a fixed height, for content that grows while typing. */
  tall?: boolean;
  children: ReactNode;
}

/** A panel over the lower part of its parent, with a dimmed backdrop. */
export function BottomSheet({ title, onClose, tall, children }: Props) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessible={false} style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, tall && styles.tall]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close panel"
            hitSlop={12}
            onPress={onClose}
          >
            <Ionicons name="chevron-down" size={24} color={colors.textPrimary} />
          </Pressable>
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '70%',
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingBottom: spacing.lg,
  },
  tall: { height: '70%' },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  title: { flex: 1, ...typography.subtitle, color: colors.textPrimary },
});

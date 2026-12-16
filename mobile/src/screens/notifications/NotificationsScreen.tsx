// Native port of client/src/components/Notifications.tsx's NotificationBell
// panel (docs/mobile-app-plan.md §11, §26 Phase 7) — full rewrite of the
// dropdown into its own pushed screen (reached from the header's
// notification bell, AppStackParamList's root-level Notifications route —
// see Header.tsx/NotificationBell.tsx), reading
// state from NotificationContext (the provider RootNavigator mounts around
// MainTabs). Deliberately NOT implemented here: tap-to-navigate via a
// notification's `link` field — mapping the web's route-string convention
// onto mobile's own stack/tab routes is exactly the kind of deep-link work
// Phase 7b's own acceptance criteria ("tapping it deep-links correctly")
// scopes to the push-notification phase, not this one; tapping a row here
// only marks it read, matching this phase's own acceptance bar
// ("list/unread-count/mark-read all work").
import React, { useEffect } from 'react';
import { View, FlatList, Pressable, ActivityIndicator, StyleSheet, Alert } from 'react-native';
import { Bell, CheckCheck, Trash2, X } from 'lucide-react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AppStackParamList } from '../../navigation/types';
import { ThemedText } from '../../components/ThemedText';
import { useTheme } from '../../theme/ThemeContext';
import { spacing, radius } from '../../theme/tokens';
import { useNotifications } from '../../notifications/NotificationContext';
import { NOTIFICATION_TYPE_META } from '../../config';
import { formatTimestamp } from '../../lib/historyTime';
import type { AppNotification } from '../../types';

type Props = NativeStackScreenProps<AppStackParamList, 'Notifications'>;

export function NotificationsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const {
    unreadCount, notifications, loadingList, hasMore, error,
    loadFirstPage, loadMore, markRead, markAllRead, dismiss, clearAll,
  } = useNotifications();

  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', loadFirstPage);
    return unsub;
  }, [navigation, loadFirstPage]);

  function handleRowPress(n: AppNotification) {
    if (!n.read) markRead(n.id);
  }

  function confirmClearAll() {
    Alert.alert('Clear all notifications?', 'This removes every notification, including older ones not shown here.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear all', style: 'destructive', onPress: clearAll },
    ]);
  }

  const showInitialLoading = loadingList && notifications.length === 0;
  const showEmpty = !showInitialLoading && notifications.length === 0 && !error;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.headActions}>
        {unreadCount > 0 && (
          <Pressable
            onPress={() => markAllRead()}
            style={styles.headAction}
            accessibilityRole="button"
            testID="notifications-mark-all"
          >
            <CheckCheck size={14} color={colors.orange} />
            <ThemedText style={{ color: colors.orange, fontWeight: '600' }}>Mark all read</ThemedText>
          </Pressable>
        )}
        {notifications.length > 0 && (
          <Pressable
            onPress={confirmClearAll}
            style={styles.headAction}
            accessibilityRole="button"
            testID="notifications-clear-all"
          >
            <Trash2 size={14} color={colors.orange} />
            <ThemedText style={{ color: colors.orange, fontWeight: '600' }}>Clear all</ThemedText>
          </Pressable>
        )}
      </View>

      {!!error && (
        <View style={[styles.errorBanner, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          <ThemedText style={{ color: colors.semantic.danger.text }}>{error}</ThemedText>
        </View>
      )}

      {showInitialLoading && (
        <View style={styles.center}>
          <ActivityIndicator color={colors.orange} />
          <ThemedText variant="muted" style={styles.loadingText}>Loading notifications…</ThemedText>
        </View>
      )}

      {showEmpty && (
        <View style={styles.center} testID="notifications-empty-state">
          <View style={[styles.emptyIconWell, { backgroundColor: colors.surface2 }]}>
            {/* .notif-empty svg is --border colored — a deliberately very
                light glyph (UI_REFINED.md §14), not --text-muted. */}
            <Bell size={26} color={colors.border} strokeWidth={1.8} />
          </View>
          <ThemedText variant="title" style={styles.emptyTitle}>You&rsquo;re all caught up</ThemedText>
        </View>
      )}

      {!showInitialLoading && notifications.length > 0 && (
        <FlatList
          data={notifications}
          keyExtractor={(n) => n.id}
          testID="notifications-list"
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const meta = NOTIFICATION_TYPE_META[item.type];
            const Icon = meta?.icon ?? Bell;
            return (
              // .notif-row: flat, no border/shadow, unread = orange-soft
              // background (not a border), circular icon well
              // (UI_REFINED.md §14) — a plain Pressable/View, not Card.
              // The dismiss button is a sibling of the row, so pressing it never counts as opening the row.
              <View>
                <Pressable
                  onPress={() => handleRowPress(item)}
                  accessibilityRole="button"
                  accessibilityLabel={item.read ? item.title : `${item.title}, unread`}
                  style={[styles.row, !item.read && { backgroundColor: colors.orangeSoft }]}
                >
                  <View style={[styles.rowIcon, { backgroundColor: colors.surface2 }]}>
                    <Icon size={16} color={colors.orange} />
                  </View>
                  <View style={styles.rowBody}>
                    <ThemedText style={styles.rowTitle}>{item.title}</ThemedText>
                    <ThemedText variant="muted" numberOfLines={2} style={styles.rowMessage}>{item.message}</ThemedText>
                    <ThemedText variant="muted" style={styles.rowTime}>{formatTimestamp(item.createdAt)}</ThemedText>
                  </View>
                  {!item.read && <View style={[styles.dot, { backgroundColor: colors.orange }]} />}
                </Pressable>
                <Pressable
                  onPress={() => dismiss(item.id)}
                  style={styles.dismiss}
                  accessibilityRole="button"
                  accessibilityLabel={`Dismiss ${item.title}`}
                  testID={`notifications-dismiss-${item.id}`}
                >
                  <X size={16} color={colors.textMuted} />
                </Pressable>
              </View>
            );
          }}
          ListFooterComponent={
            hasMore ? (
              <Pressable
                onPress={() => loadMore()}
                disabled={loadingList}
                style={styles.loadMore}
                accessibilityRole="button"
                testID="notifications-load-more"
              >
                {loadingList ? (
                  <ActivityIndicator color={colors.orange} />
                ) : (
                  <ThemedText style={{ color: colors.orange, fontWeight: '600' }}>Load more</ThemedText>
                )}
              </Pressable>
            ) : null
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.md },
  headAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.sm, minHeight: 44 },
  errorBanner: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingTop: spacing.xxl },
  loadingText: { marginTop: spacing.xs },
  emptyIconWell: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: spacing.sm, textAlign: 'center' },
  // Rows nearly touch (.notif-row's ~0.15rem gap), not a card margin.
  list: { paddingVertical: spacing.sm, gap: 3, paddingBottom: spacing.xxl },
  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    paddingVertical: spacing.sm, paddingLeft: spacing.sm, paddingRight: 44,
    borderRadius: radius.sm, minHeight: 56,
  },
  rowIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 14, fontWeight: '600' },
  rowMessage: { fontSize: 13 },
  rowTime: { fontSize: 11, marginTop: 2 },
  dismiss: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 4 },
  loadMore: { alignItems: 'center', paddingVertical: spacing.md, minHeight: 44, justifyContent: 'center' },
});

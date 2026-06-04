import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Switch,
  ActivityIndicator
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { loadHosts } from '../../../src/transport/host-store'
import { useHostClient } from '../../../src/transport/client-context'
import type { RpcSuccess } from '../../../src/transport/types'
import { colors, spacing, typography, radii } from '../../../src/theme/mobile-theme'

// The experimental boolean flags the desktop exposes over the settings RPC.
// Keep keys in sync with the ClientSettings subset in orca-runtime.ts and the
// SettingsUpdate schema in client-ui.ts.
type ExperimentalFlags = {
  experimentalActivity: boolean
  experimentalTerminalAttention: boolean
  experimentalCompactWorktreeCards: boolean
  experimentalWorktreeSymlinks: boolean
  experimentalUnifiedNewTabLauncher: boolean
  experimentalPet: boolean
}

type FlagKey = keyof ExperimentalFlags

const FLAG_ROWS: { key: FlagKey; title: string; description: string }[] = [
  {
    key: 'experimentalActivity',
    title: 'Agents View',
    description:
      'Left-sidebar threaded feed for agent completions, blocking questions, and worktree events. Powers the orchestration view.'
  },
  {
    key: 'experimentalTerminalAttention',
    title: 'Terminal attention',
    description: 'Persistent pane highlight after terminal bell or agent-completion events.'
  },
  {
    key: 'experimentalCompactWorktreeCards',
    title: 'Compact worktree cards',
    description: 'Hide a redundant metadata row when title and branch already match.'
  },
  {
    key: 'experimentalWorktreeSymlinks',
    title: 'Worktree symlinks',
    description: 'Auto-symlink configured files (e.g. .env) from the primary checkout into new worktrees.'
  },
  {
    key: 'experimentalUnifiedNewTabLauncher',
    title: 'Smart New Tab menu',
    description: 'Command-style launcher for terminals, detected agents, URLs, and files.'
  },
  {
    key: 'experimentalPet',
    title: 'Pet',
    description: 'Floating animated pet in the bottom-right corner of the desktop window.'
  }
]

function readFlags(settings: Partial<ExperimentalFlags> | undefined): ExperimentalFlags {
  return {
    experimentalActivity: settings?.experimentalActivity ?? false,
    experimentalTerminalAttention: settings?.experimentalTerminalAttention ?? false,
    experimentalCompactWorktreeCards: settings?.experimentalCompactWorktreeCards ?? false,
    experimentalWorktreeSymlinks: settings?.experimentalWorktreeSymlinks ?? false,
    experimentalUnifiedNewTabLauncher: settings?.experimentalUnifiedNewTabLauncher ?? false,
    experimentalPet: settings?.experimentalPet ?? false
  }
}

export default function ExperimentalScreen(): React.JSX.Element {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { hostId } = useLocalSearchParams<{ hostId: string }>()

  // Why: shared client per host. See docs/mobile-shared-client-per-host.md.
  const { client, state: connState } = useHostClient(hostId)
  const [hostName, setHostName] = useState<string>('')
  const [flags, setFlags] = useState<ExperimentalFlags | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<FlagKey | null>(null)

  useEffect(() => {
    if (!hostId) {
      return
    }
    let stale = false
    void loadHosts().then((hosts) => {
      if (stale) {
        return
      }
      const host = hosts.find((h) => h.id === hostId)
      setHostName(host?.name ?? '')
    })
    return () => {
      stale = true
    }
  }, [hostId])

  useEffect(() => {
    if (!client || connState !== 'connected') {
      return
    }
    let stale = false
    void (async () => {
      try {
        const res = await client.sendRequest('settings.get')
        if (stale) {
          return
        }
        if (res.ok) {
          const settings = (res as RpcSuccess).result as { settings?: Partial<ExperimentalFlags> }
          setFlags(readFlags(settings.settings))
          setError(null)
        } else {
          setError(res.error.message)
        }
      } catch (e) {
        if (!stale) {
          setError(e instanceof Error ? e.message : String(e))
        }
      }
    })()
    return () => {
      stale = true
    }
  }, [client, connState])

  const toggle = useCallback(
    async (key: FlagKey, next: boolean) => {
      if (!client || !flags) {
        return
      }
      // Optimistic flip; revert if the desktop rejects the update.
      const previous = flags[key]
      setFlags({ ...flags, [key]: next })
      setBusyKey(key)
      try {
        const res = await client.sendRequest('settings.update', { [key]: next })
        if (!res.ok) {
          setFlags((cur) => (cur ? { ...cur, [key]: previous } : cur))
          setError(res.error.message)
        } else {
          setError(null)
        }
      } catch (e) {
        setFlags((cur) => (cur ? { ...cur, [key]: previous } : cur))
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusyKey(null)
      }
    },
    [client, flags]
  )

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <View style={[styles.topRow, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <ChevronLeft size={22} color={colors.textSecondary} />
        </Pressable>
        <View style={styles.titleColumn}>
          <Text style={styles.heading}>Experimental</Text>
          {hostName ? <Text style={styles.subheading}>{hostName}</Text> : null}
        </View>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {connState !== 'connected' ? (
        <View style={styles.centered}>
          <Text style={styles.mutedText}>Connect to this host to change experimental features.</Text>
        </View>
      ) : flags === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.section}>
            {FLAG_ROWS.map((row, index) => (
              <View key={row.key}>
                {index > 0 ? <View style={styles.separator} /> : null}
                <View style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowLabel}>{row.title}</Text>
                    <Text style={styles.rowDescription}>{row.description}</Text>
                  </View>
                  <Switch
                    value={flags[row.key]}
                    disabled={busyKey === row.key}
                    onValueChange={(next) => void toggle(row.key, next)}
                    trackColor={{ false: colors.borderSubtle, true: colors.textSecondary }}
                    thumbColor={colors.textPrimary}
                  />
                </View>
              </View>
            ))}
          </View>
          <Text style={styles.footnote}>
            These flags change the desktop app and stay in sync with Settings → Experimental there.
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm
  },
  titleColumn: {
    flex: 1
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary
  },
  subheading: {
    fontSize: typography.metaSize,
    color: colors.textSecondary,
    marginTop: 2
  },
  scrollContent: {
    padding: spacing.lg
  },
  section: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.card,
    overflow: 'hidden'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md + 2
  },
  rowText: {
    flex: 1,
    gap: 2
  },
  rowLabel: {
    fontSize: typography.bodySize,
    fontWeight: '500',
    color: colors.textPrimary
  },
  rowDescription: {
    fontSize: typography.metaSize,
    color: colors.textSecondary
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle,
    marginHorizontal: spacing.md
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl
  },
  mutedText: {
    fontSize: typography.bodySize,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  errorText: {
    color: colors.statusRed,
    fontSize: typography.metaSize,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm
  },
  footnote: {
    fontSize: typography.metaSize,
    color: colors.textMuted,
    marginTop: spacing.md,
    paddingHorizontal: spacing.xs
  }
})

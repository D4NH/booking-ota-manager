import { ref, shallowRef, computed, watch, effectScope } from 'vue';
import { useDocumentVisibility, useWindowFocus, useOnline } from '@vueuse/core';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { PROPERTY_CONFIGS, getPropertyConfig } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { PropertyId } from '@/types/property';
import type { SyncLogEntry, SyncRunRecord, ManualSyncEventInput, SyncOptions } from '@/types/sync';

export interface TableSnapshot {
    count: number;
    sum: number;
}

const LAST_SYNC_KEY = 'app_global_last_sync';
const SYNC_HISTORY_KEY = 'app_sync_history';
const SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const SYNC_HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SYNC_HISTORY = 50;
const MAX_IDLE_SYNCS = 2;

export function isIdleRun(run: SyncRunRecord): boolean {
    if (!run.success) return false;
    const hasLifecycleTrigger = run.logs.some(
        (log) =>
            log.bookingId === 'GOOGLE-DISCONNECT' ||
            log.bookingId === 'SYSTEM-SYNC' ||
            log.bookingId === 'MANUAL-SYNC'
    );
    if (hasLifecycleTrigger) return false;
    const hasCounts = run.importedCount > 0 || run.updatedCount > 0 || run.deletedCount > 0;
    return !hasCounts && run.logs.length === 0;
}

function pruneSyncHistory(records: SyncRunRecord[]): SyncRunRecord[] {
    const cutoff = Date.now() - SYNC_HISTORY_MAX_AGE_MS;
    return records
        .filter((run) => {
            const ts = Date.parse(run.timestamp);
            return !Number.isNaN(ts) && ts >= cutoff && !isIdleRun(run);
        })
        .slice(0, MAX_SYNC_HISTORY);
}

function saveSyncHistory(records: SyncRunRecord[]): void {
    try {
        localStorage.setItem(SYNC_HISTORY_KEY, JSON.stringify(records));
    } catch (err) {
        console.warn('Failed to persist sync history:', err);
    }
}

function loadSyncHistory(): SyncRunRecord[] {
    try {
        const raw = localStorage.getItem(SYNC_HISTORY_KEY);
        if (!raw) return [];

        const parsed = JSON.parse(raw) as SyncRunRecord[];
        const pruned = pruneSyncHistory(parsed);
        if (pruned.length !== parsed.length) {
            saveSyncHistory(pruned);
        }
        return pruned;
    } catch {
        return [];
    }
}

const isSyncing = ref<boolean>(false);
const lastSyncTime = ref<number>(Number(localStorage.getItem(LAST_SYNC_KEY)) || 0);
const nowTimestamp = ref<number>(Date.now());
const consecutiveNoChangeSyncs = ref<number>(0);
const syncHistory = shallowRef<SyncRunRecord[]>(loadSyncHistory());
const lastSyncLogs = shallowRef<SyncLogEntry[]>(syncHistory.value[0]?.logs ?? []);
let hasInitialSynced = false;
let hasLoggedInitialSync = false;
let disconnectReason: string | null = null;
let disconnectIdleStreak: number | undefined;
let globalTickerId: ReturnType<typeof setInterval> | null = null;
let autoSyncScope: ReturnType<typeof effectScope> | null = null;
let sharedIsOnline: ReturnType<typeof useOnline> | null = null;

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        if (globalTickerId !== null) {
            clearInterval(globalTickerId);
            globalTickerId = null;
        }
        autoSyncScope?.stop();
        autoSyncScope = null;
        sharedIsOnline = null;
    });
}

export function useAppAutoSync() {
    const bookingStore = useBookingStore();
    const financeStore = useFinanceStore();
    const propertyStore = usePropertyStore();
    const stagingStore = useStagingStore();
    const { fetchSheetRows, isAuthenticated, refreshAuthStatus, logout } = useGoogleSheets();

    function recordSyncRun(run: SyncRunRecord): void {
        const nextHistory = pruneSyncHistory([run, ...syncHistory.value]);
        syncHistory.value = nextHistory;
        lastSyncLogs.value = [...run.logs];
        saveSyncHistory(nextHistory);
    }
    function logSyncEvent(input: ManualSyncEventInput): void {
        recordSyncRun({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            scope: input.scope,
            trigger: input.trigger ?? 'manual',
            success: input.success,
            durationMs: input.durationMs ?? 0,
            importedCount: input.importedCount ?? 0,
            updatedCount: input.updatedCount ?? 0,
            deletedCount: input.deletedCount ?? 0,
            idleStreak: input.idleStreak,
            errorMessage: input.errorMessage,
            logs: [...input.logs],
        });
    }

    if (autoSyncScope === null && typeof window !== 'undefined') {
        autoSyncScope = effectScope(true);
        autoSyncScope.run(() => {
            const onlineRef = useOnline();
            const windowFocused = useWindowFocus();
            const visibility = useDocumentVisibility();
            sharedIsOnline = onlineRef;

            if (globalTickerId === null) {
                globalTickerId = setInterval(() => {
                    if (visibility.value !== 'visible' || !isAuthenticated.value) return;
                    const now = Date.now();
                    nowTimestamp.value = now;

                    if (
                        onlineRef.value &&
                        now - lastSyncTime.value >= SYNC_COOLDOWN_MS &&
                        !isSyncing.value
                    ) {
                        syncAllData({ force: false, silent: true });
                    }
                }, 1000);
            }

            watch([windowFocused, visibility], ([focused, vis]) => {
                if (vis === 'visible' && isAuthenticated.value) {
                    nowTimestamp.value = Date.now();
                }
                if (focused && vis === 'visible' && isAuthenticated.value) {
                    syncAllData({ force: false, silent: true });
                }
            });
            watch(isAuthenticated, (authed, wasAuthed) => {
                if (authed) {
                    nowTimestamp.value = Date.now();
                    disconnectReason = null;
                    disconnectIdleStreak = undefined;
                    return;
                }

                hasLoggedInitialSync = false;

                if (wasAuthed) {
                    const message = disconnectReason ?? 'Disconnected from Google Auth';
                    const idleStreak = disconnectIdleStreak;
                    const trigger: 'auto' | 'manual' = idleStreak !== undefined ? 'auto' : 'manual';
                    disconnectReason = null;
                    disconnectIdleStreak = undefined;

                    logSyncEvent({
                        scope: 'all',
                        trigger,
                        success: true,
                        idleStreak,
                        logs: [
                            {
                                type: 'info',
                                bookingId: 'GOOGLE-DISCONNECT',
                                guestName: message,
                                propertyId: 'System',
                            },
                        ],
                    });
                }
            });
            watch(onlineRef, (online) => {
                if (online && isAuthenticated.value) {
                    syncAllData({ force: false, silent: true });
                }
            });
        });
    }

    const isOnline = sharedIsOnline ?? useOnline();

    const cooldownRemainingSec = computed<number>(() => {
        const elapsed = nowTimestamp.value - lastSyncTime.value;
        const diff = Math.max(0, SYNC_COOLDOWN_MS - elapsed);
        return Math.ceil(diff / 1000);
    });
    const isEligibleToAutoSync = computed<boolean>(
        () => isOnline.value && cooldownRemainingSec.value === 0
    );
    const formattedCountdown = computed<string>(() => {
        const sec = cooldownRemainingSec.value;
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    });
    const latestSyncFailed = computed<boolean>(
        () => syncHistory.value.length > 0 && !syncHistory.value[0]!.success
    );

    function shouldRevalidate(): boolean {
        return isOnline.value && isEligibleToAutoSync.value;
    }

    function getFinanceTableSnapshot(): Record<string, TableSnapshot> {
        return {
            Property_Transactions: {
                count: financeStore.sheetPropertyFinances.length,
                sum: financeStore.sheetPropertyFinances.reduce(
                    (s, i) => s + (Number(i.amount) || 0),
                    0
                ),
            },
            Personal_Transactions: {
                count: financeStore.personalFinances.length,
                sum: financeStore.personalFinances.reduce((s, i) => s + (Number(i.amount) || 0), 0),
            },
            Shared_Transactions: {
                count: financeStore.sharedFinances.length,
                sum: financeStore.sharedFinances.reduce((s, i) => s + (Number(i.amount) || 0), 0),
            },
            Personal_Savings: {
                count: financeStore.personalSavings.length,
                sum: financeStore.personalSavings.reduce((s, i) => s + (Number(i.balance) || 0), 0),
            },
            Gold_Assets: {
                count: financeStore.goldAssets.length,
                sum: financeStore.goldAssets.reduce((s, i) => s + (Number(i.weightGrams) || 0), 0),
            },
            SBN_Investments: {
                count: financeStore.sbnInvestments.length,
                sum: financeStore.sbnInvestments.reduce(
                    (s, i) => s + (Number(i.principalAmount) || 0),
                    0
                ),
            },
            Saving_Goals: {
                count: financeStore.savingGoals.length,
                sum: financeStore.savingGoals.reduce(
                    (s, i) => s + (Number(i.targetAmount) || 0),
                    0
                ),
            },
            Recurring_Templates: {
                count: financeStore.recurringTemplates.length,
                sum: financeStore.recurringTemplates.reduce(
                    (s, i) => s + (Number(i.amount) || 0),
                    0
                ),
            },
            Meter_Readings: {
                count: financeStore.meterReadings.length,
                sum: financeStore.meterReadings.reduce((s, i) => s + (Number(i.reading) || 0), 0),
            },
        };
    }

    function diffFinanceSnapshots(
        before: Record<string, TableSnapshot>,
        after: Record<string, TableSnapshot>
    ): { logs: SyncLogEntry[]; added: number; updated: number; deleted: number } {
        const logs: SyncLogEntry[] = [];
        let added = 0;
        let updated = 0;
        let deleted = 0;

        for (const [table, current] of Object.entries(after)) {
            const prev = before[table] ?? { count: 0, sum: 0 };
            if (prev.count === current.count && prev.sum === current.sum) continue;

            const delta = current.count - prev.count;
            let actionLabel = 'updated';
            if (delta > 0) {
                added += delta;
                actionLabel = `added ${delta}`;
            } else if (delta < 0) {
                deleted += Math.abs(delta);
                actionLabel = `deleted ${Math.abs(delta)}`;
            } else {
                updated += 1;
            }

            const detailText =
                delta !== 0
                    ? `Finance ${actionLabel} (${prev.count} → ${current.count})`
                    : 'Finance values updated';

            logs.push({
                type: 'finance',
                bookingId: table,
                guestName: detailText,
                propertyId: 'Finance Tracker',
            });
        }

        return { logs, added, updated, deleted };
    }

    function clearSyncHistory(): void {
        syncHistory.value = [];
        lastSyncLogs.value = [];
        localStorage.removeItem(SYNC_HISTORY_KEY);
    }

    async function syncAllData(options: SyncOptions = {}): Promise<{
        success: boolean;
        totalImported: number;
        totalUpdated: number;
        totalDeleted: number;
        logs: SyncLogEntry[];
    }> {
        const result = {
            success: false,
            totalImported: 0,
            totalUpdated: 0,
            totalDeleted: 0,
            logs: [] as SyncLogEntry[],
        };

        if (isSyncing.value) return result;

        const authenticated = refreshAuthStatus() || isAuthenticated.value;
        if (!authenticated) return result;

        if (!options.force && !shouldRevalidate()) {
            return result;
        }

        isSyncing.value = true;
        const startedAt = Date.now();
        const scope = options.scope || 'all';
        const trigger: 'auto' | 'manual' = options.force ? 'manual' : 'auto';
        const isInitialRun = !hasLoggedInitialSync;
        const currentYear = new Date().getFullYear();
        const financeBefore = getFinanceTableSnapshot();
        const stagedCountBefore = stagingStore.pendingCount;

        if (trigger === 'manual') {
            result.logs.push({
                type: 'info',
                bookingId: 'MANUAL-SYNC',
                guestName: 'Manual sync activated',
                propertyId: 'System',
            });
        }

        try {
            const syncsBookings = scope === 'all' || scope === 'bookings';
            const tasks: Promise<unknown>[] = [];

            if (syncsBookings) {
                tasks.push(
                    (async () => {
                        await propertyStore.syncPropertiesFromGoogleSheets();

                        const targetProperties: PropertyId[] =
                            options.propertyId && options.propertyId !== 'all'
                                ? [options.propertyId]
                                : (Object.keys(PROPERTY_CONFIGS) as PropertyId[]);

                        const syncAllYears = options.force || !hasInitialSynced;
                        let importedAnyRows = false;

                        await Promise.all(
                            targetProperties.map(async (propId) => {
                                const config = getPropertyConfig(propId);
                                if (!config) return;

                                const activeSheets = config.spreadsheets?.length
                                    ? config.spreadsheets.filter(
                                          (s) => s.active && s.spreadsheetId.trim()
                                      )
                                    : Object.entries(config.spreadsheetIds || {})
                                          .filter(([, id]) => Boolean(id && id.trim()))
                                          .map(([yr, id]) => ({
                                              year: Number(yr),
                                              spreadsheetId: String(id),
                                              active: true,
                                          }));

                                const targetSheets = (
                                    syncAllYears
                                        ? activeSheets
                                        : activeSheets.filter(
                                              (s) =>
                                                  s.year === currentYear ||
                                                  s.year === currentYear + 1
                                          )
                                ).sort((a, b) => a.year - b.year);

                                if (targetSheets.length === 0) return;

                                const fetchedSheets = await Promise.all(
                                    targetSheets.map(async (sheet) => ({
                                        year: sheet.year,
                                        rows: await fetchSheetRows(
                                            sheet.spreadsheetId,
                                            config.defaultRange || 'A2:L'
                                        ),
                                    }))
                                );

                                for (const sheetData of fetchedSheets) {
                                    if (!sheetData?.rows || sheetData.rows.length === 0) continue;

                                    importedAnyRows = true;
                                    const stats = await bookingStore.importBookingsFromGoogleSheets(
                                        propId,
                                        sheetData.rows,
                                        sheetData.year,
                                        true
                                    );
                                    result.totalImported += stats.importedCount;
                                    result.totalUpdated += stats.updatedCount;
                                    result.totalDeleted += stats.deletedCount;
                                    result.logs.push(...stats.logs);
                                }
                            })
                        );

                        if (importedAnyRows) {
                            await bookingStore.loadBookings();
                        }
                    })()
                );
            }

            if (scope === 'all' || scope === 'finance') {
                tasks.push(
                    financeStore.fetchFinancialData().catch((err: unknown) => {
                        console.error('Finance sync failed:', err);
                        result.logs.push({
                            type: 'error',
                            bookingId: 'FINANCE-SYNC',
                            guestName:
                                err instanceof Error
                                    ? err.message
                                    : financeStore.error || 'Finance sync failed',
                            propertyId: 'Finance Tracker',
                        });
                    })
                );
            }

            if (scope === 'all') {
                tasks.push(stagingStore.pollStagingQueue({ force: options.force }));
            }

            await Promise.all(tasks);

            let hasFinanceChanges = false;
            if (scope === 'all' || scope === 'finance') {
                const financeDiff = diffFinanceSnapshots(financeBefore, getFinanceTableSnapshot());
                if (financeDiff.logs.length > 0) {
                    hasFinanceChanges = true;
                    result.totalImported += financeDiff.added;
                    result.totalUpdated += financeDiff.updated;
                    result.totalDeleted += financeDiff.deleted;
                    result.logs.push(...financeDiff.logs);
                }
            }

            const hasStagingChanges = stagingStore.pendingCount !== stagedCountBefore;
            if (scope === 'all' && hasStagingChanges) {
                const delta = stagingStore.pendingCount - stagedCountBefore;
                result.logs.push({
                    type: 'info',
                    bookingId: 'STAGING-QUEUE',
                    guestName: `Pending ${stagedCountBefore} → ${stagingStore.pendingCount} (${delta > 0 ? '+' : ''}${delta})`,
                    propertyId: 'Staging',
                });
            }

            const now = Date.now();
            lastSyncTime.value = now;
            if (syncsBookings) {
                hasInitialSynced = true;
            }
            localStorage.setItem(LAST_SYNC_KEY, String(now));
            result.success = !result.logs.some((log) => log.type === 'error');

            const hasBookingChanges =
                result.totalImported > 0 || result.totalUpdated > 0 || result.totalDeleted > 0;
            const hasNewData = hasBookingChanges || hasFinanceChanges || hasStagingChanges;

            if (isInitialRun && result.success) {
                hasLoggedInitialSync = true;
                result.logs.unshift({
                    type: 'info',
                    bookingId: 'SYSTEM-SYNC',
                    guestName: hasNewData
                        ? 'Auto sync triggered'
                        : 'Auto sync completed (no changes detected)',
                    propertyId: 'System',
                });
            }

            if (options.force || hasNewData) {
                consecutiveNoChangeSyncs.value = 0;
            } else if (result.success) {
                consecutiveNoChangeSyncs.value += 1;

                if (consecutiveNoChangeSyncs.value >= MAX_IDLE_SYNCS) {
                    disconnectIdleStreak = consecutiveNoChangeSyncs.value;
                    disconnectReason = `Disconnected from Google Auth after ${MAX_IDLE_SYNCS} idle auto-syncs`;
                    consecutiveNoChangeSyncs.value = 0;
                    logout();
                }
            }

            const shouldRecord =
                trigger === 'manual' || !result.success || hasNewData || isInitialRun;

            if (shouldRecord) {
                recordSyncRun({
                    id: crypto.randomUUID(),
                    timestamp: new Date(now).toISOString(),
                    scope,
                    trigger,
                    success: result.success,
                    durationMs: now - startedAt,
                    importedCount: result.totalImported,
                    updatedCount: result.totalUpdated,
                    deletedCount: result.totalDeleted,
                    errorMessage: result.success
                        ? undefined
                        : result.logs.find((log) => log.type === 'error')?.guestName,
                    logs: [...result.logs],
                });
            }

            return result;
        } catch (err: unknown) {
            const now = Date.now();
            const errorMessage = err instanceof Error ? err.message : 'Unknown sync error';
            console.warn('Auto-sync encounter error:', err);

            result.logs.push({
                type: 'error',
                bookingId: 'SYNC-ERROR',
                guestName: errorMessage,
                propertyId: scope,
            });

            recordSyncRun({
                id: crypto.randomUUID(),
                timestamp: new Date(now).toISOString(),
                scope,
                trigger,
                success: false,
                durationMs: now - startedAt,
                importedCount: result.totalImported,
                updatedCount: result.totalUpdated,
                deletedCount: result.totalDeleted,
                errorMessage,
                logs: [...result.logs],
            });

            return result;
        } finally {
            isSyncing.value = false;
        }
    }

    return {
        isSyncing,
        lastSyncTime,
        lastSyncLogs,
        syncHistory,
        latestSyncFailed,
        consecutiveNoChangeSyncs,
        maxIdleSyncs: MAX_IDLE_SYNCS,
        cooldownRemainingSec,
        isEligibleToAutoSync,
        formattedCountdown,
        syncAllData,
        clearSyncHistory,
        logSyncEvent,
        getFinanceTableSnapshot,
        diffFinanceSnapshots,
    };
}

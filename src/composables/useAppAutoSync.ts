import { ref, computed, watch } from 'vue';
import { useDocumentVisibility, useWindowFocus, useOnline } from '@vueuse/core';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { PROPERTY_CONFIGS, getPropertyConfig } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { PropertyId } from '@/types/property';
import type { SyncLogEntry, SyncRunRecord } from '@/types/sync';

const LAST_SYNC_KEY = 'app_global_last_sync';
const SYNC_HISTORY_KEY = 'app_sync_history';
const SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const SYNC_HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SYNC_HISTORY = 50;
const MAX_IDLE_SYNCS = 3;

function pruneSyncHistory(records: SyncRunRecord[]): SyncRunRecord[] {
    const cutoff = Date.now() - SYNC_HISTORY_MAX_AGE_MS;
    return records
        .filter((run) => {
            const ts = Date.parse(run.timestamp);
            return !Number.isNaN(ts) && ts >= cutoff;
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
const syncHistory = ref<SyncRunRecord[]>(loadSyncHistory());
const lastSyncLogs = ref<SyncLogEntry[]>(syncHistory.value[0]?.logs ?? []);
let hasInitialSynced = false;
let globalTickerId: ReturnType<typeof setInterval> | null = null;

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        if (globalTickerId !== null) {
            clearInterval(globalTickerId);
            globalTickerId = null;
        }
    });
}

export interface SyncOptions {
    force?: boolean;
    silent?: boolean;
    scope?: 'all' | 'bookings' | 'finance';
    propertyId?: PropertyId | 'all';
}

export function useAppAutoSync() {
    const bookingStore = useBookingStore();
    const financeStore = useFinanceStore();
    const propertyStore = usePropertyStore();
    const stagingStore = useStagingStore();
    const { syncAllFinancialData } = useFinanceSync();
    const { fetchSheetRows, isAuthenticated, refreshAuthStatus, logout } = useGoogleSheets();

    const isOnline = useOnline();
    const windowFocused = useWindowFocus();
    const visibility = useDocumentVisibility();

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

    if (globalTickerId === null && typeof window !== 'undefined') {
        globalTickerId = setInterval(() => {
            nowTimestamp.value = Date.now();

            if (
                isAuthenticated.value &&
                isEligibleToAutoSync.value &&
                !isSyncing.value &&
                visibility.value === 'visible'
            ) {
                syncAllData({ force: false, silent: true });
            }
        }, 1000);
    }

    watch([windowFocused, visibility], ([focused, vis]) => {
        if (focused && vis === 'visible' && isAuthenticated.value) {
            syncAllData({ force: false, silent: true });
        }
    });
    watch(isOnline, (online) => {
        if (online && isAuthenticated.value) {
            syncAllData({ force: false, silent: true });
        }
    });

    function shouldRevalidate(): boolean {
        return isOnline.value && isEligibleToAutoSync.value;
    }

    function getFinanceSnapshotKey(): string {
        return [
            financeStore.sheetPropertyFinances.length,
            financeStore.personalFinances.length,
            financeStore.sharedFinances.length,
            financeStore.personalSavings.length,
            financeStore.goldAssets.length,
            financeStore.sbnInvestments.length,
            financeStore.savingGoals.length,
            financeStore.recurringTemplates.length,
            financeStore.meterReadings.length,
            financeStore.sheetPropertyFinances.reduce((sum, i) => sum + (Number(i.amount) || 0), 0),
            financeStore.personalFinances.reduce((sum, i) => sum + (Number(i.amount) || 0), 0),
            financeStore.sharedFinances.reduce((sum, i) => sum + (Number(i.amount) || 0), 0),
        ].join('|');
    }

    function recordSyncRun(run: SyncRunRecord): void {
        const nextHistory = pruneSyncHistory([run, ...syncHistory.value]);
        syncHistory.value = nextHistory;
        lastSyncLogs.value = [...run.logs];
        saveSyncHistory(nextHistory);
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
        const currentYear = new Date().getFullYear();
        const financeKeyBefore = getFinanceSnapshotKey();
        const stagedCountBefore = stagingStore.pendingCount;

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

                                for (let i = 0; i < fetchedSheets.length; i++) {
                                    const sheetData = fetchedSheets[i];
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
                    syncAllFinancialData({ silent: options.silent ?? true }).then((ok) => {
                        if (ok) {
                            const summary = `P:${financeStore.sheetPropertyFinances.length} Pers:${financeStore.personalFinances.length} Shared:${financeStore.sharedFinances.length} Meter:${financeStore.meterReadings.length}`;
                            result.logs.push({
                                type: 'finance',
                                bookingId: 'FINANCE-SYNC',
                                guestName: `Ledgers Synchronized (${summary})`,
                                propertyId: 'Finance Tracker',
                            });
                        } else {
                            result.logs.push({
                                type: 'error',
                                bookingId: 'FINANCE-SYNC',
                                guestName: financeStore.error || 'Finance sync failed',
                                propertyId: 'Finance Tracker',
                            });
                        }
                    })
                );
            }

            if (scope === 'all') {
                tasks.push(stagingStore.pollStagingQueue({ force: options.force }));
            }

            await Promise.all(tasks);

            const now = Date.now();
            lastSyncTime.value = now;
            if (syncsBookings) {
                hasInitialSynced = true;
            }
            localStorage.setItem(LAST_SYNC_KEY, String(now));
            result.success = !result.logs.some((log) => log.type === 'error');

            const changedStreams: string[] = [];
            if (result.totalImported > 0 || result.totalUpdated > 0 || result.totalDeleted > 0) {
                changedStreams.push('bookings');
            }
            if (getFinanceSnapshotKey() !== financeKeyBefore) {
                changedStreams.push('finance');
            }
            if (stagingStore.pendingCount !== stagedCountBefore) {
                changedStreams.push('staging');
            }

            if (options.force || changedStreams.length > 0) {
                consecutiveNoChangeSyncs.value = 0;
                if (!options.force && changedStreams.length > 0) {
                    result.logs.push({
                        type: 'finance',
                        bookingId: 'IDLE-RESET',
                        guestName: `Idle counter reset (${changedStreams.join(', ')} changed)`,
                        propertyId: 'System',
                    });
                }
            } else if (result.success) {
                consecutiveNoChangeSyncs.value += 1;

                if (consecutiveNoChangeSyncs.value >= MAX_IDLE_SYNCS) {
                    logout();
                    consecutiveNoChangeSyncs.value = 0;
                    result.logs.push({
                        type: 'finance',
                        bookingId: 'AUTO-DISCONNECT',
                        guestName: `Disconnected from Google after ${MAX_IDLE_SYNCS} idle syncs`,
                        propertyId: 'System',
                    });
                } else {
                    result.logs.push({
                        type: 'finance',
                        bookingId: 'IDLE-CHECK',
                        guestName: `No changes (${consecutiveNoChangeSyncs.value}/${MAX_IDLE_SYNCS} before disconnect)`,
                        propertyId: 'System',
                    });
                }
            }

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
    };
}

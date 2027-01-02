import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    PropertyFinance,
    PersonalFinance,
    SharedFinance,
    OwnerTransfer,
    ProjectedRecurringItem,
    SavingGoal,
    GoldAsset,
    LoanAccount,
} from '@/types/finance';
import type { BookingChangeDiff, SyncLogEntry } from '@/types/sync';
import { formatIDR } from '@/utils/money';
import { runWithToast } from '@/utils/toast';

interface LoggedSuccessMeta {
    importedCount?: number;
    updatedCount?: number;
    deletedCount?: number;
    entry: SyncLogEntry;
}

const PROPERTY_TX_FIELDS: readonly (keyof PropertyFinance)[] = [
    'propertyId',
    'type',
    'category',
    'amount',
    'date',
    'notes',
    'targetAccount',
];
const PERSONAL_TX_FIELDS: readonly (keyof PersonalFinance)[] = [
    'owner',
    'type',
    'category',
    'amount',
    'date',
    'notes',
    'savingsInstitution',
    'currency',
    'goldWeightGrams',
];
const SHARED_TX_FIELDS: readonly (keyof SharedFinance)[] = [
    'type',
    'category',
    'amount',
    'date',
    'notes',
];
const SAVING_GOAL_FIELDS: readonly (keyof SavingGoal)[] = [
    'name',
    'owner',
    'targetAmount',
    'priority',
    'deadline',
    'notes',
];
const GOLD_ASSET_FIELDS: readonly (keyof GoldAsset)[] = [
    'owner',
    'type',
    'weightGrams',
    'buyPriceTotal',
    'purchaseDate',
    'certificateNumber',
];
const NUMERIC_FINANCE_FIELDS = new Set<string>([
    'amount',
    'goldWeightGrams',
    'targetAmount',
    'priority',
    'weightGrams',
    'buyPriceTotal',
]);

function shortId(id: string): string {
    return id.length > 10 ? id.slice(0, 8) : id;
}

function computeRecordDiffs<T extends object>(
    prev: T | undefined,
    next: Partial<T>,
    fields: readonly (keyof T)[]
): BookingChangeDiff[] {
    if (!prev) return [];
    const diffs: BookingChangeDiff[] = [];
    for (const field of fields) {
        if (!(field in next)) continue;
        const fieldName = String(field);
        const oldVal = prev[field];
        const newVal = next[field];
        if (NUMERIC_FINANCE_FIELDS.has(fieldName)) {
            const oldNum = Number(oldVal) || 0;
            const newNum = Number(newVal) || 0;
            if (oldNum !== newNum) {
                diffs.push({ field: fieldName, oldValue: oldNum, newValue: newNum });
            }
        } else {
            const oldStr = oldVal === undefined || oldVal === null ? '' : String(oldVal).trim();
            const newStr = newVal === undefined || newVal === null ? '' : String(newVal).trim();
            if (oldStr !== newStr) {
                diffs.push({
                    field: fieldName,
                    oldValue: oldStr,
                    newValue: newStr,
                });
            }
        }
    }
    return diffs;
}

export function useFinanceSync() {
    const financeStore = useFinanceStore();
    const {
        logSyncEvent,
        beginMutation,
        getFinanceTableSnapshot,
        diffFinanceSnapshots,
        hasActiveMutations,
        createCommitGuard,
    } = useAppAutoSync();

    function runLoggedFinanceAction<T>(
        action: () => Promise<T>,
        buildSuccess: (result: T) => LoggedSuccessMeta,
        failureContext: { bookingId: string; guestName: string; propertyId: string },
        toastConfig: Parameters<typeof runWithToast>[1]
    ): Promise<boolean> {
        const startedAt = Date.now();
        return runWithToast(async () => {
            const endMutation = beginMutation();
            try {
                const res = await action();
                const meta = buildSuccess(res);
                logSyncEvent({
                    scope: 'finance',
                    trigger: 'manual',
                    success: true,
                    durationMs: Date.now() - startedAt,
                    importedCount: meta.importedCount ?? 0,
                    updatedCount: meta.updatedCount ?? 0,
                    deletedCount: meta.deletedCount ?? 0,
                    logs: [meta.entry],
                });
                return res;
            } catch (err: unknown) {
                const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                logSyncEvent({
                    scope: 'finance',
                    trigger: 'manual',
                    success: false,
                    durationMs: Date.now() - startedAt,
                    errorMessage,
                    logs: [
                        {
                            type: 'error',
                            bookingId: failureContext.bookingId,
                            guestName: `${failureContext.guestName}: ${errorMessage}`,
                            propertyId: failureContext.propertyId,
                        },
                    ],
                });
                throw err;
            } finally {
                endMutation();
            }
        }, toastConfig);
    }

    /**
     * Synchronizes finance data.
     * Pass `{ silent: true }` in onMounted to prevent popup toasts during page navigation.
     */
    async function syncAllFinancialData(options: { silent?: boolean } = {}): Promise<boolean> {
        if (options.silent) {
            if (hasActiveMutations()) return false;

            try {
                await financeStore.fetchFinancialData({ shouldCommit: createCommitGuard() });
                return true;
            } catch (err: unknown) {
                console.error('Silent finance sync failed:', err);
                return false;
            }
        }

        const startedAt = Date.now();
        const before = getFinanceTableSnapshot();
        return runWithToast(
            async () => {
                const endMutation = beginMutation();
                try {
                    await financeStore.fetchFinancialData();
                    const {
                        logs: diffLogs,
                        added,
                        updated,
                        deleted,
                    } = diffFinanceSnapshots(before, getFinanceTableSnapshot());
                    if (diffLogs.length > 0) {
                        logSyncEvent({
                            scope: 'finance',
                            trigger: 'manual',
                            success: true,
                            durationMs: Date.now() - startedAt,
                            importedCount: added,
                            updatedCount: updated,
                            deletedCount: deleted,
                            logs: diffLogs,
                        });
                    }
                } catch (err: unknown) {
                    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                    logSyncEvent({
                        scope: 'finance',
                        trigger: 'manual',
                        success: false,
                        durationMs: Date.now() - startedAt,
                        errorMessage,
                        logs: [
                            {
                                type: 'error',
                                bookingId: 'FINANCE-SYNC',
                                guestName: errorMessage,
                                propertyId: 'Finance Tracker',
                            },
                        ],
                    });
                    throw err;
                } finally {
                    endMutation(true);
                }
            },
            {
                loadingTitle: 'Syncing Financial System...',
                loadingDesc: 'Pulling latest ledgers, savings, and gold valuations.',
                successTitle: 'Synchronization Complete',
                successDesc: 'All ledgers and assets are currently up to date.',
                errorTitle: 'Sync Interrupted',
            }
        );
    }

    function persistDexieBookings(): Promise<boolean> {
        return runLoggedFinanceAction(
            () => financeStore.persistDexieBookingsToRemoteSheet(),
            (count) => ({
                importedCount: Number(count) || 0,
                entry: {
                    type: 'imported',
                    bookingId: 'PERSIST-BOOKINGS',
                    guestName: `Persisted ${Number(count) || 0} booking payout(s) to ledger`,
                    propertyId: 'Property_Transactions',
                },
            }),
            {
                bookingId: 'PERSIST-BOOKINGS',
                guestName: 'Persist bookings failed',
                propertyId: 'Property_Transactions',
            },
            {
                loadingTitle: 'Persisting Bookings...',
                loadingDesc: 'Pushing reservations into Property_Transactions Google Sheet.',
                successTitle: 'Bookings Synchronized',
                successDesc: (count: unknown) =>
                    `Pushed ${Number(count) || 0} reservation(s) to remote sheets.`,
                errorTitle: 'Persistence Failed',
            }
        );
    }

    function addPropertyTransaction(payload: Omit<PropertyFinance, 'id'>): Promise<boolean> {
        return runLoggedFinanceAction(
            () => financeStore.addPropertyTransaction(payload),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: `PROP-${payload.type.toUpperCase()}`,
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: payload.propertyId,
                },
            }),
            {
                bookingId: 'PROP-TX',
                guestName: `Add ${payload.category} failed`,
                propertyId: payload.propertyId,
            },
            {
                loadingTitle: 'Recording Property Entry...',
                loadingDesc: 'Syncing ledger row with Google Sheets & local storage.',
                successTitle: 'Property Ledger Updated',
                successDesc: `Saved ${payload.category} transaction.`,
                errorTitle: 'Save Failed',
            }
        );
    }
    function editPropertyTransaction(
        id: string,
        payload: Omit<PropertyFinance, 'id'>
    ): Promise<boolean> {
        const prev = financeStore.sheetPropertyFinances.find((i) => i.id === id);
        const diffs = computeRecordDiffs(prev, payload, PROPERTY_TX_FIELDS);
        return runLoggedFinanceAction(
            () => financeStore.updatePropertyTransaction(id, payload),
            () => ({
                updatedCount: 1,
                entry: {
                    type: 'updated',
                    bookingId: `PROP-${shortId(id)}`,
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: payload.propertyId,
                    diffs: diffs.length > 0 ? diffs : undefined,
                },
            }),
            {
                bookingId: `PROP-${shortId(id)}`,
                guestName: `Edit ${payload.category} failed`,
                propertyId: payload.propertyId,
            },
            {
                loadingTitle: 'Updating Property Entry...',
                loadingDesc: 'Syncing ledger changes to Google Sheets & Dexie.',
                successTitle: 'Property Ledger Updated',
                successDesc: `Saved changes to ${payload.category}.`,
                errorTitle: 'Update Failed',
            }
        );
    }
    async function removePropertyTransaction(id: string, category: string): Promise<boolean> {
        const confirmed = window.confirm(`Are you sure you want to delete this ${category} entry?`);
        if (!confirmed) return false;

        const existing = financeStore.sheetPropertyFinances.find((i) => i.id === id);
        const label = existing ? `${category} · ${formatIDR(existing.amount)}` : category;
        const propertyId = existing?.propertyId || 'Property_Transactions';
        return runLoggedFinanceAction(
            () => financeStore.deletePropertyTransaction(id),
            () => ({
                deletedCount: 1,
                entry: {
                    type: 'deleted',
                    bookingId: `PROP-${shortId(id)}`,
                    guestName: label,
                    propertyId,
                },
            }),
            {
                bookingId: `PROP-${shortId(id)}`,
                guestName: `Delete ${category} failed`,
                propertyId,
            },
            {
                loadingTitle: 'Deleting Record...',
                loadingDesc: 'Removing entry from Google Sheets & Dexie.',
                successTitle: 'Record Deleted',
                successDesc: `Successfully deleted ${category} record.`,
                errorTitle: 'Delete Failed',
            }
        );
    }

    function addPersonalTransaction(payload: Omit<PersonalFinance, 'id'>): Promise<boolean> {
        const isSavings = payload.category === 'Savings';
        const isGold = payload.category === 'Gold';
        return runLoggedFinanceAction(
            () => financeStore.addPersonalTransaction(payload),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: isSavings ? 'SAVINGS' : isGold ? 'GOLD-TX' : 'PERSONAL-TX',
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: payload.owner,
                },
            }),
            {
                bookingId: 'PERSONAL-TX',
                guestName: `Add ${payload.category} failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: isSavings
                    ? 'Allocating to Savings...'
                    : isGold
                      ? 'Recording Gold Purchase...'
                      : 'Saving Personal Record...',
                loadingDesc: isSavings
                    ? `Updating ${payload.owner}'s savings reserve.`
                    : `Logging ${payload.category} transaction for ${payload.owner}.`,
                successTitle: isSavings
                    ? 'Savings Updated'
                    : isGold
                      ? 'Gold Holding Added'
                      : 'Transaction Recorded',
                successDesc: isSavings
                    ? `Allocated to ${payload.savingsInstitution || 'BCA'} account.`
                    : isGold
                      ? `Allocated ${payload.goldWeightGrams ? payload.goldWeightGrams + 'g' : ''} to gold portfolio.`
                      : `Recorded ${payload.category} successfully.`,
                errorTitle: 'Transaction Failed',
            }
        );
    }
    function editPersonalTransaction(
        id: string,
        payload: Omit<PersonalFinance, 'id'>
    ): Promise<boolean> {
        const prev = financeStore.personalFinances.find((i) => i.id === id);
        const diffs = computeRecordDiffs(prev, payload, PERSONAL_TX_FIELDS);
        return runLoggedFinanceAction(
            () => financeStore.updatePersonalTransaction(id, payload),
            () => ({
                updatedCount: 1,
                entry: {
                    type: 'updated',
                    bookingId: `PERS-${shortId(id)}`,
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: payload.owner,
                    diffs: diffs.length > 0 ? diffs : undefined,
                },
            }),
            {
                bookingId: `PERS-${shortId(id)}`,
                guestName: `Edit ${payload.category} failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: 'Updating Record...',
                loadingDesc: `Syncing changes for ${payload.owner} to Google Sheets.`,
                successTitle: 'Record Updated',
                successDesc: `Successfully updated ${payload.category} transaction.`,
                errorTitle: 'Update Failed',
            }
        );
    }
    async function removePersonalTransaction(id: string, category: string): Promise<boolean> {
        const confirmed = window.confirm(`Are you sure you want to delete this ${category} entry?`);
        if (!confirmed) return false;

        const existing = financeStore.personalFinances.find((i) => i.id === id);
        const label = existing ? `${category} · ${formatIDR(existing.amount)}` : category;
        const owner = existing?.owner || 'Personal_Transactions';
        return runLoggedFinanceAction(
            () => financeStore.deletePersonalTransaction(id),
            () => ({
                deletedCount: 1,
                entry: {
                    type: 'deleted',
                    bookingId: `PERS-${shortId(id)}`,
                    guestName: label,
                    propertyId: owner,
                },
            }),
            {
                bookingId: `PERS-${shortId(id)}`,
                guestName: `Delete ${category} failed`,
                propertyId: owner,
            },
            {
                loadingTitle: 'Deleting Record...',
                loadingDesc: 'Removing entry from Google Sheets & Dexie.',
                successTitle: 'Record Deleted',
                successDesc: `Successfully deleted ${category} transaction.`,
                errorTitle: 'Delete Failed',
            }
        );
    }

    function addSharedTransaction(payload: Omit<SharedFinance, 'id'>): Promise<boolean> {
        return runLoggedFinanceAction(
            () => financeStore.addSharedTransaction(payload),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: `SHARED-${payload.type.toUpperCase()}`,
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: 'Shared',
                },
            }),
            {
                bookingId: 'SHARED-TX',
                guestName: `Add ${payload.category} failed`,
                propertyId: 'Shared',
            },
            {
                loadingTitle: 'Recording Household Entry...',
                loadingDesc: 'Appending transaction to Shared Household ledger.',
                successTitle: 'Shared Ledger Updated',
                successDesc: `Logged household entry: ${payload.category}.`,
                errorTitle: 'Save Failed',
            }
        );
    }
    function editSharedTransaction(
        id: string,
        payload: Omit<SharedFinance, 'id'>
    ): Promise<boolean> {
        const prev = financeStore.sharedFinances.find((i) => i.id === id);
        const diffs = computeRecordDiffs(prev, payload, SHARED_TX_FIELDS);
        return runLoggedFinanceAction(
            () => financeStore.updateSharedTransaction(id, payload),
            () => ({
                updatedCount: 1,
                entry: {
                    type: 'updated',
                    bookingId: `SHARED-${shortId(id)}`,
                    guestName: `${payload.category} · ${formatIDR(payload.amount)}`,
                    propertyId: 'Shared',
                    diffs: diffs.length > 0 ? diffs : undefined,
                },
            }),
            {
                bookingId: `SHARED-${shortId(id)}`,
                guestName: `Edit ${payload.category} failed`,
                propertyId: 'Shared',
            },
            {
                loadingTitle: 'Updating Household Entry...',
                loadingDesc: 'Syncing changes to Shared Household ledger.',
                successTitle: 'Entry Updated',
                successDesc: `Successfully updated ${payload.category} entry.`,
                errorTitle: 'Update Failed',
            }
        );
    }
    async function removeSharedTransaction(id: string, category: string): Promise<boolean> {
        const confirmed = window.confirm(
            `Are you sure you want to delete this ${category} shared entry?`
        );
        if (!confirmed) return false;

        const existing = financeStore.sharedFinances.find((i) => i.id === id);
        const label = existing ? `${category} · ${formatIDR(existing.amount)}` : category;
        return runLoggedFinanceAction(
            () => financeStore.deleteSharedTransaction(id),
            () => ({
                deletedCount: 1,
                entry: {
                    type: 'deleted',
                    bookingId: `SHARED-${shortId(id)}`,
                    guestName: label,
                    propertyId: 'Shared',
                },
            }),
            {
                bookingId: `SHARED-${shortId(id)}`,
                guestName: `Delete ${category} failed`,
                propertyId: 'Shared',
            },
            {
                loadingTitle: 'Deleting Shared Record...',
                loadingDesc: 'Removing entry from Google Sheets & Dexie.',
                successTitle: 'Record Deleted',
                successDesc: `Successfully deleted ${category} entry.`,
                errorTitle: 'Delete Failed',
            }
        );
    }

    function settleRecurringCommitment(item: ProjectedRecurringItem): Promise<boolean> {
        const target =
            item.targetLedger === 'Property'
                ? item.propertyId || 'piyungan'
                : item.targetLedger === 'Personal'
                  ? item.owner || 'Personal'
                  : 'Shared';
        return runLoggedFinanceAction(
            () => financeStore.settleRecurringItem(item),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: 'RECURRING',
                    guestName: `Settled ${item.category} · ${formatIDR(item.amount)}`,
                    propertyId: target,
                },
            }),
            {
                bookingId: 'RECURRING',
                guestName: `Settle ${item.category} failed`,
                propertyId: target,
            },
            {
                loadingTitle: 'Posting Recurring Bill...',
                loadingDesc: `Logging ${item.category} to ${item.targetLedger} ledger.`,
                successTitle: 'Bill Posted',
                successDesc: `${item.category} recorded as settled for ${item.cycleMonth}.`,
                errorTitle: 'Failed to Post',
            }
        );
    }

    function executeOwnerTransfer(
        payload: Omit<OwnerTransfer, 'id'> & { splitAmounts?: { danh: number; citra: number } }
    ): Promise<boolean> {
        const isBoth = payload.targetAccount === 'Split';
        const isUnequalSplit =
            Boolean(payload.splitAmounts) &&
            payload.splitAmounts!.danh !== payload.splitAmounts!.citra;
        const summary = isBoth
            ? isUnequalSplit
                ? `Split payout · Danh ${formatIDR(payload.splitAmounts!.danh)} & Citra ${formatIDR(payload.splitAmounts!.citra)}`
                : `Split payout to Danh & Citra · ${formatIDR(payload.splitAmounts?.danh ?? payload.amount)} each`
            : `Payout to ${payload.targetAccount} · ${formatIDR(payload.amount)}`;
        return runLoggedFinanceAction(
            () => financeStore.recordOwnerTransfer(payload),
            () => ({
                importedCount: isBoth ? 4 : 2,
                entry: {
                    type: 'imported',
                    bookingId: 'OWNER-TRANSFER',
                    guestName: summary,
                    propertyId: payload.sourcePropertyId,
                },
            }),
            {
                bookingId: 'OWNER-TRANSFER',
                guestName: 'Owner transfer failed',
                propertyId: payload.sourcePropertyId,
            },
            {
                loadingTitle: isBoth ? 'Processing Dual Payout...' : 'Executing Transfer...',
                loadingDesc: isBoth
                    ? 'Crediting Danh Nguyen and Citra Ayu Wardani simultaneously.'
                    : `Moving funds from property revenue to ${payload.targetAccount}.`,
                successTitle: 'Payout Completed',
                successDesc: isBoth
                    ? 'Both Danh Nguyen and Citra Ayu Wardani received payout.'
                    : `Successfully allocated funds to ${payload.targetAccount}.`,
                errorTitle: 'Transfer Failed',
            }
        );
    }

    function executePeerLoan(payload: {
        fromOwner: LoanAccount;
        toOwner: LoanAccount;
        amount: number;
        date: string;
        isRepayment: boolean;
        notes?: string;
    }): Promise<boolean> {
        const fromLabel =
            payload.fromOwner === 'Shared' ? 'Shared' : payload.fromOwner.split(' ')[0];
        const toLabel = payload.toOwner === 'Shared' ? 'Shared' : payload.toOwner.split(' ')[0];
        const actionWord = payload.isRepayment ? 'Repayment' : 'Loan';
        return runLoggedFinanceAction(
            () => financeStore.recordPeerLoan(payload),
            () => ({
                importedCount: 2,
                entry: {
                    type: 'imported',
                    bookingId: 'PEER-LOAN',
                    guestName: `${actionWord}: ${fromLabel} → ${toLabel} · ${formatIDR(payload.amount)}`,
                    propertyId: `${fromLabel} ↔ ${toLabel}`,
                },
            }),
            {
                bookingId: 'PEER-LOAN',
                guestName: `${actionWord} sync failed`,
                propertyId: `${fromLabel} ↔ ${toLabel}`,
            },
            {
                loadingTitle: payload.isRepayment ? 'Recording Payback...' : 'Recording Loan...',
                loadingDesc: `Syncing dual entries between ${fromLabel} and ${toLabel}.`,
                successTitle: payload.isRepayment ? 'Payback Recorded' : 'Loan Recorded',
                successDesc: `Logged ${payload.isRepayment ? 'repayment' : 'loan'} across both ledgers.`,
                errorTitle: 'Sync Failed',
            }
        );
    }

    function createSavingGoal(payload: Omit<SavingGoal, 'id'>): Promise<boolean> {
        return runLoggedFinanceAction(
            () => financeStore.addSavingGoal(payload),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: 'SAVING-GOAL',
                    guestName: `${payload.name} · ${formatIDR(payload.targetAmount)}`,
                    propertyId: payload.owner,
                },
            }),
            {
                bookingId: 'SAVING-GOAL',
                guestName: `Create goal "${payload.name}" failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: 'Creating Savings Goal...',
                loadingDesc: `Setting up target "${payload.name}" for ${payload.owner}.`,
                successTitle: 'Goal Created',
                successDesc: `Successfully added ${payload.name} target.`,
                errorTitle: 'Failed to Save Goal',
            }
        );
    }
    function editSavingGoal(id: string, payload: Omit<SavingGoal, 'id'>): Promise<boolean> {
        const prev = financeStore.savingGoals.find((g) => g.id === id);
        const diffs = computeRecordDiffs(prev, payload, SAVING_GOAL_FIELDS);
        return runLoggedFinanceAction(
            () => financeStore.updateSavingGoal(id, payload),
            () => ({
                updatedCount: 1,
                entry: {
                    type: 'updated',
                    bookingId: `GOAL-${shortId(id)}`,
                    guestName: `${payload.name} · ${formatIDR(payload.targetAmount)}`,
                    propertyId: payload.owner,
                    diffs: diffs.length > 0 ? diffs : undefined,
                },
            }),
            {
                bookingId: `GOAL-${shortId(id)}`,
                guestName: `Edit goal "${payload.name}" failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: 'Updating Savings Goal...',
                loadingDesc: `Syncing target "${payload.name}" to Google Sheets & local cache.`,
                successTitle: 'Goal Updated',
                successDesc: `Successfully updated target "${payload.name}".`,
                errorTitle: 'Update Failed',
            }
        );
    }
    async function removeSavingGoal(id: string, name: string): Promise<boolean> {
        const confirmed = window.confirm(`Delete savings goal "${name}"?`);
        if (!confirmed) return false;

        const existing = financeStore.savingGoals.find((g) => g.id === id);
        const owner = existing?.owner || 'Saving_Goals';
        return runLoggedFinanceAction(
            () => financeStore.deleteSavingGoal(id),
            () => ({
                deletedCount: 1,
                entry: {
                    type: 'deleted',
                    bookingId: `GOAL-${shortId(id)}`,
                    guestName: existing ? `${name} · ${formatIDR(existing.targetAmount)}` : name,
                    propertyId: owner,
                },
            }),
            {
                bookingId: `GOAL-${shortId(id)}`,
                guestName: `Delete goal "${name}" failed`,
                propertyId: owner,
            },
            {
                loadingTitle: 'Deleting Goal...',
                loadingDesc: `Removing "${name}" from Google Sheets & local cache.`,
                successTitle: 'Goal Deleted',
                successDesc: `Successfully deleted target "${name}".`,
                errorTitle: 'Delete Failed',
            }
        );
    }

    function addGoldPurchase(payload: Omit<GoldAsset, 'id'>): Promise<boolean> {
        return runLoggedFinanceAction(
            () => financeStore.addGoldPurchase(payload),
            () => ({
                importedCount: 1,
                entry: {
                    type: 'imported',
                    bookingId: 'GOLD-ASSET',
                    guestName: `${payload.weightGrams}g ${payload.type} · ${formatIDR(payload.buyPriceTotal)}`,
                    propertyId: payload.owner,
                },
            }),
            {
                bookingId: 'GOLD-ASSET',
                guestName: `Add ${payload.weightGrams}g ${payload.type} failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: 'Recording Gold Purchase...',
                loadingDesc: `Syncing ${payload.weightGrams}g of ${payload.type} to Google Sheets & Dexie.`,
                successTitle: 'Gold Holding Added',
                successDesc: `Successfully added ${payload.weightGrams}g ${payload.type} asset.`,
                errorTitle: 'Save Failed',
            }
        );
    }
    function editGoldAsset(id: string, payload: Omit<GoldAsset, 'id'>): Promise<boolean> {
        const prev = financeStore.goldAssets.find((g) => g.id === id);
        const diffs = computeRecordDiffs(prev, payload, GOLD_ASSET_FIELDS);
        return runLoggedFinanceAction(
            () => financeStore.updateGoldAsset(id, payload),
            () => ({
                updatedCount: 1,
                entry: {
                    type: 'updated',
                    bookingId: `GOLD-${shortId(id)}`,
                    guestName: `${payload.weightGrams}g ${payload.type} · ${formatIDR(payload.buyPriceTotal)}`,
                    propertyId: payload.owner,
                    diffs: diffs.length > 0 ? diffs : undefined,
                },
            }),
            {
                bookingId: `GOLD-${shortId(id)}`,
                guestName: `Edit ${payload.type} failed`,
                propertyId: payload.owner,
            },
            {
                loadingTitle: 'Updating Gold Asset...',
                loadingDesc: `Syncing ${payload.weightGrams}g of ${payload.type} to Google Sheets & Dexie.`,
                successTitle: 'Gold Holding Updated',
                successDesc: `Successfully saved changes to ${payload.type} holding.`,
                errorTitle: 'Update Failed',
            }
        );
    }
    async function removeGoldAsset(
        id: string,
        type: string,
        weightGrams: number
    ): Promise<boolean> {
        const confirmed = window.confirm(
            `Are you sure you want to delete this ${weightGrams}g ${type} gold holding?`
        );
        if (!confirmed) return false;

        const existing = financeStore.goldAssets.find((g) => g.id === id);
        const owner = existing?.owner || 'Gold_Assets';
        return runLoggedFinanceAction(
            () => financeStore.deleteGoldAsset(id),
            () => ({
                deletedCount: 1,
                entry: {
                    type: 'deleted',
                    bookingId: `GOLD-${shortId(id)}`,
                    guestName: `${weightGrams}g ${type}`,
                    propertyId: owner,
                },
            }),
            {
                bookingId: `GOLD-${shortId(id)}`,
                guestName: `Delete ${weightGrams}g ${type} failed`,
                propertyId: owner,
            },
            {
                loadingTitle: 'Deleting Gold Asset...',
                loadingDesc: 'Removing holding from Google Sheets & Dexie.',
                successTitle: 'Gold Holding Deleted',
                successDesc: `Successfully deleted ${weightGrams}g ${type} asset.`,
                errorTitle: 'Delete Failed',
            }
        );
    }

    return {
        syncAllFinancialData,
        addPropertyTransaction,
        editPropertyTransaction,
        removePropertyTransaction,
        persistDexieBookings,
        addPersonalTransaction,
        editPersonalTransaction,
        removePersonalTransaction,
        addSharedTransaction,
        editSharedTransaction,
        removeSharedTransaction,
        executeOwnerTransfer,
        settleRecurringCommitment,
        createSavingGoal,
        editSavingGoal,
        removeSavingGoal,
        addGoldPurchase,
        editGoldAsset,
        removeGoldAsset,
        executePeerLoan,
    };
}

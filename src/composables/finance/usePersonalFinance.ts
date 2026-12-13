import { computed, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { db } from '@/db';
import { normalizeDate } from '@/utils/date';
import type {
    PersonalFinance,
    SharedFinance,
    AggregatedSavingsAccount,
    PersonalOwner,
    OwnerMonthlyMetrics,
    PropertyMonthlyMetrics,
    LoanAccount,
    OwnerTransfer,
} from '@/types/finance';
import {
    REGEX_SAVINGS_TAG,
    isDateInMonth,
    sortNewestFirst,
    calculateGrowthPct,
} from '@/utils/finance';

const SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const PERSONAL_PAYOUT_TARGETS = new Set<string>(['Danh Nguyen', 'Citra Ayu Wardani']);

function sumPersonalOwnerPayouts(
    transfers: OwnerTransfer[],
    cycle?: string,
    maxCycle?: string
): number {
    let total = 0;

    for (let i = 0; i < transfers.length; i++) {
        const transfer = transfers[i];
        if (!transfer?.date) continue;
        if (cycle && !isDateInMonth(transfer.date, cycle)) continue;
        if (maxCycle && normalizeDate(transfer.date).slice(0, 7) > maxCycle) continue;
        if (!PERSONAL_PAYOUT_TARGETS.has(transfer.targetAccount)) continue;
        total += Number(transfer.amount) || 0;
    }

    return total;
}

function calculateCumulativeNet(
    personalList: PersonalFinance[],
    sharedList: SharedFinance[],
    owner: PersonalOwner | 'Shared',
    maxCycle: string,
    allTimePropertyNet = 0,
    transfers: OwnerTransfer[] = []
): number {
    let inflow = 0;
    let outflow = 0;
    let savings = 0;

    const items: (PersonalFinance | SharedFinance)[] =
        owner === 'Shared' ? sharedList : personalList.filter((item) => item.owner === owner);

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item?.date) continue;
        if (normalizeDate(item.date).slice(0, 7) > maxCycle) continue;

        const category = item.category?.toLowerCase().trim();
        if (owner === 'Shared' && category === 'mai house jogja share') continue;

        const amount = Number(item.amount) || 0;
        if (category === 'savings') {
            savings += amount;
        } else if (category !== 'gold' && category !== 'loan') {
            if (item.type === 'income') {
                inflow += amount;
            } else if (item.type === 'expense' || item.type === 'fixed_cost') {
                outflow += amount;
            }
        }
    }

    if (owner === 'Shared') {
        const personalPayouts = sumPersonalOwnerPayouts(transfers, undefined, maxCycle);
        inflow += allTimePropertyNet - personalPayouts;
    }

    return inflow - outflow - savings;
}
function calculateOwnerMetrics(
    personalList: PersonalFinance[],
    sharedList: SharedFinance[],
    owner: PersonalOwner | 'Shared',
    currentCycle: string,
    prevCycle: string,
    propertyMetrics?: PropertyMonthlyMetrics,
    transfers: OwnerTransfer[] = []
): OwnerMonthlyMetrics {
    let inflow = 0;
    let outflow = 0;
    let savings = 0;
    let loanCashFlow = 0;
    let prevInflow = 0;
    let prevOutflow = 0;

    const items: (PersonalFinance | SharedFinance)[] =
        owner === 'Shared' ? sharedList : personalList.filter((item) => item.owner === owner);

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item?.date) continue;

        const category = item.category?.toLowerCase().trim();
        if (owner === 'Shared' && category === 'mai house jogja share') continue;

        const amount = Number(item.amount) || 0;
        const isCurrent = isDateInMonth(item.date, currentCycle);
        const isPrev = isDateInMonth(item.date, prevCycle);

        if (isCurrent) {
            if (category === 'savings') {
                savings += amount;
            } else if (category === 'loan') {
                loanCashFlow += item.type === 'income' ? amount : -amount;
            } else if (category !== 'gold') {
                if (item.type === 'income') {
                    inflow += amount;
                } else if (item.type === 'expense' || item.type === 'fixed_cost') {
                    outflow += amount;
                }
            }
        }

        if (isPrev) {
            if (category !== 'savings' && category !== 'gold' && category !== 'loan') {
                if (item.type === 'income') {
                    prevInflow += amount;
                } else if (item.type === 'expense' || item.type === 'fixed_cost') {
                    prevOutflow += amount;
                }
            }
        }
    }

    if (owner === 'Shared' && propertyMetrics) {
        const currentPersonalPayouts = sumPersonalOwnerPayouts(transfers, currentCycle);
        const prevPersonalPayouts = sumPersonalOwnerPayouts(transfers, prevCycle);
        const prevPropertyNet = propertyMetrics.prevRevenue - propertyMetrics.prevExpenses;

        inflow += propertyMetrics.netProfit - currentPersonalPayouts;
        prevInflow += prevPropertyNet - prevPersonalPayouts;
    }

    return {
        inflow,
        outflow,
        savings,
        loan: loanCashFlow,
        net: inflow - outflow - savings,
        prevInflow,
        prevOutflow,
        revenueGrowthPct: calculateGrowthPct(inflow, prevInflow),
        expenseGrowthPct: calculateGrowthPct(outflow, prevOutflow),
    };
}

export function usePersonalFinance(
    personalFinances: ShallowRef<PersonalFinance[]>,
    sharedFinances: ShallowRef<SharedFinance[]>,
    selectedMonth: Ref<string>,
    previousMonth: Ref<string>,
    propertyMetrics: ComputedRef<PropertyMonthlyMetrics>,
    allTimePropertyNet: ComputedRef<number>,
    transfers: ShallowRef<OwnerTransfer[]>
) {
    const { appendSheetRow, updateSheetRowById, deleteSheetRowById } = useGoogleSheets();

    const filteredPersonalFinances = computed<PersonalFinance[]>(() =>
        personalFinances.value
            .filter((item) => isDateInMonth(item.date, selectedMonth.value))
            .sort(sortNewestFirst)
    );
    const filteredSharedFinances = computed<SharedFinance[]>(() =>
        sharedFinances.value
            .filter((item) => isDateInMonth(item.date, selectedMonth.value))
            .sort(sortNewestFirst)
    );
    const dynamicSavingsTransactions = computed<PersonalFinance[]>(() =>
        personalFinances.value
            .filter((item) => item.category.trim().toLowerCase() === 'savings')
            .sort(sortNewestFirst)
    );
    const dynamicSavingsAccounts = computed<AggregatedSavingsAccount[]>(() => {
        const groups = new Map<string, AggregatedSavingsAccount>();
        const txs = dynamicSavingsTransactions.value;

        for (let i = 0; i < txs.length; i++) {
            const tx = txs[i];
            if (!tx) continue;

            let inst = tx.savingsInstitution?.trim() || '';
            if (!inst && tx.notes) {
                const match = REGEX_SAVINGS_TAG.exec(tx.notes);
                inst = match?.[1] || 'BCA';
            } else if (!inst) {
                inst = 'BCA';
            }

            const groupKey = `${tx.owner}-${inst.toLowerCase()}`;
            const existing = groups.get(groupKey);
            const amount = Number(tx.amount) || 0;

            if (existing) {
                existing.balance += amount;
                existing.transactionCount += 1;
                if (tx.date > existing.lastUpdated) existing.lastUpdated = tx.date;
            } else {
                groups.set(groupKey, {
                    key: groupKey,
                    owner: tx.owner,
                    institution: inst,
                    balance: amount,
                    lastUpdated: tx.date,
                    transactionCount: 1,
                });
            }
        }

        return Array.from(groups.values()).sort((a, b) => b.balance - a.balance);
    });
    const dynamicTotalSavings = computed<number>(() =>
        dynamicSavingsAccounts.value.reduce((sum, acc) => sum + acc.balance, 0)
    );

    const danhMetrics = computed<OwnerMonthlyMetrics>(() =>
        calculateOwnerMetrics(
            personalFinances.value,
            sharedFinances.value,
            'Danh Nguyen',
            selectedMonth.value,
            previousMonth.value
        )
    );
    const citraMetrics = computed<OwnerMonthlyMetrics>(() =>
        calculateOwnerMetrics(
            personalFinances.value,
            sharedFinances.value,
            'Citra Ayu Wardani',
            selectedMonth.value,
            previousMonth.value
        )
    );
    const sharedMetrics = computed<OwnerMonthlyMetrics>(() =>
        calculateOwnerMetrics(
            personalFinances.value,
            sharedFinances.value,
            'Shared',
            selectedMonth.value,
            previousMonth.value,
            propertyMetrics.value,
            transfers.value
        )
    );
    const allHouseholdMetrics = computed<OwnerMonthlyMetrics>(() => {
        const d = danhMetrics.value;
        const c = citraMetrics.value;
        const s = sharedMetrics.value;
        const inflow = d.inflow + c.inflow + s.inflow;
        const outflow = d.outflow + c.outflow + s.outflow;
        const savings = d.savings + c.savings + s.savings;
        const loanCashFlow = d.loan + c.loan + s.loan;
        const prevInflow = d.prevInflow + c.prevInflow + s.prevInflow;
        const prevOutflow = d.prevOutflow + c.prevOutflow + s.prevOutflow;

        return {
            inflow,
            outflow,
            savings,
            loan: loanCashFlow,
            net: inflow - outflow,
            prevInflow,
            prevOutflow,
            revenueGrowthPct: calculateGrowthPct(inflow, prevInflow),
            expenseGrowthPct: calculateGrowthPct(outflow, prevOutflow),
        };
    });

    const remainingNetByOwner = computed<Record<PersonalOwner | 'Shared', number>>(() => ({
        'Danh Nguyen': calculateCumulativeNet(
            personalFinances.value,
            sharedFinances.value,
            'Danh Nguyen',
            selectedMonth.value
        ),
        'Citra Ayu Wardani': calculateCumulativeNet(
            personalFinances.value,
            sharedFinances.value,
            'Citra Ayu Wardani',
            selectedMonth.value
        ),
        Shared: calculateCumulativeNet(
            personalFinances.value,
            sharedFinances.value,
            'Shared',
            selectedMonth.value,
            allTimePropertyNet.value,
            transfers.value
        ),
    }));
    const totalRemainingNet = computed<number>(() => {
        const byOwner = remainingNetByOwner.value;
        return byOwner['Danh Nguyen'] + byOwner['Citra Ayu Wardani'] + byOwner.Shared;
    });

    function getOwnerRemainingNet(owner: PersonalOwner | 'Shared' | 'All' = 'All'): number {
        if (owner === 'All') return totalRemainingNet.value;
        return remainingNetByOwner.value[owner];
    }
    function getOwnerFinancialMetrics(
        owner: PersonalOwner | 'Shared' | 'All' = 'All'
    ): OwnerMonthlyMetrics {
        if (owner === 'All') return allHouseholdMetrics.value;
        if (owner === 'Danh Nguyen') return danhMetrics.value;
        if (owner === 'Citra Ayu Wardani') return citraMetrics.value;
        return sharedMetrics.value;
    }
    function formatTransactionNotes(
        category: PersonalFinance['category'],
        existingNotes?: string
    ): string {
        const normalizedCategory = category.trim().toLowerCase();
        const trimmedNotes = existingNotes?.trim() || '';

        let prefix = '';

        if (normalizedCategory === 'loan') {
            prefix = '[LOAN]';
        } else if (normalizedCategory === 'savings') {
            prefix = '[SAVINGS]';
        }

        if (!prefix) return trimmedNotes;
        if (
            (prefix === '[LOAN]' && /^\[LOAN(?::|\])/i.test(trimmedNotes)) ||
            (prefix === '[SAVINGS]' && /^\[SAVINGS(?::|\])/i.test(trimmedNotes))
        ) {
            return trimmedNotes;
        }

        return trimmedNotes ? `${prefix} ${trimmedNotes}` : prefix;
    }

    async function appendLoanLedgerEntry(
        account: LoanAccount,
        type: 'income' | 'expense',
        amount: number,
        cleanDate: string,
        notes: string,
        createdAt: string
    ): Promise<void> {
        const id = crypto.randomUUID();

        if (account === 'Shared') {
            const item: SharedFinance = {
                id,
                type,
                category: 'Loan',
                amount,
                date: cleanDate,
                notes,
                createdAt,
            };

            await appendSheetRow(
                SPREADSHEET_ID,
                [id, type, 'Loan', amount, cleanDate, notes],
                "'Shared_Transactions'!A1"
            );

            sharedFinances.value = [...sharedFinances.value, item];
            await db.sharedFinances.put(item);
            return;
        }

        const item: PersonalFinance = {
            id,
            owner: account,
            type,
            category: 'Loan',
            amount,
            date: cleanDate,
            notes,
            createdAt,
        };

        await appendSheetRow(
            SPREADSHEET_ID,
            [id, account, type, 'Loan', amount, cleanDate, notes, '', ''],
            "'Personal_Transactions'!A1"
        );

        personalFinances.value = [...personalFinances.value, item];
        await db.personalFinances.put(item);
    }
    async function recordPeerLoan(payload: {
        fromOwner: LoanAccount;
        toOwner: LoanAccount;
        amount: number;
        date: string;
        isRepayment: boolean;
        notes?: string;
    }): Promise<void> {
        if (!SPREADSHEET_ID) throw new Error('Missing Google Sheets configuration.');

        const cleanDate = normalizeDate(payload.date);
        const amount = Number(payload.amount);
        const createdAt = new Date().toISOString();
        const actionLabel = payload.isRepayment ? 'Repayment' : 'Loan';
        const memoSuffix = payload.notes?.trim() ? ` - ${payload.notes.trim()}` : '';

        await Promise.all([
            appendLoanLedgerEntry(
                payload.fromOwner,
                'expense',
                amount,
                cleanDate,
                `[LOAN] ${actionLabel} to ${payload.toOwner}${memoSuffix}`,
                createdAt
            ),
            appendLoanLedgerEntry(
                payload.toOwner,
                'income',
                amount,
                cleanDate,
                `[LOAN] ${actionLabel} from ${payload.fromOwner}${memoSuffix}`,
                createdAt
            ),
        ]);
    }
    async function addPersonalTransaction(payload: Omit<PersonalFinance, 'id'>): Promise<void> {
        if (!SPREADSHEET_ID) throw new Error('Missing Google Sheets database configuration.');

        const id = crypto.randomUUID();
        const cleanDate = normalizeDate(payload.date);
        const createdAt = new Date().toISOString();
        const customNotes = formatTransactionNotes(payload.category, payload.notes);

        const item: PersonalFinance = {
            ...payload,
            id,
            date: cleanDate,
            notes: customNotes,
            createdAt,
        };

        await appendSheetRow(
            SPREADSHEET_ID,
            [
                id,
                item.owner,
                item.type,
                item.category,
                item.amount,
                cleanDate,
                customNotes,
                item.savingsInstitution || '',
                item.goldWeightGrams || '',
            ],
            "'Personal_Transactions'!A1"
        );

        personalFinances.value = [...personalFinances.value, item];
        await db.personalFinances.put(item);
    }
    async function addSharedTransaction(payload: Omit<SharedFinance, 'id'>): Promise<void> {
        const id = crypto.randomUUID();
        const cleanDate = normalizeDate(payload.date);
        const createdAt = new Date().toISOString();

        const item: SharedFinance = {
            ...payload,
            id,
            date: cleanDate,
            createdAt,
        };

        await appendSheetRow(
            SPREADSHEET_ID,
            [id, item.type, item.category, item.amount, cleanDate, item.notes],
            "'Shared_Transactions'!A1"
        );

        sharedFinances.value = [...sharedFinances.value, item];
        await db.sharedFinances.put(item);
    }
    async function updatePersonalTransaction(
        id: string,
        payload: Omit<PersonalFinance, 'id'>
    ): Promise<void> {
        const existing = personalFinances.value.find((i) => i.id === id);
        const cleanDate = normalizeDate(payload.date);
        const updatedRecord: PersonalFinance = {
            ...payload,
            id,
            date: cleanDate,
            createdAt: existing?.createdAt ?? payload.createdAt,
        };

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [
                id,
                updatedRecord.owner,
                updatedRecord.type,
                updatedRecord.category,
                updatedRecord.amount,
                cleanDate,
                updatedRecord.notes,
                updatedRecord.savingsInstitution || '',
                updatedRecord.goldWeightGrams || '',
            ],
            'Personal_Transactions'
        );

        personalFinances.value = personalFinances.value.map((i) =>
            i.id === id ? updatedRecord : i
        );
        await db.personalFinances.put(updatedRecord);
    }
    async function updateSharedTransaction(
        id: string,
        payload: Omit<SharedFinance, 'id'>
    ): Promise<void> {
        const cleanDate = normalizeDate(payload.date);
        const updatedRecord: SharedFinance = { ...payload, id, date: cleanDate };

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [
                id,
                updatedRecord.type,
                updatedRecord.category,
                updatedRecord.amount,
                cleanDate,
                updatedRecord.notes,
            ],
            'Shared_Transactions'
        );

        sharedFinances.value = sharedFinances.value.map((i) => (i.id === id ? updatedRecord : i));
        await db.sharedFinances.put(updatedRecord);
    }
    async function deletePersonalTransaction(id: string): Promise<void> {
        await deleteSheetRowById(SPREADSHEET_ID, id, 'Personal_Transactions');
        personalFinances.value = personalFinances.value.filter((i) => i.id !== id);
        await db.personalFinances.delete(id);
    }
    async function deleteSharedTransaction(id: string): Promise<void> {
        await deleteSheetRowById(SPREADSHEET_ID, id, 'Shared_Transactions');
        sharedFinances.value = sharedFinances.value.filter((i) => i.id !== id);
        await db.sharedFinances.delete(id);
    }

    return {
        filteredPersonalFinances,
        filteredSharedFinances,
        dynamicSavingsTransactions,
        dynamicSavingsAccounts,
        dynamicTotalSavings,
        remainingNetByOwner,
        totalRemainingNet,
        getOwnerRemainingNet,
        getOwnerFinancialMetrics,
        addPersonalTransaction,
        addSharedTransaction,
        updatePersonalTransaction,
        updateSharedTransaction,
        deletePersonalTransaction,
        deleteSharedTransaction,
        recordPeerLoan,
    };
}

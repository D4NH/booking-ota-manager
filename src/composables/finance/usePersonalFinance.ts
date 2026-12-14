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
} from '@/types/finance';
import {
    REGEX_SAVINGS_TAG,
    sortNewestFirst,
    calculateGrowthPct,
    calculateTotalOwnerPayout,
} from '@/utils/finance';

interface OwnerLedgerAccumulator {
    inflow: number;
    outflow: number;
    savings: number;
    loan: number;
    prevInflow: number;
    prevOutflow: number;
    cumInflow: number;
    cumOutflow: number;
    cumSavings: number;
}

type AccountKey = PersonalOwner | 'Shared';

const SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const NOTE_TAG_BY_CATEGORY: Record<string, string> = {
    loan: 'LOAN',
    savings: 'SAVINGS',
};

function getMonthKey(dateStr: string): string {
    if (dateStr.length >= 7 && dateStr[4] === '-') {
        return dateStr.slice(0, 7);
    }
    return normalizeDate(dateStr).slice(0, 7);
}
function createEmptyAccumulator(): OwnerLedgerAccumulator {
    return {
        inflow: 0,
        outflow: 0,
        savings: 0,
        loan: 0,
        prevInflow: 0,
        prevOutflow: 0,
        cumInflow: 0,
        cumOutflow: 0,
        cumSavings: 0,
    };
}
function accumulateLedgerItem(
    acc: OwnerLedgerAccumulator,
    item: PersonalFinance | SharedFinance,
    currentCycle: string,
    prevCycle: string
): void {
    const category = item.category?.toLowerCase().trim() || '';
    const monthKey = getMonthKey(item.date);
    const amount = Number(item.amount) || 0;
    const isIncome = item.type === 'income';
    const isOutflowType = item.type === 'expense' || item.type === 'fixed_cost';

    if (monthKey <= currentCycle) {
        if (category === 'savings') {
            acc.cumSavings += amount;
        } else if (category !== 'gold' && category !== 'loan') {
            if (isIncome) acc.cumInflow += amount;
            else if (isOutflowType) acc.cumOutflow += amount;
        }
    }

    if (monthKey === currentCycle) {
        if (category === 'savings') {
            acc.savings += amount;
        } else if (category === 'loan') {
            acc.loan += isIncome ? amount : -amount;
        } else if (category !== 'gold') {
            if (isIncome) acc.inflow += amount;
            else if (isOutflowType) acc.outflow += amount;
        }
    } else if (monthKey === prevCycle) {
        if (category !== 'savings' && category !== 'gold' && category !== 'loan') {
            if (isIncome) acc.prevInflow += amount;
            else if (isOutflowType) acc.prevOutflow += amount;
        }
    }
}
function toOwnerMonthlyMetrics(acc: OwnerLedgerAccumulator): OwnerMonthlyMetrics {
    return {
        inflow: acc.inflow,
        outflow: acc.outflow,
        savings: acc.savings,
        loan: acc.loan,
        net: acc.inflow - acc.outflow - acc.savings,
        prevInflow: acc.prevInflow,
        prevOutflow: acc.prevOutflow,
        revenueGrowthPct: calculateGrowthPct(acc.inflow, acc.prevInflow),
        expenseGrowthPct: calculateGrowthPct(acc.outflow, acc.prevOutflow),
    };
}

export function usePersonalFinance(
    personalFinances: ShallowRef<PersonalFinance[]>,
    sharedFinances: ShallowRef<SharedFinance[]>,
    selectedMonth: Ref<string>,
    previousMonth: Ref<string>,
    propertyMetrics: ComputedRef<PropertyMonthlyMetrics>,
    allTimePropertyNetAfterDraws: ComputedRef<number>
) {
    const { appendSheetRow, updateSheetRowById, deleteSheetRowById } = useGoogleSheets();

    const filteredPersonalFinances = computed<PersonalFinance[]>(() => {
        const activeCycle = selectedMonth.value;
        return personalFinances.value
            .filter((item) => item.date && getMonthKey(item.date) === activeCycle)
            .sort(sortNewestFirst);
    });
    const filteredSharedFinances = computed<SharedFinance[]>(() => {
        const activeCycle = selectedMonth.value;
        return sharedFinances.value
            .filter((item) => item.date && getMonthKey(item.date) === activeCycle)
            .sort(sortNewestFirst);
    });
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

    const ownerLedgerStats = computed<Record<AccountKey, OwnerLedgerAccumulator>>(() => {
        const currentCycle = selectedMonth.value;
        const prevCycle = previousMonth.value;
        const stats: Record<AccountKey, OwnerLedgerAccumulator> = {
            'Danh Nguyen': createEmptyAccumulator(),
            'Citra Ayu Wardani': createEmptyAccumulator(),
            Shared: createEmptyAccumulator(),
        };

        const personalList = personalFinances.value;
        for (let i = 0; i < personalList.length; i++) {
            const item = personalList[i];
            if (!item?.date) continue;
            const acc = stats[item.owner];
            if (acc) {
                accumulateLedgerItem(acc, item, currentCycle, prevCycle);
            }
        }

        const sharedList = sharedFinances.value;
        const sharedAcc = stats.Shared;
        for (let i = 0; i < sharedList.length; i++) {
            const item = sharedList[i];
            if (!item?.date) continue;
            if (item.category?.toLowerCase().trim() === 'mai house jogja share') continue;
            accumulateLedgerItem(sharedAcc, item, currentCycle, prevCycle);
        }

        const prop = propertyMetrics.value;
        const prevPropertyNetAfterDraws =
            prop.prevRevenue - calculateTotalOwnerPayout(prop.prevRevenue) - prop.prevExpenses;

        sharedAcc.inflow += prop.netProfitAfterDraws;
        sharedAcc.prevInflow += prevPropertyNetAfterDraws;
        // Include remaining revenue from property to shared
        sharedAcc.cumInflow += allTimePropertyNetAfterDraws.value;

        return stats;
    });

    const danhMetrics = computed<OwnerMonthlyMetrics>(() =>
        toOwnerMonthlyMetrics(ownerLedgerStats.value['Danh Nguyen'])
    );
    const citraMetrics = computed<OwnerMonthlyMetrics>(() =>
        toOwnerMonthlyMetrics(ownerLedgerStats.value['Citra Ayu Wardani'])
    );
    const sharedMetrics = computed<OwnerMonthlyMetrics>(() =>
        toOwnerMonthlyMetrics(ownerLedgerStats.value.Shared)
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
            net: inflow - outflow - savings,
            prevInflow,
            prevOutflow,
            revenueGrowthPct: calculateGrowthPct(inflow, prevInflow),
            expenseGrowthPct: calculateGrowthPct(outflow, prevOutflow),
        };
    });
    const remainingNetByOwner = computed<Record<AccountKey, number>>(() => {
        const stats = ownerLedgerStats.value;
        return {
            'Danh Nguyen':
                stats['Danh Nguyen'].cumInflow -
                stats['Danh Nguyen'].cumOutflow -
                stats['Danh Nguyen'].cumSavings,
            'Citra Ayu Wardani':
                stats['Citra Ayu Wardani'].cumInflow -
                stats['Citra Ayu Wardani'].cumOutflow -
                stats['Citra Ayu Wardani'].cumSavings,
            Shared: stats.Shared.cumInflow - stats.Shared.cumOutflow - stats.Shared.cumSavings,
        };
    });
    const totalRemainingNet = computed<number>(() => {
        const byOwner = remainingNetByOwner.value;
        return byOwner['Danh Nguyen'] + byOwner['Citra Ayu Wardani'] + byOwner.Shared;
    });

    function getOwnerRemainingNet(owner: AccountKey | 'All' = 'All'): number {
        if (owner === 'All') return totalRemainingNet.value;
        return remainingNetByOwner.value[owner];
    }
    function getOwnerFinancialMetrics(owner: AccountKey | 'All' = 'All'): OwnerMonthlyMetrics {
        if (owner === 'All') return allHouseholdMetrics.value;
        if (owner === 'Danh Nguyen') return danhMetrics.value;
        if (owner === 'Citra Ayu Wardani') return citraMetrics.value;
        return sharedMetrics.value;
    }
    function formatTransactionNotes(
        category: PersonalFinance['category'],
        existingNotes?: string
    ): string {
        const trimmedNotes = existingNotes?.trim() || '';
        const tag = NOTE_TAG_BY_CATEGORY[category.trim().toLowerCase()];
        if (!tag) return trimmedNotes;

        const hasExistingTag = new RegExp(`^\\[${tag}(?::|\\])`, 'i').test(trimmedNotes);
        if (hasExistingTag) return trimmedNotes;

        return trimmedNotes ? `[${tag}] ${trimmedNotes}` : `[${tag}]`;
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
        const existing = sharedFinances.value.find((i) => i.id === id);
        const cleanDate = normalizeDate(payload.date);
        const updatedRecord: SharedFinance = {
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

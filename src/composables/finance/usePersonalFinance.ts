import { computed, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { db } from '@/db';
import { getCurrentDate, normalizeDate } from '@/utils/date';
import type {
    PersonalFinance,
    PersonalSavings,
    SharedFinance,
    AggregatedSavingsAccount,
    PersonalOwner,
    OwnerFinancialMetrics,
    PropertyFinancialMetrics,
    LoanAccount,
    SavingsCurrency,
} from '@/types/finance';
import {
    REGEX_SAVINGS_TAG,
    getPreviousMonthStr,
    sortNewestFirst,
    calculateGrowthPct,
    calculateOwnerPayout,
    calculateTotalOwnerPayout,
} from '@/utils/finance';

interface OwnerLedgerAccumulator {
    inflow: number;
    outflow: number;
    savings: number;
    loan: number;
    prevInflow: number;
    prevOutflow: number;
    propertyPayoutReceived: number;
    annualInflow: number;
    annualOutflow: number;
    annualSavings: number;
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
function resolveSavingsInstitution(
    tx: Pick<PersonalFinance, 'savingsInstitution' | 'notes'>
): string {
    const explicit = tx.savingsInstitution?.trim();
    if (explicit) return explicit;

    if (tx.notes) {
        const match = REGEX_SAVINGS_TAG.exec(tx.notes);
        if (match?.[1]) return match[1];
    }

    return 'BCA';
}
function resolveAccountCurrency(
    owner: PersonalOwner,
    institution: string,
    savedAccounts: PersonalSavings[]
): SavingsCurrency {
    const key = `${owner}-${institution.toLowerCase()}`;
    const match = savedAccounts.find(
        (s) =>
            s.id === key ||
            (s.owner === owner && s.institution.trim().toLowerCase() === institution.toLowerCase())
    );
    if (match?.currency === 'EUR' || match?.currency === 'IDR') {
        return match.currency;
    }
    return institution.trim().toLowerCase() === 'bca_forex' ? 'EUR' : 'IDR';
}
function createEmptyAccumulator(): OwnerLedgerAccumulator {
    return {
        inflow: 0,
        outflow: 0,
        savings: 0,
        loan: 0,
        prevInflow: 0,
        prevOutflow: 0,
        propertyPayoutReceived: 0,
        annualInflow: 0,
        annualOutflow: 0,
        annualSavings: 0,
        cumInflow: 0,
        cumOutflow: 0,
        cumSavings: 0,
    };
}
function accumulateLedgerItem(
    acc: OwnerLedgerAccumulator,
    item: PersonalFinance | SharedFinance,
    currentCycle: string,
    prevCycle: string,
    currentYear: string
): void {
    const category = item.category?.toLowerCase().trim() || '';
    const monthKey = getMonthKey(item.date);
    const amount = Number(item.amount) || 0;
    const isIncome = item.type === 'income';
    const isOutflowType = item.type === 'expense' || item.type === 'fixed_cost';

    if (monthKey.slice(0, 4) === currentYear) {
        if (category === 'savings') {
            acc.annualSavings += amount;
        } else if (category !== 'gold' && category !== 'loan') {
            if (isIncome) acc.annualInflow += amount;
            else if (isOutflowType) acc.annualOutflow += amount;
        }
    }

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
            if (isIncome) {
                acc.inflow += amount;
                if (category === 'owner payout') {
                    acc.propertyPayoutReceived += amount;
                }
            } else if (isOutflowType) {
                acc.outflow += amount;
            }
        }
    } else if (monthKey === prevCycle) {
        if (category !== 'savings' && category !== 'gold' && category !== 'loan') {
            if (isIncome) acc.prevInflow += amount;
            else if (isOutflowType) acc.prevOutflow += amount;
        }
    }
}
function computeOwnerLedgerStats(
    personalList: PersonalFinance[],
    sharedList: SharedFinance[],
    currentCycle: string,
    prevCycle: string,
    propMetrics: PropertyFinancialMetrics,
    allTimePropertyNetAfterDraws: number
): Record<AccountKey, OwnerLedgerAccumulator> {
    const currentYear = currentCycle.slice(0, 4);
    const stats: Record<AccountKey, OwnerLedgerAccumulator> = {
        'Danh Nguyen': createEmptyAccumulator(),
        'Citra Ayu Wardani': createEmptyAccumulator(),
        Shared: createEmptyAccumulator(),
    };

    for (let i = 0; i < personalList.length; i++) {
        const item = personalList[i];
        if (!item?.date) continue;
        const acc = stats[item.owner];
        if (acc) {
            accumulateLedgerItem(acc, item, currentCycle, prevCycle, currentYear);
        }
    }

    const sharedAcc = stats.Shared;
    for (let i = 0; i < sharedList.length; i++) {
        const item = sharedList[i];
        if (!item?.date) continue;
        if (item.category?.toLowerCase().trim() === 'mai house jogja share') continue;
        accumulateLedgerItem(sharedAcc, item, currentCycle, prevCycle, currentYear);
    }

    const prevPropertyNetAfterDraws =
        propMetrics.prevRevenue -
        calculateTotalOwnerPayout(propMetrics.prevRevenue) -
        propMetrics.prevExpenses;

    sharedAcc.inflow += propMetrics.netProfitAfterDraws;
    sharedAcc.prevInflow += prevPropertyNetAfterDraws;
    sharedAcc.annualInflow += propMetrics.annualNetProfitAfterDraws;
    sharedAcc.cumInflow += allTimePropertyNetAfterDraws;

    return stats;
}
function toOwnerFinancialMetrics(
    acc: OwnerLedgerAccumulator,
    propertyShare15Pct: number
): OwnerFinancialMetrics {
    const potentialPropertyIncome = Math.max(0, propertyShare15Pct - acc.propertyPayoutReceived);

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
        propertyShare15Pct,
        propertyPayoutReceived: acc.propertyPayoutReceived,
        potentialPropertyIncome,
        annualInflow: acc.annualInflow,
        annualOutflow: acc.annualOutflow,
        annualSavings: acc.annualSavings,
        annualNet: acc.annualInflow - acc.annualOutflow - acc.annualSavings,
    };
}
function combineAllHouseholdMetrics(
    d: OwnerFinancialMetrics,
    c: OwnerFinancialMetrics,
    s: OwnerFinancialMetrics
): OwnerFinancialMetrics {
    const inflow = d.inflow + c.inflow + s.inflow;
    const outflow = d.outflow + c.outflow + s.outflow;
    const savings = d.savings + c.savings + s.savings;
    const loan = d.loan + c.loan + s.loan;
    const prevInflow = d.prevInflow + c.prevInflow + s.prevInflow;
    const prevOutflow = d.prevOutflow + c.prevOutflow + s.prevOutflow;
    const annualInflow = d.annualInflow + c.annualInflow + s.annualInflow;
    const annualOutflow = d.annualOutflow + c.annualOutflow + s.annualOutflow;
    const annualSavings = d.annualSavings + c.annualSavings + s.annualSavings;

    return {
        inflow,
        outflow,
        savings,
        loan,
        net: inflow - outflow - savings,
        prevInflow,
        prevOutflow,
        revenueGrowthPct: calculateGrowthPct(inflow, prevInflow),
        expenseGrowthPct: calculateGrowthPct(outflow, prevOutflow),
        propertyShare15Pct: d.propertyShare15Pct + c.propertyShare15Pct,
        propertyPayoutReceived: d.propertyPayoutReceived + c.propertyPayoutReceived,
        potentialPropertyIncome: d.potentialPropertyIncome + c.potentialPropertyIncome,
        annualInflow,
        annualOutflow,
        annualSavings,
        annualNet: annualInflow - annualOutflow - annualSavings,
    };
}

export function usePersonalFinance(
    personalFinances: ShallowRef<PersonalFinance[]>,
    sharedFinances: ShallowRef<SharedFinance[]>,
    selectedMonth: Ref<string>,
    previousMonth: Ref<string>,
    propertyMetrics: ComputedRef<PropertyFinancialMetrics>,
    allTimePropertyNetAfterDraws: ComputedRef<number>,
    getPropertyFinancialMetrics: (
        propertyId?: string,
        targetMonth?: string
    ) => PropertyFinancialMetrics,
    personalSavings: ShallowRef<PersonalSavings[]>,
    eurToIdrRate: Ref<number>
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

            const inst = resolveSavingsInstitution(tx);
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
                    currency: resolveAccountCurrency(tx.owner, inst, personalSavings.value),
                });
            }
        }

        return Array.from(groups.values()).sort((a, b) => b.balance - a.balance);
    });
    const dynamicTotalSavings = computed<number>(() =>
        dynamicSavingsAccounts.value.reduce((sum, acc) => {
            const balanceIdr =
                acc.currency === 'EUR' ? Math.round(acc.balance * eurToIdrRate.value) : acc.balance;
            return sum + balanceIdr;
        }, 0)
    );

    const ownerLedgerStats = computed<Record<AccountKey, OwnerLedgerAccumulator>>(() =>
        computeOwnerLedgerStats(
            personalFinances.value,
            sharedFinances.value,
            selectedMonth.value,
            previousMonth.value,
            propertyMetrics.value,
            allTimePropertyNetAfterDraws.value
        )
    );

    const danhMetrics = computed<OwnerFinancialMetrics>(() =>
        toOwnerFinancialMetrics(
            ownerLedgerStats.value['Danh Nguyen'],
            calculateOwnerPayout(propertyMetrics.value.revenue)
        )
    );
    const citraMetrics = computed<OwnerFinancialMetrics>(() =>
        toOwnerFinancialMetrics(
            ownerLedgerStats.value['Citra Ayu Wardani'],
            calculateOwnerPayout(propertyMetrics.value.revenue)
        )
    );
    const sharedMetrics = computed<OwnerFinancialMetrics>(() =>
        toOwnerFinancialMetrics(ownerLedgerStats.value.Shared, 0)
    );
    const allHouseholdMetrics = computed<OwnerFinancialMetrics>(() =>
        combineAllHouseholdMetrics(danhMetrics.value, citraMetrics.value, sharedMetrics.value)
    );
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
    function getOwnerFinancialMetrics(
        owner: AccountKey | 'All' = 'All',
        targetMonth?: string
    ): OwnerFinancialMetrics {
        if (!targetMonth || targetMonth === selectedMonth.value) {
            if (owner === 'All') return allHouseholdMetrics.value;
            if (owner === 'Danh Nguyen') return danhMetrics.value;
            if (owner === 'Citra Ayu Wardani') return citraMetrics.value;
            return sharedMetrics.value;
        }

        const prevMonth = getPreviousMonthStr(targetMonth);
        const targetPropertyMetrics = getPropertyFinancialMetrics('all', targetMonth);
        const ownerShare15Pct = calculateOwnerPayout(targetPropertyMetrics.revenue);
        const stats = computeOwnerLedgerStats(
            personalFinances.value,
            sharedFinances.value,
            targetMonth,
            prevMonth,
            targetPropertyMetrics,
            allTimePropertyNetAfterDraws.value
        );

        if (owner === 'Danh Nguyen') {
            return toOwnerFinancialMetrics(stats['Danh Nguyen'], ownerShare15Pct);
        }
        if (owner === 'Citra Ayu Wardani') {
            return toOwnerFinancialMetrics(stats['Citra Ayu Wardani'], ownerShare15Pct);
        }
        if (owner === 'Shared') {
            return toOwnerFinancialMetrics(stats.Shared, 0);
        }

        return combineAllHouseholdMetrics(
            toOwnerFinancialMetrics(stats['Danh Nguyen'], ownerShare15Pct),
            toOwnerFinancialMetrics(stats['Citra Ayu Wardani'], ownerShare15Pct),
            toOwnerFinancialMetrics(stats.Shared, 0)
        );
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
    async function syncSavingsAccountToSheet(
        owner: PersonalOwner,
        institution: string,
        preferredCurrency?: SavingsCurrency
    ): Promise<void> {
        if (!SPREADSHEET_ID) return;

        const key = `${owner}-${institution.toLowerCase()}`;
        const aggregated = dynamicSavingsAccounts.value.find((acc) => acc.key === key);
        const existing = personalSavings.value.find(
            (s) =>
                s.id === key ||
                (s.owner === owner &&
                    s.institution.trim().toLowerCase() === institution.toLowerCase())
        );

        const id = existing?.id || key;
        const balance = aggregated?.balance ?? 0;
        const updatedAt = aggregated?.lastUpdated || getCurrentDate();
        const accountNumber = existing?.accountNumber || '';
        const notes = existing?.notes || '';
        const currency: SavingsCurrency =
            preferredCurrency ||
            existing?.currency ||
            (institution.trim().toLowerCase() === 'bca_forex' ? 'EUR' : 'IDR');
        const sheetAccountNumber =
            accountNumber && /^\d+$/.test(accountNumber) && accountNumber.startsWith('0')
                ? `'${accountNumber}`
                : accountNumber;

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [id, owner, institution, sheetAccountNumber, balance, updatedAt, notes, currency],
            'Personal_Savings'
        );

        const record: PersonalSavings = {
            id,
            owner,
            institution,
            accountNumber: accountNumber || undefined,
            balance,
            updatedAt,
            notes: notes || undefined,
            currency,
        };

        const exists = personalSavings.value.some((s) => s.id === id);
        personalSavings.value = exists
            ? personalSavings.value.map((s) => (s.id === id ? record : s))
            : [...personalSavings.value, record];

        if (db.personalSavings) {
            await db.personalSavings.put(record);
        }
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

        if (item.category.trim().toLowerCase() === 'savings') {
            await syncSavingsAccountToSheet(
                item.owner,
                resolveSavingsInstitution(item),
                item.currency
            );
        }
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

        const accountsToSync = new Map<
            string,
            { owner: PersonalOwner; institution: string; currency?: SavingsCurrency }
        >();
        if (existing && existing.category.trim().toLowerCase() === 'savings') {
            const oldInst = resolveSavingsInstitution(existing);
            accountsToSync.set(`${existing.owner}-${oldInst.toLowerCase()}`, {
                owner: existing.owner,
                institution: oldInst,
            });
        }
        if (updatedRecord.category.trim().toLowerCase() === 'savings') {
            const newInst = resolveSavingsInstitution(updatedRecord);
            accountsToSync.set(`${updatedRecord.owner}-${newInst.toLowerCase()}`, {
                owner: updatedRecord.owner,
                institution: newInst,
                currency: updatedRecord.currency,
            });
        }

        for (const target of accountsToSync.values()) {
            await syncSavingsAccountToSheet(target.owner, target.institution, target.currency);
        }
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
        const existing = personalFinances.value.find((i) => i.id === id);
        await deleteSheetRowById(SPREADSHEET_ID, id, 'Personal_Transactions');
        personalFinances.value = personalFinances.value.filter((i) => i.id !== id);
        await db.personalFinances.delete(id);

        if (existing && existing.category.trim().toLowerCase() === 'savings') {
            await syncSavingsAccountToSheet(existing.owner, resolveSavingsInstitution(existing));
        }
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

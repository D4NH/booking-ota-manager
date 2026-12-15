<script setup lang="ts">
import { ref, computed } from 'vue';
import { PenSquare, Plus, RefreshCw, Trash, ListX } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    PersonalFinance,
    SharedFinance,
    PersonalOwner,
    ProjectedRecurringItem,
    LoanAccount,
    LoanActionMode,
    OwnerLoanSummary,
} from '@/types/finance';
import { formatDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import AppButton from '@/components/ui/AppButton.vue';
import CardTitle from '@/components/CardTitle.vue';
import TransactionNote from '@/components/TransactionNote.vue';
import RecurringChecklist from '@/features/finance/RecurringChecklist.vue';
import PersonalTransactionModal from '@/features/finance/PersonalTransactionModal.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
}

interface LoanLedgerEntry {
    account: LoanAccount;
    tx: PersonalFinance | SharedFinance;
}

const REGEX_LOAN_TAG = /\[LOAN:\s*([^\]]+)\]/i;
const REGEX_LOAN_DIRECTION = /\[LOAN\]\s*(?:Loan|Repayment)\s+(?:to|from)\s+([^\-\n]+)/i;
const REGEX_EXPLICIT_LOAN_PREFIX = /^\[LOAN(?::[^\]]+)?\]\s*Loan\b/i;
const REGEX_EXPLICIT_REPAY_PREFIX = /^\[LOAN(?::[^\]]+)?\]\s*Repayment\b/i;

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { removePersonalTransaction, removeSharedTransaction } = useFinanceSync();

const isModalOpen = ref<boolean>(false);
const editingItem = ref<PersonalFinance | SharedFinance | null>(null);
const showRecurring = ref<boolean>(false);
const loanPreset = ref<{ mode: LoanActionMode; loanKey?: string } | null>(null);

const loanEntriesByDateAmount = computed<Map<string, LoanLedgerEntry[]>>(() => {
    const map = new Map<string, LoanLedgerEntry[]>();

    for (let i = 0; i < financeStore.personalFinances.length; i++) {
        const tx = financeStore.personalFinances[i];
        if (!tx || tx.category.trim().toLowerCase() !== 'loan') continue;
        const key = `${tx.date}_${Number(tx.amount) || 0}`;
        const bucket = map.get(key) ?? [];
        bucket.push({ account: tx.owner, tx });
        map.set(key, bucket);
    }

    for (let i = 0; i < financeStore.sharedFinances.length; i++) {
        const tx = financeStore.sharedFinances[i];
        if (!tx || tx.category.trim().toLowerCase() !== 'loan') continue;
        const key = `${tx.date}_${Number(tx.amount) || 0}`;
        const bucket = map.get(key) ?? [];
        bucket.push({ account: 'Shared', tx });
        map.set(key, bucket);
    }

    return map;
});
const activeLoans = computed<OwnerLoanSummary[]>(() => {
    const source: (PersonalFinance | SharedFinance)[] =
        owner === 'Shared'
            ? financeStore.sharedFinances
            : financeStore.personalFinances.filter((tx: PersonalFinance) => tx.owner === owner);

    const entriesByDateAmount = loanEntriesByDateAmount.value;
    const groups = new Map<
        string,
        {
            counterparty: LoanAccount;
            lent: number;
            repaidToMe: number;
            borrowed: number;
            iRepaid: number;
        }
    >();

    for (let i = 0; i < source.length; i++) {
        const tx = source[i];
        if (!tx || tx.category.trim().toLowerCase() !== 'loan') continue;

        const counterparty = resolveLoanCounterparty(tx, owner, entriesByDateAmount);
        if (!counterparty) continue;

        const key = `${owner}__${counterparty}`;
        const entry = groups.get(key) || {
            counterparty,
            lent: 0,
            repaidToMe: 0,
            borrowed: 0,
            iRepaid: 0,
        };

        const amount = Number(tx.amount) || 0;
        const isRepayment = isLoanRepaymentNote(tx.notes);

        if (tx.type === 'expense') {
            if (isRepayment) entry.iRepaid += amount;
            else entry.lent += amount;
        } else if (tx.type === 'income') {
            if (isRepayment) entry.repaidToMe += amount;
            else entry.borrowed += amount;
        }

        groups.set(key, entry);
    }

    const result: OwnerLoanSummary[] = [];
    groups.forEach((g, key) => {
        const remainingBalance = g.lent - g.repaidToMe - (g.borrowed - g.iRepaid);
        if (remainingBalance === 0) return;

        const principal = remainingBalance > 0 ? g.lent : g.borrowed;
        const settled = remainingBalance > 0 ? g.repaidToMe : g.iRepaid;
        const progressPct =
            principal > 0 ? Math.min(100, Math.round((settled / principal) * 100)) : 0;

        result.push({
            key,
            owner,
            counterparty: g.counterparty,
            totalLentOrBorrowed: principal,
            totalRepaid: settled,
            remainingBalance,
            progressPct,
        });
    });

    return result;
});
const currentList = computed<(PersonalFinance | SharedFinance)[]>(() => {
    if (owner === 'Shared') {
        return financeStore.filteredSharedFinances;
    }
    return financeStore.filteredPersonalFinances.filter((i: PersonalFinance) => i.owner === owner);
});
const totalRecurringCount = computed<number>(() => {
    const recurringItems: ProjectedRecurringItem[] = [
        ...financeStore.monthlyProjectedIncome,
        ...financeStore.monthlyProjectedExpenses,
    ];
    return recurringItems.filter((i: ProjectedRecurringItem) => {
        if (i.isSettled) return false;
        if (owner === 'Shared') return i.targetLedger === 'Shared';
        return i.targetLedger === 'Personal' && i.owner === owner;
    }).length;
});

function matchLoanAccount(raw: string | undefined, activeAccount: LoanAccount): LoanAccount | null {
    const clean = (raw || '').trim();
    if (!clean) return null;

    const candidates: Array<{ account: LoanAccount; pattern: RegExp }> = [
        { account: 'Shared', pattern: /\bshared\b/i },
        { account: 'Citra Ayu Wardani', pattern: /\bcitra\b/i },
        { account: 'Danh Nguyen', pattern: /\bdanh\b/i },
    ];

    for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        if (candidate && candidate.account !== activeAccount && candidate.pattern.test(clean)) {
            return candidate.account;
        }
    }

    return null;
}
function resolveLoanCounterparty(
    tx: PersonalFinance | SharedFinance,
    activeAccount: LoanAccount,
    entriesByDateAmount: Map<string, LoanLedgerEntry[]>
): LoanAccount | null {
    const notes = tx.notes || '';

    const tagMatch = REGEX_LOAN_TAG.exec(notes);
    const fromTag = matchLoanAccount(tagMatch?.[1], activeAccount);
    if (fromTag) return fromTag;

    const dirMatch = REGEX_LOAN_DIRECTION.exec(notes);
    const fromDirection = matchLoanAccount(dirMatch?.[1], activeAccount);
    if (fromDirection) return fromDirection;

    const fromNotes = matchLoanAccount(notes, activeAccount);
    if (fromNotes) return fromNotes;

    const lookupKey = `${tx.date}_${Number(tx.amount) || 0}`;
    const candidates = entriesByDateAmount.get(lookupKey);
    if (candidates) {
        const counterpartEntry = candidates.find(
            (entry) => entry.account !== activeAccount && entry.tx.type !== tx.type
        );
        if (counterpartEntry) return counterpartEntry.account;
    }

    if (activeAccount === 'Danh Nguyen') return 'Citra Ayu Wardani';
    if (activeAccount === 'Citra Ayu Wardani') return 'Danh Nguyen';
    return null;
}
function isLoanRepaymentNote(notes: string | undefined): boolean {
    const text = notes || '';
    if (REGEX_EXPLICIT_REPAY_PREFIX.test(text)) return true;
    if (REGEX_EXPLICIT_LOAN_PREFIX.test(text)) return false;
    return /\b(repay|repayment|cicil|lunas)\b/i.test(text);
}
function formatAccountName(account: LoanAccount): string {
    if (account === 'Shared') return 'Shared';
    return account.split(' ')[0] || account;
}
function openAddModal(): void {
    editingItem.value = null;
    loanPreset.value = null;
    isModalOpen.value = true;
}
function openEditModal(item: PersonalFinance | SharedFinance): void {
    editingItem.value = item;
    isModalOpen.value = true;
}
async function handleDelete(item: PersonalFinance | SharedFinance): Promise<void> {
    if ('owner' in item && item.owner) {
        await removePersonalTransaction(item.id, item.category);
    } else {
        await removeSharedTransaction(item.id, item.category);
    }
    isModalOpen.value = false;
}
function handleCloseModal(): void {
    editingItem.value = null;
    loanPreset.value = null;
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>
                <template #title>Latest Transactions</template>
                <template #subtitle> Operating ledger &amp; commitments for {{ owner }} </template>
            </CardTitle>
            <div class="flex items-center gap-2">
                <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-mist-800 px-3 py-1.5 text-xs text-mist-300 shadow-sm transition hover:bg-mist-800"
                    :class="[
                        showRecurring ? 'border-mist-700 bg-mist-800 text-lime-400' : 'bg-mist-900',
                    ]"
                    title="Toggle recurring commitments"
                    @click="showRecurring = !showRecurring">
                    <RefreshCw />
                    <span>Recurring ({{ totalRecurringCount }})</span>
                </button>
                <AppButton
                    label="Add Record"
                    @click="openAddModal">
                    <template #icon>
                        <Plus :stroke-width="3" />
                    </template>
                </AppButton>
            </div>
        </div>

        <RecurringChecklist
            v-if="showRecurring"
            :owner="owner"
            class="h-full" />
        <div
            v-else
            class="flex min-h-0 flex-1 flex-col overflow-auto rounded-md border border-mist-800 bg-mist-900 shadow-md">
            <div
                v-for="loan in activeLoans"
                :key="loan.key"
                class="flex min-h-12.75 shrink-0 flex-col justify-between gap-2 border-b border-mist-800 px-4 py-2.5 sm:flex-row sm:items-center">
                <div class="flex items-center gap-2.5">
                    <span
                        class="h-2 w-2 shrink-0 rounded-full"
                        :class="loan.remainingBalance < 0 ? 'bg-amber-400' : 'bg-lime-400'" />
                    <span class="text-xs font-medium text-mist-200">
                        {{
                            loan.remainingBalance < 0
                                ? `${owner === 'Shared' ? 'Shared owes' : 'You owe'} ${formatAccountName(loan.counterparty)}`
                                : `${formatAccountName(loan.counterparty)} owes ${owner === 'Shared' ? 'Shared' : 'you'}`
                        }}
                    </span>
                </div>

                <div class="flex w-full max-w-md flex-1 items-center gap-3">
                    <div class="h-1.5 w-full overflow-hidden rounded-full bg-mist-950">
                        <div
                            class="h-full rounded-full transition-all duration-500"
                            :class="loan.remainingBalance < 0 ? 'bg-amber-400' : 'bg-lime-400'"
                            :style="{ width: `${loan.progressPct}%` }" />
                    </div>
                    <p class="font-mono text-xs whitespace-nowrap text-mist-400">
                        Paid
                        <span class="font-medium text-mist-300">
                            {{ formatIDR(loan.totalRepaid) }}
                        </span>
                        of
                        <span class="font-medium text-lime-400">
                            {{ formatIDR(loan.totalLentOrBorrowed) }}
                        </span>
                        ({{ loan.progressPct }}%)
                    </p>
                </div>
            </div>
            <div
                v-if="currentList.length === 0"
                class="flex flex-1 flex-col items-center justify-center space-y-1 p-8 text-xs text-mist-400">
                <ListX :size="24" />
                <p>No matching ledger entries logged for {{ owner }}.</p>
            </div>
            <table
                v-else
                class="w-full min-w-160 table-fixed border-collapse text-left text-sm text-mist-200">
                <thead
                    class="sticky top-0 z-10 border-b border-mist-800 bg-mist-950/60 text-xs font-semibold text-mist-400 uppercase backdrop-blur-sm">
                    <tr class="h-12">
                        <th class="w-28 px-4 py-2.5">Date</th>
                        <th class="w-40 px-4 py-2.5">Category</th>
                        <th class="w-auto px-4 py-2.5">Notes</th>
                        <th class="w-35 px-4 py-2.5 text-right">Amount</th>
                        <th class="w-24 px-4 py-2.5 text-center">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-mist-800/60">
                    <tr
                        v-for="item in currentList"
                        :key="item.id"
                        class="group hover:bg-mist-800/50">
                        <td class="px-4 py-2.5 font-mono text-xs text-mist-400">
                            {{
                                formatDate(item.date, {
                                    relativeDay: true,
                                    shortMonth: true,
                                    includeYear: true,
                                })
                            }}
                        </td>
                        <td class="px-4 py-2.5 font-medium">
                            {{ item.category }}
                        </td>
                        <td class="truncate px-4 py-2.5 text-mist-400">
                            <div class="inline-flex items-center gap-1.5">
                                <span
                                    v-if="'goldWeightGrams' in item && item.goldWeightGrams"
                                    class="mr-1 font-semibold text-amber-400">
                                    [{{ item.goldWeightGrams }}g]
                                </span>
                                <TransactionNote :notes="item.notes" />
                            </div>
                        </td>
                        <td class="px-4 py-2.5 text-right font-mono text-xs font-medium">
                            <span
                                :class="
                                    item.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                                ">
                                {{ item.type === 'income' ? '+' : '-' }}
                            </span>
                            {{ formatIDR(item.amount) }}
                        </td>
                        <td class="h-7 px-2 py-2.5">
                            <div class="flex items-center justify-end">
                                <AppButton
                                    variant="icon"
                                    @click="openEditModal(item)">
                                    <template #icon>
                                        <PenSquare />
                                    </template>
                                </AppButton>
                                <span class="text-mist-700">|</span>
                                <AppButton
                                    variant="icon"
                                    color="rose"
                                    @click="handleDelete(item)">
                                    <template #icon>
                                        <Trash />
                                    </template>
                                </AppButton>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <PersonalTransactionModal
            v-model="isModalOpen"
            :owner="owner"
            :item-to-edit="editingItem"
            :active-loans="activeLoans"
            :initial-loan-preset="loanPreset"
            @delete-item="handleDelete"
            @closed="handleCloseModal" />
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { PenSquare, Plus, RefreshCw, Trash, ListX } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    LoanAccount,
    LoanActionMode,
    OwnerLoanSummary,
    PersonalFinance,
    PersonalOwner,
    SharedFinance,
} from '@/types/finance';
import { formatDate } from '@/utils/date';
import { stripBookingIdFromNote } from '@/utils/finance';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import CardTitle from '@/components/CardTitle.vue';
import PersonalLoanCard from '@/features/finance/PersonalLoanCard.vue';
import PersonalTransactionModal from '@/features/finance/PersonalTransactionModal.vue';
import RecurringChecklist from '@/features/finance/RecurringChecklist.vue';
import TransactionNote from '@/components/TransactionNote.vue';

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

const totalRecurringCount = computed<number>(() => {
    const list = financeStore.monthlyProjectedRecurring;
    const targetLedger = owner === 'Shared' ? 'Shared' : 'Personal';
    let count = 0;

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || item.isSettled || item.targetLedger !== targetLedger) continue;
        if (targetLedger === 'Shared' || item.owner === owner) {
            count++;
        }
    }

    return count;
});
const currentList = computed<(PersonalFinance | SharedFinance)[]>(() => {
    if (owner === 'Shared') {
        return financeStore.filteredSharedFinances;
    }
    return financeStore.filteredPersonalFinances.filter((i: PersonalFinance) => i.owner === owner);
});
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

function isPositiveAmount(item: { type: string; amount: number }): boolean {
    return (item.type === 'income') !== Number(item.amount) < 0;
}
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
                    class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 px-3 py-1.5 text-xs text-zinc-300 shadow-sm transition hover:bg-zinc-800"
                    :class="[
                        showRecurring ? 'border-zinc-700 bg-zinc-800 text-lime-400' : 'bg-zinc-900',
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
                        <Plus />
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
            class="flex min-h-0 flex-1 flex-col rounded-md border border-white/10 bg-zinc-900 shadow-md">
            <div class="overflow-auto scroll-mask-b">
                <PersonalLoanCard
                    v-for="loan in activeLoans"
                    :key="loan.key"
                    :loan="loan"
                    :owner="owner" />

                <div
                    v-if="currentList.length === 0"
                    class="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-xs text-zinc-400">
                    <ListX :size="24" />
                    <p>No matching ledger entries logged for {{ owner }}.</p>
                </div>
                <table
                    v-else
                    class="w-full min-w-160 table-fixed border-collapse text-left text-sm text-zinc-200">
                    <thead
                        class="sticky top-0 z-10 border-b border-white/10 bg-zinc-950/60 text-xs font-semibold text-zinc-400 uppercase backdrop-blur-sm">
                        <tr class="h-12">
                            <th class="w-28 px-4 py-2.5">Date</th>
                            <th class="w-40 px-4 py-2.5">Category</th>
                            <th class="w-auto px-4 py-2.5">Notes</th>
                            <th class="w-35 px-4 py-2.5 text-right">Amount</th>
                            <th class="w-24 px-4 py-2.5 text-center">Actions</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-zinc-800">
                        <tr
                            v-for="item in currentList"
                            :key="item.id"
                            class="group hover:bg-zinc-800/50">
                            <td class="px-4 py-2.5 font-mono text-xs text-zinc-400">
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
                            <td class="truncate px-4 py-2.5 text-zinc-400">
                                <div class="inline-flex items-center gap-1.5">
                                    <span
                                        v-if="'goldWeightGrams' in item && item.goldWeightGrams"
                                        class="mr-1 font-semibold text-amber-400">
                                        [{{ item.goldWeightGrams }}g]
                                    </span>
                                    <TransactionNote :notes="stripBookingIdFromNote(item.notes)" />
                                </div>
                            </td>
                            <td class="px-4 py-2.5 text-right font-mono text-xs font-medium">
                                <div class="flex items-center justify-end gap-1">
                                    <span
                                        :class="
                                            isPositiveAmount(item)
                                                ? 'text-emerald-400'
                                                : 'text-rose-400'
                                        ">
                                        {{ isPositiveAmount(item) ? '+' : '-' }}
                                    </span>
                                    {{ formatIDR(Math.abs(item.amount)) }}
                                </div>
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
                                    <span class="text-zinc-700">|</span>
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

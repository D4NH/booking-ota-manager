<script setup lang="ts">
import { ref, computed } from 'vue';
import {
    ArrowRight,
    BanknoteArrowDown,
    BanknoteArrowUp,
    PenSquare,
    Plus,
    RefreshCw,
    Trash,
    ListX,
    Coins,
    X,
} from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    PersonalFinance,
    SharedFinance,
    PersonalOwner,
    OwnerTransfer,
    ProjectedRecurringItem,
    LoanAccount,
    OwnerLoanSummary,
} from '@/types/finance';
import { formatDate, getCurrentDate } from '@/utils/date';
import { sortNewestFirst } from '@/utils/finance';
import { formatIDR } from '@/utils/money';
import AppButton from '@/components/ui/AppButton.vue';
import CardTitle from '@/components/CardTitle.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import TextInput from '@/components/ui/TextInput.vue';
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
const {
    removePersonalTransaction,
    removeSharedTransaction,
    executeOwnerTransfer,
    executePeerLoan,
} = useFinanceSync();

useEscapeKey(closeSharedTransferModal, {
    enabled: () => isTransferModalOpen.value,
    disabled: () => isTransferring.value,
});
useEscapeKey(closeRepayModal, {
    enabled: () => isRepayModalOpen.value,
    disabled: () => isSubmittingRepay.value,
});

const isModalOpen = ref<boolean>(false);
const editingItem = ref<PersonalFinance | SharedFinance | null>(null);
const showRecurring = ref<boolean>(false);
const isTransferModalOpen = ref<boolean>(false);
const transferAmount = ref<number>(0);
const transferDate = ref<string>(getCurrentDate());
const transferNotes = ref<string>('Remaining property profit allocation');
const isTransferring = ref<boolean>(false);
const isRepayModalOpen = ref<boolean>(false);
const activeLoan = ref<OwnerLoanSummary | null>(null);
const repayAmount = ref<number | null>(null);
const repayDate = ref<string>(getCurrentDate());
const repayNotes = ref<string>('');
const isSubmittingRepay = ref<boolean>(false);

const allLoanEntries = computed<LoanLedgerEntry[]>(() => {
    const entries: LoanLedgerEntry[] = [];

    for (let i = 0; i < financeStore.personalFinances.length; i++) {
        const tx = financeStore.personalFinances[i];
        if (tx && tx.category.trim().toLowerCase() === 'loan') {
            entries.push({ account: tx.owner, tx });
        }
    }

    for (let i = 0; i < financeStore.sharedFinances.length; i++) {
        const tx = financeStore.sharedFinances[i];
        if (tx && tx.category.trim().toLowerCase() === 'loan') {
            entries.push({ account: 'Shared', tx });
        }
    }

    return entries;
});
const activeLoans = computed<OwnerLoanSummary[]>(() => {
    const source: (PersonalFinance | SharedFinance)[] =
        owner === 'Shared'
            ? financeStore.sharedFinances
            : financeStore.personalFinances.filter((tx: PersonalFinance) => tx.owner === owner);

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

        const counterparty = resolveLoanCounterparty(tx, owner, allLoanEntries.value);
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
const repayParties = computed<{ from: LoanAccount; to: LoanAccount } | null>(() => {
    if (!activeLoan.value) return null;
    const isOwedByOwner = activeLoan.value.remainingBalance < 0;
    return {
        from: isOwedByOwner ? activeLoan.value.owner : activeLoan.value.counterparty,
        to: isOwedByOwner ? activeLoan.value.counterparty : activeLoan.value.owner,
    };
});
const currentList = computed<(PersonalFinance | SharedFinance)[]>(() => {
    if (owner === 'Shared') {
        return [...financeStore.filteredSharedFinances].sort(sortNewestFirst);
    }
    return financeStore.filteredPersonalFinances
        .filter((i: PersonalFinance) => i.owner === owner)
        .sort(sortNewestFirst);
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
const propertyProfitTotal = computed<number>(() =>
    Math.max(0, financeStore.getPropertyFinancialMetrics('all').netProfit)
);
const danhTransfersTotal = computed<number>(() =>
    financeStore.filteredTransfers
        .filter((t: OwnerTransfer) => t.targetAccount === 'Danh Nguyen')
        .reduce((sum: number, t: OwnerTransfer) => sum + Number(t.amount || 0), 0)
);
const citraTransfersTotal = computed<number>(() =>
    financeStore.filteredTransfers
        .filter((t: OwnerTransfer) => t.targetAccount === 'Citra Ayu Wardani')
        .reduce((sum: number, t: OwnerTransfer) => sum + Number(t.amount || 0), 0)
);
const sharedTransfersTotal = computed<number>(() =>
    financeStore.filteredTransfers
        .filter((t: OwnerTransfer) => t.targetAccount === 'Shared')
        .reduce((sum: number, t: OwnerTransfer) => sum + Number(t.amount || 0), 0)
);
const remainingPayoutForShared = computed<number>(() => {
    const distributed =
        danhTransfersTotal.value + citraTransfersTotal.value + sharedTransfersTotal.value;
    return Math.max(0, propertyProfitTotal.value - distributed);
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
    loanEntries: LoanLedgerEntry[]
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

    const txAmount = Number(tx.amount) || 0;
    const mirrored = loanEntries.find(
        (entry) =>
            entry.account !== activeAccount &&
            entry.tx.date === tx.date &&
            Number(entry.tx.amount) === txAmount &&
            entry.tx.type !== tx.type
    );
    if (mirrored) return mirrored.account;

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
function formatFullAccountName(account: LoanAccount): string {
    return account === 'Shared' ? 'Shared Household' : account;
}
function openAddModal(): void {
    editingItem.value = null;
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
}
function openSharedTransferModal(): void {
    transferAmount.value = remainingPayoutForShared.value;
    transferDate.value = getCurrentDate();
    transferNotes.value = 'Remaining property net profit allocation';
    isTransferModalOpen.value = true;
}
function closeSharedTransferModal(): void {
    isTransferModalOpen.value = false;
}
async function handleConfirmSharedTransfer(): Promise<void> {
    if (transferAmount.value <= 0 || !transferDate.value || isTransferring.value) return;

    isTransferring.value = true;
    try {
        const success = await executeOwnerTransfer({
            sourcePropertyId: 'piyungan',
            targetAccount: 'Shared',
            amount: transferAmount.value,
            date: transferDate.value,
            notes: transferNotes.value.trim() || 'Remaining property payout',
        });
        if (success) {
            closeSharedTransferModal();
        }
    } finally {
        isTransferring.value = false;
    }
}
function openRepayModal(loan: OwnerLoanSummary): void {
    activeLoan.value = loan;
    repayAmount.value = null;
    repayDate.value = getCurrentDate();
    repayNotes.value = '';
    isRepayModalOpen.value = true;
}
function closeRepayModal(): void {
    isRepayModalOpen.value = false;
    activeLoan.value = null;
    repayAmount.value = null;
    repayNotes.value = '';
}
function fillFullRepayAmount(): void {
    if (!activeLoan.value) return;
    repayAmount.value = Math.abs(activeLoan.value.remainingBalance);
}
async function handleConfirmRepay(): Promise<void> {
    if (
        !activeLoan.value ||
        !repayParties.value ||
        !repayAmount.value ||
        repayAmount.value <= 0 ||
        !repayDate.value ||
        isSubmittingRepay.value
    ) {
        return;
    }

    isSubmittingRepay.value = true;
    try {
        const success = await executePeerLoan({
            fromOwner: repayParties.value.from,
            toOwner: repayParties.value.to,
            amount: repayAmount.value,
            date: repayDate.value,
            isRepayment: true,
            notes: repayNotes.value.trim() || undefined,
        });
        if (success) {
            closeRepayModal();
        }
    } finally {
        isSubmittingRepay.value = false;
    }
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 items-center justify-between">
            <CardTitle>
                <template #title>Budget Overview</template>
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

        <div
            v-if="owner === 'Shared' && propertyProfitTotal > 0"
            class="mb-3 shrink-0 rounded-md border border-mist-800 bg-mist-900/90 p-3 shadow-sm">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <div class="flex items-center gap-2">
                        <span class="text-xs font-semibold text-mist-200">
                            Property Payout Allocation
                        </span>
                        <span
                            class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                            :class="
                                remainingPayoutForShared > 0
                                    ? 'border border-amber-400/20 bg-amber-400/10 text-amber-300'
                                    : 'border border-lime-400/20 bg-lime-400/10 text-lime-400'
                            ">
                            {{ remainingPayoutForShared > 0 ? 'Surplus Available' : 'Allocated' }}
                        </span>
                    </div>
                    <p class="mt-1 font-mono text-[11px] text-mist-400">
                        Net Profit:
                        <span class="text-mist-200">{{ formatIDR(propertyProfitTotal) }}</span>
                        &bull; Danh:
                        <span class="text-lime-400">{{ formatIDR(danhTransfersTotal) }}</span>
                        &bull; Citra:
                        <span class="text-sky-300">{{ formatIDR(citraTransfersTotal) }}</span>
                        &bull; Shared:
                        <span class="text-amber-300">{{ formatIDR(sharedTransfersTotal) }}</span>
                    </p>
                </div>

                <div
                    v-if="remainingPayoutForShared > 0"
                    class="flex items-center gap-2">
                    <span class="font-mono text-xs font-semibold text-amber-300">
                        {{ formatIDR(remainingPayoutForShared) }}
                    </span>
                    <AppButton
                        label="Transfer to Shared"
                        color="amber"
                        @click="openSharedTransferModal">
                        <template #icon>
                            <BanknoteArrowDown />
                        </template>
                    </AppButton>
                </div>
            </div>
        </div>

        <div
            v-for="loan in activeLoans"
            :key="loan.key"
            class="mb-3 shrink-0 rounded-md border border-mist-800 bg-mist-900/90 p-3 shadow-sm">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div class="flex-1 space-y-1.5">
                    <div class="flex items-center gap-2">
                        <span class="text-xs font-semibold text-mist-200">
                            {{
                                loan.remainingBalance < 0
                                    ? `${owner === 'Shared' ? 'Shared owes' : 'You owe'} ${formatAccountName(loan.counterparty)}`
                                    : `${formatAccountName(loan.counterparty)} owes ${owner === 'Shared' ? 'Shared' : 'you'}`
                            }}
                        </span>
                    </div>

                    <div class="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-mist-950">
                        <div
                            class="h-full rounded-full transition-all duration-500"
                            :class="loan.remainingBalance < 0 ? 'bg-amber-400' : 'bg-lime-400'"
                            :style="{ width: `${loan.progressPct}%` }" />
                    </div>

                    <p class="font-mono text-[11px] text-mist-400">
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

                <AppButton
                    :color="loan.remainingBalance < 0 ? 'amber' : 'lime'"
                    @click="openRepayModal(loan)">
                    <template #icon>
                        <component
                            :is="loan.remainingBalance < 0 ? BanknoteArrowDown : BanknoteArrowUp"
                            :size="18" />
                    </template>
                    {{ loan.remainingBalance < 0 ? 'Pay Back' : 'Record Payment' }}
                </AppButton>
            </div>
        </div>

        <RecurringChecklist
            v-if="showRecurring"
            :owner="owner"
            class="h-full" />

        <div
            v-else
            class="min-h-0 flex-1 overflow-auto rounded-md border border-mist-800 bg-mist-900 shadow-md">
            <div
                v-if="currentList.length === 0"
                class="flex h-full flex-col items-center justify-center space-y-1 text-xs text-mist-400">
                <ListX :size="24" />
                <p>No matching ledger entries logged for {{ owner }}.</p>
            </div>
            <table
                v-else
                class="w-full table-fixed border-collapse text-left text-sm text-mist-200">
                <thead
                    class="sticky top-0 z-10 border-b border-mist-800 bg-mist-950/50 text-xs font-semibold text-mist-400 uppercase backdrop-blur-sm">
                    <tr>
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
            @delete-item="handleDelete"
            @closed="handleCloseModal" />

        <Teleport to="body">
            <div
                v-if="isTransferModalOpen"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-xs">
                <div
                    class="w-full max-w-sm rounded-lg border border-mist-700 bg-mist-900 p-5 shadow-2xl">
                    <h3 class="text-sm font-semibold text-mist-100">Transfer Surplus to Shared</h3>
                    <p class="mt-1 text-xs text-mist-400">
                        Allocate residual property profit to the Shared Household ledger.
                    </p>

                    <div class="mt-4 space-y-3">
                        <div>
                            <label class="block text-xs font-medium text-mist-300">
                                Amount (IDR)
                            </label>
                            <input
                                v-model.number="transferAmount"
                                type="number"
                                min="1"
                                required
                                class="mt-1 w-full rounded-md border border-mist-700 bg-mist-800 px-3 py-2 font-mono text-xs text-mist-100 transition outline-none focus:border-amber-400" />
                        </div>

                        <div>
                            <label class="block text-xs font-medium text-mist-300">
                                Transfer Date
                            </label>
                            <input
                                v-model="transferDate"
                                type="date"
                                required
                                class="mt-1 w-full rounded-md border border-mist-700 bg-mist-800 px-3 py-2 text-xs text-mist-100 transition outline-none focus:border-amber-400" />
                        </div>

                        <div>
                            <label class="block text-xs font-medium text-mist-300">Notes</label>
                            <input
                                v-model="transferNotes"
                                type="text"
                                placeholder="Remaining property net profit allocation"
                                class="mt-1 w-full rounded-md border border-mist-700 bg-mist-800 px-3 py-2 text-xs text-mist-100 transition outline-none focus:border-amber-400" />
                        </div>
                    </div>

                    <div class="mt-4 flex justify-end gap-2">
                        <AppButton
                            label="Cancel"
                            variant="text"
                            :disabled="isTransferring"
                            @click="closeSharedTransferModal" />
                        <button
                            type="button"
                            :disabled="transferAmount <= 0 || !transferDate || isTransferring"
                            class="cursor-pointer rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold text-mist-950 transition hover:bg-amber-300 disabled:opacity-50"
                            @click="handleConfirmSharedTransfer">
                            {{ isTransferring ? 'Transferring...' : 'Confirm Transfer' }}
                        </button>
                    </div>
                </div>
            </div>
        </Teleport>

        <Teleport to="body">
            <div
                v-if="isRepayModalOpen && activeLoan && repayParties"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-4 backdrop-blur-xs">
                <div
                    class="w-full max-w-lg animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-lg duration-150 zoom-in-95 fade-in">
                    <div
                        class="-mt-4 -mr-4 -ml-4 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                        <h2 class="ml-1 text-base font-semibold">
                            {{
                                activeLoan.remainingBalance < 0
                                    ? `Repay Loan to ${formatAccountName(activeLoan.counterparty)}`
                                    : `Record Payment from ${formatAccountName(activeLoan.counterparty)}`
                            }}
                        </h2>

                        <AppButton
                            variant="icon"
                            @click="closeRepayModal">
                            <template #icon>
                                <X />
                            </template>
                        </AppButton>
                    </div>

                    <div
                        class="space-y-2 rounded-md border border-mist-800 bg-mist-950/70 p-3 text-xs">
                        <div class="flex flex-wrap items-center gap-2 font-medium text-mist-200">
                            <span
                                class="rounded border border-mist-700 bg-mist-900 px-2 py-0.5 text-amber-300">
                                {{ formatFullAccountName(repayParties.from) }}
                            </span>
                            <ArrowRight class="text-mist-500" />
                            <span
                                class="rounded border border-mist-700 bg-mist-900 px-2 py-0.5 text-lime-400">
                                {{ formatFullAccountName(repayParties.to) }}
                            </span>
                        </div>

                        <div class="flex items-center justify-between text-mist-400">
                            <span>
                                Remaining balance:
                                <span class="font-mono font-semibold text-mist-200">
                                    {{ formatIDR(Math.abs(activeLoan.remainingBalance)) }}
                                </span>
                            </span>
                            <button
                                type="button"
                                class="cursor-pointer font-mono text-[11px] font-medium text-lime-400 hover:underline"
                                @click="fillFullRepayAmount">
                                Fill full
                            </button>
                        </div>
                    </div>

                    <div class="space-y-3">
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <DatePicker
                                v-model="repayDate"
                                input-label="Date"
                                :select-today-by-default="true" />

                            <TextInput
                                id="repay-amount"
                                v-model.number="repayAmount"
                                input-label="Amount (IDR)"
                                type="number"
                                min="1"
                                :max="Math.abs(activeLoan.remainingBalance)"
                                placeholder="100.000"
                                required>
                                <template #icon>
                                    <Coins />
                                </template>
                            </TextInput>
                        </div>

                        <TextInput
                            id="repay-memo"
                            v-model.trim="repayNotes"
                            input-label="Memo"
                            type="text"
                            placeholder="..." />
                    </div>

                    <div class="mt-5 flex items-center justify-end gap-2">
                        <button
                            type="button"
                            :disabled="isSubmittingRepay"
                            class="cursor-pointer rounded-md border border-mist-700 px-3 py-1.5 text-xs font-medium text-mist-300 transition hover:bg-mist-800 disabled:opacity-50"
                            @click="closeRepayModal">
                            Cancel
                        </button>
                        <button
                            type="button"
                            :disabled="
                                !repayAmount || repayAmount <= 0 || !repayDate || isSubmittingRepay
                            "
                            class="cursor-pointer rounded-md bg-lime-400 px-3 py-1.5 text-xs font-semibold text-mist-950 transition hover:bg-lime-300 disabled:opacity-50"
                            @click="handleConfirmRepay">
                            {{ isSubmittingRepay ? 'Saving...' : 'Confirm Payment' }}
                        </button>
                    </div>
                </div>
            </div>
        </Teleport>
    </div>
</template>

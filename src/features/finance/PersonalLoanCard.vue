<script setup lang="ts">
import { computed } from 'vue';
import type { LoanAccount, OwnerLoanSummary, PersonalOwner } from '@/types/finance';
import { formatIDR } from '@/utils/money';

interface Props {
    loan: OwnerLoanSummary;
    owner?: PersonalOwner | 'Shared';
}

const { loan, owner = 'Danh Nguyen' } = defineProps<Props>();

const isPayable = computed<boolean>(() => loan.remainingBalance < 0);
const counterpartyName = computed<string>(() => formatAccountName(loan.counterparty));
const summaryLabel = computed<string>(() => {
    const selfLabel = owner === 'Shared' ? 'Shared' : 'you';
    if (isPayable.value) {
        return `${owner === 'Shared' ? 'Shared owes' : 'You owe'} ${counterpartyName.value}`;
    }
    return `${counterpartyName.value} owes ${selfLabel}`;
});
const indicatorClass = computed<string>(() => (isPayable.value ? 'bg-amber-400' : 'bg-lime-400'));

function formatAccountName(account: LoanAccount): string {
    if (account === 'Shared') return 'Shared';
    return account.split(' ')[0] || account;
}
</script>

<template>
    <div
        class="flex min-h-12.75 shrink-0 flex-col justify-between gap-2 border-b border-mist-800 px-4 py-2.5 sm:flex-row sm:items-center">
        <div class="flex items-center gap-2.5">
            <span
                class="h-2 w-2 shrink-0 rounded-full"
                :class="indicatorClass" />
            <span class="text-xs font-medium text-mist-200">
                {{ summaryLabel }}
            </span>
        </div>

        <div class="flex w-full max-w-md flex-1 items-center gap-3">
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-zinc-950">
                <div
                    class="h-full rounded-full transition-all duration-500"
                    :class="indicatorClass"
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
</template>

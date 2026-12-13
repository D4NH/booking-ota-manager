<script setup lang="ts">
import { computed, watch } from 'vue';
import type { LoanActionMode, ActiveLoan } from '@/types/finance';
import { formatIDR } from '@/utils/money';

import SelectDropdown from '@/components/ui/SelectDropdown.vue';

interface LoanTab {
    id: LoanActionMode;
    label: string;
}

const BASE_LOAN_TABS: readonly LoanTab[] = [
    { id: 'lend', label: 'Lend' },
    { id: 'borrow', label: 'Borrow' },
];

interface Props {
    activeLoans: ActiveLoan[];
    counterparties: { id: string; name: string }[];
}

const { activeLoans, counterparties } = defineProps<Props>();

const mode = defineModel<LoanActionMode>('mode', { default: 'lend' });
const counterpartyId = defineModel<string>('counterpartyId', { default: '' });
const selectedLoanId = defineModel<string | null>('selectedLoanId', { default: null });

const loanTabs = computed<readonly LoanTab[]>(() =>
    activeLoans.length > 0 ? [{ id: 'payback', label: 'Pay' }, ...BASE_LOAN_TABS] : BASE_LOAN_TABS
);
const selectedLoan = computed<ActiveLoan | undefined>(() =>
    activeLoans.find((loan) => loan.id === selectedLoanId.value)
);
const counterPartyOptions = computed(() =>
    counterparties.map((property) => ({
        label: property.name,
        value: property.id,
    }))
);
const activeLoanOptions = computed(() =>
    activeLoans.map((property) => ({
        label: property.label,
        value: property.id,
    }))
);

watch(
    [() => activeLoans.length, mode],
    ([loanCount, currentMode]) => {
        if (loanCount === 0 && currentMode === 'payback') {
            mode.value = 'lend';
        }
    },
    { immediate: true }
);
</script>

<template>
    <div class="space-y-4 rounded-lg border border-mist-800 bg-mist-950/60 p-4">
        <div
            class="-mx-4 -mt-4 grid gap-1 rounded-md bg-mist-900 p-1"
            :class="`grid-cols-${loanTabs.length}`">
            <button
                v-for="tab in loanTabs"
                :key="tab.id"
                type="button"
                class="flex cursor-pointer items-center justify-center gap-1.5 rounded-xs px-3 py-1.5 font-semibold transition"
                :class="
                    mode === tab.id
                        ? 'border border-mist-700/80 bg-mist-800 text-lime-400 shadow-sm'
                        : 'text-mist-400 hover:text-mist-200'
                "
                @click="mode = tab.id">
                {{ tab.label }}
            </button>
        </div>

        <div
            v-if="mode === 'payback'"
            class="flex items-center justify-center gap-2 text-xs font-medium">
            <div
                v-if="selectedLoan"
                class="flex items-center gap-2">
                <label class="block text-xs font-medium text-mist-400">Select Active Loan</label>
                <span class="text-mist-500">→</span>
                <SelectDropdown
                    v-model="selectedLoanId"
                    input-label=""
                    :options="activeLoanOptions" />
                <span class="text-mist-500">→</span>
                <span class="text-mist-400">
                    <strong class="font-mono font-semibold text-mist-100 tabular-nums">
                        {{ formatIDR(selectedLoan.remainingBalance) }}
                    </strong>
                </span>
            </div>
            <p
                v-else
                class="py-2">
                No active loans found
            </p>
        </div>
        <div
            v-else
            class="flex items-center justify-center gap-2 text-xs font-medium">
            <label class="block text-xs font-medium text-mist-400">
                {{ mode === 'lend' ? 'Lend To' : 'Borrow From' }}
            </label>
            <span class="text-mist-500">→</span>
            <!-- <span
                class="rounded border border-mist-700 bg-mist-900 px-2 py-0.5"
                :class="flowBadges.toColor">
                {{ flowBadges.to }}
            </span> -->
            <SelectDropdown
                v-model="counterpartyId"
                input-label=""
                :options="counterPartyOptions" />
        </div>
    </div>
</template>

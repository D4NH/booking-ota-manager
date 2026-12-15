<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { BanknoteArrowDown, BanknoteArrowUp, Check, PiggyBank, X } from '@lucide/vue';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useFinanceSync } from '@/composables/useFinanceSync';
import type { ProjectedRecurringItem, PersonalOwner } from '@/types/finance';
import { formatDate, getCurrentDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';
import AppButton from '@/components/ui/AppButton.vue';
import DatePicker from '@/components/ui/DatePicker.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
}

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { settleRecurringCommitment } = useFinanceSync();
const { monthlyProjectedIncome, monthlyProjectedExpenses, isLoading, selectedMonth } =
    storeToRefs(financeStore);

const showSettled = ref<boolean>(false);
const isSettleModalOpen = ref<boolean>(false);
const itemToSettle = ref<ProjectedRecurringItem | null>(null);
const settleDate = ref<string>('');
const isSubmitting = ref<boolean>(false);

const baseList = computed<ProjectedRecurringItem[]>(() => {
    const source: ProjectedRecurringItem[] = [
        ...monthlyProjectedIncome.value,
        ...monthlyProjectedExpenses.value,
    ];
    return source.filter((item) => matchesOwner(item));
});
const visibleList = computed<ProjectedRecurringItem[]>(() => {
    if (showSettled.value) return baseList.value;
    return baseList.value.filter((item) => !item.isSettled);
});
const totalSettledCount = computed<number>(
    () => baseList.value.filter((item) => item.isSettled).length
);

function matchesOwner(item: ProjectedRecurringItem): boolean {
    if (owner === 'Shared') return item.targetLedger === 'Shared';
    return item.targetLedger === 'Personal' && item.owner === owner;
}
function openSettleModal(item: ProjectedRecurringItem): void {
    itemToSettle.value = item;
    settleDate.value = getCurrentDate();
    isSettleModalOpen.value = true;
}
function closeSettleModal(): void {
    itemToSettle.value = null;
    settleDate.value = '';
    isSettleModalOpen.value = false;
}
async function handleConfirmSettle(): Promise<void> {
    if (!itemToSettle.value || !settleDate.value || isSubmitting.value) return;

    isSubmitting.value = true;
    try {
        const itemWithChosenDate: ProjectedRecurringItem = {
            ...itemToSettle.value,
            dueDate: settleDate.value,
        };
        const success = await settleRecurringCommitment(itemWithChosenDate);
        if (success) {
            closeSettleModal();
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <div class="flex min-h-0 flex-1 flex-col overflow-auto">
        <div class="-mt-2 flex justify-between">
            <CardTitle>
                <template #title>Recurring Templates</template>
                <template #subtitle>
                    <p class="mt-0.5 text-xs text-mist-400">
                        Unbilled obligations and expected receipts for {{ owner }} in
                        {{ formatDate(selectedMonth, { monthHeader: true }) }}
                    </p>
                </template>
            </CardTitle>
            <button
                v-if="totalSettledCount > 0"
                type="button"
                class="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-mist-400 transition hover:text-mist-200"
                @click="showSettled = !showSettled">
                <span
                    class="h-2 w-2 rounded-full"
                    :class="showSettled ? 'bg-lime-400' : 'bg-mist-700'" />
                {{ showSettled ? 'Hide Completed' : `Show ${totalSettledCount} Completed` }}
            </button>
        </div>

        <div
            class="flex h-full flex-1 flex-col rounded-md border border-mist-800 bg-mist-900 shadow-md">
            <div class="flex flex-col divide-y divide-mist-800/60">
                <div
                    v-for="item in visibleList"
                    :key="item.id"
                    class="group flex grow items-center justify-between px-3 py-3 transition hover:bg-mist-800/40">
                    <div class="flex min-w-0 items-center gap-3">
                        <div
                            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mist-800 text-xs font-semibold">
                            <!-- <component
                                :is="item.type === 'income' ? BanknoteArrowUp : BanknoteArrowDown"
                                :class="
                                    item.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                                "
                                :size="18" /> -->
                            <component
                                :is="
                                    item.category.toLowerCase() === 'savings'
                                        ? PiggyBank
                                        : item.type === 'income'
                                          ? BanknoteArrowUp
                                          : BanknoteArrowDown
                                "
                                :class="
                                    item.category.toLowerCase() === 'savings'
                                        ? 'text-amber-400'
                                        : item.type === 'income'
                                          ? 'text-emerald-400'
                                          : 'text-rose-400'
                                "
                                :size="18" />
                        </div>
                        <div class="truncate">
                            <div class="flex items-center gap-2">
                                <span
                                    class="truncate text-sm font-semibold transition group-hover:text-lime-400">
                                    {{ item.category }}
                                </span>
                                <span
                                    v-if="item.notes && item.notes !== 'Savings'"
                                    class="truncate text-sm text-mist-300 transition group-hover:text-mist-100">
                                    {{ item.notes }}
                                </span>
                                <span
                                    v-if="item.frequency === 'yearly'"
                                    class="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-300 uppercase">
                                    Annual
                                </span>
                            </div>
                            <div
                                class="mt-1 flex items-center gap-1 font-mono text-[11px] text-mist-400">
                                <span
                                    class="rounded border border-mist-800 bg-mist-800 px-1.5 py-0.5 text-mist-300">
                                    {{ item.targetLedger }}
                                </span>
                                <span v-if="item.owner">
                                    &bull; {{ item.owner.split(' ')[0] }}
                                </span>
                                <span
                                    v-if="item.dueDate"
                                    class="text-mist-500">
                                    &bull; Due {{ item.dueDate.slice(8, 10) }}th
                                </span>
                            </div>
                        </div>
                    </div>

                    <div class="shrink-0 text-right">
                        <span class="block font-mono text-xs font-semibold">
                            {{ item.type === 'income' ? '+' : '-' }}{{ formatIDR(item.amount) }}
                        </span>
                        <span
                            v-if="item.isSettled"
                            class="inline-flex items-center gap-1 font-mono text-xs font-semibold text-lime-400">
                            <Check /> Completed
                        </span>
                        <button
                            v-else
                            type="button"
                            :disabled="isLoading"
                            class="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold transition disabled:opacity-50"
                            :class="
                                item.category.toLowerCase() === 'savings'
                                    ? 'text-amber-400 hover:text-amber-300'
                                    : item.type === 'income'
                                      ? 'text-emerald-400 hover:text-emerald-300'
                                      : 'text-rose-400 hover:text-rose-300'
                            "
                            @click="openSettleModal(item)">
                            {{ item.type === 'income' ? 'Collect' : 'Pay' }}
                        </button>
                    </div>
                </div>
            </div>

            <div
                v-if="visibleList.length === 0"
                class="flex h-full flex-col items-center justify-center">
                <p class="mb-1 text-xs font-semibold text-lime-400">
                    {{
                        totalSettledCount > 0 && !showSettled
                            ? `All recurring items for ${owner} are settled.`
                            : `No recurring obligations found for ${owner}.`
                    }}
                </p>
                <p class="text-[11px] text-mist-400">
                    {{
                        totalSettledCount > 0 && !showSettled
                            ? 'Click "Show Settled" to inspect posted entries.'
                            : 'Add active templates in the Recurring_Templates sheet.'
                    }}
                </p>
            </div>
        </div>

        <div
            v-if="isSettleModalOpen && itemToSettle"
            class="fixed inset-0 z-50 flex items-center justify-center bg-mist-950/75 backdrop-blur-sm">
            <div
                class="w-full max-w-lg animate-in space-y-4 overflow-hidden rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md duration-150 zoom-in-95 fade-in">
                <div
                    class="-mt-4 -mr-4 -ml-4 flex items-center justify-between border-b border-mist-800 bg-mist-950/60 p-4">
                    <h2 class="text-base font-semibold capitalize">
                        {{ itemToSettle.type }}
                    </h2>
                    <AppButton
                        variant="icon"
                        @click="isSettleModalOpen = !isSettleModalOpen">
                        <template #icon>
                            <X />
                        </template>
                    </AppButton>
                </div>

                <p class="mt-1 text-xs text-mist-400">
                    Specify the settlement date for {{ itemToSettle.category }}.
                </p>

                <div class="mt-4 rounded-md border border-mist-800 bg-mist-950/60 p-3">
                    <div class="flex items-center justify-between text-xs">
                        <span class="text-mist-400">Amount</span>
                        <span
                            class="font-mono font-semibold"
                            :class="
                                itemToSettle.type === 'income'
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                            ">
                            {{ itemToSettle.type === 'income' ? '+' : '-'
                            }}{{ formatIDR(itemToSettle.amount) }}
                        </span>
                    </div>
                    <div class="mt-1.5 flex items-center justify-between text-xs">
                        <span class="text-mist-400">Wallet</span>
                        <span class="font-mono text-mist-300">
                            {{ itemToSettle.targetLedger }} Savings
                        </span>
                    </div>
                </div>

                <div class="mt-4">
                    <DatePicker
                        v-model="settleDate"
                        :width="478"
                        input-label="Date" />
                </div>

                <div class="mt-4 flex justify-end gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        @click="closeSettleModal" />
                    <button
                        type="button"
                        :disabled="!settleDate || isSubmitting"
                        class="cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50"
                        :class="
                            itemToSettle.type === 'income'
                                ? 'bg-emerald-500 text-mist-950 hover:bg-emerald-400'
                                : 'bg-rose-500 text-white hover:bg-rose-400'
                        "
                        @click="handleConfirmSettle">
                        {{
                            isSubmitting
                                ? 'Posting...'
                                : itemToSettle.type === 'income'
                                  ? 'Collect'
                                  : 'Pay'
                        }}
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>

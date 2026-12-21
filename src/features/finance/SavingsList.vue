<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { ArrowRightLeft, Check, PenSquare, Plus } from '@lucide/vue';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    SavingGoal,
    PersonalOwner,
    AggregatedSavingsAccount,
    ComputedSavingGoal,
} from '@/types/finance';
import { formatEUR, formatIDR } from '@/utils/money';
import SavingGoalModal from '@/features/finance/SavingGoalModal.vue';
import TransferSavingsModal from '@/features/finance/TransferSavingsModal.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
}

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { dynamicSavingsAccounts, dynamicAllocatedGoals, eurToIdrRate } = storeToRefs(financeStore);

const isGoalModalOpen = ref<boolean>(false);
const editingGoal = ref<SavingGoal | null>(null);
const isTransferModalOpen = ref<boolean>(false);
const selectedAccountKey = ref<string>('');

const scopedAccounts = computed<AggregatedSavingsAccount[]>(() => {
    const list = dynamicSavingsAccounts.value || [];
    return list.filter((acc) => acc.owner === owner);
});
const scopedGoals = computed<ComputedSavingGoal[]>(() => {
    const list = dynamicAllocatedGoals.value || [];
    return list.filter((goal) => goal.owner === owner);
});

function formatInstitutionName(name: string): string {
    return name.replace(/_/g, ' ');
}
function toIdrEquivalent(balance: number): number {
    return Math.round((Number(balance) || 0) * eurToIdrRate.value);
}
function openTransferModal(preselectedKey?: string): void {
    selectedAccountKey.value = preselectedKey || '';
    isTransferModalOpen.value = true;
}
function openAddGoal(): void {
    editingGoal.value = null;
    isGoalModalOpen.value = true;
}
function openEditGoal(goal: SavingGoal): void {
    editingGoal.value = goal;
    isGoalModalOpen.value = true;
}
function handleCloseGoalModal(): void {
    editingGoal.value = null;
}
function handleCloseTransferModal(): void {
    selectedAccountKey.value = '';
}
</script>

<template>
    <div class="flex flex-col rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
        <div class="mb-4 flex h-7 items-center justify-between">
            <div class="flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-blue-400" />
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Saving Accounts
                </h3>
            </div>
            <button
                type="button"
                class="rounded-md border border-mist-800 bg-mist-950/50 p-0.5 text-xs"
                @click="openTransferModal()">
                <span
                    class="inline-flex cursor-pointer items-center gap-1.5 rounded-xs bg-mist-800 px-2 py-1 font-semibold text-blue-400 transition hover:bg-mist-700">
                    <ArrowRightLeft :size="13" />
                    <span>Transfer Savings</span>
                </span>
            </button>
        </div>

        <div class="overflow-x-auto">
            <table class="w-full table-fixed border-collapse text-left text-xs text-mist-200">
                <thead
                    class="border-y border-mist-800 bg-mist-950/50 font-semibold text-mist-400 uppercase">
                    <tr>
                        <th class="w-28 px-3 py-2.5">Updated</th>
                        <th class="px-3 py-2.5">Institution</th>
                        <th class="w-36 px-3 py-2.5 text-right">Balance</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-mist-800/60">
                    <tr
                        v-for="acc in scopedAccounts"
                        :key="acc.key">
                        <td class="px-3 py-2.5 font-mono text-mist-400">{{ acc.lastUpdated }}</td>
                        <td class="px-3 py-2.5">
                            <div class="flex items-center gap-1.5">
                                <span class="h-2 w-2 shrink-0 rounded-full bg-blue-400" />
                                <span class="truncate">{{
                                    formatInstitutionName(acc.institution)
                                }}</span>
                                <span
                                    v-if="acc.currency === 'EUR'"
                                    class="shrink-0 rounded border border-blue-400/25 bg-blue-400/10 px-1 py-0.25 font-mono text-[9px] font-semibold text-blue-300">
                                    EUR
                                </span>
                            </div>
                        </td>
                        <td class="px-3 py-2.5 text-right font-mono font-medium text-blue-400">
                            <template v-if="acc.currency === 'EUR'">
                                <div>{{ formatEUR(acc.balance) }}</div>
                                <div class="text-[10px] font-normal text-mist-400">
                                    ≈ {{ formatIDR(toIdrEquivalent(acc.balance)) }}
                                </div>
                            </template>
                            <template v-else>
                                {{ formatIDR(acc.balance) }}
                            </template>
                        </td>
                    </tr>
                </tbody>
            </table>
            <p
                v-if="scopedAccounts.length === 0"
                class="my-4 text-center text-xs text-mist-400">
                No savings accounts set for {{ owner }}.
            </p>
        </div>

        <div
            class="mt-auto mb-2 flex items-center justify-between border-t border-mist-800/80 pt-3">
            <div class="flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-blue-400" />
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Saving Goals
                </h3>
            </div>

            <button
                type="button"
                class="flex items-center rounded-md border border-mist-800 bg-mist-950/50 p-0.5 text-xs"
                @click="openAddGoal">
                <span
                    class="inline-flex cursor-pointer items-center gap-1 rounded-xs bg-mist-800 py-1 pr-2 pl-1.5 font-semibold text-blue-400 transition hover:bg-mist-700">
                    <Plus />
                    Add Goal
                </span>
            </button>
        </div>

        <div class="space-y-2 divide-y divide-mist-800">
            <div
                v-for="goal in scopedGoals"
                :key="goal.id"
                class="-mx-2 mb-1.5 cursor-pointer rounded-md px-2 pt-1 pb-3 transition hover:bg-mist-800/40"
                @click="openEditGoal(goal)">
                <div class="flex items-center justify-between gap-2">
                    <div>
                        <div class="flex items-center gap-1.5">
                            <span class="text-xs font-semibold">{{ goal.name }}</span>
                        </div>
                        <p
                            v-if="goal.notes"
                            class="mt-0.5 text-[11px] text-mist-400">
                            {{ goal.notes }}
                        </p>
                    </div>

                    <div class="flex items-center gap-2 text-xs">
                        <span
                            v-if="!goal.isCompleted"
                            class="font-bold text-blue-400">
                            {{ goal.progressPct }}%
                        </span>
                        <PenSquare class="text-mist-500" />
                    </div>
                </div>

                <div class="mt-2 mb-1.5 h-1.5 w-full overflow-hidden rounded-full bg-mist-950/50">
                    <div
                        class="h-full bg-blue-400 transition-all duration-500"
                        :style="{ width: `${goal.progressPct}%` }" />
                </div>

                <div class="flex items-center justify-between font-mono text-xs font-semibold">
                    <div class="flex shrink-0 items-center gap-1">
                        <span class="text-mist-400">{{ formatIDR(goal.allocatedAmount) }}</span>
                        <span
                            v-if="!goal.isCompleted"
                            class="text-[10px]">
                            /
                        </span>
                        <span
                            v-if="!goal.isCompleted"
                            class="text-mist-200">
                            {{ formatIDR(goal.targetAmount) }}
                        </span>
                    </div>
                    <div class="flex shrink-0 items-center">
                        <span
                            v-if="goal.isCompleted"
                            class="inline-flex items-center gap-1 text-blue-400">
                            <Check /> Goal Achieved
                        </span>
                        <div v-if="!goal.isCompleted">
                            <span>
                                {{ formatIDR(goal.remainingAmount) }}
                            </span>
                            <span class="font-sans font-normal"> left</span>
                        </div>
                    </div>
                </div>
            </div>
            <p
                v-if="scopedGoals.length === 0"
                class="mb-6 text-center text-xs text-mist-400">
                No active savings goals found for {{ owner }}
            </p>
        </div>

        <SavingGoalModal
            v-model="isGoalModalOpen"
            :item-to-edit="editingGoal"
            :owner="owner"
            @closed="handleCloseGoalModal" />

        <TransferSavingsModal
            v-model="isTransferModalOpen"
            :owner="owner"
            :preselected-key="selectedAccountKey"
            @closed="handleCloseTransferModal" />
    </div>
</template>

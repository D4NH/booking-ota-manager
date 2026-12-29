<script setup lang="ts">
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useAnimatedNumber } from '@/composables/useAnimatedNumber';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PersonalOwner, OwnerFinancialMetrics } from '@/types/finance';
import { formatIDR } from '@/utils/money';

import GrowthBadge from '@/components/GrowthBadge.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
}

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { goldAccountAllocation, sbnAccountAllocation, dynamicSavingsAccounts } =
    storeToRefs(financeStore);

const metrics = computed<OwnerFinancialMetrics>(() => financeStore.getOwnerFinancialMetrics(owner));
const totalAssets = computed<number>(() => calculateAssets(owner));

function calculateAssets(targetOwner: PersonalOwner | 'Shared'): number {
    const gold = goldAccountAllocation.value.find((a) => a.owner === targetOwner);
    const sbn = sbnAccountAllocation.value.find((a) => a.owner === targetOwner);
    const savingAccounts = dynamicSavingsAccounts.value.filter((a) => a.owner === targetOwner);

    const savingsTotal = savingAccounts.reduce((sum, acc) => sum + Number(acc.balance || 0), 0);
    const goldValuation = Number(gold?.valuation || 0);
    const sbnPrincipal = Number(sbn?.principalAmount || 0);

    return goldValuation + sbnPrincipal + savingsTotal;
}

const animatedInflow = useAnimatedNumber(() => metrics.value.inflow, {
    cacheKey: 'revenue',
});
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div
            class="flex justify-between rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <div class="flex flex-col justify-center space-y-1">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Total Income
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(animatedInflow) }}
                </p>
                <p class="flex items-center gap-1 text-xs">
                    <GrowthBadge :value="metrics.revenueGrowthPct" />
                    <span class="text-zinc-500">vs last month</span>
                </p>
            </div>

            <div
                v-if="owner !== 'Shared'"
                class="flex flex-col divide-y divide-zinc-800">
                <div class="py-2 text-right first:pt-0 last:pb-0">
                    <p class="text-[10px] text-zinc-400">Property Payout</p>
                    <p class="font-mono text-xs font-bold text-zinc-200">
                        {{ formatIDR(metrics.propertyShare15Pct) }}
                    </p>
                </div>
                <div class="py-1 text-right first:pt-0 last:pb-0">
                    <p class="text-[10px] text-zinc-400">Remaining Payout</p>
                    <p class="font-mono text-xs font-bold text-zinc-200">
                        {{ formatIDR(metrics.potentialPropertyIncome) }}
                    </p>
                </div>
            </div>
        </div>

        <div
            class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Total Expenses
            </h3>
            <p class="font-mono text-lg font-extrabold text-zinc-200">
                {{ formatIDR(metrics.outflow + metrics.savings) }}
            </p>
            <p class="text-xs text-zinc-500">Fixed costs &amp; variable spending</p>
        </div>

        <div
            class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Net Position
            </h3>
            <div class="flex gap-1 font-mono text-lg font-extrabold">
                <span
                    v-if="metrics.net < 0"
                    class="text-rose-400">
                    -
                </span>
                <span class="text-zinc-200">{{ formatIDR(Math.abs(metrics.net)) }}</span>
            </div>
            <p class="text-xs text-zinc-500">Current cycle cash retention</p>
        </div>

        <div
            class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Total Assets
            </h3>
            <p class="font-mono text-lg font-extrabold text-zinc-200">
                {{ formatIDR(totalAssets) }}
            </p>
            <p class="text-xs text-zinc-500">Reserve deposits</p>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useAnimatedNumber } from '@/composables/useAnimatedNumber';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { OwnerMonthlyMetrics, PropertyMonthlyMetrics } from '@/types/finance';
import { formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';
import NetWorthTrajectoryChart from '@/features/finance/NetWorthTrajectoryChart.vue';
import IncomeEngineMatrixChart from '@/features/finance/IncomeEngineMatrixChart.vue';

const router = useRouter();
const financeStore = useFinanceStore();
const { totalOwnerDraws, portfolioSummary, dynamicTotalSavings } = storeToRefs(financeStore);

const propertyMetrics = computed<PropertyMonthlyMetrics>(() =>
    financeStore.getPropertyFinancialMetrics('all')
);
const householdMetrics = computed<OwnerMonthlyMetrics>(() =>
    financeStore.getOwnerFinancialMetrics('All')
);
const totalHouseholdNetWorth = computed<number>(() => {
    const sbn = portfolioSummary.value.sbnTotalPrincipal || 0;
    const gold = portfolioSummary.value.goldCurrentValuation || 0;
    const savings = dynamicTotalSavings.value || 0;
    return sbn + gold + savings;
});
const totalUnifiedCashFlow = computed<number>(
    () =>
        propertyMetrics.value.netProfit +
        householdMetrics.value.inflow -
        householdMetrics.value.outflow
);
const savingsAllocationPct = computed<number>(() => {
    if (totalHouseholdNetWorth.value <= 0) return 0;
    return Math.round((dynamicTotalSavings.value / totalHouseholdNetWorth.value) * 100);
});
const sbnAllocationPct = computed<number>(() => {
    if (totalHouseholdNetWorth.value <= 0) return 0;
    return Math.round(
        (portfolioSummary.value.sbnTotalPrincipal / totalHouseholdNetWorth.value) * 100
    );
});
const goldAllocationPct = computed<number>(() => {
    if (totalHouseholdNetWorth.value <= 0) return 0;
    return Math.max(0, 100 - savingsAllocationPct.value - sbnAllocationPct.value);
});

function handleNavigate(targetRouteName: string): void {
    router.push({ name: targetRouteName });
}

const animatedTotalHouseholdNetWorth = useAnimatedNumber(() => totalHouseholdNetWorth.value, {
    cacheKey: 'revenue',
});
</script>

<template>
    <div class="space-y-4">
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div
                class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Total Net Worth
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(animatedTotalHouseholdNetWorth) }}
                </p>
                <p class="text-xs text-zinc-500">Savings + SBN + Gold</p>
            </div>
            <div
                class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Consolidated Cash Flow
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    <span
                        v-if="totalUnifiedCashFlow < 0"
                        class="-mr-1 text-rose-400">
                        -
                    </span>
                    <span>{{ formatIDR(Math.abs(totalUnifiedCashFlow)) }}</span>
                </p>
                <p class="text-xs text-zinc-500">Villa net margin + Family cash flow</p>
            </div>
            <div
                class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Owner Draws
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(totalOwnerDraws) }}
                </p>
                <p class="text-xs text-zinc-500">Transferred to Personal accounts</p>
            </div>
            <div
                class="flex flex-col justify-center space-y-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Cash Reserves
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(dynamicTotalSavings) }}
                </p>
                <p class="text-xs text-zinc-500">Available in BCA, Jago &amp; Blu deposits</p>
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Asset Allocation</template>
                    <template #subtitle>Gold, investments and savings</template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between space-y-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-3 gap-2 font-mono text-xs">
                        <div class="flex items-center gap-1.5 text-amber-400">
                            <span class="h-2 w-2 rounded-full bg-amber-400" />
                            <span>Gold ({{ goldAllocationPct }}%)</span>
                        </div>
                        <div class="flex items-center justify-center gap-1.5 text-blue-400">
                            <span class="h-2 w-2 rounded-full bg-blue-400" />
                            <span>Savings ({{ savingsAllocationPct }}%)</span>
                        </div>
                        <div class="flex items-center justify-end gap-1.5 text-teal-400">
                            <span class="h-2 w-2 rounded-full bg-teal-400" />
                            <span>SBN ({{ sbnAllocationPct }}%)</span>
                        </div>
                    </div>

                    <div
                        class="flex h-3 w-full overflow-hidden rounded-full border border-white/10 bg-zinc-950 p-0.5">
                        <div
                            class="h-full rounded-l-full bg-amber-400 transition-all duration-500"
                            :style="{ width: `${goldAllocationPct}%` }" />
                        <div
                            class="h-full bg-blue-400 transition-all duration-500"
                            :style="{ width: `${savingsAllocationPct}%` }" />
                        <div
                            class="h-full rounded-r-full bg-teal-400 transition-all duration-500"
                            :style="{ width: `${sbnAllocationPct}%` }" />
                    </div>

                    <div
                        class="grid grid-cols-3 gap-2 border-t border-zinc-800 pt-2 font-mono text-xs">
                        <div class="space-y-1">
                            <span class="block text-xs text-zinc-500 uppercase">Gold Value</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(portfolioSummary.goldCurrentValuation) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-center">
                            <span class="block text-xs text-zinc-500 uppercase">Savings</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(dynamicTotalSavings) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-right">
                            <span class="block text-xs text-zinc-500 uppercase">SBN Principal</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(portfolioSummary.sbnTotalPrincipal) }}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Cash Distribution</template>
                    <template #subtitle>
                        Villa operating profits vs. family living outflows
                    </template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between space-y-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-2 divide-x divide-zinc-800">
                        <div class="space-y-1 px-4 first:pl-0 last:pr-0">
                            <span
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Villa Net Profit
                            </span>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(propertyMetrics.netProfit) }}
                            </p>
                            <span class="block text-xs text-zinc-500">
                                Gross: {{ formatIDR(propertyMetrics.revenue) }}
                            </span>
                        </div>
                        <div class="space-y-1 px-4 first:pl-0 last:pr-0">
                            <span
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Household Outflows
                            </span>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(householdMetrics.outflow) }}
                            </p>
                            <span class="block text-xs text-zinc-500">
                                Inflows: {{ formatIDR(householdMetrics.inflow) }}
                            </span>
                        </div>
                    </div>

                    <div
                        class="flex items-center justify-between border-t border-zinc-800 pt-2 text-xs">
                        <span class="text-zinc-400">Consolidated Operating Margin:</span>
                        <div class="flex gap-2 font-mono font-semibold">
                            <span
                                v-if="totalUnifiedCashFlow < 0"
                                class="text-rose-400">
                                -
                            </span>
                            <span class="text-zinc-200">
                                {{ formatIDR(Math.abs(totalUnifiedCashFlow)) }}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Villa Operations</template>
                    <template #subtitle>Piyungan, Wonosari and Banguntapan rental ledgers</template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between space-y-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-3 gap-2 font-mono text-xs">
                        <div class="space-y-1">
                            <span class="block text-xs text-zinc-500 uppercase">Revenue</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(propertyMetrics.revenue) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-center">
                            <span class="block text-xs text-zinc-500 uppercase">Expenses</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(propertyMetrics.expenses) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-right">
                            <span class="block text-xs text-zinc-500 uppercase">Net Margin</span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(propertyMetrics.netProfit) }}
                            </span>
                        </div>
                    </div>

                    <div class="flex justify-end border-t border-zinc-800 pt-2">
                        <button
                            type="button"
                            class="cursor-pointer rounded-md bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 hover:text-zinc-100"
                            @click="handleNavigate('finance-property')">
                            Open Property Wallet &rarr;
                        </button>
                    </div>
                </div>
            </div>

            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Personal &amp; Family</template>
                    <template #subtitle>Danh Nguyen, Citra Ayu Wardani and Shared budgets</template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between space-y-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-3 gap-2 font-mono text-xs">
                        <div class="space-y-1">
                            <span class="block text-xs text-zinc-500 uppercase">
                                Inflow Receipts
                            </span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(householdMetrics.inflow) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-center">
                            <span class="block text-xs text-zinc-500 uppercase">
                                Living Outflows
                            </span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(householdMetrics.outflow) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-right">
                            <span class="block text-xs text-zinc-500 uppercase">
                                Active Savings
                            </span>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(dynamicTotalSavings) }}
                            </span>
                        </div>
                    </div>

                    <div class="flex justify-end border-t border-zinc-800 pt-2">
                        <button
                            type="button"
                            class="cursor-pointer rounded-md bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 hover:text-zinc-100"
                            @click="handleNavigate('finance-personal')">
                            Open Personal Wallet &rarr;
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <NetWorthTrajectoryChart />
            <IncomeEngineMatrixChart />
        </div>
    </div>
</template>

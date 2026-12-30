<script setup lang="ts">
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useAnimatedNumber } from '@/composables/useAnimatedNumber';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { OwnerMonthlyMetrics, PropertyMonthlyMetrics } from '@/types/finance';
import { formatDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';
import MonthSelector from '@/components/MonthSelector.vue';
import MonthlyCashFlowChart from '@/features/finance/MonthlyCashFlowChart.vue';
import IncomeEngineMatrixChart from '@/features/finance/IncomeEngineMatrixChart.vue';

type PeriodMode = 'yearly' | 'monthly';

const router = useRouter();
const financeStore = useFinanceStore();
const { transfers, totalOwnerDraws, portfolioSummary, dynamicTotalSavings, selectedMonth } =
    storeToRefs(financeStore);

const periodMode = ref<PeriodMode>('yearly');

const activeYear = computed<string>(() => selectedMonth.value.slice(0, 4));
const isYearly = computed<boolean>(() => periodMode.value === 'yearly');
const periodLabel = computed<string>(() =>
    isYearly.value
        ? `Year ${activeYear.value}`
        : formatDate(selectedMonth.value, { monthHeader: true })
);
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
const activeVillaRevenue = computed<number>(() =>
    isYearly.value ? propertyMetrics.value.annualRevenue : propertyMetrics.value.revenue
);
const activeVillaExpenses = computed<number>(() =>
    isYearly.value ? propertyMetrics.value.annualExpenses : propertyMetrics.value.expenses
);
const activeVillaNetProfit = computed<number>(
    () => activeVillaRevenue.value - activeVillaExpenses.value
);
const activeHouseholdInflow = computed<number>(() =>
    isYearly.value ? householdMetrics.value.annualInflow : householdMetrics.value.inflow
);
const activeHouseholdOutflow = computed<number>(() =>
    isYearly.value ? householdMetrics.value.annualOutflow : householdMetrics.value.outflow
);
const activeHouseholdSavings = computed<number>(() =>
    isYearly.value ? householdMetrics.value.annualSavings : householdMetrics.value.savings
);
const activeOwnerDraws = computed<number>(() => {
    if (!isYearly.value) return totalOwnerDraws.value;
    const year = activeYear.value;
    return transfers.value.reduce((sum, item) => {
        if (!item.date?.startsWith(year)) return sum;
        return sum + (Number(item.amount) || 0);
    }, 0);
});
const totalUnifiedCashFlow = computed<number>(
    () => activeHouseholdInflow.value - activeHouseholdOutflow.value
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

const animatedTotalHouseholdNetWorth = useAnimatedNumber(() => totalHouseholdNetWorth.value, {
    cacheKey: 'overview-net-worth',
});
const animatedCashFlow = useAnimatedNumber(() => Math.abs(totalUnifiedCashFlow.value), {
    cacheKey: 'overview-cashflow',
});
const animatedOwnerDraws = useAnimatedNumber(() => activeOwnerDraws.value, {
    cacheKey: 'overview-draws',
});
const animatedCashReserves = useAnimatedNumber(() => dynamicTotalSavings.value, {
    cacheKey: 'overview-reserves',
});

function setPeriodMode(mode: PeriodMode): void {
    periodMode.value = mode;
}
function handleNavigate(targetRouteName: string): void {
    router.push({ name: targetRouteName });
}
</script>

<template>
    <div class="-mt-4 space-y-4">
        <div
            class="sticky -top-4 z-20 -mx-4 flex flex-wrap items-center justify-between gap-2 bg-zinc-900/25 px-4 py-2.5 backdrop-blur-lg">
            <div
                class="flex items-center rounded-md border border-white/10 bg-zinc-950/50 p-0.5 text-xs shadow-md select-none">
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 font-semibold transition"
                    :class="
                        isYearly
                            ? 'border border-zinc-700/80 bg-zinc-800 text-lime-400 shadow-sm'
                            : 'border border-transparent text-zinc-400 hover:text-zinc-200'
                    "
                    @click="setPeriodMode('yearly')">
                    Full Year ({{ activeYear }})
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 font-semibold transition"
                    :class="
                        !isYearly
                            ? 'border border-zinc-700/80 bg-zinc-800 text-lime-400 shadow-sm'
                            : 'border border-transparent text-zinc-400 hover:text-zinc-200'
                    "
                    @click="setPeriodMode('monthly')">
                    Monthly
                </button>
            </div>
            <MonthSelector />
        </div>

        <div class="-mt-2 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div
                class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Total Net Worth
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(animatedTotalHouseholdNetWorth) }}
                </p>
                <p class="text-xs text-zinc-500">Current Savings + SBN + Gold</p>
            </div>
            <div
                class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Consolidated Cash Flow
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    <span
                        v-if="totalUnifiedCashFlow < 0"
                        class="-mr-1 text-rose-400">
                        -
                    </span>
                    <span>{{ formatIDR(animatedCashFlow) }}</span>
                </p>
                <p class="text-xs text-zinc-500">{{ periodLabel }} net (incl. villa net profit)</p>
            </div>
            <div
                class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Owner Draws
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(animatedOwnerDraws) }}
                </p>
                <p class="text-xs text-zinc-500">Transferred to Personal • {{ periodLabel }}</p>
            </div>
            <div
                class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    Cash Reserves
                </h3>
                <p class="font-mono text-lg font-extrabold text-zinc-200">
                    {{ formatIDR(animatedCashReserves) }}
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
                    class="flex flex-1 flex-col justify-between rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div
                        class="grid grid-cols-3 gap-2 border-b border-zinc-800 pb-4 font-mono text-xs">
                        <div class="space-y-1">
                            <h3 class="block text-xs text-zinc-500 uppercase">Gold Value</h3>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(portfolioSummary.goldCurrentValuation) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-center">
                            <h3 class="block text-xs text-zinc-500 uppercase">Savings</h3>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(dynamicTotalSavings) }}
                            </span>
                        </div>
                        <div class="space-y-1 text-right">
                            <h3 class="block text-xs text-zinc-500 uppercase">SBN Principal</h3>
                            <span class="font-semibold text-zinc-200">
                                {{ formatIDR(portfolioSummary.sbnTotalPrincipal) }}
                            </span>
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
                </div>
            </div>

            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Cash Distribution</template>
                    <template #subtitle>
                        {{ periodLabel }} &bull; Villa profits vs. family living outflows
                    </template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between gap-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-2 divide-x divide-zinc-800">
                        <div class="space-y-1 px-4 first:pl-0 last:pr-0">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Villa Net Profit
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeVillaNetProfit) }}
                            </p>
                            <p class="text-xs text-zinc-500">
                                Gross:
                                <span class="font-mono">{{ formatIDR(activeVillaRevenue) }}</span>
                            </p>
                        </div>
                        <div class="space-y-1 px-4 first:pl-0 last:pr-0">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Household Outflows
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeHouseholdOutflow) }}
                            </p>
                            <p class="text-xs text-zinc-500">
                                Inflows:
                                <span class="font-mono">{{
                                    formatIDR(activeHouseholdInflow)
                                }}</span>
                            </p>
                        </div>
                    </div>

                    <div
                        class="flex items-center justify-between border-t border-zinc-800 pt-4 text-xs">
                        <p class="text-zinc-400">
                            Consolidated Margin (after
                            <span class="font-mono">{{ formatIDR(activeHouseholdSavings) }}</span>
                            saved):
                        </p>
                        <p
                            class="font-mono font-semibold"
                            :class="
                                totalUnifiedCashFlow - activeHouseholdSavings < 0
                                    ? 'text-rose-400'
                                    : 'text-zinc-200'
                            ">
                            {{ formatIDR(totalUnifiedCashFlow - activeHouseholdSavings) }}
                        </p>
                    </div>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div class="flex flex-col">
                <CardTitle>
                    <template #title>Villa Operations</template>
                    <template #subtitle>{{ periodLabel }} &bull; Rental portfolio ledgers</template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between space-y-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-3 gap-2">
                        <div class="space-y-1">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Revenue
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeVillaRevenue) }}
                            </p>
                        </div>
                        <div class="space-y-1 text-center">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Expenses
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeVillaExpenses) }}
                            </p>
                        </div>
                        <div class="space-y-1 text-right">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Net Margin
                            </h3>
                            <p
                                class="text-md font-mono font-bold text-zinc-200"
                                :class="
                                    activeVillaNetProfit < 0 ? 'text-rose-400' : 'text-zinc-200'
                                ">
                                {{ formatIDR(activeVillaNetProfit) }}
                            </p>
                        </div>
                    </div>

                    <div class="flex justify-end border-t border-zinc-800 pt-4">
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
                    <template #subtitle>
                        {{ periodLabel }} &bull; Danh, Citra &amp; Shared budgets
                    </template>
                </CardTitle>
                <div
                    class="flex flex-1 flex-col justify-between gap-4 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
                    <div class="grid grid-cols-3 gap-2">
                        <div class="space-y-1">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Inflow Receipts
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeHouseholdInflow) }}
                            </p>
                        </div>
                        <div class="space-y-1 text-center">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Living Outflows
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeHouseholdOutflow) }}
                            </p>
                        </div>
                        <div class="space-y-1 text-right">
                            <h3
                                class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                Savings Added
                            </h3>
                            <p class="text-md font-mono font-bold text-zinc-200">
                                {{ formatIDR(activeHouseholdSavings) }}
                            </p>
                        </div>
                    </div>

                    <div class="flex justify-end border-t border-zinc-800 pt-4">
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
            <MonthlyCashFlowChart />
            <IncomeEngineMatrixChart />
        </div>
    </div>
</template>

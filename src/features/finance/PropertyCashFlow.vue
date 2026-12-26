<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { MONTH_NAMES_SHORT } from '@/config/constants';
import type { PropertyFinancialMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { formatIDR } from '@/utils/money';
import CardTitle from '@/components/CardTitle.vue';

interface Props {
    propertyId?: PropertyId | 'all';
}

interface MonthlyPoint {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    income: number;
    expenses: number;
    netMargin: number;
}

interface YAxisTick {
    value: number;
    y: number;
    label: string;
}

interface BarGroupItem extends MonthlyPoint {
    centerX: number;
    incomeX: number;
    incomeY: number;
    incomeHeight: number;
    expenseX: number;
    expenseY: number;
    expenseHeight: number;
    barWidth: number;
    stepX: number;
    triggerX: number;
}

const SVG_WIDTH = 600;
const SVG_HEIGHT = 160;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 12;
const PADDING_LEFT = 16;
const PADDING_RIGHT = 16;
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const { propertyId = 'piyungan' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { selectedMonth } = storeToRefs(financeStore);

const activeView = ref<'6M' | 'YTD'>('6M');
const hoveredIndex = ref<number | null>(null);

const activeYear = computed<string>(() => selectedMonth.value.slice(0, 4));
const monthsToInspect = computed<string[]>(() => {
    if (activeView.value === 'YTD') {
        return Array.from({ length: 12 }, (_, i) => {
            const m = String(i + 1).padStart(2, '0');
            return `${activeYear.value}-${m}`;
        });
    }

    const [yStr, mStr] = selectedMonth.value.split('-');
    const currentYear = Number(yStr);
    const currentMonth = Number(mStr);

    const list: string[] = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth - 1 - i, 1);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        list.push(`${y}-${m}`);
    }
    return list;
});
const chartData = computed<MonthlyPoint[]>(() => {
    const isYtd = activeView.value === 'YTD';

    return monthsToInspect.value.map((cycle): MonthlyPoint => {
        const metrics: PropertyFinancialMetrics = financeStore.getPropertyFinancialMetrics(
            propertyId,
            cycle
        );
        const [y, m] = cycle.split('-');
        const monthIdx = Number(m) - 1;
        const shortMonth = MONTH_NAMES_SHORT[monthIdx] || m || cycle;
        const tooltipLabel = `${shortMonth} ${y?.slice(2) ?? ''}`.trim();

        return {
            monthStr: cycle,
            label: isYtd ? shortMonth : tooltipLabel,
            tooltipLabel,
            income: metrics.revenueAfterDraws,
            expenses: metrics.expenses,
            netMargin: metrics.netProfitAfterDraws,
        };
    });
});
const currentMonthPoint = computed<MonthlyPoint>(() => {
    const metrics = financeStore.getPropertyFinancialMetrics(propertyId);
    return {
        monthStr: selectedMonth.value,
        label: selectedMonth.value,
        tooltipLabel: selectedMonth.value,
        income: metrics.revenueAfterDraws,
        expenses: metrics.expenses,
        netMargin: metrics.netProfitAfterDraws,
    };
});
const maxVal = computed<number>(() => {
    const points = chartData.value;
    let highest = 0;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (!point) continue;
        if (point.income > highest) highest = point.income;
        if (point.expenses > highest) highest = point.expenses;
    }

    if (highest <= 0) return 1_000_000;
    const step = highest > 10_000_000 ? 5_000_000 : 1_000_000;
    return Math.ceil(highest / step) * step;
});
const yAxisTicks = computed<YAxisTick[]>(() => {
    const max = maxVal.value;
    const mid = max / 2;

    return [
        {
            value: max,
            y: PADDING_TOP,
            label: formatAxisTick(max),
        },
        {
            value: mid,
            y: PADDING_TOP + chartPlotHeight / 2,
            label: formatAxisTick(mid),
        },
        {
            value: 0,
            y: PADDING_TOP + chartPlotHeight,
            label: '0',
        },
    ];
});
const barGroups = computed<BarGroupItem[]>(() => {
    const points = chartData.value;
    const len = points.length;
    if (len === 0) return [];

    const max = maxVal.value;
    const stepX = chartPlotWidth / len;
    const barWidth = Math.min(22, Math.max(12, stepX * 0.32));
    const gap = 2;

    return points.map((d, i): BarGroupItem => {
        const groupCenterX = PADDING_LEFT + i * stepX + stepX / 2;

        const incomeNorm = max > 0 ? d.income / max : 0;
        const incomeHeight = Math.max(0, incomeNorm * chartPlotHeight);
        const incomeY = PADDING_TOP + chartPlotHeight - incomeHeight;
        const incomeX = groupCenterX - barWidth - gap / 2;

        const expenseNorm = max > 0 ? d.expenses / max : 0;
        const expenseHeight = Math.max(0, expenseNorm * chartPlotHeight);
        const expenseY = PADDING_TOP + chartPlotHeight - expenseHeight;
        const expenseX = groupCenterX + gap / 2;

        return {
            ...d,
            centerX: groupCenterX,
            incomeX,
            incomeY,
            incomeHeight,
            expenseX,
            expenseY,
            expenseHeight,
            barWidth,
            stepX,
            triggerX: PADDING_LEFT + i * stepX,
        };
    });
});

function formatAxisTick(value: number): string {
    if (value <= 0) return '0';
    if (value >= 1_000_000) {
        return `${Number((value / 1_000_000).toFixed(1))}jt`;
    }
    return `${Math.round(value / 1_000)}rb`;
}
function setActiveView(view: '6M' | 'YTD'): void {
    activeView.value = view;
    hoveredIndex.value = null;
}
function handleSelectMonth(targetMonthStr: string): void {
    financeStore.selectedMonth = targetMonthStr;
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 items-center justify-between">
            <CardTitle>
                <template #title>Cash Flow</template>
                <template #subtitle>
                    {{ activeView === '6M' ? '6-Month Rolling Window' : `Year ${activeYear}` }}
                </template>
            </CardTitle>

            <div
                class="flex items-center rounded-lg border border-mist-800 bg-zinc-950/50 p-0.5 text-xs select-none">
                <button
                    type="button"
                    class="cursor-pointer rounded-md px-3 py-1.5 transition"
                    :class="[
                        activeView === '6M'
                            ? 'bg-zinc-800 text-lime-400 shadow-sm'
                            : 'text-mist-400 hover:text-mist-200',
                    ]"
                    @click="setActiveView('6M')">
                    6 Months
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-md px-3 py-1.5 transition"
                    :class="[
                        activeView === 'YTD'
                            ? 'bg-zinc-800 text-lime-400 shadow-sm'
                            : 'text-mist-400 hover:text-mist-200',
                    ]"
                    @click="setActiveView('YTD')">
                    Full Year
                </button>
            </div>
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col justify-between space-y-3 rounded-md border border-mist-800 bg-zinc-900 p-4 shadow-md"
            @mouseleave="hoveredIndex = null">
            <div class="flex shrink-0 flex-wrap items-start justify-between gap-2">
                <div class="flex flex-col gap-0.5">
                    <div class="flex items-center gap-1 font-mono text-base font-semibold">
                        <span
                            v-if="currentMonthPoint.netMargin < 0"
                            class="text-rose-400">
                            -
                        </span>
                        <span>
                            {{ formatIDR(Math.abs(currentMonthPoint.netMargin)) }}
                        </span>
                    </div>
                    <p class="flex items-center gap-1 text-xs text-mist-500">
                        Net income this month
                        {{ propertyId !== 'all' ? `(${propertyId})` : '(All Units)' }}
                    </p>
                </div>

                <div class="flex items-center gap-4 text-xs font-medium text-mist-400 select-none">
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full bg-emerald-400" />
                        <span class="text-mist-200">Revenue</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full bg-rose-400" />
                        <span>Expenses</span>
                    </div>
                </div>
            </div>

            <div class="flex min-h-0 flex-1 items-stretch">
                <div
                    class="flex w-10 shrink-0 flex-col justify-between py-1.5 pr-2 text-right font-mono text-xs text-mist-500 select-none">
                    <span
                        v-for="tick in yAxisTicks"
                        :key="tick.value">
                        {{ tick.label }}
                    </span>
                </div>

                <div
                    class="relative flex min-h-0 min-w-0 flex-1 flex-col justify-between text-mist-300">
                    <div
                        v-if="hoveredIndex !== null && barGroups[hoveredIndex]"
                        :style="{
                            left: `${(barGroups[hoveredIndex]!.centerX / SVG_WIDTH) * 100}%`,
                        }"
                        :class="[
                            hoveredIndex === 0
                                ? 'translate-x-0'
                                : hoveredIndex === barGroups.length - 1
                                  ? '-translate-x-full'
                                  : '-translate-x-1/2',
                        ]"
                        class="pointer-events-none absolute -top-3 z-30 space-y-2 rounded-md border border-mist-700 bg-zinc-950 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="text-mist-400">
                            {{ barGroups[hoveredIndex]!.tooltipLabel }}
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                Revenue:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(barGroups[hoveredIndex]!.income) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-rose-400" />
                                Expenses:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(barGroups[hoveredIndex]!.expenses) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3 border-t border-mist-800/80 pt-1">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-zinc-300" />
                                Net:
                            </span>
                            <span
                                class="font-bold"
                                :class="
                                    barGroups[hoveredIndex]!.netMargin < 0
                                        ? 'text-rose-400'
                                        : 'text-mist-300'
                                ">
                                {{ formatIDR(barGroups[hoveredIndex]!.netMargin) }}
                            </span>
                        </div>
                    </div>

                    <div class="relative min-h-0 w-full flex-1">
                        <svg
                            class="h-full w-full overflow-visible select-none"
                            :viewBox="`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`"
                            preserveAspectRatio="none">
                            <g
                                v-for="tick in yAxisTicks"
                                :key="tick.value">
                                <line
                                    :x1="0"
                                    :y1="tick.y"
                                    :x2="SVG_WIDTH"
                                    :y2="tick.y"
                                    class="stroke-mist-800/60"
                                    stroke-width="1" />
                            </g>

                            <g
                                v-for="(group, idx) in barGroups"
                                :key="group.monthStr">
                                <line
                                    v-if="hoveredIndex === idx"
                                    :x1="group.centerX"
                                    :y1="PADDING_TOP"
                                    :x2="group.centerX"
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-lime-400/40"
                                    stroke-width="1"
                                    stroke-dasharray="2 2" />

                                <rect
                                    :x="group.incomeX"
                                    :y="group.incomeY"
                                    :width="group.barWidth"
                                    :height="group.incomeHeight"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx
                                            ? 'fill-emerald-300'
                                            : 'fill-emerald-500/70'
                                    " />

                                <rect
                                    :x="group.expenseX"
                                    :y="group.expenseY"
                                    :width="group.barWidth"
                                    :height="group.expenseHeight"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-rose-400' : 'fill-rose-500/50'
                                    " />

                                <rect
                                    :x="group.triggerX"
                                    :y="0"
                                    :width="group.stepX"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    class="cursor-pointer"
                                    @mouseenter="hoveredIndex = idx"
                                    @click="handleSelectMonth(group.monthStr)" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="relative mt-2 h-3.5 w-full text-[10px] text-mist-500 select-none sm:text-xs">
                        <span
                            v-for="(group, idx) in barGroups"
                            :key="group.monthStr"
                            class="absolute -translate-x-1/2 whitespace-nowrap transition-colors"
                            :style="{ left: `${(group.centerX / SVG_WIDTH) * 100}%` }"
                            :class="{
                                'font-bold text-lime-400':
                                    hoveredIndex === idx || group.monthStr === selectedMonth,
                            }">
                            {{ group.label }}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { MONTH_NAMES_SHORT } from '@/config/constants';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { formatDate } from '@/utils/date';
import { formatChartCurrency, formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';

interface CashFlowPoint {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    inflow: number;
    outflow: number;
    savings: number;
    totalOutAndSaved: number;
    net: number;
    savingsRatePct: number;
}

interface YAxisTick {
    value: number;
    y: number;
    label: string;
}

interface BarGroup extends CashFlowPoint {
    centerX: number;
    barWidth: number;
    stepX: number;
    triggerX: number;
    inflowX: number;
    inflowY: number;
    inflowH: number;
    outflowX: number;
    outflowY: number;
    outflowH: number;
    savingsY: number;
    savingsH: number;
}

const SVG_WIDTH = 600;
const SVG_HEIGHT = 160;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 12;
const PADDING_LEFT = 16;
const PADDING_RIGHT = 16;
const BAR_GAP = 3;
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const financeStore = useFinanceStore();
const { selectedMonth } = storeToRefs(financeStore);

const activeView = ref<'6M' | 'YTD'>('YTD');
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
const chartData = computed<CashFlowPoint[]>(() => {
    const isYtd = activeView.value === 'YTD';

    return monthsToInspect.value.map((cycle): CashFlowPoint => {
        const m = financeStore.getOwnerFinancialMetrics('All', cycle);
        const inflow = Math.max(0, m.inflow);
        const outflow = Math.max(0, m.outflow);
        const savings = Math.max(0, m.savings);
        const totalOutAndSaved = outflow + savings;
        const net = inflow - outflow - savings;
        const savingsRatePct = inflow > 0 ? Math.round((savings / inflow) * 100) : 0;

        const [y, monthStr] = cycle.split('-');
        const monthIdx = Number(monthStr) - 1;
        const shortMonth = MONTH_NAMES_SHORT[monthIdx] || monthStr || cycle;
        const tooltipLabel = `${shortMonth} ${y?.slice(2) ?? ''}`.trim();

        return {
            monthStr: cycle,
            label: isYtd ? shortMonth : tooltipLabel,
            tooltipLabel,
            inflow,
            outflow,
            savings,
            totalOutAndSaved,
            net,
            savingsRatePct,
        };
    });
});
const currentMonthPoint = computed<CashFlowPoint>(() => {
    return (
        chartData.value.find((d) => d.monthStr === selectedMonth.value) ||
        chartData.value[chartData.value.length - 1] || {
            monthStr: selectedMonth.value,
            label: selectedMonth.value,
            tooltipLabel: selectedMonth.value,
            inflow: 0,
            outflow: 0,
            savings: 0,
            totalOutAndSaved: 0,
            net: 0,
            savingsRatePct: 0,
        }
    );
});
const maxVal = computed<number>(() => {
    const points = chartData.value;
    let highest = 0;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (!point) continue;
        if (point.inflow > highest) highest = point.inflow;
        if (point.totalOutAndSaved > highest) highest = point.totalOutAndSaved;
    }

    if (highest <= 0) return 20_000_000;
    const step = highest > 50_000_000 ? 20_000_000 : 5_000_000;
    return Math.ceil(highest / step) * step;
});
const yAxisTicks = computed<YAxisTick[]>(() => {
    const max = maxVal.value;
    const mid = max / 2;

    return [
        { value: max, y: PADDING_TOP, label: formatChartCurrency(max) },
        { value: mid, y: PADDING_TOP + chartPlotHeight / 2, label: formatChartCurrency(mid) },
        { value: 0, y: PADDING_TOP + chartPlotHeight, label: '0' },
    ];
});
const bars = computed<BarGroup[]>(() => {
    const points = chartData.value;
    const len = points.length;
    if (len === 0) return [];

    const max = maxVal.value;
    const stepX = chartPlotWidth / len;
    const barWidth = Math.min(20, Math.max(6, (stepX * 0.6 - BAR_GAP) / 2));
    const groundY = PADDING_TOP + chartPlotHeight;

    return points.map((d, i): BarGroup => {
        const centerX = PADDING_LEFT + i * stepX + stepX / 2;
        const inflowH = max > 0 ? Math.max(0, (d.inflow / max) * chartPlotHeight) : 0;
        const outflowH = max > 0 ? Math.max(0, (d.outflow / max) * chartPlotHeight) : 0;
        const savingsH = max > 0 ? Math.max(0, (d.savings / max) * chartPlotHeight) : 0;
        const outflowY = groundY - outflowH;

        return {
            ...d,
            centerX,
            barWidth,
            stepX,
            triggerX: PADDING_LEFT + i * stepX,
            inflowX: centerX - BAR_GAP / 2 - barWidth,
            inflowY: groundY - inflowH,
            inflowH,
            outflowX: centerX + BAR_GAP / 2,
            outflowY,
            outflowH,
            savingsY: outflowY - savingsH,
            savingsH,
        };
    });
});

function setActiveView(view: '6M' | 'YTD'): void {
    activeView.value = view;
    hoveredIndex.value = null;
}
function formatSignedIDR(value: number): string {
    if (value > 0) return `+${formatIDR(value)}`;
    return formatIDR(value);
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 items-center justify-between">
            <CardTitle>
                <template #title>Monthly Cash Flow</template>
                <template #subtitle> Inflow vs. Living Spending &amp; Savings </template>
            </CardTitle>

            <div
                class="flex items-center rounded-md border border-white/10 bg-zinc-950/50 p-0.5 text-xs select-none">
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 transition"
                    :class="
                        activeView === '6M'
                            ? 'bg-zinc-800 text-lime-400 shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                    "
                    @click="setActiveView('6M')">
                    6 Months
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 transition"
                    :class="
                        activeView === 'YTD'
                            ? 'bg-zinc-800 text-lime-400 shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                    "
                    @click="setActiveView('YTD')">
                    Year
                </button>
            </div>
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col justify-between gap-3 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md"
            @mouseleave="hoveredIndex = null">
            <div class="flex shrink-0 flex-wrap items-baseline justify-between gap-2">
                <div class="flex flex-col gap-0.5">
                    <span
                        class="font-mono text-base font-semibold"
                        :class="currentMonthPoint.net < 0 ? 'text-rose-400' : 'text-zinc-100'">
                        {{ formatSignedIDR(currentMonthPoint.net) }}
                    </span>
                    <p class="flex items-center gap-1.5 text-xs">
                        <span class="font-mono font-bold text-blue-400">
                            {{ currentMonthPoint.savingsRatePct }}% saved
                        </span>
                        <span class="text-zinc-500">
                            in {{ formatDate(selectedMonth, { monthHeader: true }) }}
                        </span>
                    </p>
                </div>

                <div class="flex items-center gap-4 text-xs font-medium text-zinc-400 select-none">
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-emerald-400" />
                        <span class="text-zinc-200">Inflow</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-rose-400" />
                        <span class="text-zinc-200">Spending</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-blue-400" />
                        <span class="text-zinc-200">Saved</span>
                    </div>
                </div>
            </div>

            <div class="flex min-h-0 flex-1 items-stretch">
                <div class="flex w-11 shrink-0 flex-col">
                    <div
                        class="relative min-h-0 flex-1 font-mono text-xs text-zinc-500 select-none">
                        <span
                            v-for="tick in yAxisTicks"
                            :key="tick.value"
                            class="absolute right-2 -translate-y-1/2"
                            :style="{ top: `${(tick.y / SVG_HEIGHT) * 100}%` }">
                            {{ tick.label }}
                        </span>
                    </div>
                    <div class="mt-2 h-3.5 shrink-0" />
                </div>

                <div
                    class="relative flex min-h-0 min-w-0 flex-1 flex-col justify-between text-zinc-300">
                    <div
                        v-if="hoveredIndex !== null && bars[hoveredIndex]"
                        :style="{ left: `${(bars[hoveredIndex]!.centerX / SVG_WIDTH) * 100}%` }"
                        :class="
                            hoveredIndex < bars.length / 2
                                ? 'translate-x-4'
                                : '-translate-x-[calc(100%+1rem)]'
                        "
                        class="pointer-events-none absolute top-1 z-30 min-w-50 space-y-1.5 rounded-md border border-zinc-700 bg-zinc-950/95 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="flex items-center justify-between gap-4 text-zinc-400">
                            <span>{{ bars[hoveredIndex]!.tooltipLabel }}</span>
                            <span class="text-[11px] font-semibold text-blue-400">
                                {{ bars[hoveredIndex]!.savingsRatePct }}% saved
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-zinc-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                Inflow:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(bars[hoveredIndex]!.inflow) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-zinc-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-rose-400" />
                                Spending:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(bars[hoveredIndex]!.outflow) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-zinc-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-blue-400" />
                                Saved:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(bars[hoveredIndex]!.savings) }}
                            </span>
                        </div>
                        <div
                            class="flex justify-between gap-3 border-t border-white/10 pt-1 text-zinc-300">
                            <span class="flex items-center gap-1.5 text-zinc-400">Net:</span>
                            <div class="flex items-center gap-1.5">
                                <span
                                    v-if="bars[hoveredIndex]!.net < 0"
                                    class="font-bold text-rose-400">
                                    -
                                </span>
                                <span class="font-bold">
                                    {{ formatIDR(Math.abs(bars[hoveredIndex]!.net)) }}
                                </span>
                            </div>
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
                                    class="stroke-zinc-800"
                                    stroke-width="1"
                                    vector-effect="non-scaling-stroke" />
                            </g>

                            <g
                                v-for="(bar, idx) in bars"
                                :key="bar.monthStr">
                                <line
                                    v-if="hoveredIndex === idx"
                                    :x1="bar.centerX"
                                    :y1="PADDING_TOP"
                                    :x2="bar.centerX"
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-zinc-500/50"
                                    stroke-width="1"
                                    stroke-dasharray="2 2"
                                    vector-effect="non-scaling-stroke" />

                                <rect
                                    :x="bar.inflowX"
                                    :y="bar.inflowY"
                                    :width="bar.barWidth"
                                    :height="bar.inflowH"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx
                                            ? 'fill-emerald-300'
                                            : 'fill-emerald-400/85'
                                    " />

                                <rect
                                    :x="bar.outflowX"
                                    :y="bar.outflowY"
                                    :width="bar.barWidth"
                                    :height="bar.outflowH"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-rose-300' : 'fill-rose-400/85'
                                    " />

                                <rect
                                    :x="bar.outflowX"
                                    :y="bar.savingsY"
                                    :width="bar.barWidth"
                                    :height="bar.savingsH"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-blue-300' : 'fill-blue-400/85'
                                    " />

                                <rect
                                    :x="bar.triggerX"
                                    :y="0"
                                    :width="bar.stepX"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    @mouseenter="hoveredIndex = idx" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="relative mt-2 h-3.5 w-full text-[10px] text-zinc-500 select-none sm:text-xs">
                        <span
                            v-for="(bar, idx) in bars"
                            :key="bar.monthStr"
                            class="absolute -translate-x-1/2 whitespace-nowrap transition-colors"
                            :style="{ left: `${(bar.centerX / SVG_WIDTH) * 100}%` }"
                            :class="{
                                'font-bold text-lime-400':
                                    hoveredIndex === idx || bar.monthStr === selectedMonth,
                            }">
                            {{ bar.label }}
                            <span
                                v-if="bar.inflow < bar.outflow"
                                class="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-rose-400 align-middle" />
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

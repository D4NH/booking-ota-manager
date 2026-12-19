<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { MONTH_NAMES_SHORT } from '@/config/constants';
import { normalizeDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import CardTitle from '@/components/CardTitle.vue';

interface NetWorthPoint {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    liquidSavings: number;
    sbnPrincipal: number;
    goldValuation: number;
    totalNetWorth: number;
}

interface SvgCoordinatePoint {
    x: number;
    y: number;
    val: number;
    point: NetWorthPoint;
}

interface YAxisTick {
    value: number;
    y: number;
    label: string;
}

const SVG_WIDTH = 600;
const SVG_HEIGHT = 160;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 12;
const PADDING_LEFT = 12;
const PADDING_RIGHT = 12;
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const financeStore = useFinanceStore();
const {
    dynamicSavingsTransactions,
    sharedFinances,
    sbnInvestments,
    goldAssets,
    currentGoldPricePerGram,
    selectedMonth,
} = storeToRefs(financeStore);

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
const savingsDeltaByMonth = computed<Map<string, number>>(() => {
    const map = new Map<string, number>();

    const personalSavingsTxs = dynamicSavingsTransactions.value;
    for (let i = 0; i < personalSavingsTxs.length; i++) {
        const tx = personalSavingsTxs[i];
        if (!tx?.date) continue;
        const cycle = toMonthKey(tx.date);
        map.set(cycle, (map.get(cycle) ?? 0) + (Number(tx.amount) || 0));
    }

    const shared = sharedFinances.value;
    for (let i = 0; i < shared.length; i++) {
        const item = shared[i];
        if (!item?.date || item.category?.toLowerCase().trim() !== 'savings') continue;
        const cycle = toMonthKey(item.date);
        map.set(cycle, (map.get(cycle) ?? 0) + (Number(item.amount) || 0));
    }

    return map;
});
const goldGramsDeltaByMonth = computed<Map<string, number>>(() => {
    const map = new Map<string, number>();
    const list = goldAssets.value;

    for (let i = 0; i < list.length; i++) {
        const g = list[i];
        if (!g?.purchaseDate) continue;
        const cycle = toMonthKey(g.purchaseDate);
        map.set(cycle, (map.get(cycle) ?? 0) + (Number(g.weightGrams) || 0));
    }

    return map;
});
const trajectoryData = computed<NetWorthPoint[]>(() => {
    const isYtd = activeView.value === 'YTD';
    const cycles = monthsToInspect.value;
    if (!cycles.length) return [];

    const firstCycle = cycles[0]!;
    const sbnList = sbnInvestments.value;
    const goldPrice = currentGoldPricePerGram.value || 0;

    let baseSavings = 0;
    savingsDeltaByMonth.value.forEach((delta, cycle) => {
        if (cycle < firstCycle) baseSavings += delta;
    });

    let baseGoldGrams = 0;
    goldGramsDeltaByMonth.value.forEach((grams, cycle) => {
        if (cycle < firstCycle) baseGoldGrams += grams;
    });

    let runningSavings = baseSavings;
    let runningGoldGrams = baseGoldGrams;

    return cycles.map((cycle): NetWorthPoint => {
        runningSavings += savingsDeltaByMonth.value.get(cycle) ?? 0;
        runningGoldGrams += goldGramsDeltaByMonth.value.get(cycle) ?? 0;

        let activeSbn = 0;
        for (let i = 0; i < sbnList.length; i++) {
            const b = sbnList[i];
            if (!b || !b.active) continue;
            const issueCycle = b.issueDate ? toMonthKey(b.issueDate) : '0000-00';
            const maturityCycle = b.maturityDate ? toMonthKey(b.maturityDate) : '9999-99';
            if (issueCycle <= cycle && maturityCycle >= cycle) {
                activeSbn += Number(b.principalAmount) || 0;
            }
        }

        const liquidSavings = Math.max(0, runningSavings);
        const goldValuation = Math.round(runningGoldGrams * goldPrice);
        const totalNetWorth = liquidSavings + activeSbn + goldValuation;

        const [y, m] = cycle.split('-');
        const monthIdx = Number(m) - 1;
        const shortMonth = MONTH_NAMES_SHORT[monthIdx] || m || cycle;
        const tooltipLabel = `${shortMonth} ${y?.slice(2) ?? ''}`.trim();

        return {
            monthStr: cycle,
            label: isYtd ? shortMonth : tooltipLabel,
            tooltipLabel,
            liquidSavings,
            sbnPrincipal: activeSbn,
            goldValuation,
            totalNetWorth,
        };
    });
});
const currentMonthPoint = computed<NetWorthPoint>(() => {
    return (
        trajectoryData.value.find((d) => d.monthStr === selectedMonth.value) ||
        trajectoryData.value[trajectoryData.value.length - 1] || {
            monthStr: selectedMonth.value,
            label: selectedMonth.value,
            tooltipLabel: selectedMonth.value,
            liquidSavings: 0,
            sbnPrincipal: 0,
            goldValuation: 0,
            totalNetWorth: 0,
        }
    );
});
const maxVal = computed<number>(() => {
    const points = trajectoryData.value;
    let highest = 0;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (point && point.totalNetWorth > highest) {
            highest = point.totalNetWorth;
        }
    }

    if (highest <= 0) return 50_000_000;
    const step = highest > 100_000_000 ? 50_000_000 : 10_000_000;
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
const coordinates = computed<SvgCoordinatePoint[]>(() => {
    const points = trajectoryData.value;
    const len = points.length;
    if (len === 0) return [];

    const max = maxVal.value;
    const stepX = chartPlotWidth / Math.max(1, len - 1);

    return points.map((point, i) => {
        const x = PADDING_LEFT + i * stepX;
        const normalizedY = max > 0 ? point.totalNetWorth / max : 0;
        const y = PADDING_TOP + (1 - normalizedY) * chartPlotHeight;
        return { x, y, val: point.totalNetWorth, point };
    });
});
const linePath = computed<string>(() => generateSmoothPath(coordinates.value));
const areaPath = computed<string>(() => {
    if (!coordinates.value.length) return '';
    const line = linePath.value;
    const lastX = coordinates.value[coordinates.value.length - 1]!.x;
    const firstX = coordinates.value[0]!.x;
    const bottomY = PADDING_TOP + chartPlotHeight;
    return `${line} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
});

function toMonthKey(dateStr: string): string {
    if (dateStr.length >= 7 && dateStr[4] === '-') {
        return dateStr.slice(0, 7);
    }
    return normalizeDate(dateStr).slice(0, 7);
}
function formatAxisTick(value: number): string {
    if (value <= 0) return '0';
    if (value >= 1_000_000) {
        return `${Number((value / 1_000_000).toFixed(1))}jt`;
    }
    return `${Math.round(value / 1_000)}rb`;
}
function generateSmoothPath(points: { x: number; y: number }[]): string {
    if (!points.length) return '';
    if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;

    let path = `M ${points[0]!.x} ${points[0]!.y}`;
    for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i]!;
        const p1 = points[i + 1]!;
        const controlX = (p0.x + p1.x) / 2;
        path += ` C ${controlX} ${p0.y}, ${controlX} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return path;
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
                <template #title>Total Net Worth Trajectory</template>
                <template #subtitle>
                    {{
                        activeView === '6M'
                            ? '6-Month Rolling Balance Sheet'
                            : `Year ${activeYear} Cumulative Capital`
                    }}
                </template>
            </CardTitle>

            <div
                class="flex items-center rounded-md border border-mist-800 bg-mist-950/50 p-0.5 text-xs select-none">
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 transition"
                    :class="[
                        activeView === '6M'
                            ? 'bg-mist-800 text-lime-400 shadow-sm'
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
                            ? 'bg-mist-800 text-lime-400 shadow-sm'
                            : 'text-mist-400 hover:text-mist-200',
                    ]"
                    @click="setActiveView('YTD')">
                    Full Year
                </button>
            </div>
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col justify-between space-y-3 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md"
            @mouseleave="hoveredIndex = null">
            <div class="flex shrink-0 flex-wrap items-baseline justify-between gap-2">
                <div class="flex flex-col gap-0.5">
                    <span class="font-mono text-lg font-semibold">
                        {{ formatIDR(currentMonthPoint.totalNetWorth) }}
                    </span>
                    <span class="font-mono text-xs text-mist-300">Savings + SBN + Gold</span>
                </div>

                <div class="flex items-center gap-4 text-xs font-medium text-mist-400">
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full bg-lime-400" />
                        <span class="text-mist-200">Total Net Worth</span>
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
                        v-if="hoveredIndex !== null && coordinates[hoveredIndex]"
                        :style="{ left: `${(coordinates[hoveredIndex]!.x / SVG_WIDTH) * 100}%` }"
                        :class="[
                            hoveredIndex === 0
                                ? 'translate-x-0'
                                : hoveredIndex === coordinates.length - 1
                                  ? '-translate-x-full'
                                  : '-translate-x-1/2',
                        ]"
                        class="pointer-events-none absolute -top-3 z-30 space-y-2 rounded-md border border-mist-700 bg-mist-950 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="text-mist-400">
                            {{ coordinates[hoveredIndex]!.point.tooltipLabel }}
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                Gold:
                            </span>
                            <span>
                                {{ formatIDR(coordinates[hoveredIndex]!.point.goldValuation) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-blue-400" />
                                Savings:
                            </span>
                            <span>
                                {{ formatIDR(coordinates[hoveredIndex]!.point.liquidSavings) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-teal-400" />
                                SBN:
                            </span>
                            <span>
                                {{ formatIDR(coordinates[hoveredIndex]!.point.sbnPrincipal) }}
                            </span>
                        </div>
                        <div
                            class="flex justify-between gap-3 border-t border-mist-800/80 pt-2 font-bold">
                            <span>Net Worth:</span>
                            <span>
                                {{ formatIDR(coordinates[hoveredIndex]!.point.totalNetWorth) }}
                            </span>
                        </div>
                    </div>

                    <div class="relative min-h-0 w-full flex-1">
                        <svg
                            class="h-full w-full overflow-visible select-none"
                            :viewBox="`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`"
                            preserveAspectRatio="none">
                            <defs>
                                <linearGradient
                                    id="netWorthGradient"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1">
                                    <stop
                                        offset="0%"
                                        stop-color="#a3e635"
                                        stop-opacity="0.25" />
                                    <stop
                                        offset="100%"
                                        stop-color="#a3e635"
                                        stop-opacity="0.0" />
                                </linearGradient>
                            </defs>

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

                            <path
                                :d="areaPath"
                                fill="url(#netWorthGradient)"
                                class="pointer-events-none transition-all duration-300" />

                            <path
                                :d="linePath"
                                fill="none"
                                class="pointer-events-none stroke-lime-400 transition-all duration-300"
                                stroke-width="2.5"
                                stroke-linecap="round"
                                stroke-linejoin="round" />

                            <g
                                v-if="coordinates.length && hoveredIndex === null"
                                :transform="`translate(${coordinates[coordinates.length - 1]!.x}, ${coordinates[coordinates.length - 1]!.y})`">
                                <circle
                                    cx="0"
                                    cy="0"
                                    r="5"
                                    class="animate-ping fill-lime-400 opacity-40" />
                                <circle
                                    cx="0"
                                    cy="0"
                                    r="3.5"
                                    class="fill-lime-400 stroke-mist-950"
                                    stroke-width="1.5" />
                            </g>

                            <g
                                v-for="(pt, idx) in coordinates"
                                :key="pt.point.monthStr">
                                <line
                                    v-if="hoveredIndex === idx"
                                    :x1="pt.x"
                                    :y1="PADDING_TOP"
                                    :x2="pt.x"
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-lime-400/60"
                                    stroke-width="1"
                                    stroke-dasharray="2 2" />

                                <circle
                                    v-if="hoveredIndex === idx"
                                    :cx="pt.x"
                                    :cy="pt.y"
                                    r="4.5"
                                    class="fill-lime-300 stroke-mist-950"
                                    stroke-width="1.5" />

                                <rect
                                    :x="
                                        pt.x -
                                        chartPlotWidth / Math.max(1, coordinates.length - 1) / 2
                                    "
                                    :y="0"
                                    :width="chartPlotWidth / Math.max(1, coordinates.length - 1)"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    class="cursor-pointer"
                                    @mouseenter="hoveredIndex = idx"
                                    @click="handleSelectMonth(pt.point.monthStr)" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="mt-2 flex justify-between text-[10px] text-mist-500 select-none sm:text-xs">
                        <span
                            v-for="(pt, idx) in coordinates"
                            :key="pt.point.monthStr"
                            class="transition-colors"
                            :class="{
                                'font-semibold text-lime-400':
                                    hoveredIndex === idx || pt.point.monthStr === selectedMonth,
                            }">
                            {{ pt.point.label }}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

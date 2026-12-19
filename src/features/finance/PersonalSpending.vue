<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    OwnerFinancialMetrics,
    PersonalFinance,
    PersonalOwner,
    SharedFinance,
} from '@/types/finance';
import { getDaysInMonth, normalizeDate, getCurrentMonth } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import CardTitle from '@/components/CardTitle.vue';
import GrowthBadge from '@/components/GrowthBadge.vue';

type ViewMode = 'trajectory' | 'breakdown';

interface CoordinatePoint {
    x: number;
    y: number;
    val: number;
    day: number;
}

interface YAxisTick {
    value: number;
    y: number;
    label: string;
}

interface XAxisTickLabel {
    day: number;
    label: string;
    x: number;
}

interface CategoryBreakdown {
    category: string;
    amount: number;
    pct: number;
    color: string;
}

interface Props {
    owner?: PersonalOwner | 'Shared' | 'All';
}

const SVG_WIDTH = 600;
const SVG_HEIGHT = 160;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 12;
const PADDING_LEFT = 12;
const PADDING_RIGHT = 12;
const MAX_CALENDAR_DAYS = 31;
const X_AXIS_TICK_DAYS: readonly number[] = [1, 5, 9, 13, 17, 21, 25, 29];
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const PALETTE: readonly string[] = [
    '#F43F5E',
    '#38BDF8',
    '#F59E0B',
    '#A855F7',
    '#34D399',
    '#EC4899',
    '#64748B',
    '#818CF8',
];

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const {
    personalFinances,
    sharedFinances,
    filteredPersonalFinances,
    filteredSharedFinances,
    selectedMonth,
    previousMonth,
} = storeToRefs(financeStore);

const activeView = ref<ViewMode>('trajectory');
const hoveredIndex = ref<number | null>(null);

const ownerMetrics = computed<OwnerFinancialMetrics>(() =>
    financeStore.getOwnerFinancialMetrics(owner)
);
const currentCycle = computed<string>(() => selectedMonth.value || getCurrentMonth());
const daysInCurrentMonth = computed<number>(() => getDaysInMonth(currentCycle.value));
const daysInPrevMonth = computed<number>(() => getDaysInMonth(previousMonth.value));
const activeElapsedDay = computed<number>(() => {
    const today = new Date();
    const isThisActualMonth = getCurrentMonth() === currentCycle.value;
    if (isThisActualMonth) {
        return Math.min(today.getDate(), daysInCurrentMonth.value);
    }
    return daysInCurrentMonth.value;
});
const cumulativeTrajectories = computed<{ current: number[]; previous: number[] }>(() => {
    const currCycle = currentCycle.value;
    const prevCycle = previousMonth.value;
    const currDaily: number[] = Array.from({ length: 32 }, () => 0);
    const prevDaily: number[] = Array.from({ length: 32 }, () => 0);

    if (owner === 'All' || owner === 'Danh Nguyen' || owner === 'Citra Ayu Wardani') {
        const personal = personalFinances.value;
        for (let i = 0; i < personal.length; i++) {
            const item = personal[i];
            if (item && (owner === 'All' || item.owner === owner)) {
                accumulateDailyItem(item, currCycle, prevCycle, currDaily, prevDaily);
            }
        }
    }

    if (owner === 'All' || owner === 'Shared') {
        const shared = sharedFinances.value;
        for (let i = 0; i < shared.length; i++) {
            const item = shared[i];
            if (item) {
                accumulateDailyItem(item, currCycle, prevCycle, currDaily, prevDaily);
            }
        }
    }

    return {
        current: buildCumulativeSeries(currDaily, activeElapsedDay.value),
        previous: buildCumulativeSeries(prevDaily, daysInPrevMonth.value),
    };
});
const currentPoints = computed<number[]>(() => cumulativeTrajectories.value.current);
const previousPoints = computed<number[]>(() => cumulativeTrajectories.value.previous);
const currentTotal = computed<number>(() => {
    const points = currentPoints.value;
    return points.length ? (points[points.length - 1] ?? 0) : 0;
});
const pacingPercentage = computed<number>(() => {
    const elapsed = activeElapsedDay.value;
    const prevAtSameDay = previousPoints.value[elapsed - 1] ?? 0;
    if (prevAtSameDay === 0) return 0;
    const diff = currentTotal.value - prevAtSameDay;
    return Number(((diff / prevAtSameDay) * 100).toFixed(1));
});
const maxVal = computed<number>(() => {
    const highest = Math.max(...currentPoints.value, ...previousPoints.value, 0);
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
const currentCoords = computed<CoordinatePoint[]>(() =>
    mapPointsToCoordinates(currentPoints.value)
);
const previousCoords = computed<CoordinatePoint[]>(() =>
    mapPointsToCoordinates(previousPoints.value)
);
const currentLinePath = computed<string>(() => generateSmoothPath(currentCoords.value));
const previousLinePath = computed<string>(() => generateSmoothPath(previousCoords.value));
const currentAreaPath = computed<string>(() => {
    if (!currentCoords.value.length) return '';
    const line = currentLinePath.value;
    const lastX = currentCoords.value[currentCoords.value.length - 1]!.x;
    const firstX = currentCoords.value[0]!.x;
    const bottomY = PADDING_TOP + chartPlotHeight;
    return `${line} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
});
const xAxisLabels = computed<XAxisTickLabel[]>(() => {
    const stepX = chartPlotWidth / (MAX_CALENDAR_DAYS - 1);
    return X_AXIS_TICK_DAYS.map((day) => ({
        day,
        label: `Day ${day}`,
        x: PADDING_LEFT + (day - 1) * stepX,
    }));
});
const breakdownTotal = computed<number>(() => ownerMetrics.value.outflow);
const categoryBreakdowns = computed<CategoryBreakdown[]>(() => {
    const total = breakdownTotal.value;
    const map = new Map<string, number>();

    if (owner === 'All' || owner === 'Danh Nguyen' || owner === 'Citra Ayu Wardani') {
        const personal = filteredPersonalFinances.value;
        for (let i = 0; i < personal.length; i++) {
            const item = personal[i];
            if (item && (owner === 'All' || item.owner === owner)) {
                collectCategoryBreakdown(item, map);
            }
        }
    }

    if (owner === 'All' || owner === 'Shared') {
        const shared = filteredSharedFinances.value;
        for (let i = 0; i < shared.length; i++) {
            const item = shared[i];
            if (item) {
                collectCategoryBreakdown(item, map);
            }
        }
    }

    const result: CategoryBreakdown[] = [];
    let idx = 0;
    map.forEach((amount, category) => {
        const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((amount / total) * 100))) : 0;
        result.push({
            category,
            amount,
            pct,
            color: PALETTE[idx % PALETTE.length] ?? '#A3E635',
        });
        idx++;
    });

    return result.sort((a, b) => b.amount - a.amount);
});

function toNormalizedDateStr(rawDate: string): string {
    if (rawDate.length >= 10 && rawDate[4] === '-') {
        return rawDate;
    }
    return normalizeDate(rawDate);
}
function accumulateDailyItem(
    item: PersonalFinance | SharedFinance,
    currCycle: string,
    prevCycle: string,
    currDaily: number[],
    prevDaily: number[]
): void {
    if (!item.date) return;
    if (item.type !== 'expense' && item.type !== 'fixed_cost') return;

    const category = item.category?.toLowerCase().trim();
    if (category === 'gold' || category === 'loan') return;

    const normalized = toNormalizedDateStr(item.date);
    const monthKey = normalized.slice(0, 7);
    if (monthKey !== currCycle && monthKey !== prevCycle) return;

    const dayNum = Number(normalized.slice(8, 10));
    if (dayNum < 1 || dayNum > 31) return;

    const amount = Number(item.amount) || 0;
    if (monthKey === currCycle) {
        currDaily[dayNum] = (currDaily[dayNum] ?? 0) + amount;
    } else {
        prevDaily[dayNum] = (prevDaily[dayNum] ?? 0) + amount;
    }
}
function buildCumulativeSeries(dailyMap: number[], upToDay: number): number[] {
    const cumulative: number[] = [];
    let runningTotal = 0;

    for (let day = 1; day <= upToDay; day++) {
        runningTotal += dailyMap[day] ?? 0;
        cumulative.push(runningTotal);
    }

    return cumulative;
}
function collectCategoryBreakdown(
    item: PersonalFinance | SharedFinance,
    map: Map<string, number>
): void {
    if (item.type !== 'expense' && item.type !== 'fixed_cost') return;

    const cat = item.category?.trim();
    if (!cat) return;

    const normalized = cat.toLowerCase();
    if (normalized === 'savings' || normalized === 'gold' || normalized === 'loan') return;

    map.set(cat, (map.get(cat) ?? 0) + (Number(item.amount) || 0));
}
function formatAxisTick(value: number): string {
    if (value <= 0) return '0';
    if (value >= 1_000_000) {
        return `${Number((value / 1_000_000).toFixed(1))}jt`;
    }
    return `${Math.round(value / 1_000)}rb`;
}
function mapPointsToCoordinates(data: number[]): CoordinatePoint[] {
    const stepX = chartPlotWidth / (MAX_CALENDAR_DAYS - 1);
    const max = maxVal.value;

    return data.map((val, i) => {
        const x = PADDING_LEFT + i * stepX;
        const normalizedY = max > 0 ? Math.max(0, val) / max : 0;
        const y = PADDING_TOP + (1 - normalizedY) * chartPlotHeight;
        return { x, y, val, day: i + 1 };
    });
}
function generateSmoothPath(points: CoordinatePoint[]): string {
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
function setViewMode(mode: ViewMode): void {
    activeView.value = mode;
    hoveredIndex.value = null;
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 items-center justify-between">
            <CardTitle>
                <template #title>Spending</template>
                <template #subtitle>
                    {{
                        activeView === 'trajectory'
                            ? 'Cumulative MTD outflow trajectory'
                            : `Outflow distribution across categories for cycle ${currentCycle}`
                    }}
                </template>
            </CardTitle>

            <div
                class="flex items-center rounded-md border border-mist-800 bg-mist-950/50 p-0.5 text-xs select-none">
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 transition"
                    :class="
                        activeView === 'trajectory'
                            ? 'bg-mist-800 text-lime-400 shadow-sm'
                            : 'text-mist-400 hover:text-mist-200'
                    "
                    @click="setViewMode('trajectory')">
                    Trajectory
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-xs px-3 py-1.5 transition"
                    :class="
                        activeView === 'breakdown'
                            ? 'bg-mist-800 text-lime-400 shadow-sm'
                            : 'text-mist-400 hover:text-mist-200'
                    "
                    @click="setViewMode('breakdown')">
                    Breakdown
                </button>
            </div>
        </div>

        <div
            v-if="activeView === 'trajectory'"
            class="flex min-h-0 flex-1 flex-col justify-between space-y-3 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md"
            @mouseleave="hoveredIndex = null">
            <div class="flex shrink-0 flex-wrap items-baseline justify-between gap-2">
                <div class="flex flex-col gap-0.5">
                    <p class="font-mono text-base font-semibold">
                        {{ formatIDR(currentTotal) }}
                    </p>
                    <p class="flex items-center gap-1 text-xs">
                        <GrowthBadge
                            :value="pacingPercentage"
                            invert />
                        <span class="text-mist-500">
                            vs last month on Day {{ activeElapsedDay }}
                        </span>
                    </p>
                </div>

                <div class="flex items-center gap-4 text-xs font-medium text-mist-400 select-none">
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full bg-emerald-400" />
                        <span class="text-mist-200">This Month</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span
                            class="h-0.5 w-3 border-t border-dashed border-mist-400 bg-mist-500" />
                        <span>Last Month</span>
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
                        v-if="hoveredIndex !== null"
                        :style="{ left: `${(hoveredIndex / (MAX_CALENDAR_DAYS - 1)) * 100}%` }"
                        :class="[
                            hoveredIndex <= 2
                                ? 'translate-x-0'
                                : hoveredIndex >= MAX_CALENDAR_DAYS - 3
                                  ? '-translate-x-full'
                                  : '-translate-x-1/2',
                        ]"
                        class="pointer-events-none absolute -top-3 z-30 space-y-1 rounded-md border border-mist-700 bg-mist-950 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="text-mist-400">Day {{ hoveredIndex + 1 }}</div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                This month:
                            </span>
                            <span class="font-bold text-mist-300">
                                {{ formatIDR(currentPoints[hoveredIndex] ?? 0) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-mist-400" />
                                Last month:
                            </span>
                            <span class="font-bold text-mist-300">{{
                                formatIDR(previousPoints[hoveredIndex] ?? 0)
                            }}</span>
                        </div>
                    </div>

                    <div class="relative min-h-0 w-full flex-1">
                        <svg
                            class="h-full w-full overflow-visible select-none"
                            :viewBox="`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`"
                            preserveAspectRatio="none">
                            <defs>
                                <linearGradient
                                    id="pacingAreaGradient"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1">
                                    <stop
                                        offset="0%"
                                        stop-color="currentColor"
                                        class="text-emerald-400"
                                        stop-opacity="0.28" />
                                    <stop
                                        offset="100%"
                                        stop-color="currentColor"
                                        class="text-emerald-400"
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
                                :d="previousLinePath"
                                fill="none"
                                class="pointer-events-none stroke-mist-500 transition-all duration-300"
                                stroke-width="2"
                                stroke-dasharray="5 5"
                                stroke-linecap="round"
                                stroke-linejoin="round" />

                            <path
                                :d="currentAreaPath"
                                fill="url(#pacingAreaGradient)"
                                class="pointer-events-none transition-all duration-300" />

                            <path
                                :d="currentLinePath"
                                fill="none"
                                class="pointer-events-none stroke-emerald-400 transition-all duration-300"
                                stroke-width="2.5"
                                stroke-linecap="round"
                                stroke-linejoin="round" />

                            <g
                                v-if="currentCoords.length && hoveredIndex === null"
                                :transform="`translate(${currentCoords[currentCoords.length - 1]!.x}, ${currentCoords[currentCoords.length - 1]!.y})`">
                                <circle
                                    cx="0"
                                    cy="0"
                                    r="5"
                                    class="animate-ping fill-emerald-400 opacity-40" />
                                <circle
                                    cx="0"
                                    cy="0"
                                    r="3.5"
                                    class="fill-emerald-400 stroke-mist-950"
                                    stroke-width="1.5" />
                            </g>

                            <g
                                v-for="dayIdx in MAX_CALENDAR_DAYS"
                                :key="dayIdx">
                                <line
                                    v-if="hoveredIndex === dayIdx - 1"
                                    :x1="
                                        PADDING_LEFT +
                                        (dayIdx - 1) * (chartPlotWidth / (MAX_CALENDAR_DAYS - 1))
                                    "
                                    :y1="PADDING_TOP"
                                    :x2="
                                        PADDING_LEFT +
                                        (dayIdx - 1) * (chartPlotWidth / (MAX_CALENDAR_DAYS - 1))
                                    "
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-lime-400/60"
                                    stroke-width="1"
                                    stroke-dasharray="2 2" />

                                <rect
                                    :x="
                                        PADDING_LEFT +
                                        (dayIdx - 1) * (chartPlotWidth / (MAX_CALENDAR_DAYS - 1)) -
                                        chartPlotWidth / MAX_CALENDAR_DAYS / 2
                                    "
                                    :y="0"
                                    :width="chartPlotWidth / MAX_CALENDAR_DAYS"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    class="cursor-pointer"
                                    @mouseenter="hoveredIndex = dayIdx - 1" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="relative mt-2 h-3.5 w-full text-[10px] text-mist-500 select-none sm:text-xs">
                        <span
                            v-for="tick in xAxisLabels"
                            :key="tick.day"
                            class="absolute -translate-x-1/2 whitespace-nowrap transition-colors"
                            :style="{ left: `${(tick.x / SVG_WIDTH) * 100}%` }"
                            :class="{
                                'font-bold text-lime-400':
                                    hoveredIndex !== null &&
                                    Math.abs(hoveredIndex + 1 - tick.day) <= 1,
                            }">
                            {{ tick.label }}
                        </span>
                    </div>
                </div>
            </div>
        </div>

        <div
            v-else
            class="flex min-h-0 flex-1 flex-col justify-between space-y-4 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <div class="flex flex-col items-baseline gap-1">
                <span class="font-mono text-base font-semibold">
                    {{ formatIDR(breakdownTotal) }}
                </span>
                <p class="flex items-center gap-1 text-xs text-mist-500">
                    Total expenses this month
                </p>
            </div>

            <div class="min-h-0 flex-1 overflow-y-auto pr-1">
                <div
                    v-for="item in categoryBreakdowns"
                    :key="item.category"
                    class="-mx-2 mb-2 rounded-md px-2 pt-1 pb-2 text-xs transition hover:bg-mist-800/40">
                    <div class="flex items-center justify-between">
                        <span class="flex items-center gap-2 py-0.5 font-medium text-mist-200">
                            <span
                                class="h-2 w-2 shrink-0 rounded-full"
                                :style="{ backgroundColor: item.color }" />
                            <span class="truncate">{{ item.category }}</span>
                        </span>
                        <div class="flex shrink-0 items-center gap-2 font-mono">
                            <span class="text-mist-400">{{ formatIDR(item.amount) }}</span>
                            <span class="min-w-8 text-right font-semibold text-mist-200">
                                {{ item.pct }}%
                            </span>
                        </div>
                    </div>

                    <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-mist-950/60">
                        <div
                            class="h-full rounded-full transition-all duration-500"
                            :style="{
                                width: `${item.pct}%`,
                                backgroundColor: item.color,
                            }" />
                    </div>
                </div>

                <div
                    v-if="categoryBreakdowns.length === 0"
                    class="py-8 text-center text-xs text-mist-400">
                    No expense entries recorded for {{ owner }} in {{ currentCycle }}.
                </div>
            </div>
        </div>
    </div>
</template>

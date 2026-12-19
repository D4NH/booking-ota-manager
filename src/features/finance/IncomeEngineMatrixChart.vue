<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { MONTH_NAMES_SHORT } from '@/config/constants';
import { normalizeDate, formatDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import CardTitle from '@/components/CardTitle.vue';

interface StreamPoint {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    villaNet: number;
    passiveYield: number;
    ownerPayout: number;
    totalInflow: number;
    freedomRatio: number;
}

interface SvgBarSegment {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    centerX: number;
    barWidth: number;
    stepX: number;
    triggerX: number;
    villaX: number;
    villaY: number;
    villaH: number;
    passiveX: number;
    passiveY: number;
    passiveH: number;
    payoutX: number;
    payoutY: number;
    payoutH: number;
    data: StreamPoint;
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
const PADDING_LEFT = 16;
const PADDING_RIGHT = 16;
const REGEX_YIELD_TAG = /SR022|SR021|ORI|SBN|yield|coupon/i;
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const financeStore = useFinanceStore();
const { personalFinances, sharedFinances, selectedMonth } = storeToRefs(financeStore);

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
const yieldByMonth = computed<Map<string, number>>(() => {
    const map = new Map<string, number>();

    const collectYield = (item: {
        date?: string;
        type?: string;
        category?: string;
        notes?: string;
        amount?: number;
    }): void => {
        if (!item.date || item.type !== 'income') return;
        const text = `${item.category || ''} ${item.notes || ''}`;
        if (!REGEX_YIELD_TAG.test(text)) return;

        const cycle = toMonthKey(item.date);
        map.set(cycle, (map.get(cycle) ?? 0) + (Number(item.amount) || 0));
    };

    const shared = sharedFinances.value;
    for (let i = 0; i < shared.length; i++) {
        const s = shared[i];
        if (s) collectYield(s);
    }

    const personal = personalFinances.value;
    for (let i = 0; i < personal.length; i++) {
        const p = personal[i];
        if (p) collectYield(p);
    }

    return map;
});
const matrixData = computed<StreamPoint[]>(() => {
    const isYtd = activeView.value === 'YTD';
    const yieldMap = yieldByMonth.value;

    return monthsToInspect.value.map((cycle): StreamPoint => {
        const propMetrics = financeStore.getPropertyFinancialMetrics('all', cycle);
        const ownerMetrics = financeStore.getOwnerFinancialMetrics('All', cycle);

        const villaNet = Math.max(0, propMetrics.netProfitAfterDraws);
        const passiveYield = yieldMap.get(cycle) ?? 0;
        const ownerPayout = Math.max(0, ownerMetrics.propertyPayoutReceived);

        const totalInflow = villaNet + passiveYield + ownerPayout;
        const freedomRatio =
            totalInflow > 0 ? Math.round(((villaNet + passiveYield) / totalInflow) * 100) : 0;

        const [y, m] = cycle.split('-');
        const monthIdx = Number(m) - 1;
        const shortMonth = MONTH_NAMES_SHORT[monthIdx] || m || cycle;
        const tooltipLabel = `${shortMonth} ${y?.slice(2) ?? ''}`.trim();

        return {
            monthStr: cycle,
            label: isYtd ? shortMonth : tooltipLabel,
            tooltipLabel,
            villaNet,
            passiveYield,
            ownerPayout,
            totalInflow,
            freedomRatio,
        };
    });
});
const currentMonthPoint = computed<StreamPoint>(() => {
    return (
        matrixData.value.find((d) => d.monthStr === selectedMonth.value) ||
        matrixData.value[matrixData.value.length - 1] || {
            monthStr: selectedMonth.value,
            label: selectedMonth.value,
            tooltipLabel: selectedMonth.value,
            villaNet: 0,
            passiveYield: 0,
            ownerPayout: 0,
            totalInflow: 0,
            freedomRatio: 0,
        }
    );
});
const maxVal = computed<number>(() => {
    const points = matrixData.value;
    let highest = 0;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (point && point.totalInflow > highest) {
            highest = point.totalInflow;
        }
    }

    if (highest <= 0) return 20_000_000;
    const step = highest > 50_000_000 ? 20_000_000 : 5_000_000;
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
const barSegments = computed<SvgBarSegment[]>(() => {
    const points = matrixData.value;
    const len = points.length;
    if (len === 0) return [];

    const max = maxVal.value;
    const stepX = chartPlotWidth / len;
    const barWidth = Math.min(24, Math.max(14, stepX * 0.36));

    return points.map((d, i): SvgBarSegment => {
        const centerX = PADDING_LEFT + i * stepX + stepX / 2;
        const barX = centerX - barWidth / 2;
        const groundY = PADDING_TOP + chartPlotHeight;

        const villaH = max > 0 ? Math.max(0, (d.villaNet / max) * chartPlotHeight) : 0;
        const villaY = groundY - villaH;

        const passiveH = max > 0 ? Math.max(0, (d.passiveYield / max) * chartPlotHeight) : 0;
        const passiveY = villaY - passiveH;

        const payoutH = max > 0 ? Math.max(0, (d.ownerPayout / max) * chartPlotHeight) : 0;
        const payoutY = passiveY - payoutH;

        return {
            monthStr: d.monthStr,
            label: d.label,
            tooltipLabel: d.tooltipLabel,
            centerX,
            barWidth,
            stepX,
            triggerX: PADDING_LEFT + i * stepX,
            villaX: barX,
            villaY,
            villaH,
            passiveX: barX,
            passiveY,
            passiveH,
            payoutX: barX,
            payoutY,
            payoutH,
            data: d,
        };
    });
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
                <template #title>Income Engine Matrix</template>
                <template #subtitle>
                    Villa Profits &bull; SBN Yields &bull; Owner Payouts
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
                    <span class="font-mono text-base font-semibold">
                        {{ formatIDR(currentMonthPoint.totalInflow) }}
                    </span>
                    <p class="flex items-center gap-1.5 text-xs">
                        <span class="py-0.5 font-mono font-bold text-lime-400">
                            {{ currentMonthPoint.freedomRatio }}% Retained &amp; Passive
                        </span>
                        <span class="text-mist-500">
                            in {{ formatDate(selectedMonth, { monthHeader: true }) }}
                        </span>
                    </p>
                </div>

                <div class="flex items-center gap-4 text-xs font-medium text-mist-400 select-none">
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-lime-400" />
                        <span class="text-mist-200">Villa Net</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-teal-400" />
                        <span class="text-mist-200">SBN Yields</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-sm bg-mist-500" />
                        <span>Owner Payout</span>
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
                        v-if="hoveredIndex !== null && barSegments[hoveredIndex]"
                        :style="{
                            left: `${(barSegments[hoveredIndex]!.centerX / SVG_WIDTH) * 100}%`,
                        }"
                        :class="[
                            hoveredIndex === 0
                                ? 'translate-x-0'
                                : hoveredIndex === barSegments.length - 1
                                  ? '-translate-x-full'
                                  : '-translate-x-1/2',
                        ]"
                        class="pointer-events-none absolute -top-3 z-30 space-y-2 rounded-md border border-mist-700 bg-mist-950 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="text-mist-400">
                            {{ barSegments[hoveredIndex]!.tooltipLabel }}
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-lime-400" />
                                Villa Net:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(barSegments[hoveredIndex]!.data.villaNet) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-teal-400" />
                                SBN Yields:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(barSegments[hoveredIndex]!.data.passiveYield) }}
                            </span>
                        </div>
                        <div class="flex justify-between gap-3">
                            <span class="flex items-center gap-1.5 text-mist-400">
                                <span class="h-1.5 w-1.5 rounded-full bg-mist-400" />
                                Owner Payout:
                            </span>
                            <span class="font-bold">
                                {{ formatIDR(barSegments[hoveredIndex]!.data.ownerPayout) }}
                            </span>
                        </div>
                        <div
                            class="flex justify-between gap-3 border-t border-mist-800/80 pt-2 font-bold">
                            <span>Total Receipts:</span>
                            <span>
                                {{ formatIDR(barSegments[hoveredIndex]!.data.totalInflow) }}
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
                                v-for="(seg, idx) in barSegments"
                                :key="seg.monthStr">
                                <line
                                    v-if="hoveredIndex === idx"
                                    :x1="seg.centerX"
                                    :y1="PADDING_TOP"
                                    :x2="seg.centerX"
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-lime-400/40"
                                    stroke-width="1"
                                    stroke-dasharray="2 2" />

                                <rect
                                    :x="seg.villaX"
                                    :y="seg.villaY"
                                    :width="seg.barWidth"
                                    :height="seg.villaH"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-lime-300' : 'fill-lime-400'
                                    " />

                                <rect
                                    :x="seg.passiveX"
                                    :y="seg.passiveY"
                                    :width="seg.barWidth"
                                    :height="seg.passiveH"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-teal-300' : 'fill-teal-400'
                                    " />

                                <rect
                                    :x="seg.payoutX"
                                    :y="seg.payoutY"
                                    :width="seg.barWidth"
                                    :height="seg.payoutH"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-mist-400' : 'fill-mist-500'
                                    " />

                                <rect
                                    :x="seg.triggerX"
                                    :y="0"
                                    :width="seg.stepX"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    class="cursor-pointer"
                                    @mouseenter="hoveredIndex = idx"
                                    @click="handleSelectMonth(seg.monthStr)" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="relative mt-2 h-3.5 w-full text-[10px] text-mist-500 select-none sm:text-xs">
                        <span
                            v-for="(seg, idx) in barSegments"
                            :key="seg.monthStr"
                            class="absolute -translate-x-1/2 whitespace-nowrap transition-colors"
                            :style="{ left: `${(seg.centerX / SVG_WIDTH) * 100}%` }"
                            :class="{
                                'font-bold text-lime-400':
                                    hoveredIndex === idx || seg.monthStr === selectedMonth,
                            }">
                            {{ seg.label }}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

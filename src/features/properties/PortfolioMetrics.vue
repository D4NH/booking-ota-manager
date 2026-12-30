<script setup lang="ts">
import { computed } from 'vue';
import type { Booking } from '@/types/booking';
import type { Property } from '@/types/property';
import { formatIDR } from '@/utils/money';

import MetricCard from '@/components/MetricCard.vue';

interface PortfolioMetricsData {
    revenue: number;
    nights: number;
    adr: number;
    revPar: number;
    occupancy: number;
    activeUnits: number;
    totalCapacity: number;
}

interface Props {
    bookings: Booking[];
    properties: Property[];
    year?: number;
}

const { bookings, properties, year = new Date().getFullYear() } = defineProps<Props>();

const metrics = computed<PortfolioMetricsData>(() => {
    const yearPrefix = String(year);
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysInYear = isLeapYear ? 366 : 365;

    let revenue = 0;
    let nights = 0;
    const activePropertyIds = new Set<string>();

    for (let i = 0; i < bookings.length; i++) {
        const b = bookings[i];
        if (!b || b.status === 'Unavailable') continue;
        if (!b.checkIn || !b.checkIn.startsWith(yearPrefix)) continue;

        revenue += b.payout || 0;
        nights += b.nights || 0;
        activePropertyIds.add(b.propertyId);
    }

    const activeUnits = activePropertyIds.size;
    const totalCapacity = daysInYear * (activeUnits || properties.length || 1);
    const adr = nights > 0 ? Math.round(revenue / nights) : 0;
    const revPar = totalCapacity > 0 ? Math.round(revenue / totalCapacity) : 0;
    const occupancy =
        totalCapacity > 0 ? Math.min(100, Math.round((nights / totalCapacity) * 100)) : 0;

    return {
        revenue,
        nights,
        adr,
        revPar,
        occupancy,
        activeUnits,
        totalCapacity,
    };
});
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard
            label="Portfolio Revenue"
            :value="formatIDR(metrics.revenue)"
            :subtitle="`Total earnings in ${year}`" />

        <MetricCard
            label="Active Listings"
            subtitle="Generating revenue">
            <template #value>
                <p class="flex items-center gap-1 font-mono text-lg font-extrabold text-zinc-200">
                    <span class="text-lime-400">{{ metrics.activeUnits }}</span>
                    <span class="text-sm">/</span>
                    <span class="text-lg">{{ properties.length }} Units</span>
                </p>
            </template>
        </MetricCard>

        <MetricCard
            label="Average Daily Rate"
            :value="formatIDR(metrics.adr)"
            :subtitle="`Across ${metrics.nights} booked nights`" />

        <MetricCard
            label="Annual Occupancy"
            :subtitle="`${metrics.nights} / ${metrics.totalCapacity} room nights`">
            <template #value>
                <p class="flex items-center gap-1 font-mono text-lg font-extrabold text-lime-400">
                    <span>
                        {{ metrics.occupancy }}
                    </span>
                    <span> %</span>
                </p>
            </template>
        </MetricCard>
    </div>
</template>

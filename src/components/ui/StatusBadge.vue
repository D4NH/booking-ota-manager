<script setup lang="ts">
import { computed } from 'vue';
import { getStatusIcon, type IconConfig } from '@/config/status';
import type { BookingStatus } from '@/types/booking';

interface Props {
    status: BookingStatus | string;
    label?: string;
}

const { status, label = '' } = defineProps<Props>();

const config = computed<IconConfig>(() => getStatusIcon(status));
const displayLabel = computed<string>(() => label || status);
</script>

<template>
    <span
        class="inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-[11px] leading-none font-medium text-nowrap capitalize"
        :class="config.badgeClass">
        <component
            :is="config.icon"
            class="shrink-0"
            :class="config.iconClass"
            :size="14" />
        <span>{{ displayLabel }}</span>
    </span>
</template>

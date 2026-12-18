<script setup lang="ts">
import { useGrowthIndicator } from '@/composables/useGrowthIndicator';

interface Props {
    value?: number | null;
    invert?: boolean;
}

const { value = null, invert = false } = defineProps<Props>();

const { growthIcon, growthClass, formattedPct } = useGrowthIndicator(() => value, { invert });
</script>

<template>
    <span
        class="inline-flex items-center gap-1 font-medium"
        :class="growthClass">
        <component :is="growthIcon" />
        {{ formattedPct }}
    </span>
</template>

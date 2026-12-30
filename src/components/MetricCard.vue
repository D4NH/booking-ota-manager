<script setup lang="ts">
import { useSlots } from 'vue';

interface Props {
    label: string;
    value?: string | number;
    subtitle?: string;
    valueClass?: string;
    negative?: boolean;
}

const {
    label,
    value = '',
    subtitle = '',
    valueClass = 'text-zinc-200',
    negative = false,
} = defineProps<Props>();

const slots = useSlots();
</script>

<template>
    <div
        class="flex justify-between gap-3 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
        <div class="flex min-w-0 flex-1 flex-col justify-center gap-1">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                {{ label }}
            </h3>

            <slot name="value">
                <p
                    class="flex items-baseline gap-1 font-mono text-lg font-extrabold"
                    :class="valueClass">
                    <span
                        v-if="negative"
                        class="text-rose-400">
                        -
                    </span>
                    <span class="truncate">{{ value }}</span>
                </p>
            </slot>

            <p
                v-if="slots.subtitle || subtitle"
                class="flex items-center gap-1 text-xs text-zinc-500">
                <slot name="subtitle">
                    {{ subtitle }}
                </slot>
            </p>
        </div>

        <div
            v-if="slots.extra"
            class="shrink-0 text-right">
            <slot name="extra" />
        </div>
    </div>
</template>

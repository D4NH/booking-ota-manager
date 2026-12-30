<script setup lang="ts">
// import { getCurrentDate, formatDate } from '@/utils/date';
</script>

<template>
    <div class="flex shrink-0 items-start justify-between">
        <div>
            <h1 class="text-xl font-semibold">
                <slot name="title">Title</slot>
            </h1>
            <div class="mt-1 text-sm leading-relaxed text-zinc-500">
                <slot name="subtitle">Subtitle</slot>
            </div>
        </div>
        <!-- <div class="absolute top-4 right-4 text-xs text-zinc-500">
            {{ formatDate(getCurrentDate(), { includeYear: true }) }}
        </div> -->
        <slot />
    </div>
</template>

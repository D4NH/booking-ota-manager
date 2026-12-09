<script setup lang="ts">
import { RouterView } from 'vue-router';
import PageTitle from '@/components/PageTitle.vue';
</script>

<template>
    <div class="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <PageTitle>
            <template #title>Finance Dashboard</template>
            <template #subtitle>Property, Personal and Shared Finances</template>
        </PageTitle>

        <RouterView />
    </div>
</template>

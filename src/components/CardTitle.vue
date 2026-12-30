<template>
    <div class="mt-4 mb-4 shrink-0">
        <h2 class="text-sm font-semibold tracking-wider text-zinc-200 uppercase">
            <slot name="title">Title</slot>
        </h2>
        <div class="mt-1 text-xs leading-relaxed text-zinc-500">
            <slot name="subtitle">Subtitle</slot>
        </div>
        <slot />
    </div>
</template>

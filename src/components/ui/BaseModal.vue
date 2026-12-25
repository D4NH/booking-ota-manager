<script setup lang="ts">
import { computed, useSlots } from 'vue';
import { X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';

import AppButton from '@/components/ui/AppButton.vue';

type ModalSize = 'md' | 'lg' | 'xl' | '2xl';

interface Props {
    title: string;
    subtitle?: string;
    size?: ModalSize;
    busy?: boolean;
    closeOnBackdrop?: boolean;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
};

const {
    title,
    subtitle = '',
    size = 'xl',
    busy = false,
    closeOnBackdrop = false,
} = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const slots = useSlots();
useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => busy,
});

const sizeClass = computed<string>(() => SIZE_CLASSES[size]);

function closeModal(): void {
    if (busy) return;
    isOpen.value = false;
    emit('closed');
}
function handleBackdropClick(): void {
    if (closeOnBackdrop) {
        closeModal();
    }
}
</script>

<template>
    <Teleport to="body">
        <Transition
            enter-active-class="transition ease-out duration-150"
            enter-from-class="opacity-0"
            enter-to-class="opacity-100"
            leave-active-class="transition ease-in duration-100"
            leave-from-class="opacity-100"
            leave-to-class="opacity-0">
            <div
                v-if="isOpen"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-3 backdrop-blur-xs sm:p-4"
                @click.self="handleBackdropClick">
                <div
                    class="flex max-h-[90dvh] w-full animate-in flex-col rounded-md border border-mist-800 bg-mist-900 shadow-lg duration-150 zoom-in-95 fade-in"
                    :class="sizeClass">
                    <div class="flex shrink-0 items-start justify-between gap-3 px-4 pt-5 pb-3">
                        <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                                <h2 class="text-base font-semibold text-mist-100">
                                    {{ title }}
                                </h2>
                                <slot name="title-badge" />
                            </div>
                            <p
                                v-if="subtitle"
                                class="mt-0.5 text-xs text-mist-400">
                                {{ subtitle }}
                            </p>
                        </div>
                        <AppButton
                            variant="icon"
                            class="-mt-1 -mr-1.5 shrink-0"
                            :disabled="busy"
                            @click="closeModal">
                            <template #icon>
                                <X :size="16" />
                            </template>
                        </AppButton>
                    </div>

                    <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
                        <slot :close="closeModal" />
                    </div>

                    <div
                        v-if="slots.footer"
                        class="shrink-0 border-t border-mist-800 px-4 py-3">
                        <slot
                            name="footer"
                            :close="closeModal" />
                    </div>
                </div>
            </div>
        </Transition>
    </Teleport>
</template>

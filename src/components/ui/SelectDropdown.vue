<script setup lang="ts" generic="T extends DropdownValue = DropdownValue">
import { ref, computed, onMounted, onUnmounted, nextTick, useSlots } from 'vue';
import { ChevronDown } from '@lucide/vue';

export type DropdownValue = string | number | boolean | null;

export interface DropdownOption<V = DropdownValue> {
    label: string;
    value: V;
}

export type DropdownItem<V = DropdownValue> =
    DropdownOption<V> | { readonly label: string; readonly value: V } | string | number;

interface DropdownCoordinates {
    top: number;
    left: number;
    width: number;
}

interface Props {
    inputLabel?: string;
    disabled?: boolean;
    options?: readonly DropdownItem<T>[];
    placeholder?: string;
}

const {
    inputLabel = '',
    options = [],
    placeholder = '--',
    disabled = false,
} = defineProps<Props>();
const modelValue = defineModel<T | DropdownValue | undefined>();
defineOptions({
    inheritAttrs: false,
});

const slots = useSlots();

const isOpen = ref<boolean>(false);
const triggerButtonRef = ref<HTMLButtonElement | null>(null);
const dropdownMenuRef = ref<HTMLDivElement | null>(null);
const coords = ref<DropdownCoordinates>({ top: 0, left: 0, width: 0 });

const normalizedOptions = computed<DropdownOption<T | DropdownValue>[]>(() => {
    return options.map((item) => {
        if (typeof item === 'string' || typeof item === 'number') {
            return { label: String(item), value: item as T };
        }
        return { label: item.label, value: item.value as T };
    });
});
const selectedLabel = computed<string>(() => {
    const match = normalizedOptions.value.find((o) => o.value === modelValue.value);
    if (match) return match.label;
    if (modelValue.value !== undefined && modelValue.value !== null && modelValue.value !== '') {
        return String(modelValue.value);
    }
    return placeholder;
});
const hasValue = computed<boolean>(
    () => modelValue.value !== undefined && modelValue.value !== null && modelValue.value !== ''
);
const isFloating = computed<boolean>(() => isOpen.value || hasValue.value);

onMounted(() => {
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', updateCoordinates);
    window.addEventListener('scroll', updateCoordinates, { capture: true });
});
onUnmounted(() => {
    document.removeEventListener('mousedown', handleClickOutside);
    window.removeEventListener('resize', updateCoordinates);
    window.removeEventListener('scroll', updateCoordinates, { capture: true });
});

function updateCoordinates(): void {
    if (!triggerButtonRef.value) return;
    const rect = triggerButtonRef.value.getBoundingClientRect();
    const menuWidth = dropdownMenuRef.value?.offsetWidth ?? rect.width;
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);

    coords.value = {
        top: rect.bottom,
        left: Math.min(rect.left, maxLeft),
        width: rect.width,
    };
}
async function toggleDropdown(): Promise<void> {
    isOpen.value = !isOpen.value;
    if (isOpen.value) {
        await nextTick();
        updateCoordinates();
    }
}
function selectOption(option: DropdownOption<T | DropdownValue>): void {
    modelValue.value = option.value as T;
    isOpen.value = false;
}
function handleClickOutside(event: MouseEvent): void {
    const target = event.target as Node | null;
    if (
        target &&
        triggerButtonRef.value &&
        !triggerButtonRef.value.contains(target) &&
        dropdownMenuRef.value &&
        !dropdownMenuRef.value.contains(target)
    ) {
        isOpen.value = false;
    }
}
</script>

<template>
    <div class="group relative min-w-0">
        <div
            v-if="slots.icon"
            class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-mist-500 transition-colors"
            :class="{ 'text-lime-300': isOpen }">
            <slot name="icon" />
        </div>

        <button
            ref="triggerButtonRef"
            type="button"
            :disabled="disabled"
            class="flex h-10 w-full min-w-0 cursor-pointer items-center justify-between rounded-md border bg-zinc-950/50 px-3 text-left text-sm transition-all outline-none hover:border-mist-700 focus:border-lime-300 focus:ring-2 focus:ring-mist-900 focus:ring-offset-2 focus:ring-offset-mist-900 disabled:cursor-not-allowed disabled:opacity-50"
            :class="[
                isOpen
                    ? 'border-lime-300 ring-2 ring-lime-300/30 ring-offset-2 ring-offset-mist-950'
                    : 'border-mist-800',
                hasValue ? 'text-mist-200' : 'text-mist-500',
                { 'h-8 pt-2.5 pb-3': !inputLabel.length },
                $attrs.class,
            ]"
            @click="toggleDropdown">
            <span
                class="grid min-w-0 flex-1"
                :class="{ 'pl-6': slots.icon }">
                <span
                    aria-hidden="true"
                    class="invisible col-start-1 row-start-1 h-0 overflow-hidden pr-2 whitespace-nowrap">
                    <span
                        v-for="option in normalizedOptions"
                        :key="`sizer-${String(option.value)}`"
                        class="block">
                        {{ option.label }}
                    </span>
                    <span class="block">{{ inputLabel || placeholder }}</span>
                </span>

                <span class="col-start-1 row-start-1 truncate pr-2">
                    {{ hasValue ? selectedLabel : '' }}
                </span>
            </span>
            <ChevronDown
                class="-mr-1 shrink-0 transition-transform duration-150"
                :class="[isOpen ? 'rotate-180 text-lime-300' : 'text-mist-400']" />
        </button>

        <label
            v-if="inputLabel.length"
            class="pointer-events-none absolute -translate-y-1/2 px-1.5 transition-all duration-150"
            :class="[
                isFloating
                    ? 'top-0 left-2.5 bg-zinc-900 text-xs font-medium'
                    : [
                          'top-1/2 text-sm font-normal text-mist-500',
                          slots.icon ? 'left-8' : 'left-2',
                      ],
                isOpen ? 'text-lime-300' : isFloating ? 'text-mist-400' : '',
            ]">
            {{ inputLabel }}
        </label>

        <Teleport to="body">
            <div
                v-if="isOpen"
                ref="dropdownMenuRef"
                class="teleported-dropdown-menu fixed z-999 max-h-60 max-w-[calc(100vw-1rem)] overflow-x-hidden overflow-y-auto rounded-md border border-mist-800 bg-zinc-950/50 shadow-lg backdrop-blur-xl"
                :style="{
                    top: `${coords.top + 4}px`,
                    left: `${coords.left}px`,
                    minWidth: `${coords.width}px`,
                }">
                <ul class="py-1">
                    <li
                        v-for="option in normalizedOptions"
                        :key="String(option.value)"
                        class="cursor-pointer px-3 py-2 text-sm whitespace-nowrap transition-colors hover:bg-lime-400/10 hover:text-lime-400"
                        :class="{
                            'font-semibold text-lime-400': modelValue === option.value,
                        }"
                        @click="selectOption(option)">
                        {{ option.label }}
                    </li>
                    <li
                        v-if="normalizedOptions.length === 0"
                        class="px-3 py-2 text-center text-xs text-mist-500">
                        No options available
                    </li>
                </ul>
            </div>
        </Teleport>
    </div>
</template>

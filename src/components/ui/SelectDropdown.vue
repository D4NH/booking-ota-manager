<script setup lang="ts" generic="T extends DropdownValue = DropdownValue">
import { ref, computed, onMounted, onUnmounted, nextTick, useSlots } from 'vue';
import { ChevronDown } from '@lucide/vue';
import { useFieldShake } from '@/composables/useFieldShake';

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
    required?: boolean;
    error?: string | boolean;
    options?: readonly DropdownItem<T>[];
    placeholder?: string;
    shakeKey?: number;
}

const {
    inputLabel = '',
    options = [],
    placeholder = '--',
    disabled = false,
    required = false,
    error = false,
    shakeKey = 0,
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

const hasError = computed<boolean>(() => Boolean(error));
const errorMessage = computed<string>(() => (typeof error === 'string' ? error : ''));
const { isShaking, onShakeEnd } = useFieldShake(hasError, () => shakeKey);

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
    <div
        class="group relative min-w-0"
        :class="{ 'animate-field-shake': isShaking, 'mb-8': hasError }"
        @animationend.self="onShakeEnd">
        <div
            v-if="slots.icon"
            class="pointer-events-none absolute top-0 left-3 z-10 flex h-9 items-center justify-center leading-none transition-colors duration-150 [&>svg]:block"
            :class="[
                hasError
                    ? 'text-rose-400'
                    : isOpen
                      ? 'text-lime-300'
                      : 'text-zinc-500 group-focus-within:text-lime-300',
            ]">
            <slot name="icon" />
        </div>

        <button
            ref="triggerButtonRef"
            type="button"
            :disabled="disabled"
            :aria-required="required || undefined"
            :aria-invalid="hasError || undefined"
            class="peer flex h-9 w-full min-w-0 cursor-pointer items-center justify-between rounded-md border bg-zinc-950/50 px-3 text-left text-[12.5px] leading-none shadow-md transition-colors duration-150 outline-none disabled:cursor-not-allowed disabled:bg-zinc-900 disabled:opacity-50"
            :class="[
                hasError
                    ? 'border-rose-400/80 hover:border-rose-400 focus:border-rose-400 focus:hover:border-rose-400'
                    : isOpen
                      ? 'border-lime-300 hover:border-lime-300'
                      : 'border-white/10 hover:border-white/20 focus:border-lime-300 focus:hover:border-lime-300',
                hasValue ? 'text-zinc-200' : 'text-zinc-500',
                $attrs.class,
            ]"
            @click="toggleDropdown">
            <span
                class="grid min-w-0 flex-1 items-center"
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
                class="-mr-1 block shrink-0 transition-[transform,color] duration-150 ease-out"
                :class="[
                    hasError
                        ? 'text-rose-400'
                        : isOpen
                          ? 'rotate-180 text-lime-300'
                          : 'text-zinc-400',
                ]" />
        </button>

        <label
            v-if="inputLabel.length"
            class="pointer-events-none absolute top-0 left-2.5 z-10 origin-left rounded-sm px-1 text-[12.5px] font-medium transition-[translate,scale,color,background-color] duration-150 ease-out peer-focus:translate-x-0 peer-focus:-translate-y-1/2 peer-focus:scale-[0.82] peer-focus:bg-zinc-900 peer-focus:font-medium"
            :class="[
                isFloating
                    ? 'translate-x-0 -translate-y-1/2 scale-[0.82] bg-zinc-900 font-medium'
                    : [
                          'translate-y-[calc(18px-50%)] scale-100 bg-transparent font-normal',
                          slots.icon ? 'translate-x-5.5' : 'translate-x-0',
                      ],
                hasError
                    ? 'text-rose-400 peer-focus:text-rose-400'
                    : [
                          'peer-focus:text-lime-300',
                          isOpen ? 'text-lime-300' : isFloating ? 'text-zinc-400' : 'text-zinc-500',
                      ],
            ]">
            {{ inputLabel }}
        </label>

        <p
            v-if="errorMessage"
            class="pointer-events-none absolute top-full left-1.5 mt-1 text-[10px] leading-none font-medium text-rose-400">
            {{ errorMessage }}
        </p>

        <Teleport to="body">
            <Transition
                enter-active-class="transition-[opacity] ease-out duration-100"
                enter-from-class="opacity-0"
                enter-to-class="opacity-100"
                leave-active-class="transition-[opacity] ease-in duration-75"
                leave-from-class="opacity-100"
                leave-to-class="opacity-0">
                <div
                    v-if="isOpen"
                    ref="dropdownMenuRef"
                    class="teleported-dropdown-menu fixed z-100 max-h-60 max-w-[calc(100vw-1rem)] overflow-x-hidden overflow-y-auto rounded-md border border-white/10 bg-zinc-950/75 shadow-md backdrop-blur-md"
                    :style="{
                        top: `${coords.top + 6}px`,
                        left: `${coords.left}px`,
                        minWidth: `${coords.width}px`,
                    }">
                    <ul class="py-1">
                        <li
                            v-for="option in normalizedOptions"
                            :key="String(option.value)"
                            class="cursor-pointer px-3 py-2 text-[12.5px] whitespace-nowrap transition-colors duration-150 hover:bg-lime-400/10 hover:text-lime-400"
                            :class="{
                                'font-semibold text-lime-400': modelValue === option.value,
                            }"
                            @click="selectOption(option)">
                            {{ option.label }}
                        </li>
                        <li
                            v-if="normalizedOptions.length === 0"
                            class="px-3 py-2 text-center text-xs text-zinc-500">
                            No options available
                        </li>
                    </ul>
                </div>
            </Transition>
        </Teleport>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, useSlots } from 'vue';
import { useFieldShake } from '@/composables/useFieldShake';

interface Props {
    inputLabel?: string;
    disabled?: boolean;
    required?: boolean;
    error?: string | boolean;
    type?: 'text' | 'email' | 'password' | 'number' | 'tel' | 'url';
    id?: string;
    step?: string | number;
    min?: string | number;
    max?: string | number;
    decimal?: boolean;
    decimalComma?: boolean;
    shakeKey?: number;
}

const dotFormatter = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
});
const euroDecimalFormatter = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const {
    inputLabel = 'Text',
    type = 'text',
    id = '',
    disabled = false,
    required = false,
    error = false,
    step = undefined,
    min = undefined,
    max = undefined,
    decimal = false,
    decimalComma = false,
    shakeKey = 0,
} = defineProps<Props>();
const [modelValue, modifiers] = defineModel<string | number | null>({
    default: '',
    set(value) {
        let processedValue = value;

        if (modifiers.trim && typeof processedValue === 'string') {
            processedValue = processedValue.trim();
        }

        if ((modifiers.number || type === 'number') && typeof processedValue === 'string') {
            if (processedValue === '' || processedValue === '-') return processedValue;
            const parsed = parseFloat(processedValue);
            return isNaN(parsed) ? '' : parsed;
        }

        return processedValue;
    },
});

const slots = useSlots();

const isFocused = ref<boolean>(false);
const rawDraft = ref<string>('');

const hasError = computed<boolean>(() => Boolean(error));
const errorMessage = computed<string>(() => (typeof error === 'string' ? error : ''));
const { isShaking, onShakeEnd } = useFieldShake(hasError, () => shakeKey);

const isDecimalNumber = computed<boolean>(() => {
    if (type !== 'number') return false;
    if (decimal || decimalComma || step === 'any') return true;
    return step !== undefined && String(step).includes('.');
});
const effectiveType = computed<string>(() => {
    if (type === 'number') return 'text';
    return type;
});
const inputMode = computed<'decimal' | 'numeric' | undefined>(() => {
    if (type !== 'number') return undefined;
    return isDecimalNumber.value ? 'decimal' : 'numeric';
});
const displayValue = computed<string | number>(() => {
    if (type !== 'number') {
        return modelValue.value ?? '';
    }

    if (isFocused.value) {
        if (isDecimalNumber.value) {
            return rawDraft.value;
        }
        if (
            modelValue.value === null ||
            modelValue.value === undefined ||
            modelValue.value === ''
        ) {
            return '';
        }
        return sanitizeIntegerInput(String(modelValue.value));
    }

    if (modelValue.value !== null && modelValue.value !== undefined && modelValue.value !== '') {
        const num = Number(modelValue.value);
        if (isNaN(num)) return '';
        if (decimalComma) return euroDecimalFormatter.format(num);
        return isDecimalNumber.value ? String(modelValue.value) : dotFormatter.format(num);
    }

    return '';
});

function sanitizeIntegerInput(raw: string): string {
    const trimmed = raw.trim();
    const isNegative = trimmed.startsWith('-');
    const digits = trimmed.replace(/\D/g, '');
    return isNegative ? `-${digits}` : digits;
}
function sanitizeDecimalCommaInput(raw: string): string {
    const trimmed = raw.trim();
    const isNegative = trimmed.startsWith('-');
    const unsigned = trimmed.replace(/[^0-9,]/g, '');
    const firstComma = unsigned.indexOf(',');
    const normalized =
        firstComma === -1
            ? unsigned
            : unsigned.slice(0, firstComma + 1) + unsigned.slice(firstComma + 1).replace(/,/g, '');
    return isNegative ? `-${normalized}` : normalized;
}
function sanitizeDecimalInput(raw: string): string {
    const trimmed = raw.trim().replace(/,/g, '.');
    const isNegative = trimmed.startsWith('-');
    const unsigned = trimmed.replace(/[^0-9.]/g, '');
    const firstDot = unsigned.indexOf('.');
    const normalized =
        firstDot === -1
            ? unsigned
            : unsigned.slice(0, firstDot + 1) + unsigned.slice(firstDot + 1).replace(/\./g, '');
    return isNegative ? `-${normalized}` : normalized;
}
function applyNumberInput(inputElement: HTMLInputElement, rawInput: string): void {
    if (decimalComma) {
        const sanitized = sanitizeDecimalCommaInput(rawInput);
        rawDraft.value = sanitized;
        inputElement.value = sanitized;

        if (sanitized === '' || sanitized === '-' || sanitized === ',' || sanitized === '-,') {
            modelValue.value = '';
            return;
        }

        const parsed = Number(sanitized.replace(',', '.'));
        modelValue.value = Number.isNaN(parsed) ? '' : parsed;
        return;
    }

    if (isDecimalNumber.value) {
        const sanitized = sanitizeDecimalInput(rawInput);
        rawDraft.value = sanitized;
        inputElement.value = sanitized;

        if (sanitized === '' || sanitized === '-' || sanitized === '.' || sanitized === '-.') {
            modelValue.value = '';
            return;
        }

        const parsed = Number(sanitized);
        modelValue.value = Number.isNaN(parsed) ? '' : parsed;
        return;
    }

    const sanitized = sanitizeIntegerInput(rawInput);
    inputElement.value = sanitized;
    modelValue.value = sanitized;
}
function handleInput(event: Event): void {
    const inputElement = event.target as HTMLInputElement;

    if (type === 'number') {
        applyNumberInput(inputElement, inputElement.value);
    } else {
        modelValue.value = inputElement.value;
    }
}
function handleFocus(): void {
    isFocused.value = true;
    if (isDecimalNumber.value) {
        if (
            modelValue.value === null ||
            modelValue.value === undefined ||
            modelValue.value === ''
        ) {
            rawDraft.value = '';
        } else {
            rawDraft.value = decimalComma
                ? String(modelValue.value).replace('.', ',')
                : String(modelValue.value);
        }
    }
}
function handleBlur(): void {
    isFocused.value = false;
    rawDraft.value = '';
}
function handlePaste(event: ClipboardEvent): void {
    if (type !== 'number') return;

    event.preventDefault();
    const clipboardData = event.clipboardData;
    if (!clipboardData) return;

    const pastedText = clipboardData.getData('text');
    const target = event.target as HTMLInputElement;
    applyNumberInput(target, pastedText);
}
</script>

<template>
    <div
        class="group relative"
        :class="{ 'animate-field-shake': isShaking, 'mb-2': hasError }"
        @animationend.self="onShakeEnd">
        <div
            v-if="slots.icon"
            class="pointer-events-none absolute top-0 left-3 z-10 flex h-9 items-center justify-center leading-none transition-colors duration-150 [&>svg]:block"
            :class="hasError ? 'text-rose-400' : 'text-zinc-500 group-focus-within:text-lime-300'">
            <slot name="icon" />
        </div>

        <input
            :id="id"
            :type="effectiveType"
            :inputmode="inputMode"
            :min="min"
            :max="max"
            :value="displayValue"
            placeholder=" "
            class="peer flex h-9 w-full items-center rounded-md border bg-zinc-950/50 text-[12.5px] leading-none text-zinc-200 shadow-md transition-colors duration-150 outline-none disabled:cursor-not-allowed disabled:bg-zinc-900"
            :class="[
                hasError
                    ? 'border-rose-400/80 hover:border-rose-400 focus:border-rose-400 focus:hover:border-rose-400'
                    : 'border-white/10 hover:border-white/20 focus:border-lime-300 focus:hover:border-lime-300',
                slots.icon ? 'pl-9' : 'pl-3',
                slots.suffix ? 'pr-10' : 'pr-3',
                {
                    'font-mono': type === 'number' || id === 'bookingId' || id === 'goldCert',
                },
            ]"
            :disabled="disabled"
            :required="required"
            :aria-invalid="hasError || undefined"
            @input="handleInput"
            @focus="handleFocus"
            @blur="handleBlur"
            @paste="handlePaste" />

        <label
            v-if="inputLabel.length"
            :for="id"
            class="pointer-events-none absolute top-0 left-2.5 z-10 origin-left -translate-y-1/2 scale-[0.82] rounded-sm bg-zinc-900 px-1 text-[12px] font-medium transition-[translate,scale,color,background-color] duration-150 ease-out peer-placeholder-shown:translate-y-[calc(18px-50%)] peer-placeholder-shown:scale-100 peer-placeholder-shown:bg-transparent peer-placeholder-shown:font-normal peer-focus:translate-x-0 peer-focus:-translate-y-1/2 peer-focus:scale-[0.82] peer-focus:bg-zinc-900 peer-focus:font-medium"
            :class="[
                hasError
                    ? 'text-rose-400 peer-placeholder-shown:text-rose-400 peer-focus:text-rose-400'
                    : 'text-zinc-400 peer-placeholder-shown:text-zinc-500 peer-focus:text-lime-300',
                slots.icon
                    ? 'peer-placeholder-shown:translate-x-5.5'
                    : 'peer-placeholder-shown:translate-x-0',
            ]">
            {{ inputLabel }}
        </label>

        <div
            v-if="slots.suffix"
            class="pointer-events-none absolute top-0 right-3 z-10 flex h-9 items-center justify-center leading-none">
            <slot name="suffix" />
        </div>

        <p
            v-if="errorMessage"
            class="pointer-events-none absolute top-full left-1.5 mt-1 text-[10px] leading-none font-medium text-rose-400">
            {{ errorMessage }}
        </p>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, useSlots } from 'vue';

interface Props {
    inputLabel?: string;
    disabled?: boolean;
    required?: boolean;
    type?: 'text' | 'email' | 'password' | 'number' | 'tel' | 'url';
    id?: string;
    step?: string | number;
    min?: string | number;
    max?: string | number;
    decimal?: boolean;
    decimalComma?: boolean;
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
    step = undefined,
    min = undefined,
    max = undefined,
    decimal = false,
    decimalComma = false,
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
    <div class="group relative">
        <div
            v-if="slots.icon"
            class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-mist-500 transition-colors group-focus-within:text-lime-300">
            <slot name="icon"></slot>
        </div>

        <input
            :id="id"
            :type="effectiveType"
            :inputmode="inputMode"
            :min="min"
            :max="max"
            :value="displayValue"
            placeholder=" "
            class="peer flex h-10 w-full items-center rounded-md border border-mist-800 bg-mist-950/50 text-sm text-mist-200 shadow-md transition-all outline-none hover:border-mist-700 focus:border-lime-300 focus:ring-2 focus:ring-mist-900 focus:ring-offset-2 focus:ring-offset-mist-900 disabled:cursor-not-allowed disabled:bg-mist-900"
            :class="[
                slots.icon ? 'pr-3 pl-9' : 'px-3',
                {
                    'font-mono text-[13px]':
                        type === 'number' || id === 'bookingId' || id === 'goldCert',
                },
            ]"
            :disabled="disabled"
            :required="required"
            @input="handleInput"
            @focus="handleFocus"
            @blur="handleBlur"
            @paste="handlePaste" />

        <label
            v-if="inputLabel.length"
            :for="id"
            class="pointer-events-none absolute top-0 origin-left -translate-y-1/2 bg-mist-900 px-1.5 text-xs font-medium text-mist-400 transition-all duration-150 peer-placeholder-shown:top-1/2 peer-placeholder-shown:bg-transparent peer-placeholder-shown:text-sm peer-placeholder-shown:font-normal peer-placeholder-shown:text-mist-500 peer-focus:top-0 peer-focus:left-2.5 peer-focus:bg-mist-900 peer-focus:text-xs peer-focus:font-medium peer-focus:text-lime-300"
            :class="[
                slots.icon
                    ? 'left-2.5 peer-placeholder-shown:left-8'
                    : 'left-2.5 peer-placeholder-shown:left-2',
            ]">
            {{ inputLabel }}
        </label>

        <div
            v-if="slots.extra"
            class="absolute -top-5 right-0 text-xs text-mist-400">
            <slot name="extra"></slot>
        </div>
    </div>
</template>

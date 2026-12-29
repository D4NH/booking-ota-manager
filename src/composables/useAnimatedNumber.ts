import {
    ref,
    watch,
    toValue,
    onMounted,
    onScopeDispose,
    type MaybeRefOrGetter,
    type Ref,
} from 'vue';

export interface UseAnimatedNumberOptions {
    duration?: number;
    startFromZero?: boolean;
    round?: boolean;
    cacheKey?: string;
    initialValue?: number;
}

const lastValueCache = new Map<string, number>();

export function useAnimatedNumber(
    source: MaybeRefOrGetter<number>,
    options: UseAnimatedNumberOptions = {}
): Ref<number> {
    const duration = options.duration ?? 1500;
    const startFromZero = options.startFromZero ?? true;
    const round = options.round ?? true;
    const cacheKey = options.cacheKey;

    const initialStart = resolveInitialStart(toValue(source));
    const displayValue = ref<number>(initialStart);
    let rafId: number | null = null;

    function resolveInitialStart(target: number): number {
        if (cacheKey && lastValueCache.has(cacheKey)) {
            return lastValueCache.get(cacheKey)!;
        }
        if (options.initialValue !== undefined && Number.isFinite(options.initialValue)) {
            return options.initialValue;
        }
        return startFromZero ? 0 : target;
    }

    function cancelAnimation(): void {
        if (rafId !== null && typeof window !== 'undefined') {
            window.cancelAnimationFrame(rafId);
            rafId = null;
        }
    }

    function prefersReducedMotion(): boolean {
        if (typeof window === 'undefined' || !window.matchMedia) return false;
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function formatValue(val: number): number {
        return round ? Math.round(val) : val;
    }

    function animateTo(target: number, fromOverride?: number): void {
        cancelAnimation();

        const safeTarget = Number.isFinite(target) ? target : 0;
        const start = fromOverride !== undefined ? fromOverride : displayValue.value;

        if (cacheKey) {
            lastValueCache.set(cacheKey, safeTarget);
        }

        if (
            typeof window === 'undefined' ||
            duration <= 0 ||
            start === safeTarget ||
            prefersReducedMotion()
        ) {
            displayValue.value = formatValue(safeTarget);
            return;
        }

        const startTime = performance.now();

        function step(now: number): void {
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            displayValue.value = formatValue(start + (safeTarget - start) * eased);

            if (progress < 1) {
                rafId = window.requestAnimationFrame(step);
            } else {
                displayValue.value = formatValue(safeTarget);
                rafId = null;
            }
        }

        rafId = window.requestAnimationFrame(step);
    }

    onMounted(() => {
        animateTo(toValue(source), initialStart);
    });

    watch(
        () => toValue(source),
        (nextTarget) => {
            animateTo(nextTarget);
        }
    );

    onScopeDispose(() => {
        cancelAnimation();
        if (cacheKey) {
            lastValueCache.set(cacheKey, displayValue.value);
        }
    });

    return displayValue;
}

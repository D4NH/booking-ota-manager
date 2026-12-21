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
}

export function useAnimatedNumber(
    source: MaybeRefOrGetter<number>,
    options: UseAnimatedNumberOptions = {}
): Ref<number> {
    const duration = options.duration ?? 1500;
    const startFromZero = options.startFromZero ?? true;
    const round = options.round ?? true;

    const displayValue = ref<number>(startFromZero ? 0 : toValue(source));
    let rafId: number | null = null;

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
        animateTo(toValue(source), startFromZero ? 0 : undefined);
    });

    watch(
        () => toValue(source),
        (nextTarget) => {
            animateTo(nextTarget);
        }
    );

    onScopeDispose(() => {
        cancelAnimation();
    });

    return displayValue;
}

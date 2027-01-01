import {
    ref,
    watch,
    nextTick,
    toValue,
    onScopeDispose,
    type MaybeRefOrGetter,
    type Ref,
} from 'vue';

export function useFieldShake(
    hasError: MaybeRefOrGetter<boolean>,
    triggerKey: MaybeRefOrGetter<number>
): { isShaking: Ref<boolean>; onShakeEnd: () => void } {
    const isShaking = ref<boolean>(false);
    let rafId: number | null = null;

    function cancelPendingFrame(): void {
        if (rafId !== null && typeof window !== 'undefined') {
            window.cancelAnimationFrame(rafId);
            rafId = null;
        }
    }
    async function trigger(): Promise<void> {
        cancelPendingFrame();
        isShaking.value = false;
        await nextTick();

        if (typeof window === 'undefined') {
            isShaking.value = true;
            return;
        }

        rafId = window.requestAnimationFrame(() => {
            isShaking.value = true;
            rafId = null;
        });
    }
    function onShakeEnd(): void {
        isShaking.value = false;
    }

    watch(
        () => toValue(hasError),
        (err, prev) => {
            if (err && !prev) {
                trigger();
            }
        }
    );
    watch(
        () => toValue(triggerKey),
        (next, prev) => {
            if (next !== prev && toValue(hasError)) {
                trigger();
            }
        }
    );

    onScopeDispose(() => {
        cancelPendingFrame();
    });

    return { isShaking, onShakeEnd };
}

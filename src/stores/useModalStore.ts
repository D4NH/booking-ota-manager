import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { Booking } from '@/types/booking';
import type { OwnerTransfer } from '@/types/finance';
import type { Property, PropertyId } from '@/types/property';

export const useModalStore = defineStore('modal', () => {
    const isBookingModalOpen = ref(false);
    const bookingToEdit = ref<Booking | null>(null);
    const initialCheckInDate = ref('');
    const currentProperty = ref<PropertyId | 'all'>('all');

    const isPropertyModalOpen = ref(false);
    const propertyToEdit = ref<Property | null>(null);

    const isTransferModalOpen = ref(false);
    const transferPrefill = ref<Partial<Omit<OwnerTransfer, 'id'>> | null>(null);
    const transferBookingToComplete = ref<Booking | null>(null);

    function openBookingModal(options?: {
        booking?: Booking | null;
        checkInDate?: string;
        propertyId?: PropertyId | 'all';
    }): void {
        bookingToEdit.value = options?.booking || null;
        currentProperty.value = options?.propertyId || 'all';
        initialCheckInDate.value = options?.checkInDate || '';
        isBookingModalOpen.value = true;
    }
    function closeBookingModal(): void {
        bookingToEdit.value = null;
        initialCheckInDate.value = '';
        isBookingModalOpen.value = false;
    }

    function openPropertyModal(options?: {
        property?: Property | null;
        propertyId?: PropertyId | 'all';
    }): void {
        currentProperty.value = options?.propertyId || 'all';
        propertyToEdit.value = options?.property || null;
        isPropertyModalOpen.value = true;
    }
    function closePropertyModal(): void {
        propertyToEdit.value = null;
        isPropertyModalOpen.value = false;
    }

    function openTransferModal(
        prefill?: Partial<Omit<OwnerTransfer, 'id'>> | null,
        bookingToComplete?: Booking | null
    ): void {
        transferPrefill.value = prefill ?? null;
        transferBookingToComplete.value = bookingToComplete ?? null;
        isTransferModalOpen.value = true;
    }
    function closeTransferModal(): void {
        transferPrefill.value = null;
        transferBookingToComplete.value = null;
        isTransferModalOpen.value = false;
    }

    return {
        isBookingModalOpen,
        bookingToEdit,
        initialCheckInDate,
        currentProperty,
        isPropertyModalOpen,
        propertyToEdit,
        isTransferModalOpen,
        transferPrefill,
        transferBookingToComplete,
        openBookingModal,
        closeBookingModal,
        openPropertyModal,
        closePropertyModal,
        openTransferModal,
        closeTransferModal,
    };
});

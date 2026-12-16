export function generateRandomDoorCode(): string {
    return String(Math.floor(1000 + Math.random() * 9000));
}

export function isRandomizedDoorCodeBooking(bookingId?: string, listing?: string): boolean {
    const cleanId = String(bookingId || '')
        .trim()
        .replace(/^'+/, '');
    const digitsOnly = cleanId.replace(/\D/g, '');

    return (
        String(listing || '')
            .trim()
            .toLowerCase() === 'whatsapp' ||
        /^(?:MH[A-Z]-|DIRECT-)/i.test(cleanId) ||
        digitsOnly.startsWith('00')
    );
}

function scrambleToFourDigits(seed: string): string {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        hash ^= seed.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x45d9f3b);
    hash ^= hash >>> 16;
    return String((Math.abs(hash) % 9000) + 1000);
}

export function sanitizeDoorCode(
    existingCode: unknown,
    bookingId?: string,
    checkIn?: string,
    listing?: string
): string {
    const raw = String(existingCode ?? '')
        .trim()
        .replace(/^'+/, '');
    if (raw.length > 0 && /^\d+$/.test(raw)) {
        return raw.length <= 4 ? raw.padStart(4, '0') : raw.slice(-4);
    }

    const cleanId = String(bookingId || '')
        .trim()
        .replace(/^'+/, '');
    const digitsOnly = cleanId.replace(/\D/g, '');

    if (!isRandomizedDoorCodeBooking(cleanId, listing) && digitsOnly.length >= 4) {
        return digitsOnly.slice(-4);
    }

    if (cleanId) {
        return scrambleToFourDigits(`${cleanId}_${checkIn || ''}`);
    }

    return generateRandomDoorCode();
}

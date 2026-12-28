/**
 * ============================================================================
 * MAI HOUSE JOGJA — CENTRAL AUTOMATION HUB
 *
 * • Gmail Scraper (OTA Confirmation Emails -> Staging Sheet)
 * • Two-Way Google Calendar Sync
 * • Master RFC 5545 iCal Stream for Cloudflare Edge Proxy
 * • Bi-directional Mobile Google Sheets Sync & Cleanup
 * • Chronological Sheet Sorter (Jan -> Dec by Check-in & Day)
 * ============================================================================
 */

// ============================================================================
// 1. UNIFIED SYSTEM CONFIGURATION
// ============================================================================

const PROPS = PropertiesService.getScriptProperties().getProperties();

const CONFIG = {
    SYNC_SECRET: PROPS.SYNC_SECRET || '',
    STAGING_SHEET_ID: PROPS.STAGING_SHEET_ID || '',

    BOOKING_COM_COMMISSION_PCT: Number(PROPS.BOOKING_COM_COMMISSION_PCT) || 19.2,
    OWNER_PAYOUT_PCT: Number(PROPS.OWNER_PAYOUT_PCT) || 15,
    SCRAPER_DAYS_LOOKBACK: Number(PROPS.SCRAPER_DAYS_LOOKBACK) || 4,

    PROPERTIES: {
        piyungan: {
            name: 'Mai House Jogja - Piyungan',
            calendarId: PROPS.CALENDAR_ID_PIYUNGAN || '',
            sheets: [
                { year: 2026, id: PROPS.SHEET_ID_PIYUNGAN_2026 || '' },
                { year: 2027, id: PROPS.SHEET_ID_PIYUNGAN_2027 || '' },
            ],
        },
        wonosari: {
            name: 'Mai House Jogja - Wonosari',
            calendarId: PROPS.CALENDAR_ID_WONOSARI || '',
            sheets: [
                { year: 2026, id: PROPS.SHEET_ID_WONOSARI_2026 || '' },
                { year: 2027, id: PROPS.SHEET_ID_WONOSARI_2027 || '' },
            ],
        },
        banguntapan: {
            name: 'Mai House Jogja - Banguntapan',
            calendarId: PROPS.CALENDAR_ID_BANGUNTAPAN || '',
            sheets: [
                { year: 2026, id: PROPS.SHEET_ID_BANGUNTAPAN_2026 || '' },
                { year: 2027, id: PROPS.SHEET_ID_BANGUNTAPAN_2027 || '' },
            ],
        },
        nusadua: {
            name: 'Mai House Bali - Nusa Dua',
            calendarId: PROPS.CALENDAR_ID_NUSADUA || '',
            sheets: [
                { year: 2026, id: PROPS.SHEET_ID_NUSADUA_2026 || '' },
                { year: 2027, id: PROPS.SHEET_ID_NUSADUA_2027 || '' },
            ],
        },
    },
};

const IGNORED_SUBJECT_PATTERNS = [
    'Dokumen Polis',
    'Polis Perlindungan',
    'Flip for Business',
    'Bukti Transfer',
    'We sent a payout',
    'Payout sent',
    'Allotment Reconfirm',
    'Prepay Reservations Reconciliation',
    'Invoice',
    'Laporan kinerja mingguan',
    'statement',
    'Pemberitahuan Pembayaran',
    'Pembayaran',
    'We received this message',
    'Cancelled',
    'Canceled',
    'Cancellation',
    'Dibatalkan',
    'Pembatalan',
    'Modified',
    'Modification',
    'Rescheduled',
    'No-show',
    'No show',
];

const CANCELLATION_REGEX =
    /\b(cancel(?:led|ed|lation)?|batal|dibatalkan|pembatalan|no[- ]?show)\b/i;

const MONTH_NAME_PATTERN =
    '(?:Jan(?:uary|uari)?|Feb(?:ruary|ruari)?|Mar(?:ch|et)?|Apr(?:il)?|May|Mei|Jun(?:e|i)?|Jul(?:y|i)?|Aug(?:ust|ustus)?|Agt|Agu|Sep(?:tember)?|Oct(?:ober)?|Oktober|Okt|Nov(?:ember)?|Nop|Dec(?:ember)?|Des(?:ember)?|Des)';

const MONTH_MAP = {
    jan: '01',
    january: '01',
    januari: '01',
    feb: '02',
    february: '02',
    februari: '02',
    mar: '03',
    march: '03',
    maret: '03',
    apr: '04',
    april: '04',
    may: '05',
    mei: '05',
    jun: '06',
    june: '06',
    juni: '06',
    jul: '07',
    july: '07',
    juli: '07',
    aug: '08',
    august: '08',
    agustus: '08',
    agt: '08',
    agu: '08',
    sep: '09',
    september: '09',
    oct: '10',
    october: '10',
    oktober: '10',
    okt: '10',
    nov: '11',
    november: '11',
    nop: '11',
    dec: '12',
    december: '12',
    desember: '12',
    des: '12',
};

function isIgnoredEmail(subject, snippet) {
    const sub = String(subject || '');
    const snip = String(snippet || '');
    if (CANCELLATION_REGEX.test(sub + ' ' + snip)) {
        return true;
    }

    const text = (sub + ' ' + snip).toLowerCase();
    for (let i = 0; i < IGNORED_SUBJECT_PATTERNS.length; i++) {
        if (text.includes(IGNORED_SUBJECT_PATTERNS[i].toLowerCase())) {
            return true;
        }
    }
    return false;
}

// ============================================================================
// 2. UNIFIED WEB ROUTER (doGet)
// ============================================================================
function doGet(e) {
    const params = (e && e.parameter) || {};
    const token = params.token || '';
    const action = (params.action || '').toUpperCase();
    const propertyId = (params.property || 'piyungan').toLowerCase();
    const targetChannel = (params.channel || params.target || '').toLowerCase();

    // ROUTE A: iCal Export (For Cloudflare Worker / OTAs)
    if (action === 'ICAL_EXPORT' || (e && e.pathInfo && e.pathInfo.endsWith('.ics'))) {
        try {
            const icsContent = generateMasterIcs(propertyId, targetChannel);
            return ContentService.createTextOutput(icsContent).setMimeType(
                ContentService.MimeType.ICAL
            );
        } catch (err) {
            return ContentService.createTextOutput('ERROR: ' + err.toString()).setMimeType(
                ContentService.MimeType.TEXT
            );
        }
    }

    // Security Check for Protected Actions (Scrape, Archive)
    if (!token || token !== CONFIG.SYNC_SECRET) {
        return ContentService.createTextOutput(
            JSON.stringify({ success: false, error: 'Unauthorized' })
        ).setMimeType(ContentService.MimeType.JSON);
    }

    // ROUTE B: Archive Email by Booking ID (Triggered when user clicks Approve / Reject in Vue)
    if (action === 'ARCHIVEEMAIL') {
        const bookingId = params.bookingId || '';
        const success = archiveEmailByBookingId(bookingId, params.label || 'Reservation');
        return ContentService.createTextOutput(
            JSON.stringify({ success, bookingId, action: 'archived' })
        ).setMimeType(ContentService.MimeType.JSON);
    }

    // ROUTE C: On-Demand Gmail Scrape (Triggered by "Scan Emails" button in Vue)
    if (action === 'SCRAPE' || !action) {
        try {
            const scrapedCount = processOtaEmails();
            return ContentService.createTextOutput(
                JSON.stringify({
                    success: true,
                    scrapedCount,
                    timestamp: new Date().toISOString(),
                })
            ).setMimeType(ContentService.MimeType.JSON);
        } catch (err) {
            return ContentService.createTextOutput(
                JSON.stringify({ success: false, error: err.toString() })
            ).setMimeType(ContentService.MimeType.JSON);
        }
    }

    // ROUTE D: On-Demand Force Sort Across All Property Sheets
    if (action === 'SORT') {
        try {
            sortAllConfiguredSheets();
            return ContentService.createTextOutput(
                JSON.stringify({ success: true, message: 'All sheets sorted chronologically' })
            ).setMimeType(ContentService.MimeType.JSON);
        } catch (err) {
            return ContentService.createTextOutput(
                JSON.stringify({ success: false, error: err.toString() })
            ).setMimeType(ContentService.MimeType.JSON);
        }
    }

    return ContentService.createTextOutput(
        JSON.stringify({ status: 'active', message: 'Master Calendar Server' })
    ).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// 3. iCAL EXPORT ENGINE (RFC 5545 COMPLIANT)
// ============================================================================
function generateMasterIcs(propertyId, targetChannel) {
    const propConfig = CONFIG.PROPERTIES[propertyId] || CONFIG.PROPERTIES.piyungan;
    const events = [];

    const now = new Date();
    const startOfMonth = `${now.getFullYear()}-${('0' + (now.getMonth() + 1)).slice(-2)}-01`;
    const isAirbnb = targetChannel === 'airbnb';

    for (let i = 0; i < propConfig.sheets.length; i++) {
        const sheetObj = propConfig.sheets[i];
        const sheetId = sheetObj.id;
        if (!sheetId || sheetId.includes('YOUR_')) continue;

        try {
            const ss = SpreadsheetApp.openById(sheetId);
            const sheet = sheetObj.sheetName
                ? ss.getSheetByName(sheetObj.sheetName)
                : ss.getSheets()[0];
            const lastRow = sheet.getLastRow();
            if (lastRow <= 1) continue;

            const data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();

            for (let r = 0; r < data.length; r++) {
                const row = data[r];
                const bookingId = String(row[0] || '').trim();
                const listing = String(row[1] || 'Direct').trim();
                const checkIn = normalizeDateStr(row[3]);
                const checkOut = normalizeDateStr(row[4]);
                const status = String(row[8] || '')
                    .trim()
                    .toLowerCase();

                if (!checkIn || !checkOut || status === 'cancelled' || status === 'delete')
                    continue;
                if (checkOut < startOfMonth) continue;

                if (
                    isAirbnb &&
                    (listing.toLowerCase().includes('airbnb') || bookingId.startsWith('HM'))
                ) {
                    continue;
                }

                const cleanUid = String(bookingId).replace(/[^a-zA-Z0-9]/g, '') || `row-${r + 2}`;

                events.push({
                    uid: `block-${cleanUid}@maihousejogja.com`,
                    checkIn,
                    checkOut,
                    summary: status === 'unavailable' ? 'Unavailable' : 'Reserved',
                });
            }
        } catch (err) {
            console.warn(`Could not read sheet ${sheetId}: ${err.toString()}`);
        }
    }

    if (CONFIG.STAGING_SHEET_ID) {
        try {
            const stagingSs = SpreadsheetApp.openById(CONFIG.STAGING_SHEET_ID);
            const stagingSheet = stagingSs.getSheets()[0];
            const lastRow = stagingSheet.getLastRow();

            if (lastRow > 1) {
                const stagingData = stagingSheet.getRange(2, 1, lastRow - 1, 10).getValues();

                for (let r = 0; r < stagingData.length; r++) {
                    const row = stagingData[r];
                    const pId = String(row[1] || '')
                        .trim()
                        .toLowerCase();
                    const bookingId = String(row[2] || '')
                        .trim()
                        .replace(/^'+/, '');
                    const listing = String(row[3] || 'OTA').trim();
                    const checkIn = normalizeDateStr(row[5]);
                    const checkOut = normalizeDateStr(row[6]);
                    const status = String(row[9] || '').trim();

                    if (pId === propertyId && status === 'Pending Approval') {
                        if (!checkIn || !checkOut || checkOut < startOfMonth) continue;
                        if (
                            isAirbnb &&
                            (listing.toLowerCase().includes('airbnb') || bookingId.startsWith('HM'))
                        )
                            continue;

                        const cleanUid = String(bookingId).replace(/[^a-zA-Z0-9]/g, '');
                        events.push({
                            uid: `staged-${cleanUid}@maihousejogja.com`,
                            checkIn,
                            checkOut,
                            summary: 'Reserved',
                        });
                    }
                }
            }
        } catch (err) {
            console.warn(`Could not read staging sheet: ${err.toString()}`);
        }
    }

    const nowUtc = now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Mai House Jogja//Availability Calendar 1.0//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${propConfig.name.replace(/[,;]/g, '')}`,
        'X-WR-TIMEZONE:Asia/Jakarta',
    ];

    for (let i = 0; i < events.length; i++) {
        const e = events[i];
        const startStr = e.checkIn.replace(/[^0-9]/g, '');
        const endStr = e.checkOut.replace(/[^0-9]/g, '');

        lines.push(
            'BEGIN:VEVENT',
            `UID:${e.uid}`,
            `DTSTAMP:${nowUtc}`,
            `DTSTART;VALUE=DATE:${startStr}`,
            `DTEND;VALUE=DATE:${endStr}`,
            `SUMMARY:${e.summary}`,
            'STATUS:CONFIRMED',
            'TRANSP:OPAQUE',
            'END:VEVENT'
        );
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
}

// ============================================================================
// 4. GMAIL SCRAPING & STAGING INGESTION
// ============================================================================
function processOtaEmails() {
    if (!CONFIG.STAGING_SHEET_ID) {
        console.warn('STAGING_SHEET_ID not configured in Script Properties.');
        return 0;
    }

    processStagingDecisions({ skipSort: true });

    const stagingSs = SpreadsheetApp.openById(CONFIG.STAGING_SHEET_ID);
    const sheet = stagingSs.getSheets()[0];
    const existingIds = getExistingBookingIds(sheet);

    const ignoredSubjectsQuery = IGNORED_SUBJECT_PATTERNS.map(function (term) {
        return '-subject:"' + term + '"';
    }).join(' ');

    const query = [
        'in:inbox',
        '-label:Reservation',
        '(from:(booking.com OR airbnb.com OR tiket.com OR trip.com) OR subject:("New booking" OR "Reservation confirmed" OR "Itinerary ID" OR "Pemesanan baru"))',
        ignoredSubjectsQuery,
        'newer_than:' + CONFIG.SCRAPER_DAYS_LOOKBACK + 'd',
    ].join(' ');

    const lookbackCutoff = new Date();
    lookbackCutoff.setDate(lookbackCutoff.getDate() - CONFIG.SCRAPER_DAYS_LOOKBACK - 1);

    const threads = GmailApp.search(query, 0, 20);
    let stagedCount = 0;

    for (let i = 0; i < threads.length; i++) {
        const thread = threads[i];
        const threadLabels = thread.getLabels();
        const isAlreadyLabeledReservation = threadLabels.some(function (lbl) {
            return /^reservations?(?:\/|$)/i.test(lbl.getName());
        });
        if (isAlreadyLabeledReservation) continue;

        const messages = thread.getMessages();
        for (let j = 0; j < messages.length; j++) {
            const msg = messages[j];
            const msgDate = msg.getDate();
            if (msgDate && msgDate < lookbackCutoff) continue;

            const subject = msg.getSubject() || '';
            const body = msg.getPlainBody() || '';
            const snippet = body.slice(0, 300);

            if (isIgnoredEmail(subject, snippet)) continue;

            const from = msg.getFrom().toLowerCase();
            const htmlBody = msg.getBody() || '';

            let booking = null;

            if (from.includes('airbnb') || /Reservation confirmed/i.test(subject)) {
                booking = parseAirbnbEmail(subject, body, htmlBody, msgDate);
            } else if (from.includes('tiket') || /Itinerary ID/i.test(subject)) {
                booking = parseTiketEmail(subject, body, htmlBody, msgDate, msg);
            } else if (from.includes('trip.com') || /pemesanan/i.test(subject)) {
                booking = parseTripEmail(subject, body, htmlBody, msgDate);
            } else if (
                from.includes('booking.com') ||
                /new[,\s]+(?:last[- ]?minute[,\s]+)?booking/i.test(subject)
            ) {
                booking = parseBookingDotComEmail(subject, body, htmlBody, msgDate);
            }

            if (booking && booking.bookingId && !existingIds.has(booking.bookingId)) {
                const stageId = 'STAGE-' + Utilities.getUuid().slice(0, 8);
                const calendarEventId = blockCalendarDates(booking);
                const safeBookingId = "'" + String(booking.bookingId).replace(/^'+/, '');

                sheet.appendRow([
                    stageId,
                    booking.propertyId || 'piyungan',
                    safeBookingId,
                    booking.listing,
                    booking.guestName,
                    booking.checkIn,
                    booking.checkOut,
                    Number(booking.nights) || 1,
                    Number(booking.payout) || 0,
                    'Pending Approval',
                    booking.notes,
                    calendarEventId || '',
                ]);

                existingIds.add(booking.bookingId);
                stagedCount++;
                console.log(
                    `Staged: ${booking.listing} [${booking.bookingId}] for ${booking.guestName} (${booking.checkIn} -> ${booking.checkOut})`
                );
            }
        }
    }

    syncManualSheetBookingsToCalendar();

    console.log(`Ingestion completed. Staged ${stagedCount} new reservation(s).`);
    return stagedCount;
}

// ============================================================================
// 5. PARSERS (DYNAMIC YEAR RESOLUTION)
// ============================================================================
function parseBookingDotComEmail(subject, body, htmlBody, msgDate) {
    try {
        const rawSubject = subject || '';
        const rawBody = body || '';
        const rawHtml = htmlBody || '';
        const combined = (
            rawSubject +
            '\n' +
            rawBody +
            '\n' +
            rawHtml.replace(/<[^>]+>/g, ' ')
        ).replace(/[ \t]+/g, ' ');

        // Require new booking/confirmation intent and strictly reject cancellations
        if (CANCELLATION_REGEX.test(rawSubject + ' ' + rawBody.slice(0, 350))) {
            return null;
        }
        const intentText = rawSubject + ' ' + combined.slice(0, 800);
        if (
            !/new[,\s]+(?:last[- ]?minute[,\s]+)?booking|booking\s+confirmation|confirmed|confirmation|konfirmasi|pemesanan\s+baru/i.test(
                intentText
            )
        ) {
            return null;
        }

        const emailYear =
            msgDate instanceof Date ? msgDate.getFullYear() : new Date().getFullYear();

        const idMatch =
            rawSubject.match(/\((\d{8,12})/i) ||
            combined.match(/res_id=(\d{8,12})/i) ||
            combined.match(/Booking confirmation\s*[—–-]\s*(\d{8,12})/i);
        if (!idMatch) return null;
        const bookingId = idMatch[1];

        const dmyRegex = new RegExp(`(\\d{1,2}\\s+${MONTH_NAME_PATTERN}(?:,?\\s*\\d{4})?)`, 'i');
        const mdyRegex = new RegExp(`(${MONTH_NAME_PATTERN}\\s+\\d{1,2}(?:,?\\s*\\d{4})?)`, 'i');
        const checkInContextRegex = new RegExp(
            `Check-?in[\\s\\S]{0,40}?(\\d{1,2}\\s+${MONTH_NAME_PATTERN}(?:,?\\s*\\d{4})?|${MONTH_NAME_PATTERN}\\s+\\d{1,2}(?:,?\\s*\\d{4})?)`,
            'i'
        );

        let checkIn = '';
        const subjectDateMatch = rawSubject.match(dmyRegex) || rawSubject.match(mdyRegex);
        if (subjectDateMatch) {
            checkIn = parseDateToISO(subjectDateMatch[1], emailYear, msgDate);
        } else {
            const contextDateMatch = combined.match(checkInContextRegex);
            if (contextDateMatch) {
                checkIn = parseDateToISO(contextDateMatch[1], emailYear, msgDate);
            }
        }
        if (!checkIn) return null;

        const startObj = parseSheetDate(checkIn);
        if (!startObj) return null;
        const nextDay = new Date(
            startObj.getFullYear(),
            startObj.getMonth(),
            startObj.getDate() + 1
        );
        const checkOut = normalizeDateStr(nextDay);

        const propertyId = resolvePropertyId(combined);

        return {
            propertyId,
            bookingId,
            listing: 'Booking.com',
            guestName: 'Booking.com Guest',
            checkIn,
            checkOut,
            nights: 1,
            payout: 0,
            notes: 'Lite Alert - Check Pulse/Extranet for Name & Price',
        };
    } catch (err) {
        return null;
    }
}

function parseTiketEmail(subject, body, htmlBody, msgDate, msg) {
    try {
        const rawHtml = htmlBody || '';
        const textFromHtml = rawHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
        const combined = (subject + '\n' + body + '\n' + textFromHtml).replace(/[ \t]+/g, ' ');
        if (CANCELLATION_REGEX.test(subject + ' ' + body.slice(0, 300))) return null;

        const emailYear =
            msgDate instanceof Date ? msgDate.getFullYear() : new Date().getFullYear();

        const idMatch =
            subject.match(/Itinerary ID\s*(\d{7,12})/i) ||
            combined.match(/Itinerary ID:?\s*(\d{7,12})/i);
        if (!idMatch) return null;
        const bookingId = idMatch[1];

        const weekdayDateRegex = new RegExp(
            `\\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Sen|Sel|Rab|Kam|Jum|Sab|Min),?\\s*(${MONTH_NAME_PATTERN}\\s+\\d{1,2},?\\s*\\d{4}|\\d{1,2}\\s+${MONTH_NAME_PATTERN},?\\s*\\d{4})\\b`,
            'gi'
        );
        const dateMatches = combined.match(weekdayDateRegex);

        let checkIn = '';
        let checkOut = '';

        if (dateMatches && dateMatches.length >= 2) {
            checkIn = parseDateToISO(dateMatches[0], emailYear, msgDate);
            checkOut = parseDateToISO(dateMatches[1], emailYear, msgDate);
        } else {
            const inRegex = new RegExp(
                `Check-in[\\s\\S]{0,80}?(${MONTH_NAME_PATTERN}\\s+\\d{1,2},?\\s*\\d{4}|\\d{1,2}\\s+${MONTH_NAME_PATTERN},?\\s*\\d{4})`,
                'i'
            );
            const outRegex = new RegExp(
                `Check-out[\\s\\S]{0,80}?(${MONTH_NAME_PATTERN}\\s+\\d{1,2},?\\s*\\d{4}|\\d{1,2}\\s+${MONTH_NAME_PATTERN},?\\s*\\d{4})`,
                'i'
            );
            const inMatch = combined.match(inRegex);
            const outMatch = combined.match(outRegex);
            if (inMatch) checkIn = parseDateToISO(inMatch[1], emailYear, msgDate);
            if (outMatch) checkOut = parseDateToISO(outMatch[1], emailYear, msgDate);
        }

        if (!checkIn || !checkOut) return null;

        let guestName = 'Tiket.com Guest';
        const guestMatch =
            combined.match(
                /Guest Name[\s:]*(?:<br>|\n|\s)*(?:\d+\.\s*)?([A-Za-z\s]+?)(?=\s*(?:Room|Tipe|Meal|Policy|1\s*Room|$))/i
            ) || combined.match(/(?:1\.\s*)([A-Za-z\s]{3,40}?)(?=\s*(?:Room|Meal|Policy|$))/i);
        if (guestMatch && guestMatch[1]) {
            guestName = guestMatch[1].replace(/^\d+\.\s*/, '').trim();
        }

        let payout = 0;
        const payoutMatch = combined.match(
            /(?:Total Payout|Total Pembayaran|Tarif Kamar)[\s:]*(?:IDR|Rp)?\s*([0-9.,]+)/i
        );
        if (payoutMatch) payout = parseCurrencyNumber(payoutMatch[1]);

        let notes = 'Imported from Tiket.com Email';

        if (payout === 0 && msg) {
            const pdfText = extractTextFromPdfAttachments(msg).replace(/[ \t]+/g, ' ');
            if (pdfText) {
                const pdfPayoutMatch =
                    pdfText.match(
                        /(?:Total\s*(?:Nett?o?|Payout|Amount|Pembayaran|Transfer)|Net\s*(?:Amount|Rate|Total|Payout)|Harga\s*Bersih|Grand\s*Total)[\s\S]{0,40}?(?:IDR|Rp\.?)\s*([0-9.,]+)/i
                    ) || pdfText.match(/(?:IDR|Rp\.?)\s*([0-9.]+)/i);

                if (pdfPayoutMatch && pdfPayoutMatch[1]) {
                    payout = parseCurrencyNumber(pdfPayoutMatch[1]);
                    notes = 'Imported from Tiket.com PDF';
                }
            }
        }

        if (payout === 0) {
            notes = 'Tiket: Check attached voucher for payout';
        }

        const propertyId = resolvePropertyId(combined);

        return {
            propertyId,
            bookingId,
            listing: 'Tiket.com',
            guestName,
            checkIn,
            checkOut,
            nights: calculateNights(checkIn, checkOut),
            payout,
            notes,
        };
    } catch (e) {
        return null;
    }
}

function parseAirbnbEmail(subject, body, htmlBody, msgDate) {
    try {
        const rawHtml = htmlBody || '';
        const textFromHtml = rawHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
        const combined = (subject + '\n' + body + '\n' + textFromHtml).replace(/[ \t]+/g, ' ');
        if (CANCELLATION_REGEX.test(subject + ' ' + body.slice(0, 300))) return null;

        let bookingId = '';
        const codeMatch =
            combined.match(/Confirmation code[\s:]+([A-Z0-9]{8,12})/i) ||
            combined.match(/\b(HM[A-Z0-9]{8})\b/i) ||
            subject.match(/\b(HM[A-Z0-9]{8})\b/i);
        if (codeMatch) bookingId = codeMatch[1].toUpperCase();
        if (!bookingId) return null;

        const emailYear =
            msgDate instanceof Date ? msgDate.getFullYear() : new Date().getFullYear();

        let guestName = 'Airbnb Guest';
        const subGuestMatch = subject.match(
            /Reservation confirmed\s*-\s*([A-Za-z\s]+?)\s+arrives/i
        );
        if (subGuestMatch) {
            guestName = subGuestMatch[1].trim();
        } else {
            const bodyGuest =
                combined.match(/New booking confirmed!\s*([A-Za-z\s]+?)\s+arrives/i) ||
                combined.match(/([A-Za-z\s]+)\s+Identity verified/i);
            if (bodyGuest) guestName = bodyGuest[1].trim();
        }

        const weekdayDateRegex = new RegExp(
            `\\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Sen|Sel|Rab|Kam|Jum|Sab|Min),?\\s*(${MONTH_NAME_PATTERN}\\s+\\d{1,2}(?:,?\\s*\\d{4})?|\\d{1,2}\\s+${MONTH_NAME_PATTERN}(?:,?\\s*\\d{4})?)\\b`,
            'gi'
        );
        const dateMatches = combined.match(weekdayDateRegex);

        let checkIn = '';
        let checkOut = '';

        if (dateMatches && dateMatches.length >= 2) {
            checkIn = parseDateToISO(dateMatches[0], emailYear, msgDate);
            checkOut = parseDateToISO(dateMatches[1], emailYear, msgDate);
        } else {
            const inRegex = new RegExp(
                `Check-in[\\s\\S]{0,80}?(${MONTH_NAME_PATTERN}\\s+\\d{1,2}(?:,?\\s*\\d{4})?|\\d{1,2}\\s+${MONTH_NAME_PATTERN}(?:,?\\s*\\d{4})?)\\b`,
                'i'
            );
            const outRegex = new RegExp(
                `Checkout[\\s\\S]{0,80}?(${MONTH_NAME_PATTERN}\\s+\\d{1,2}(?:,?\\s*\\d{4})?|\\d{1,2}\\s+${MONTH_NAME_PATTERN}(?:,?\\s*\\d{4})?)\\b`,
                'i'
            );
            const inBlock = combined.match(inRegex);
            const outBlock = combined.match(outRegex);
            if (inBlock) checkIn = parseDateToISO(inBlock[1], emailYear, msgDate);
            if (outBlock) checkOut = parseDateToISO(outBlock[1], emailYear, msgDate);
        }

        if (!checkIn || !checkOut) return null;

        let payout = 0;
        const earnMatch =
            combined.match(/You earn[\s:]*(?:Rp|IDR)?\s*([0-9.,]+)/i) ||
            combined.match(/Total payout[\s:]*(?:Rp|IDR)?\s*([0-9.,]+)/i);
        if (earnMatch) payout = parseCurrencyNumber(earnMatch[1]);

        const propertyId = resolvePropertyId(combined);

        return {
            propertyId,
            bookingId,
            listing: 'Airbnb',
            guestName,
            checkIn,
            checkOut,
            nights: calculateNights(checkIn, checkOut),
            payout,
            notes: 'Imported from Airbnb Email',
        };
    } catch (e) {
        return null;
    }
}

function parseTripEmail(subject, body, htmlBody, msgDate) {
    try {
        const rawHtml = htmlBody || '';
        const textFromHtml = rawHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
        const combined = (subject + '\n' + body + '\n' + textFromHtml).replace(/[ \t]+/g, ' ');
        if (CANCELLATION_REGEX.test(subject + ' ' + body.slice(0, 300))) return null;

        const emailYear =
            msgDate instanceof Date ? msgDate.getFullYear() : new Date().getFullYear();

        let bookingId = '';
        const idMatch =
            subject.match(/#(\d{14,18})#/i) ||
            combined.match(/Reservation\s*no\.?\s*(\d{14,18})/i) ||
            subject.match(/(\d{14,18})/);
        if (idMatch) bookingId = idMatch[1] || idMatch[0];
        if (!bookingId) return null;

        let checkIn = '';
        let checkOut = '';

        const periodRegex = new RegExp(
            `(?:Staying period|Stay dates|Periode menginap)[\\s:]*(${MONTH_NAME_PATTERN}\\s+\\d{1,2},?\\s*\\d{4}|\\d{1,2}\\s+${MONTH_NAME_PATTERN}\\s+\\d{4})\\s*(?:–|-|to)\\s*(${MONTH_NAME_PATTERN}\\s+\\d{1,2},?\\s*\\d{4}|\\d{1,2}\\s+${MONTH_NAME_PATTERN}\\s+\\d{4})`,
            'i'
        );
        const periodMatch = combined.match(periodRegex);

        if (periodMatch) {
            checkIn = parseDateToISO(periodMatch[1], emailYear, msgDate);
            checkOut = parseDateToISO(periodMatch[2], emailYear, msgDate);
        }

        if (!checkIn || !checkOut) return null;

        let guestName = 'Trip.com Guest';
        const guestMatch = combined.match(
            /(?:Guest Name|Nama Tamu)[\s:]*([A-Za-z/.\s]+?)(?=\s*(?:Room Type|Tipe Kamar|Bed type|Staying period|Periode|\n|\r|<|$))/i
        );

        if (guestMatch && guestMatch[1]) {
            let rawName = guestMatch[1].replace(/\b(Mr|Mrs|Ms|Mstr|Tuan|Nyonya)\b\.?/gi, '').trim();
            if (rawName.includes('/')) rawName = rawName.replace(/\//g, ' ').trim();
            guestName = rawName
                .toLowerCase()
                .replace(/\b\w/g, (c) => c.toUpperCase())
                .trim();
        }

        let payout = 0;
        const rateMatch =
            combined.match(/Your\s*payout[^0-9\n\r]*([0-9.,]+)/i) ||
            combined.match(/Final room rate[^0-9\n\r]*([0-9.,]+)/i);
        if (rateMatch) payout = parseCurrencyNumber(rateMatch[1]);

        const propertyId = resolvePropertyId(combined);

        return {
            propertyId,
            bookingId,
            listing: 'Trip.com',
            guestName,
            checkIn,
            checkOut,
            nights: calculateNights(checkIn, checkOut),
            payout,
            notes: 'Imported from Trip.com Email',
        };
    } catch (err) {
        return null;
    }
}

// ============================================================================
// 6. TWO-WAY GOOGLE CALENDAR, SHEET SYNC & CHRONOLOGICAL SORT
// ============================================================================
function blockCalendarDates(booking) {
    try {
        const propConfig = CONFIG.PROPERTIES[booking.propertyId] || CONFIG.PROPERTIES.piyungan;
        const cal =
            CalendarApp.getCalendarById(propConfig.calendarId) || CalendarApp.getDefaultCalendar();
        if (!cal) return '';

        const start = parseSheetDate(booking.checkIn);
        let end = parseSheetDate(booking.checkOut);
        if (!start || !end) return '';

        if (start.getTime() === end.getTime()) {
            end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
        }

        const title = `[PENDING] ${booking.listing} - ${booking.guestName}`;
        const event = cal.createAllDayEvent(title, start, end, {
            description: `Pending review in Staging Inbox. Booking ID: ${booking.bookingId}`,
        });

        let rawId = event.getId();
        if (rawId.includes('@')) rawId = rawId.split('@')[0];
        if (rawId.includes(':')) rawId = rawId.split(':')[0];
        return rawId;
    } catch (err) {
        return '';
    }
}

function isSheetSorted(values) {
    let prevIn = '';
    let prevOut = '';

    for (let i = 0; i < values.length; i++) {
        const row = values[i];
        const checkIn = normalizeDateStr(row[3]);
        const checkOut = normalizeDateStr(row[4]);
        if (!checkIn) continue;

        if (prevIn && (checkIn < prevIn || (checkIn === prevIn && checkOut < prevOut))) {
            return false;
        }

        prevIn = checkIn;
        prevOut = checkOut;
    }

    return true;
}

function sortPropertySheet(sheet, preloadedValues) {
    if (!sheet) return false;
    const lastRow = sheet.getLastRow();
    if (lastRow <= 2) return false;

    const lastCol = Math.max(sheet.getLastColumn(), 12);
    const dataRange = sheet.getRange(2, 1, lastRow - 1, lastCol);
    const values = preloadedValues || dataRange.getValues();

    if (isSheetSorted(values)) return false;

    dataRange.sort([
        { column: 4, ascending: true },
        { column: 5, ascending: true },
    ]);

    console.log(`Sorted "${sheet.getName()}" chronologically by check-in date.`);
    return true;
}

function sortAllConfiguredSheets() {
    Object.keys(CONFIG.PROPERTIES).forEach(function (propKey) {
        const prop = CONFIG.PROPERTIES[propKey];
        if (!prop.sheets || !prop.sheets.length) return;

        prop.sheets.forEach(function (sheetObj) {
            if (!sheetObj.id) return;
            try {
                const ss = SpreadsheetApp.openById(sheetObj.id);
                const sheet = sheetObj.sheetName
                    ? ss.getSheetByName(sheetObj.sheetName)
                    : ss.getSheets()[0];
                if (sheet) sortPropertySheet(sheet);
            } catch (err) {
                console.warn(`Could not sort sheet ${sheetObj.id}: ${err.toString()}`);
            }
        });
    });
}

function syncManualSheetBookingsToCalendar() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    Object.keys(CONFIG.PROPERTIES).forEach(function (propKey) {
        const prop = CONFIG.PROPERTIES[propKey];
        if (!prop.sheets || !prop.sheets.length || !prop.calendarId) return;

        prop.sheets.forEach(function (sheetObj) {
            const sheetId = sheetObj.id;
            if (!sheetId || sheetId.includes('YOUR_')) return;

            try {
                const ss = SpreadsheetApp.openById(sheetId);
                const sheet = sheetObj.sheetName
                    ? ss.getSheetByName(sheetObj.sheetName)
                    : ss.getSheets()[0];
                const calendar = CalendarApp.getCalendarById(prop.calendarId);

                if (!sheet || !calendar) return;

                const lastRow = sheet.getLastRow();
                if (lastRow < 2) return;

                const dataRange = sheet.getRange(2, 1, lastRow - 1, 12);
                const values = dataRange.getValues();

                for (let i = values.length - 1; i >= 0; i--) {
                    const row = values[i];
                    const rowNumber = i + 2;

                    let bookingId = String(row[0] || '').trim();
                    const listing = String(row[1] || 'Direct').trim();
                    const guestName = String(row[2] || 'Guest').trim();
                    const checkInRaw = row[3];
                    const checkOutRaw = row[4];
                    const status = String(row[8] || '')
                        .trim()
                        .toLowerCase();
                    let payout = Number(row[6]) || 0;
                    let notes = String(row[9] || '').trim();
                    const calEventId = String(row[10] || '').trim();
                    let doorCode = String(row[11] || '')
                        .trim()
                        .replace(/^'+/, '');

                    const isBlocked =
                        status === 'unavailable' || listing.toLowerCase() === 'unavailable';

                    // Case 1: Cancelled
                    if (status === 'cancelled' || status === 'delete') {
                        if (calEventId) {
                            try {
                                const cleanId = calEventId.split('@')[0];
                                const existingEvent =
                                    calendar.getEventById(cleanId) ||
                                    calendar.getEventById(calEventId);
                                if (existingEvent) existingEvent.deleteEvent();
                            } catch (e) {
                                console.warn('Could not delete calendar event:', e);
                            }
                        }
                        sheet.deleteRow(rowNumber);
                        values.splice(i, 1);
                        console.log(`Cancelled & deleted row ${rowNumber} (${guestName})`);
                        continue;
                    }

                    const startDate = parseSheetDate(checkInRaw);
                    let endDate = parseSheetDate(checkOutRaw);
                    if (!startDate || !endDate) continue;

                    if (startDate.getTime() === endDate.getTime()) {
                        endDate = new Date(
                            startDate.getFullYear(),
                            startDate.getMonth(),
                            startDate.getDate() + 1
                        );
                    }

                    // Auto-fill ID first so doorCode hashes the resolved bookingId
                    if (!bookingId) {
                        const inStr = Utilities.formatDate(startDate, 'GMT+0700', 'yyyy-MM-dd');
                        const outStr = Utilities.formatDate(endDate, 'GMT+0700', 'yyyy-MM-dd');

                        bookingId = isBlocked
                            ? 'UNAVAILABLE-' + inStr + '_' + outStr
                            : 'DIRECT-' + inStr + '_' + outStr;

                        sheet.getRange(rowNumber, 1).setValue(bookingId);
                        values[i][0] = bookingId;
                    }

                    // Auto-deduct Booking.com 19.2% if entered as gross
                    const isAlreadyDeducted =
                        /\[Gross:.*?BDC\]/i.test(notes) || notes.includes('-19.2% BDC');

                    if (
                        listing.toLowerCase() === 'booking.com' &&
                        payout > 0 &&
                        !isAlreadyDeducted
                    ) {
                        const commissionPct = CONFIG.BOOKING_COM_COMMISSION_PCT || 19.2;
                        const netAmount = Math.round(payout * (1 - commissionPct / 100));
                        const formattedGross = 'Rp ' + Math.round(payout).toLocaleString('id-ID');

                        notes =
                            `[Gross: ${formattedGross} | -${commissionPct}% BDC] ${notes}`.trim();

                        sheet.getRange(rowNumber, 7).setValue(netAmount);
                        sheet.getRange(rowNumber, 10).setValue(notes);
                        values[i][6] = netAmount;
                        values[i][9] = notes;
                        payout = netAmount;
                    }

                    // Auto-calculate 15% Owner Payout (Column H / 8)
                    const ownerPct = CONFIG.OWNER_PAYOUT_PCT || 15;
                    const expectedOwnerPayout =
                        !isBlocked && payout > 0 ? Math.round(payout * (ownerPct / 100)) : '';
                    const currentOwnerPayout =
                        row[7] === '' || row[7] === null || row[7] === undefined
                            ? ''
                            : Number(row[7]);

                    if (currentOwnerPayout !== expectedOwnerPayout) {
                        sheet.getRange(rowNumber, 8).setValue(expectedOwnerPayout);
                        values[i][7] = expectedOwnerPayout;
                    }

                    // Backfill doorCode (Column L / 12)
                    if ((!doorCode || /\D/.test(doorCode)) && !isBlocked) {
                        const digits = String(bookingId).replace(/\D/g, '');
                        const isWhatsappOrPrefixed =
                            listing.toLowerCase() === 'whatsapp' ||
                            /^(?:MH[A-Z]-|DIRECT-)/i.test(bookingId) ||
                            digits.indexOf('00') === 0;

                        if (!isWhatsappOrPrefixed && digits.length >= 4) {
                            doorCode = digits.slice(-4);
                        } else {
                            doorCode = String(Math.floor(1000 + Math.random() * 9000));
                        }
                        sheet.getRange(rowNumber, 12).setValue("'" + doorCode);
                        values[i][11] = "'" + doorCode;
                    }

                    // Auto-calculate Total Nights (Column F / 6)
                    const calculatedNights = Math.max(
                        1,
                        Math.round((endDate.getTime() - startDate.getTime()) / 86400000)
                    );
                    if ((Number(row[5]) || 0) !== calculatedNights) {
                        sheet.getRange(rowNumber, 6).setValue(calculatedNights);
                        values[i][5] = calculatedNights;
                    }

                    const summary = isBlocked
                        ? notes || 'Unavailable'
                        : listing + ' - ' + guestName;
                    const desc = isBlocked
                        ? 'Unit blocked for maintenance / private use.\nRef: ' + bookingId
                        : 'Reservation for ' +
                          guestName +
                          ' via ' +
                          listing +
                          '.\nRef: ' +
                          bookingId;

                    if (!calEventId && status !== 'cancelled') {
                        const newEvent = calendar.createAllDayEvent(summary, startDate, endDate, {
                            description: desc,
                        });

                        const newCalId = newEvent.getId().split('@')[0];
                        sheet.getRange(rowNumber, 11).setValue(newCalId);
                        values[i][10] = newCalId;
                        console.log(`Created calendar event for ${guestName} on row ${rowNumber}`);
                        continue;
                    }

                    if (calEventId && endDate >= today) {
                        try {
                            const targetEventId = calEventId.split('@')[0];
                            const event =
                                calendar.getEventById(targetEventId) ||
                                calendar.getEventById(calEventId);

                            if (event) {
                                const currentStart = event.getAllDayStartDate();
                                const currentEnd = event.getAllDayEndDate();
                                const datesChanged =
                                    !isSameDay(currentStart, startDate) ||
                                    !isSameDay(currentEnd, endDate);
                                const titleChanged = event.getTitle() !== summary;

                                if (datesChanged || titleChanged) {
                                    if (datesChanged) event.setAllDayDates(startDate, endDate);
                                    event.setTitle(summary);
                                    event.setDescription(desc);
                                    console.log(
                                        `Updated calendar event on row ${rowNumber} (${guestName})`
                                    );
                                }
                            } else {
                                const recreated = calendar.createAllDayEvent(
                                    summary,
                                    startDate,
                                    endDate,
                                    {
                                        description: desc,
                                    }
                                );
                                const recreatedId = recreated.getId().split('@')[0];
                                sheet.getRange(rowNumber, 11).setValue(recreatedId);
                                values[i][10] = recreatedId;
                                console.log(`Recreated missing event for row ${rowNumber}`);
                            }
                        } catch (err) {
                            console.warn(`Error updating event on row ${rowNumber}:`, err);
                        }
                    }
                }

                if (allCalendarEventsGenerated) {
                    sortPropertySheet(sheet, values);
                } else {
                    console.log(
                        `Skipped sorting "${sheet.getName()}": pending calendarEventId generation.`
                    );
                }

                const allCalendarEventsGenerated = values.every(function (r) {
                    const st = String(r[8] || '')
                        .trim()
                        .toLowerCase();
                    if (st === 'cancelled' || st === 'delete') return true;
                    const hasDates = r[3] && r[4];
                    if (!hasDates) return true;
                    const cId = String(r[10] || '').trim();
                    return cId.length > 0;
                });

                if (allCalendarEventsGenerated) {
                    sortPropertySheet(sheet);
                } else {
                    console.log(
                        `Skipped sorting "${sheet.getName()}": pending calendarEventId generation.`
                    );
                }
            } catch (err) {
                console.error(`Error syncing sheet ${sheetObj.id}:`, err);
            }
        });
    });
}

function processStagingDecisions(options) {
    if (!CONFIG.STAGING_SHEET_ID) return 0;
    const skipSort = Boolean(options && options.skipSort);

    let stagingSs;
    try {
        stagingSs = SpreadsheetApp.openById(CONFIG.STAGING_SHEET_ID);
    } catch (err) {
        console.error('Could not open staging sheet:', err);
        return 0;
    }

    const stagingSheet = stagingSs.getSheets()[0];
    if (!stagingSheet) return 0;

    const lastRow = stagingSheet.getLastRow();
    if (lastRow < 2) return 0;

    const values = stagingSheet.getRange(2, 1, lastRow - 1, 12).getValues();
    const modifiedSheets = new Map();
    const existingIdsBySheet = new Map();
    let processedCount = 0;

    function getSheetExistingIds(sheetId, targetSheet) {
        if (existingIdsBySheet.has(sheetId)) {
            return existingIdsBySheet.get(sheetId);
        }
        const ids = new Set();
        const tLastRow = targetSheet.getLastRow();
        if (tLastRow > 1) {
            const colA = targetSheet.getRange(2, 1, tLastRow - 1, 1).getValues();
            for (let k = 0; k < colA.length; k++) {
                const existingId = String(colA[k][0] || '')
                    .trim()
                    .replace(/^'+/, '');
                if (existingId) ids.add(existingId);
            }
        }
        existingIdsBySheet.set(sheetId, ids);
        return ids;
    }

    for (let i = values.length - 1; i >= 0; i--) {
        const row = values[i];
        const rowNumber = i + 2;

        const propertyId = String(row[1] || 'piyungan')
            .trim()
            .toLowerCase();
        const bookingId = String(row[2] || '')
            .trim()
            .replace(/^'+/, '');
        const listing = String(row[3] || 'Direct').trim();
        const guestName = String(row[4] || 'Guest').trim();
        const checkInRaw = row[5];
        const checkOutRaw = row[6];
        let payout = Number(row[8]) || 0;
        const statusRaw = String(row[9] || '')
            .trim()
            .toLowerCase();
        let notes = String(row[10] || '').trim();
        let calEventId = String(row[11] || '').trim();

        const isApproved = statusRaw === 'approved' || statusRaw === 'approve';
        const isRejected =
            statusRaw === 'rejected' ||
            statusRaw === 'reject' ||
            statusRaw === 'delete' ||
            statusRaw === 'cancelled' ||
            statusRaw === 'cancel';

        if (!isApproved && !isRejected) continue;

        const prop = CONFIG.PROPERTIES[propertyId];

        if (isRejected) {
            if (calEventId && prop && prop.calendarId) {
                try {
                    const calendar = CalendarApp.getCalendarById(prop.calendarId);
                    if (calendar) {
                        const cleanCalId = calEventId.split('@')[0];
                        const existingEvent =
                            calendar.getEventById(cleanCalId) || calendar.getEventById(calEventId);
                        if (existingEvent) existingEvent.deleteEvent();
                    }
                } catch (err) {
                    console.warn(
                        `Could not delete calendar event for rejected staging row ${rowNumber}:`,
                        err
                    );
                }
            }

            if (bookingId) {
                archiveEmailByBookingId(bookingId, 'Reservation');
            }
            stagingSheet.deleteRow(rowNumber);
            processedCount++;
            console.log(`Staging REJECTED row ${rowNumber}: ${bookingId} (${guestName})`);
            continue;
        }

        if (!prop || !prop.sheets || !prop.sheets.length) {
            console.warn(`Staging row ${rowNumber}: unknown property "${propertyId}", skipped.`);
            continue;
        }

        const startDate = parseSheetDate(checkInRaw);
        let endDate = parseSheetDate(checkOutRaw);
        if (!startDate || !endDate) {
            console.warn(`Staging row ${rowNumber}: invalid dates for ${bookingId}, skipped.`);
            continue;
        }

        if (startDate.getTime() === endDate.getTime()) {
            endDate = new Date(
                startDate.getFullYear(),
                startDate.getMonth(),
                startDate.getDate() + 1
            );
        }

        const checkInStr = Utilities.formatDate(startDate, 'GMT+0700', 'yyyy-MM-dd');
        const checkOutStr = Utilities.formatDate(endDate, 'GMT+0700', 'yyyy-MM-dd');
        const checkInYear = startDate.getFullYear();

        const targetSheetObj =
            prop.sheets.find(function (s) {
                return s.year === checkInYear && s.id && !s.id.includes('YOUR_');
            }) ||
            prop.sheets.find(function (s) {
                return s.id && !s.id.includes('YOUR_');
            });

        if (!targetSheetObj) {
            console.warn(
                `Staging row ${rowNumber}: no configured sheet for "${propertyId}" (${checkInYear}).`
            );
            continue;
        }

        try {
            const targetSs = SpreadsheetApp.openById(targetSheetObj.id);
            const targetSheet = targetSheetObj.sheetName
                ? targetSs.getSheetByName(targetSheetObj.sheetName)
                : targetSs.getSheets()[0];

            if (!targetSheet) {
                console.warn(`Staging row ${rowNumber}: target sheet tab not found.`);
                continue;
            }

            const isBlocked = listing.toLowerCase() === 'unavailable';
            const finalBookingId =
                bookingId ||
                (isBlocked
                    ? 'UNAVAILABLE-' + checkInStr + '_' + checkOutStr
                    : 'DIRECT-' + checkInStr + '_' + checkOutStr);
            const existingIds = getSheetExistingIds(targetSheetObj.id, targetSheet);

            if (existingIds.has(finalBookingId)) {
                console.log(
                    `Staging row ${rowNumber}: ${finalBookingId} already exists in "${targetSheet.getName()}", cleaning staging row.`
                );
                archiveEmailByBookingId(finalBookingId, 'Reservation');
                stagingSheet.deleteRow(rowNumber);
                processedCount++;
                continue;
            }

            const isAlreadyDeducted =
                /\[Gross:.*?BDC\]/i.test(notes) || notes.includes('-19.2% BDC');
            if (listing.toLowerCase() === 'booking.com' && payout > 0 && !isAlreadyDeducted) {
                const commissionPct = CONFIG.BOOKING_COM_COMMISSION_PCT || 19.2;
                const netAmount = Math.round(payout * (1 - commissionPct / 100));
                const formattedGross = 'Rp ' + Math.round(payout).toLocaleString('id-ID');
                notes = `[Gross: ${formattedGross} | -${commissionPct}% BDC] ${notes}`.trim();
                payout = netAmount;
            }

            const ownerPct = CONFIG.OWNER_PAYOUT_PCT || 15;
            const ownerPayout =
                !isBlocked && payout > 0 ? Math.round(payout * (ownerPct / 100)) : '';
            const nights = Math.max(
                1,
                Math.round((endDate.getTime() - startDate.getTime()) / 86400000)
            );

            let doorCode = '';
            if (!isBlocked) {
                const digits = String(finalBookingId).replace(/\D/g, '');
                const isWhatsappOrPrefixed =
                    listing.toLowerCase() === 'whatsapp' ||
                    /^(?:MH[A-Z]-|DIRECT-)/i.test(finalBookingId) ||
                    digits.indexOf('00') === 0;
                doorCode =
                    !isWhatsappOrPrefixed && digits.length >= 4
                        ? digits.slice(-4)
                        : String(Math.floor(1000 + Math.random() * 9000));
            }

            if (prop.calendarId) {
                try {
                    const calendar = CalendarApp.getCalendarById(prop.calendarId);
                    if (calendar) {
                        const summary = isBlocked
                            ? notes || 'Unavailable'
                            : listing + ' - ' + guestName;
                        const desc = isBlocked
                            ? 'Unit blocked for maintenance / private use.\nRef: ' + finalBookingId
                            : 'Reservation for ' +
                              guestName +
                              ' via ' +
                              listing +
                              '.\nRef: ' +
                              finalBookingId;

                        let event = null;
                        if (calEventId) {
                            const cleanCalId = calEventId.split('@')[0];
                            event =
                                calendar.getEventById(cleanCalId) ||
                                calendar.getEventById(calEventId);
                        }

                        if (event) {
                            event.setAllDayDates(startDate, endDate);
                            event.setTitle(summary);
                            event.setDescription(desc);
                            calEventId = event.getId().split('@')[0];
                        } else if (!calEventId) {
                            const created = calendar.createAllDayEvent(
                                summary,
                                startDate,
                                endDate,
                                { description: desc }
                            );
                            calEventId = created.getId().split('@')[0];
                        }
                    }
                } catch (err) {
                    console.warn(
                        `Could not confirm calendar event for staging row ${rowNumber}:`,
                        err
                    );
                }
            }

            const safeBookingId = "'" + finalBookingId.replace(/^'+/, '');
            const safeDoorCode = doorCode ? "'" + doorCode : '';

            targetSheet.appendRow([
                safeBookingId,
                listing,
                guestName,
                checkInStr,
                checkOutStr,
                nights,
                payout,
                ownerPayout,
                isBlocked ? 'Unavailable' : 'Booked',
                notes,
                calEventId || '',
                safeDoorCode,
            ]);

            existingIds.add(finalBookingId);
            modifiedSheets.set(targetSheetObj.id, targetSheet);
            archiveEmailByBookingId(finalBookingId, 'Reservation');
            stagingSheet.deleteRow(rowNumber);
            processedCount++;

            console.log(
                `Staging APPROVED row ${rowNumber}: ${finalBookingId} (${guestName}) -> "${targetSheet.getName()}"`
            );
        } catch (err) {
            console.error(`Failed approving staging row ${rowNumber} (${bookingId}):`, err);
        }
    }

    if (!skipSort) {
        modifiedSheets.forEach(function (sheet) {
            sortPropertySheet(sheet);
        });
    }
    if (processedCount > 0) {
        console.log(`Processed ${processedCount} staging decision(s).`);
    }
    return processedCount;
}
// ============================================================================
// 7. UTILITIES
// ============================================================================
function onOpen() {
    SpreadsheetApp.getUi()
        .createMenu('Mai House Jogja')
        .addItem('Sort Bookings Chronologically', 'sortAllConfiguredSheets')
        .addItem('Sync Calendar & Door Codes', 'syncManualSheetBookingsToCalendar')
        .addItem('Process Staging Decisions', 'processStagingDecisions')
        .addToUi();
}

function archiveEmailByBookingId(bookingId, labelName) {
    try {
        const cleanId = String(bookingId).replace(/^'+/, '').trim();
        if (!cleanId) return false;

        const threads = GmailApp.search(cleanId, 0, 3);
        if (threads.length === 0) return false;

        const label = GmailApp.getUserLabelByName(labelName) || GmailApp.createLabel(labelName);
        for (let i = 0; i < threads.length; i++) {
            threads[i].addLabel(label);
            threads[i].moveToArchive();
        }
        return true;
    } catch (err) {
        return false;
    }
}

function resolvePropertyId(text) {
    const t = (text || '').toLowerCase();
    if (t.includes('wonosari')) return 'wonosari';
    if (t.includes('banguntapan')) return 'banguntapan';
    if (t.includes('nusa dua') || t.includes('bali')) return 'nusadua';
    return 'piyungan';
}

function parseDateToISO(raw, fallbackYear, referenceDate) {
    if (!raw) return '';

    const rawStr = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(rawStr)) {
        return rawStr.slice(0, 10);
    }

    const refDate = referenceDate instanceof Date ? referenceDate : new Date();
    const defYear = Number(fallbackYear) || refDate.getFullYear();

    const clean = rawStr
        .replace(
            /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Sen|Sel|Rab|Kam|Jum|Sab|Min|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)[,\s]*/i,
            ''
        )
        .replace(/[.,]/g, ' ')
        .trim();

    const parts = clean.split(/\s+/);

    if (parts.length >= 2) {
        let day = parts[0];
        let month = parts[1];
        const hasExplicitYear = Boolean(parts[2] && /^\d{4}$/.test(parts[2]));
        let year = hasExplicitYear ? Number(parts[2]) : defYear;

        if (isNaN(Number(parts[0])) && !isNaN(Number(parts[1]))) {
            month = parts[0];
            day = parts[1];
        }

        const mm = MONTH_MAP[String(month || '').toLowerCase()];
        const dayNum = Number(day);
        if (!mm || isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
            return '';
        }

        const dd = ('0' + dayNum).slice(-2);

        if (!hasExplicitYear) {
            const emailMonth = refDate.getMonth() + 1;
            const stayMonth = Number(mm);
            if (stayMonth < emailMonth) {
                year = refDate.getFullYear() + 1;
            }
        }

        return `${year}-${mm}-${dd}`;
    }
    return '';
}

function parseCurrencyNumber(str) {
    if (!str) return 0;
    let clean = str.replace(/[^\d.,]/g, '').trim();
    if (/\.\d{2}$/.test(clean)) clean = clean.slice(0, -3);
    clean = clean.replace(/[,.]/g, '');
    const num = Number(clean);
    return isNaN(num) ? 0 : num;
}

function normalizeDateStr(raw) {
    if (!raw) return '';
    if (raw instanceof Date && !isNaN(raw.getTime())) {
        const y = raw.getFullYear();
        const m = ('0' + (raw.getMonth() + 1)).slice(-2);
        const d = ('0' + raw.getDate()).slice(-2);
        return `${y}-${m}-${d}`;
    }
    const str = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
    return parseDateToISO(str);
}

function parseSheetDate(val) {
    if (!val) return null;
    if (val instanceof Date && !isNaN(val.getTime())) {
        return new Date(val.getFullYear(), val.getMonth(), val.getDate());
    }
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        const parts = str.slice(0, 10).split('-');
        return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    }
    return null;
}

function isSameDay(d1, d2) {
    if (!d1 || !d2) return false;
    return (
        d1.getFullYear() === d2.getFullYear() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getDate() === d2.getDate()
    );
}

function calculateNights(checkIn, checkOut) {
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    const diff = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
}

function getExistingBookingIds(stagingSheet) {
    const ids = new Set();

    const stagingLastRow = stagingSheet.getLastRow();
    if (stagingLastRow > 1) {
        const stagingIds = stagingSheet.getRange(2, 3, stagingLastRow - 1, 1).getValues();
        for (let i = 0; i < stagingIds.length; i++) {
            const bId = String(stagingIds[i][0] || '')
                .trim()
                .replace(/^'+/, '');
            if (bId) ids.add(bId);
        }
    }

    Object.keys(CONFIG.PROPERTIES).forEach(function (propKey) {
        const prop = CONFIG.PROPERTIES[propKey];
        if (!prop.sheets || !prop.sheets.length) return;

        prop.sheets.forEach(function (sheetObj) {
            if (!sheetObj.id || sheetObj.id.includes('YOUR_')) return;
            try {
                const ss = SpreadsheetApp.openById(sheetObj.id);
                const sheet = sheetObj.sheetName
                    ? ss.getSheetByName(sheetObj.sheetName)
                    : ss.getSheets()[0];
                const lastRow = sheet ? sheet.getLastRow() : 0;
                if (lastRow <= 1) return;

                const colA = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
                for (let r = 0; r < colA.length; r++) {
                    const bId = String(colA[r][0] || '')
                        .trim()
                        .replace(/^'+/, '');
                    if (bId) ids.add(bId);
                }
            } catch (err) {
                console.warn(`Could not read existing IDs from ${sheetObj.id}: ${err.toString()}`);
            }
        });
    });

    return ids;
}

function install5MinuteTrigger() {
    const triggers = ScriptApp.getProjectTriggers();
    triggers.forEach((t) => {
        if (t.getHandlerFunction() === 'processOtaEmails') ScriptApp.deleteTrigger(t);
    });

    ScriptApp.newTrigger('processOtaEmails').timeBased().everyMinutes(5).create();

    console.log('Master 5-minute trigger installed.');
}

function extractTextFromPdfAttachments(msg) {
    if (!msg || typeof msg.getAttachments !== 'function') return '';
    if (typeof Drive === 'undefined' || !Drive.Files || typeof Drive.Files.create !== 'function') {
        console.warn('Drive API v3 service is not enabled — skipping PDF extraction.');
        return '';
    }

    const attachments = msg.getAttachments({
        includeInlineImages: false,
        includeAttachments: true,
    });
    const textChunks = [];

    for (let i = 0; i < attachments.length; i++) {
        const attachment = attachments[i];
        const contentType = String(attachment.getContentType() || '').toLowerCase();
        const fileName = String(attachment.getName() || '').toLowerCase();
        const isPdf = contentType === 'application/pdf' || fileName.endsWith('.pdf');
        if (!isPdf) continue;

        let tempDocId = '';
        try {
            const tempFile = Drive.Files.create(
                {
                    name: 'TMP_TICKET_PARSE_' + Utilities.getUuid().slice(0, 8),
                    mimeType: 'application/vnd.google-apps.document',
                },
                attachment.copyBlob(),
                { fields: 'id' }
            );
            tempDocId = tempFile && tempFile.id ? tempFile.id : '';
            if (!tempDocId) continue;

            const docText = DocumentApp.openById(tempDocId).getBody().getText() || '';
            if (docText.trim()) {
                textChunks.push(docText);
            }
        } catch (err) {
            console.warn(`Failed to extract text from PDF "${attachment.getName()}":`, err);
        } finally {
            if (tempDocId) {
                try {
                    Drive.Files.remove(tempDocId);
                } catch (removeErr) {
                    console.warn(`Failed to remove temp doc ${tempDocId}:`, removeErr);
                }
            }
        }
    }

    return textChunks.join('\n');
}

function testLatestTiketPdfText() {
    const threads = GmailApp.search('from:tiket.com has:attachment filename:pdf', 0, 1);
    if (!threads.length) {
        console.log('No Tiket PDF emails found.');
        return;
    }
    const msgs = threads[0].getMessages();
    const latest = msgs[msgs.length - 1];

    //console.log(extractTextFromPdfAttachments(latest));

    const pdfText = extractTextFromPdfAttachments(latest).replace(/[ \t]+/g, ' ');
    if (pdfText) {
        const pdfPayoutMatch =
            pdfText.match(
                /(?:Total\s*(?:Nett?o?|Payout|Amount|Pembayaran|Transfer)|Net\s*(?:Amount|Rate|Total|Payout)|Harga\s*Bersih|Grand\s*Total)[\s\S]{0,40}?(?:IDR|Rp\.?)\s*([0-9.,]+)/i
            ) || pdfText.match(/(?:IDR|Rp\.?)\s*([0-9.]+)/i);

        console.log(parseCurrencyNumber(pdfPayoutMatch[1]));
    }
}

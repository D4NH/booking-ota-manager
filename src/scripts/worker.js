/**
 * Cloudflare Worker: mhj-calendar-proxy
 * High-Speed Edge Proxy with SWR Caching, On-Demand Purge & Brand Buyback Gold Feed
 */

const VALID_PROPERTIES = new Set(['piyungan', 'wonosari', 'banguntapan', 'nusadua']);

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
};

const BROWSER_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
};

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);

        // CORS Preflight
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS_HEADERS });
        }

        // Fast-exit common crawler paths before hitting upstream quota
        if (url.pathname === '/robots.txt') {
            return new Response('User-agent: *\nDisallow: /\n', {
                status: 200,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            });
        }
        if (url.pathname === '/favicon.ico') {
            return new Response(null, { status: 204 });
        }

        // Health / Index Route
        if (url.pathname === '/') {
            return jsonResponse({
                status: 'online',
                service: 'Mai House Jogja Calendar & Gold Proxy',
                calendarEndpoints: Array.from(VALID_PROPERTIES).map((id) => `/${id}.ics`),
                goldPriceApi: '/api/gold-price',
                timestamp: new Date().toISOString(),
            });
        }

        //  Cache Purge Route
        if (url.pathname === '/api/purge') {
            if (!isAuthorized(request, url, env)) {
                return jsonResponse({ error: 'Unauthorized' }, 401);
            }
            return handleCachePurge(url);
        }

        // Live UBS & Semar Buyback Gold Price
        if (url.pathname === '/api/gold-price') {
            return handleGoldPrice(request, url, ctx);
        }

        // Debug Diagnostics
        if (url.pathname === '/debug') {
            if (!isAuthorized(request, url, env)) {
                return jsonResponse({ error: 'Unauthorized' }, 401);
            }
            return handleDebug(env, url);
        }

        // Calendar Routes
        const match = url.pathname.match(/^\/([a-z0-9_]+?)(?:-([a-z0-9_]+))?(?:\.ics)?$/i);
        if (match) {
            const propertyId = match[1].toLowerCase();
            const channel = (match[2] || url.searchParams.get('channel') || '').toLowerCase();

            if (VALID_PROPERTIES.has(propertyId)) {
                return handleIcal(request, propertyId, channel, env, url, ctx);
            }
        }

        return jsonResponse({ error: 'Not Found' }, 404);
    },
};

function isAuthorized(request, url, env) {
    const expectedSecret = env?.SYNC_SECRET;
    if (!expectedSecret) return false;

    const rawAuth = request.headers.get('Authorization') || '';
    const bearerToken = rawAuth.replace(/^Bearer\s+/i, '').trim();
    const queryToken = url.searchParams.get('token') || '';

    return queryToken === expectedSecret || bearerToken === expectedSecret;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data, null, 2), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...CORS_HEADERS,
            ...extraHeaders,
        },
    });
}

async function fetchWithTimeout(targetUrl, options = {}, timeoutMs = 5000) {
    return fetch(targetUrl, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
    });
}

async function handleIcal(request, propertyId, channel, env, url, ctx) {
    const cache = caches.default;
    const canonicalUrl = new URL(url.pathname, url.origin);
    if (channel && !url.pathname.includes(`-${channel}`)) {
        canonicalUrl.searchParams.set('channel', channel);
    }
    const cacheKey = new Request(canonicalUrl.toString());

    const forceRefresh =
        url.searchParams.get('refresh') === 'true' || url.searchParams.get('nocache') === '1';

    if (!forceRefresh && request.method === 'GET') {
        const cachedResponse = await cache.match(cacheKey);
        if (cachedResponse) {
            return cachedResponse;
        }
    }

    const baseGoogleUrl =
        env?.[`UPSTREAM_ICAL_${propertyId.toUpperCase()}`] ||
        env?.UPSTREAM_ICAL_MASTER_URL ||
        env?.DEFAULT_GOOGLE_SCRIPT_URL;

    if (!baseGoogleUrl) {
        return new Response(
            'Configuration Error: Missing UPSTREAM_ICAL_MASTER_URL in Worker environment.',
            {
                status: 500,
                headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS },
            }
        );
    }

    const separator = baseGoogleUrl.includes('?') ? '&' : '?';
    let targetUrl = `${baseGoogleUrl}${separator}action=ICAL_EXPORT&property=${encodeURIComponent(propertyId)}`;
    if (channel) {
        targetUrl += `&channel=${encodeURIComponent(channel)}`;
    }

    try {
        const res = await fetchWithTimeout(
            targetUrl,
            {
                method: 'GET',
                redirect: 'follow',
                headers: {
                    'User-Agent': BROWSER_HEADERS['User-Agent'],
                    Accept: 'text/calendar, text/plain, */*',
                },
            },
            10000
        );

        if (!res.ok) {
            return new Response(`Upstream Google Error: HTTP ${res.status}`, {
                status: 502,
                headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS },
            });
        }

        let icsContent = await res.text();
        if (!icsContent.includes('BEGIN:VCALENDAR')) {
            return new Response('Invalid calendar response from Google', {
                status: 502,
                headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS },
            });
        }

        icsContent = icsContent.trim().replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') + '\r\n';

        const response = new Response(icsContent, {
            status: 200,
            headers: {
                'Content-Type': 'text/calendar; charset=utf-8',
                'Cache-Control': 'public, max-age=180, stale-while-revalidate=600',
                'X-Robots-Tag': 'noindex',
                ...CORS_HEADERS,
            },
        });

        // Always update the canonical cache (including after ?refresh=true)
        if (request.method === 'GET' && ctx) {
            ctx.waitUntil(cache.put(cacheKey, response.clone()));
        }

        return response;
    } catch (err) {
        return new Response(`Worker Exception: ${err.message}`, {
            status: 500,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS },
        });
    }
}

/**
 * Purges the Cloudflare Worker cache on demand (supports single property or ?property=all)
 */
async function handleCachePurge(url) {
    const cache = caches.default;
    const requestedProperty = (url.searchParams.get('property') || 'piyungan').toLowerCase();
    const targetProperties =
        requestedProperty === 'all'
            ? Array.from(VALID_PROPERTIES)
            : VALID_PROPERTIES.has(requestedProperty)
              ? [requestedProperty]
              : [];

    const purgeUrls = targetProperties.flatMap((id) => [
        new URL(`/${id}.ics`, url.origin).toString(),
        new URL(`/${id}-airbnb.ics`, url.origin).toString(),
    ]);

    await Promise.all(purgeUrls.map((pUrl) => cache.delete(new Request(pUrl))));

    return jsonResponse({ success: true, purged: purgeUrls });
}

/**
 * Protected Diagnostic Route: /debug?token=<SYNC_SECRET>
 */
async function handleDebug(env, url) {
    const baseGoogleUrl = env?.UPSTREAM_ICAL_MASTER_URL || env?.DEFAULT_GOOGLE_SCRIPT_URL;
    if (!baseGoogleUrl) {
        return jsonResponse(
            { status: 'error', message: 'Missing UPSTREAM_ICAL_MASTER_URL in Worker environment.' },
            500
        );
    }

    const testProperty = (url.searchParams.get('property') || 'piyungan').toLowerCase();
    const testChannel = (url.searchParams.get('channel') || '').toLowerCase();

    const separator = baseGoogleUrl.includes('?') ? '&' : '?';
    let testUrl = `${baseGoogleUrl}${separator}action=ICAL_EXPORT&property=${encodeURIComponent(testProperty)}`;
    if (testChannel) testUrl += `&channel=${encodeURIComponent(testChannel)}`;

    try {
        const start = Date.now();
        const res = await fetchWithTimeout(
            testUrl,
            {
                method: 'GET',
                redirect: 'follow',
                headers: { 'User-Agent': BROWSER_HEADERS['User-Agent'] },
            },
            10000
        );
        const durationMs = Date.now() - start;
        const text = await res.text();
        const sanitizedUrl = testUrl.replace(/\/s\/[a-zA-Z0-9_-]+\//, '/s/[CONFIGURED_SCRIPT_ID]/');

        return jsonResponse({
            status: res.ok ? 'connected' : 'error',
            testedEndpoint: sanitizedUrl,
            googleHttpStatus: res.status,
            durationMs,
            hasVcalendar: text.includes('BEGIN:VCALENDAR'),
            hasStatusConfirmed: text.includes('STATUS:CONFIRMED'),
            hasTranspOpaque: text.includes('TRANSP:OPAQUE'),
            totalLength: text.length,
            previewFirst300Chars: text.slice(0, 300),
        });
    } catch (err) {
        return jsonResponse({ status: 'failed', error: err.message }, 500);
    }
}

async function fetchUbsBuyback() {
    const ubsTable = {};
    let ubsPerGram = 0;

    const ubsRes = await fetchWithTimeout(
        'https://ubslifestyle.com/harga-buyback-hari-ini/',
        { headers: BROWSER_HEADERS },
        5000
    ).catch(() => null);

    if (ubsRes && ubsRes.ok) {
        const html = await ubsRes.text();
        const cleanText = html
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ');
        const rowRegex = /\b(\d+(?:\.\d+)?)\s*Gram\.?\s*Rp\.?\s*([\d.,]+)\s*Rp\.?\s*([\d.,]+)/gi;

        let match;
        while ((match = rowRegex.exec(cleanText)) !== null) {
            const weight = Number(match[1]);
            const buybackTotal = Number(match[3].replace(/[^\d]/g, ''));
            if (weight > 0 && buybackTotal > 0) {
                ubsTable[String(weight)] = buybackTotal;
            }
        }

        if (ubsTable['1'] >= 1500000 && ubsTable['1'] <= 10000000) {
            ubsPerGram = ubsTable['1'];
        } else if (ubsTable['10']) {
            ubsPerGram = Math.round(ubsTable['10'] / 10);
        }
    }

    return { ubsTable, ubsPerGram };
}

async function fetchSemarBuyback() {
    const semarTable = {};
    let semarPerGram = 0;

    const semarUrls = [
        'https://goldprice.semar.co.id/home/multi/smg_press/smg',
        'https://semar.co.id/',
    ];

    for (const sUrl of semarUrls) {
        if (semarPerGram) break;
        const semarRes = await fetchWithTimeout(sUrl, { headers: BROWSER_HEADERS }, 5000).catch(
            () => null
        );
        if (!semarRes || !semarRes.ok) continue;

        const html = await semarRes.text();
        const cleanText = html
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ');
        const semarRowRegex =
            /\b(\d+(?:\.\d+)?)\s*gr(?:am)?\.?\s+(?:Rp\.?\s*)?([\d.,]+)(?:\s+(?:Rp\.?\s*)?([\d.,]+))?(?:\s+(?:Rp\.?\s*)?([\d.,]+))?(?:\s+(?:Rp\.?\s*)?([\d.,]+))?/gi;

        let sMatch;
        while ((sMatch = semarRowRegex.exec(cleanText)) !== null) {
            const weight = Number(sMatch[1]);
            const nums = [sMatch[2], sMatch[3], sMatch[4], sMatch[5]]
                .filter(Boolean)
                .map((n) => Number(n.replace(/[^\d]/g, '')))
                .filter((n) => n >= 1500000 * weight && n <= 10000000 * weight);

            if (weight > 0 && nums.length > 0) {
                semarTable[String(weight)] = nums[nums.length - 1];
            }
        }

        if (semarTable['1'] >= 1500000 && semarTable['1'] <= 10000000) {
            semarPerGram = semarTable['1'];
        }
    }

    return { semarTable, semarPerGram };
}

/**
 * Live UBS & Semar Buyback Gold Price Route
 */
async function handleGoldPrice(request, url, ctx) {
    const forceRefresh = url.searchParams.get('refresh') === 'true';
    const cacheUrl = new URL(url.pathname, url.origin).toString();
    const cacheKey = new Request(cacheUrl);
    const cache = caches.default;

    if (!forceRefresh && request.method === 'GET') {
        const cachedResponse = await cache.match(cacheKey);
        if (cachedResponse) {
            return cachedResponse;
        }
    }

    try {
        const [{ ubsTable, ubsPerGram }, { semarTable, semarPerGram }] = await Promise.all([
            fetchUbsBuyback(),
            fetchSemarBuyback(),
        ]);

        let fallbackBuyback = 0;
        if (!ubsPerGram || !semarPerGram) {
            const fbRes = await fetchWithTimeout(
                'https://logam-mulia-api.iamutaki.workers.dev/api/prices/galeri24',
                {},
                4000
            ).catch(() => null);

            if (fbRes && fbRes.ok) {
                const json = await fbRes.json().catch(() => null);
                if (json && Array.isArray(json.data)) {
                    const item1g = json.data.find(
                        (item) =>
                            (!item.material || /gold|emas/i.test(String(item.material))) &&
                            Number(item.weight) === 1
                    );
                    const candidate = Number(item1g?.buybackPrice ?? item1g?.buyBackPrice ?? 0);
                    if (candidate >= 1500000 && candidate <= 10000000) {
                        fallbackBuyback = candidate;
                    }
                }
            }
        }

        const baseBuyback = ubsPerGram || semarPerGram || fallbackBuyback;
        if (!baseBuyback) {
            throw new Error('Unable to resolve buyback gold rates from UBS, Semar, or fallback.');
        }

        const resolvedUbs = ubsPerGram || baseBuyback;
        const resolvedSemar = semarPerGram || baseBuyback;

        const response = jsonResponse(
            {
                success: true,
                price: resolvedUbs,
                buybackPerGram: {
                    UBS: resolvedUbs,
                    Semar: resolvedSemar,
                    Antam: fallbackBuyback || resolvedUbs,
                },
                tables: {
                    UBS: ubsTable,
                    Semar: semarTable,
                },
                source: 'UBS & Semar Buyback (via MHJ Proxy)',
                updatedAt: new Date().toISOString(),
            },
            200,
            { 'Cache-Control': 'public, max-age=7200, s-maxage=7200' }
        );

        if (request.method === 'GET' && ctx) {
            ctx.waitUntil(cache.put(cacheKey, response.clone()));
        }

        return response;
    } catch (e) {
        return jsonResponse({ success: false, error: String(e) }, 502, {
            'Cache-Control': 'no-store',
        });
    }
}

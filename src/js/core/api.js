// API Client - Centralized API handling with retries and error handling

const Api = (function() {
    const TIMEOUT = 5000;
    const MAX_RETRIES = 2;
    const RETRY_DELAY = 1000;

    function getHost() {
        return window.location.hostname;
    }

    function getBaseUrl() {
        // The page and the API come from the same serverd, so the same origin -
        // whatever port or proxy it was reached through (the stream already does this).
        return window.location.origin;
    }

    async function request(endpoint, options = {}) {
        const {
            method = 'GET',
            body = null,
            timeout = TIMEOUT,
            // A POST that 500s after its side effect must not run twice (ssh_key_set,
            // model select, habit reset); reads are safe to retry.
            retries = method === 'GET' ? MAX_RETRIES : 0
        } = options;

        const url = `${getBaseUrl()}${endpoint}`;

        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const fetchOptions = {
                    method,
                    signal: AbortSignal.timeout(timeout),
                    headers: {}
                };

                if (body) {
                    fetchOptions.headers['Content-Type'] = 'application/json';
                    fetchOptions.body = JSON.stringify(body);
                }

                const response = await fetch(url, fetchOptions);

                if (!response.ok) {
                    const error = await response.text().catch(() => response.statusText);
                    throw new Error(`${response.status}: ${error}`);
                }

                const contentType = response.headers.get('content-type');
                if (contentType?.includes('application/json')) {
                    return await response.json();
                }
                return await response.text();

            } catch (err) {
                const isLastAttempt = attempt === retries;
                const isRetryable = err.name === 'TimeoutError' || err.name === 'TypeError' || err.message.includes('500');

                if (isLastAttempt || !isRetryable) {
                    console.error(`[API] ${method} ${endpoint} failed:`, err.message);
                    throw err;
                }

                console.warn(`[API] ${method} ${endpoint} failed (attempt ${attempt + 1}), retrying...`);
                await new Promise(r => setTimeout(r, RETRY_DELAY * (attempt + 1)));
            }
        }
    }

    // Convenience methods
    function get(endpoint, options = {}) {
        return request(endpoint, { ...options, method: 'GET' });
    }

    function post(endpoint, body, options = {}) {
        return request(endpoint, { ...options, method: 'POST', body });
    }

    // Specific API calls
    async function init() {
        const data = await get('/api/init');
        if (data && data.i18n) applyI18n(data.i18n);
        return data;
    }

    async function getSettings() {
        const data = await get('/api/settings');
        if (data && data.i18n) applyI18n(data.i18n);
        return data;
    }

    async function getParam(key) {
        return get(`/api/settings/params/${key}`);
    }

    async function saveParam(key, value) {
        return post(`/api/settings/params/${key}`, { value });
    }

    async function getModels() {
        return get('/api/models');
    }

    async function selectModel(model) {
        return post('/api/models/select', { selected_model: model });
    }

    async function getFiles(path = '/') {
        return get(`/api/files?path=${encodeURIComponent(path)}`);
    }

    async function callAction(name, payload = {}) {
        return post(`/api/action/${encodeURIComponent(name)}`, payload);
    }

    return {
        getHost,
        getBaseUrl,
        request,
        get,
        post,
        init,
        getSettings,
        getParam,
        saveParam,
        getModels,
        selectModel,
        getFiles,
        callAction,
    };
})();

window.Api = Api;

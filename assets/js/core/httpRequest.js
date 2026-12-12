/* ==================== HTTP REQUEST MODULE ==================== */
/* Safe Module Pattern: Hybrid Function + Object to support both styles */

(function() {
    // 1. Kiểm tra biến global, nếu đã có và hợp lệ thì thôi không khởi tạo lại
    // Skip this check to ensure we overwrite with our Hybrid version if needed
    // if (window.httpRequest && typeof window.httpRequest.get === 'function') { return; }

    // Constants
    const BASE_URL = window.API_BASE_URL || 'http://localhost:8080';

    // State
    let isRefreshing = false;
    let refreshPromise = null;
    const pendingRequests = [];

    // --- Helpers ---
    const getAccessToken = () => localStorage.getItem('accessToken') || localStorage.getItem('access_token');
    const getRefreshToken = () => localStorage.getItem('refreshToken') || localStorage.getItem('refresh_token');
    
    // Decode JWT to inspect roles
    const decodeToken = (token) => {
        try {
            return JSON.parse(atob(token.split('.')[1]));
        } catch (e) {
            return null;
        }
    };

    const saveTokens = (accessToken, refreshToken) => {
        if(accessToken) {
            localStorage.setItem('access_token', accessToken);
            localStorage.setItem('accessToken', accessToken);
        }
        if(refreshToken) {
            localStorage.setItem('refresh_token', refreshToken);
            localStorage.setItem('refreshToken', refreshToken);
        }
    };

    const clearAuth = () => {
        localStorage.removeItem('access_token');
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user_email');
        localStorage.removeItem('userId');
        localStorage.removeItem('username');
        localStorage.removeItem('email');
        localStorage.removeItem('role');
    };

    const redirectToLogin = () => {
        if (window.location.pathname.includes('/auth/')) return;
        clearAuth();
        window.location.href = '/modules/auth/auth.html';
    };

    const queueRequest = () => new Promise(resolve => pendingRequests.push(resolve));

    // --- Refresh Token Logic ---
    const refreshAccessToken = async () => {
        if (isRefreshing && refreshPromise) return refreshPromise;

        isRefreshing = true;
        console.log('🔄 Starting token refresh...');

        refreshPromise = (async () => {
            try {
                const refreshToken = getRefreshToken();
                if (!refreshToken) throw new Error('No refresh token');

                const response = await fetch(`${BASE_URL}/api/auth/refresh-token`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refreshToken })
                });

                if (!response.ok) throw new Error('Refresh failed');

                const result = await response.json();
                console.log('✅ Token refresh success');

                // Handle various response formats
                let newAccessToken = result.payload?.accessToken || result.accessToken || result.data?.accessToken;
                let newRefreshToken = result.payload?.refreshToken || result.refreshToken || result.data?.refreshToken;

                if (newAccessToken) {
                    saveTokens(newAccessToken, newRefreshToken);
                    
                    // Resolve pending requests
                    pendingRequests.forEach(cb => cb(newAccessToken));
                    pendingRequests.length = 0;
                    
                    return newAccessToken;
                }
                throw new Error('Invalid token structure');
            } catch (error) {
                console.error('💥 Refresh failed:', error);
                pendingRequests.forEach(cb => cb(null));
                pendingRequests.length = 0;
                redirectToLogin();
                throw error;
            } finally {
                isRefreshing = false;
                refreshPromise = null;
            }
        })();

        return refreshPromise;
    };

    // --- Core Request Function ---
    const requestCore = async (url, options = {}, isRetry = false) => {
        const headers = {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        };

        if (options.body instanceof FormData) delete headers['Content-Type'];

        const token = getAccessToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;

        try {
            console.log(`📡 ${options.method || 'GET'} ${fullUrl}`);
            const response = await fetch(fullUrl, { ...options, headers });

            // LOGGING ACCESS DENIED DETAILS
            if (!response.ok && (response.status === 403 || response.status === 500)) {
                 const payload = token ? decodeToken(token) : null;
                 console.warn(`⛔ Server Error (${response.status}) at ${url}`);
                 if (payload) {
                     console.warn('🔑 Token Roles:', payload.roles || payload.scope || 'None');
                     console.warn('👤 User ID:', payload.id || payload.sub || 'Unknown');
                 } else {
                     console.warn('🔑 No valid token found');
                 }
            }

            // Retry Logic for 401/403/500
            if ((response.status === 401 || response.status === 403 || response.status === 500) && !isRetry) {
                console.log(`🔒 Auth issue (${response.status}), attempting refresh...`);
                
                if (isRefreshing) {
                    await queueRequest();
                    return requestCore(url, options, true);
                }

                try {
                    await refreshAccessToken();
                    console.log('🔁 Retrying original request...');
                    return requestCore(url, options, true);
                } catch (e) {
                    throw e;
                }
            }

            return response;
        } catch (error) {
            console.error('💥 Network Error:', error);
            throw error;
        }
    };

    // --- Hybrid Implementation ---
    
    // 1. The function (compatible with utils.js style: httpRequest(url))
    const hybridHttpRequest = function(url, options = {}) {
        return requestCore(url, { ...options, method: options.method || 'GET' });
    };

    // 2. The methods (compatible with .get(), .post())
    hybridHttpRequest.get = (url, options = {}) => requestCore(url, { ...options, method: 'GET' });
    hybridHttpRequest.post = (url, body, options = {}) => requestCore(url, { ...options, method: 'POST', body: JSON.stringify(body) });
    hybridHttpRequest.put = (url, body, options = {}) => requestCore(url, { ...options, method: 'PUT', body: JSON.stringify(body) });
    hybridHttpRequest.delete = (url, options = {}) => requestCore(url, { ...options, method: 'DELETE' });
    hybridHttpRequest.patch = (url, body, options = {}) => requestCore(url, { ...options, method: 'PATCH', body: JSON.stringify(body) });
    
    // 3. Helpers
    hybridHttpRequest.getAccessToken = getAccessToken;
    hybridHttpRequest.getRefreshToken = getRefreshToken;
    hybridHttpRequest.saveTokens = saveTokens;
    hybridHttpRequest.clearAuth = clearAuth;
    hybridHttpRequest.redirectToLogin = redirectToLogin;

    // Export
    window.httpRequest = hybridHttpRequest;
    console.log("✅ Module httpRequest (Hybrid Version) loaded.");
})();


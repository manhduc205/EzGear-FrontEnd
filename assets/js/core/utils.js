// ==================== UTILITY FUNCTIONS ====================
// Các hàm tiện ích dùng chung cho toàn bộ ứng dụng

// ==================== COMPONENT LOADER ====================
const ComponentLoader = {
    /**
     * Load HTML content from a file and inject it into a container
     * @param {string} selector - CSS selector of the container element
     * @param {string} path - Path to the HTML file
     * @returns {Promise<void>}
     */
    load: async (selector, path) => {
        try {
            const response = await fetch(path);
            if (!response.ok) throw new Error(`Failed to load component: ${path}`);
            const html = await response.text();
            const element = document.querySelector(selector);
            if (element) {
                element.innerHTML = html;
                // Execute scripts in the loaded content if any
                const scripts = element.querySelectorAll('script');
                Array.from(scripts).forEach(oldScript => { // Fix: Convert NodeList to Array
                    const newScript = document.createElement('script');
                    Array.from(oldScript.attributes).forEach(attr => newScript.setAttribute(attr.name, attr.value));
                    newScript.textContent = oldScript.textContent; // Fix: use textContent instead of innerHTML
                    if (oldScript.parentNode) {
                        oldScript.parentNode.replaceChild(newScript, oldScript);
                    }
                });
            } else {
                console.error(`Element not found: ${selector}`);
            }
        } catch (error) {
            console.error(error);
        }
    }
};

// ==================== TOKEN MANAGEMENT ====================
const TokenHelper = {
  // Lấy access token
  getAccessToken: () => localStorage.getItem('accessToken') || localStorage.getItem('access_token'),
  
  // Lấy refresh token
  getRefreshToken: () => localStorage.getItem('refreshToken') || localStorage.getItem('refresh_token'),
  
  // Lấy user ID
  getUserId: () => localStorage.getItem('userId'),
  
  // Lưu tokens
  saveTokens: (accessToken, refreshToken, userId) => {
    localStorage.setItem('accessToken', accessToken);
    localStorage.setItem('access_token', accessToken);
    localStorage.setItem('refreshToken', refreshToken);
    localStorage.setItem('refresh_token', refreshToken);
    localStorage.setItem('userId', userId);
  },
  
  // Xóa tokens
  clearTokens: () => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('access_token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('userId');
  },
  
  // Kiểm tra đã đăng nhập chưa
  isLoggedIn: () => {
    return !!TokenHelper.getAccessToken();
  },
  
  // Lấy thông tin user từ localStorage
  getUserInfo: () => {
    const userId = localStorage.getItem('userId');
    const username = localStorage.getItem('username');
    const email = localStorage.getItem('email');
    const role = localStorage.getItem('role');
    
    if (userId) {
      return {
        id: parseInt(userId),
        username: username || '',
        email: email || '',
        role: role || ''
      };
    }
    return null;
  },
  
  // Lưu thông tin user
  saveUserInfo: (userId, username, email, role) => {
    localStorage.setItem('userId', userId);
    if (username) localStorage.setItem('username', username);
    if (email) localStorage.setItem('email', email);
    if (role) localStorage.setItem('role', role);
  }
};

// ==================== HTTP REQUEST HELPER ====================

// Variables for token refresh logic
let isRefreshing = false;
let refreshSubscribers = [];

function onRefreshed(token) {
  refreshSubscribers.forEach(cb => cb(token));
  refreshSubscribers = [];
}

function subscribeTokenRefresh(cb) {
  refreshSubscribers.push(cb);
}

/**
 * Hàm request HTTP chung
 * @param {string} url - URL đầy đủ
 * @param {object} options - Fetch options
 * @returns {Promise} - Response data
 */
async function httpRequest(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  // If body is FormData, remove Content-Type to let browser set it with boundary
  if (options.body instanceof FormData) {
    delete headers['Content-Type'];
  }
  
  // Tự động thêm token nếu có
  const token = TokenHelper.getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  
  try {
    const response = await fetch(url, { ...options, headers });
    
    // Check if response has content
    const contentType = response.headers.get('content-type');
    let data = null;
    
    if (contentType && contentType.includes('application/json')) {
      data = await response.json();
    } else {
      const text = await response.text();
      data = { message: text };
    }
    
    if (!response.ok) {
      // Handle 401 Unauthorized (Token expired)
      if (response.status === 401) {
        console.log('🔒 Token expired, attempting to refresh...');
        return handleRefreshToken(url, options);
      }

      // Extract error message from various response formats
      const errorMsg = data?.message || data?.error || data?.msg || `HTTP Error: ${response.status}`;
      throw new Error(errorMsg);
    }
    
    return data;
  } catch (error) {
    console.error(`Request failed [${url}]:`, error);
    throw error;
  }
}

/**
 * Handle Token Refresh
 */
async function handleRefreshToken(url, options) {
  const refreshToken = TokenHelper.getRefreshToken();
  
  if (!refreshToken) {
    console.log('❌ No refresh token found, logging out...');
    TokenHelper.clearTokens();
    window.location.href = '/modules/auth/auth.html';
    throw new Error('Session expired');
  }

  if (isRefreshing) {
    return new Promise((resolve) => {
      subscribeTokenRefresh((token) => {
        // Retry original request with new token
        const headers = { 
            ...options.headers, 
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        };
        resolve(httpRequest(url, { ...options, headers }));
      });
    });
  }

  isRefreshing = true;

  try {
    console.log('🔄 Refreshing token...');
    const refreshResponse = await fetch(`${window.API_BASE_URL || 'http://localhost:8080'}/api/auth/refresh-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });

    const data = await refreshResponse.json();

    if (refreshResponse.ok && data.success) {
      console.log('✅ Token refreshed successfully');
      const { accessToken, refreshToken: newRefreshToken } = data.payload;
      
      // Save new tokens (keep userId)
      TokenHelper.saveTokens(accessToken, newRefreshToken, TokenHelper.getUserId());
      
      onRefreshed(accessToken);
      
      // Retry original request
      const headers = { 
          ...options.headers, 
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
      };
      return httpRequest(url, { ...options, headers });
    } else {
      throw new Error('Refresh failed');
    }
  } catch (error) {
    console.error('❌ Token refresh failed:', error);
    TokenHelper.clearTokens();
    window.location.href = '/modules/auth/auth.html';
    throw error;
  } finally {
    isRefreshing = false;
  }
}

/**
 * Get user info from localStorage
 * @returns {object|null} - User info object hoặc null
 */
function getUserInfo() {
  return TokenHelper.getUserInfo();
}

/**
 * Hiển thị/ẩn loading state cho button
 * @param {HTMLButtonElement} btn - Button element
 * @param {boolean} isLoading - Đang loading hay không
 * @param {string} loadingText - Text khi loading
 * @returns {string} - HTML gốc của button
 */
function toggleButtonLoading(btn, isLoading, loadingText = 'Đang xử lý...') {
  if (!btn) return '';
  
  if (isLoading) {
    const originalHTML = btn.innerHTML;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${loadingText}`;
    btn.disabled = true;
    btn.dataset.originalHtml = originalHTML;
    return originalHTML;
  } else {
    const originalHTML = btn.dataset.originalHtml || btn.innerHTML;
    btn.innerHTML = originalHTML;
    btn.disabled = false;
    delete btn.dataset.originalHtml;
    return originalHTML;
  }
}

/**
 * Hiển thị toast notification
 * @param {string} message - Nội dung thông báo
 * @param {string} type - Loại: 'success', 'error', 'warning', 'info'
 * @param {number} duration - Thời gian hiển thị (ms)
 */
function showToast(message, type = 'info', duration = 3000) {
  // Find container or create it
  let container = document.getElementById('global-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'global-toast-container';
    container.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 100000;
        display: flex;
        flex-direction: column;
        gap: 12px;
        pointer-events: none;
    `;
    document.body.appendChild(container);

    // Add CSS animations style if not exists
    if (!document.getElementById('toast-animations')) {
        const style = document.createElement('style');
        style.id = 'toast-animations';
        style.textContent = `
            @keyframes toastSlideIn {
                from { opacity: 0; transform: translateX(100%); }
                to { opacity: 1; transform: translateX(0); }
            }
            @keyframes toastSlideOut {
                from { opacity: 1; transform: translateX(0); }
                to { opacity: 0; transform: translateX(100%); }
            }
        `;
        document.head.appendChild(style);
    }
  }

  // Create toast
  const toast = document.createElement('div');
  
  // Define colors
  const colors = {
      success: '#22c55e', // green-500
      error: '#ef4444',   // red-500
      warning: '#f59e0b', // amber-500
      info: '#3b82f6'     // blue-500
  };
  
  const iconMap = {
      success: 'check_circle',
      error: 'error',
      warning: 'warning',
      info: 'info'
  };

  const bgColor = colors[type] || colors.info;
  const iconName = iconMap[type] || iconMap.info;

  toast.innerHTML = `
    <span class="material-icons" style="font-size: 20px;">${iconName}</span>
    <span style="font-weight: 500;">${message}</span>
    <span class="material-icons" style="font-size: 16px; margin-left: auto; cursor: pointer; opacity: 0.8;">close</span>
  `;
  
  toast.style.cssText = `
    background-color: ${bgColor};
    color: white;
    padding: 12px 16px;
    border-radius: 8px;
    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 300px;
    max-width: 400px;
    pointer-events: auto;
    animation: toastSlideIn 0.3s ease-out;
    transform-origin: right center;
    font-family: 'Inter', sans-serif;
    font-size: 0.95rem;
  `;

  // Close functionality
  const closeBtn = toast.querySelector('.material-icons:last-child');
  const closeToast = () => {
      toast.style.animation = 'toastSlideOut 0.3s ease-in forwards';
      setTimeout(() => {
          if (toast.parentElement) toast.remove();
      }, 300);
  };
  
  closeBtn.onclick = closeToast;
  
  // Auto remove
  setTimeout(closeToast, duration);

  container.appendChild(toast);
}

/**
 * Format giá tiền VND
 * @param {number} price - Giá tiền
 * @returns {string} - Giá đã format
 */
function formatPrice(price) {
  if (price === undefined || price === null) return '0₫';
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND'
  }).format(price);
}

/**
 * Alias for formatPrice (for backward compatibility)
 * @param {number} amount - Giá tiền
 * @returns {string} - Giá đã format
 */
function formatCurrency(amount) {
  return formatPrice(amount);
}

/**
 * Format ngày tháng
 * @param {string|Date} date - Ngày cần format
 * @param {string} format - Format: 'short', 'long', 'time'
 * @returns {string} - Ngày đã format
 */
function formatDate(date, format = 'short') {
  const d = new Date(date);
  
  if (format === 'short') {
    return d.toLocaleDateString('vi-VN');
  } else if (format === 'long') {
    return d.toLocaleDateString('vi-VN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  } else if (format === 'time') {
    return d.toLocaleString('vi-VN');
  }
  
  return d.toLocaleDateString('vi-VN');
}

/**
 * Validate email
 * @param {string} email - Email cần validate
 * @returns {boolean}
 */
function isValidEmail(email) {
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return regex.test(email);
}

/**
 * Validate số điện thoại VN
 * @param {string} phone - Số điện thoại
 * @returns {boolean}
 */
function isValidPhone(phone) {
  const regex = /(84|0[3|5|7|8|9])+([0-9]{8})\b/;
  return regex.test(phone);
}

/**
 * Debounce function
 * @param {Function} func - Hàm cần debounce
 * @param {number} delay - Delay time (ms)
 * @returns {Function}
 */
function debounce(func, delay = 300) {
  let timeoutId;
  return function (...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => func.apply(this, args), delay);
  };
}

/**
 * Get query params from URL
 * @param {string} param - Tên param
 * @returns {string|null}
 */
function getQueryParam(param) {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get(param);
}

/**
 * Redirect với query params
 * @param {string} url - URL
 * @param {object} params - Query params
 */
function redirectWithParams(url, params = {}) {
  const queryString = new URLSearchParams(params).toString();
  window.location.href = queryString ? `${url}?${queryString}` : url;
}

/**
 * Show/Hide element
 * @param {HTMLElement} element - Element
 * @param {boolean} show - Show hay hide
 */
function toggleElement(element, show) {
  if (!element) return;
  element.style.display = show ? 'block' : 'none';
}

/**
 * Add/Remove class
 * @param {HTMLElement} element - Element
 * @param {string} className - Class name
 * @param {boolean} add - Add hay remove
 */
function toggleClass(element, className, add) {
  if (!element) return;
  if (add) {
    element.classList.add(className);
  } else {
    element.classList.remove(className);
  }
}

// ==================== VALIDATION HELPERS ====================

/**
 * Hiển thị error cho input field
 * @param {HTMLInputElement} input - Input element
 * @param {string} errorMessage - Error message
 */
function showInputError(input, errorMessage) {
  if (!input) return;
  
  input.classList.add('input-error');
  
  // Tìm hoặc tạo error message element
  let errorEl = input.parentElement.querySelector('.error-message');
  if (!errorEl) {
    errorEl = document.createElement('div');
    errorEl.className = 'error-message';
    input.parentElement.appendChild(errorEl);
  }
  
  errorEl.textContent = errorMessage;
  errorEl.style.display = 'block';
}

/**
 * Xóa error cho input field
 * @param {HTMLInputElement} input - Input element
 */
function clearInputError(input) {
  if (!input) return;
  
  input.classList.remove('input-error');
  
  const errorEl = input.parentElement.querySelector('.error-message');
  if (errorEl) {
    errorEl.style.display = 'none';
  }
}

/**
 * Validate form
 * @param {HTMLFormElement} form - Form element
 * @returns {boolean} - Valid hay không
 */
function validateForm(form) {
  if (!form) return false;
  
  let isValid = true;
  const inputs = form.querySelectorAll('input[required], textarea[required], select[required]');
  
  inputs.forEach(input => {
    if (!input.value.trim()) {
      showInputError(input, 'Trường này không được để trống');
      isValid = false;
    } else {
      clearInputError(input);
    }
  });
  
  return isValid;
}

// ==================== LOCAL STORAGE HELPERS ====================

/**
 * Lưu object vào localStorage
 * @param {string} key - Key
 * @param {any} value - Value
 */
function setStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error('Error saving to localStorage:', error);
  }
}

/**
 * Lấy object từ localStorage
 * @param {string} key - Key
 * @returns {any} - Value
 */
function getStorage(key) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.error('Error getting from localStorage:', error);
    return null;
  }
}

/**
 * Xóa key từ localStorage
 * @param {string} key - Key
 */
function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.error('Error removing from localStorage:', error);
  }
}

// ==================== EXPORT ====================
// Export để sử dụng trong modules khác (nếu dùng ES6)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TokenHelper,
    httpRequest,
    getUserInfo,
    toggleButtonLoading,
    showToast,
    formatPrice,
    formatDate,
    isValidEmail,
    isValidPhone,
    debounce,
    getQueryParam,
    redirectWithParams,
    toggleElement,
    toggleClass,
    showInputError,
    clearInputError,
    validateForm,
    setStorage,
    getStorage,
    removeStorage
  };
}
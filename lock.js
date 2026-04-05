// ==================== CONSTANTS ====================
const STORAGE_KEYS = {
    PASSWORD_HASH: 'lock_password_hash',
    IS_LOCKED: 'lock_is_locked',
    FAILED_ATTEMPTS: 'lock_failed_attempts',
    LOCKOUT_TIME: 'lock_lockout_time',
    SESSION_ID: 'lock_session_id',
};

const CONFIG = {
    MAX_ATTEMPTS: 5,
    LOCKOUT_DURATION: 15 * 60 * 1000, // 15 minutes
    SESSION_TIMEOUT: 60 * 60 * 1000, // 1 hour
    DEFAULT_PASSWORD: 'password123', // Default password on first run
};

// ==================== UTILITY FUNCTIONS ====================

/**
 * Simple hash function for password (more secure: use bcrypt on backend)
 */
function hashPassword(password) {
    let hash = 0;
    if (password.length === 0) return hash.toString();
    
    for (let i = 0; i < password.length; i++) {
        const char = password.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(16);
}

/**
 * Check if the system is currently in lockout
 */
function isInLockout() {
    const lockoutTime = parseInt(localStorage.getItem(STORAGE_KEYS.LOCKOUT_TIME) || '0');
    const now = Date.now();
    return now < lockoutTime;
}

/**
 * Get remaining lockout time in seconds
 */
function getRemainingLockoutTime() {
    const lockoutTime = parseInt(localStorage.getItem(STORAGE_KEYS.LOCKOUT_TIME) || '0');
    const now = Date.now();
    const remaining = Math.ceil((lockoutTime - now) / 1000);
    return remaining > 0 ? remaining : 0;
}

/**
 * Get current failed attempts
 */
function getFailedAttempts() {
    return parseInt(localStorage.getItem(STORAGE_KEYS.FAILED_ATTEMPTS) || '0');
}

/**
 * Increment failed attempts and set lockout if needed
 */
function recordFailedAttempt() {
    const currentAttempts = getFailedAttempts();
    const newAttempts = currentAttempts + 1;
    
    localStorage.setItem(STORAGE_KEYS.FAILED_ATTEMPTS, newAttempts.toString());
    
    if (newAttempts >= CONFIG.MAX_ATTEMPTS) {
        const lockoutTime = Date.now() + CONFIG.LOCKOUT_DURATION;
        localStorage.setItem(STORAGE_KEYS.LOCKOUT_TIME, lockoutTime.toString());
        return 'LOCKED_OUT';
    }
    
    return 'ATTEMPT_FAILED';
}

/**
 * Reset failed attempts and lockout
 */
function resetFailedAttempts() {
    localStorage.setItem(STORAGE_KEYS.FAILED_ATTEMPTS, '0');
    localStorage.removeItem(STORAGE_KEYS.LOCKOUT_TIME);
}

// ==================== DOM ELEMENTS ====================
const form = document.getElementById('unlockForm');
const passwordInput = document.getElementById('passInput');
const unlockBtn = document.getElementById('unlockBtn');
const togglePasswordBtn = document.getElementById('togglePassword');
const errorMsg = document.getElementById('errorMsg');
const attemptCounter = document.getElementById('attemptCounter');
const loadingOverlay = document.getElementById('loadingOverlay');

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', () => {
    initializeExtension();
    setupEventListeners();
    updateAttemptCounter();
});

/**
 * Initialize the extension on first run
 */
function initializeExtension() {
    // Check if password is already set
    const storedHash = localStorage.getItem(STORAGE_KEYS.PASSWORD_HASH);
    
    if (!storedHash) {
        // First run: set default password
        const defaultHash = hashPassword(CONFIG.DEFAULT_PASSWORD);
        localStorage.setItem(STORAGE_KEYS.PASSWORD_HASH, defaultHash);
    }
    
    // Check lockout status
    if (isInLockout()) {
        showLockout();
    }
}

// ==================== EVENT LISTENERS ====================
function setupEventListeners() {
    form.addEventListener('submit', handleUnlock);
    togglePasswordBtn.addEventListener('click', togglePasswordVisibility);
    passwordInput.addEventListener('input', clearError);
    passwordInput.addEventListener('keydown', handleKeyDown);
}

/**
 * Handle form submission
 */
async function handleUnlock(e) {
    e.preventDefault();
    
    if (isInLockout()) {
        showLockout();
        return;
    }
    
    const password = passwordInput.value.trim();
    
    if (!password) {
        showError('Please enter your password');
        return;
    }
    
    showLoading(true);
    
    // Simulate network delay for verification
    setTimeout(() => {
        if (verifyPassword(password)) {
            handleSuccessfulUnlock();
        } else {
            handleFailedAttempt();
        }
        showLoading(false);
    }, 500);
}

/**
 * Verify password
 */
function verifyPassword(password) {
    const storedHash = localStorage.getItem(STORAGE_KEYS.PASSWORD_HASH);
    const inputHash = hashPassword(password);
    return storedHash === inputHash;
}

/**
 * Handle successful unlock
 */
function handleSuccessfulUnlock() {
    resetFailedAttempts();
    form.classList.add('success');
    unlockBtn.disabled = true;
    
    // Show success message
    showError('Profile unlocked! Redirecting...', 'success');
    
    // Generate session ID
    const sessionId = generateSessionId();
    localStorage.setItem(STORAGE_KEYS.SESSION_ID, sessionId);
    localStorage.setItem(STORAGE_KEYS.IS_LOCKED, 'false');
    
    // Send message to background script
    chrome.runtime.sendMessage({
        action: 'UNLOCK_PROFILE',
        sessionId: sessionId,
        timestamp: Date.now()
    }, (response) => {
        if (chrome.runtime.lastError) {
            console.log('Extension context invalidated');
        }
    });
    
    // Close popup after successful unlock
    setTimeout(() => {
        window.close();
    }, 1500);
}

/**
 * Handle failed attempt
 */
function handleFailedAttempt() {
    passwordInput.classList.add('error');
    
    const result = recordFailedAttempt();
    const attempts = getFailedAttempts();
    
    if (result === 'LOCKED_OUT') {
        showError(`Account locked. Try again in ${CONFIG.LOCKOUT_DURATION / 60000} minutes`, 'error');
        unlockBtn.disabled = true;
        passwordInput.disabled = true;
        showLockout();
    } else {
        const remainingAttempts = CONFIG.MAX_ATTEMPTS - attempts;
        if (remainingAttempts === 1) {
            showError('Incorrect password. One attempt remaining!', 'error');
        } else {
            showError(`Incorrect password. ${remainingAttempts} attempts remaining`, 'error');
        }
    }
    
    updateAttemptCounter();
    passwordInput.value = '';
    passwordInput.focus();
}

/**
 * Toggle password visibility
 */
function togglePasswordVisibility() {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
}

/**
 * Handle Enter key
 */
function handleKeyDown(e) {
    if (e.key === 'Enter' && !unlockBtn.disabled) {
        form.dispatchEvent(new Event('submit'));
    }
}

/**
 * Clear error message
 */
function clearError() {
    errorMsg.textContent = '';
    errorMsg.className = 'error-message';
    passwordInput.classList.remove('error');
}

// ==================== UI UPDATES ====================

/**
 * Show error or success message
 */
function showError(message, type = 'error') {
    errorMsg.textContent = message;
    errorMsg.className = `error-message ${type}`;
    
    if (type === 'error') {
        errorMsg.style.color = 'var(--error-color)';
    } else if (type === 'success') {
        errorMsg.style.color = 'var(--success-color)';
    }
}

/**
 * Show loading spinner
 */
function showLoading(show) {
    loadingOverlay.classList.toggle('active', show);
    unlockBtn.disabled = show;
}

/**
 * Show lockout screen
 */
function showLockout() {
    const remainingTime = getRemainingLockoutTime();
    const minutes = Math.ceil(remainingTime / 60);
    
    unlockBtn.disabled = true;
    passwordInput.disabled = true;
    
    showError(`Account locked. Try again in ${minutes} minutes`, 'error');
    updateAttemptCounter();
    
    // Update counter every second
    const lockoutInterval = setInterval(() => {
        const remaining = getRemainingLockoutTime();
        if (remaining <= 0) {
            clearInterval(lockoutInterval);
            unlockBtn.disabled = false;
            passwordInput.disabled = false;
            errorMsg.textContent = '';
            updateAttemptCounter();
        } else {
            updateAttemptCounter();
        }
    }, 1000);
}

/**
 * Update attempt counter display
 */
function updateAttemptCounter() {
    const attempts = getFailedAttempts();
    
    if (isInLockout()) {
        const remaining = getRemainingLockoutTime();
        const minutes = Math.floor(remaining / 60);
        const seconds = remaining % 60;
        attemptCounter.textContent = `🔒 Account locked: ${minutes}:${seconds.toString().padStart(2, '0')} remaining`;
    } else if (attempts > 0) {
        const remaining = CONFIG.MAX_ATTEMPTS - attempts;
        attemptCounter.textContent = `⚠️ Attempts: ${attempts}/${CONFIG.MAX_ATTEMPTS}`;
    } else {
        attemptCounter.textContent = '';
    }
}

// ==================== UTILITY FUNCTIONS ====================

/**
 * Generate session ID
 */
function generateSessionId() {
    return 'SESSION_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}
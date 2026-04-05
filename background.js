// ==================== CONSTANTS ====================
const STORAGE_KEYS = {
    IS_LOCKED: 'lock_is_locked',
    SESSION_ID: 'lock_session_id',
    LAST_ACTIVITY: 'lock_last_activity',
};

const CONFIG = {
    SESSION_TIMEOUT: 60 * 60 * 1000, // 1 hour
};

// ==================== STARTUP LISTENERS ====================

/**
 * Lock browser on startup
 */
chrome.runtime.onStartup.addListener(() => {
    lockBrowser();
});

/**
 * Watch for new windows being opened
 */
chrome.windows.onCreated.addListener(() => {
    checkAndLockBrowser();
});

/**
 * Watch for tab creation
 */
chrome.tabs.onCreated.addListener((tab) => {
    checkAndLockBrowser();
});

/**
 * Watch for navigation
 */
chrome.webNavigation.onBeforeNavigate.addListener((details) => {
    if (details.frameId === 0) { // Main frame only
        checkAndLockBrowser();
    }
}, { urls: ["<all_urls>"] });

// ==================== MESSAGE HANDLERS ====================

/**
 * Handle messages from popup/content scripts
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'UNLOCK_PROFILE':
            handleUnlock(request, sendResponse);
            break;
        case 'LOCK_PROFILE':
            handleLock(sendResponse);
            break;
        case 'CHECK_LOCK_STATUS':
            checkLockStatus(sendResponse);
            break;
        case 'GET_SESSION_INFO':
            getSessionInfo(sendResponse);
            break;
        default:
            sendResponse({ status: 'unknown_action' });
    }
    return true; // For async responses
});

// ==================== LOCK/UNLOCK FUNCTIONS ====================

/**
 * Lock the browser
 */
function lockBrowser() {
    chrome.storage.local.set({
        [STORAGE_KEYS.IS_LOCKED]: true,
        'lockTime': Date.now()
    }, () => {
        redirectAllTabs();
    });
}

/**
 * Check and lock browser if needed
 */
function checkAndLockBrowser() {
    chrome.storage.local.get([STORAGE_KEYS.IS_LOCKED], (result) => {
        if (result[STORAGE_KEYS.IS_LOCKED] === true) {
            redirectAllTabs();
        }
    });
}

/**
 * Handle unlock action
 */
function handleUnlock(request, sendResponse) {
    const { sessionId, timestamp } = request;
    
    // Validate session
    if (!sessionId || !timestamp) {
        sendResponse({ status: 'invalid_session' });
        return;
    }
    
    // Store session info
    chrome.storage.local.set({
        [STORAGE_KEYS.IS_LOCKED]: false,
        [STORAGE_KEYS.SESSION_ID]: sessionId,
        [STORAGE_KEYS.LAST_ACTIVITY]: timestamp
    }, () => {
        // Allow access and redirect to homepage or previous tabs
        redirectToHomepage();
        sendResponse({ status: 'unlocked_successfully' });
    });
}

/**
 * Handle lock action
 */
function handleLock(sendResponse) {
    lockBrowser();
    sendResponse({ status: 'locked' });
}

/**
 * Check lock status
 */
function checkLockStatus(sendResponse) {
    chrome.storage.local.get([STORAGE_KEYS.IS_LOCKED, STORAGE_KEYS.SESSION_ID], (result) => {
        sendResponse({
            isLocked: result[STORAGE_KEYS.IS_LOCKED] === true,
            sessionId: result[STORAGE_KEYS.SESSION_ID] || null
        });
    });
}

/**
 * Get session information
 */
function getSessionInfo(sendResponse) {
    chrome.storage.local.get(
        [STORAGE_KEYS.SESSION_ID, STORAGE_KEYS.LAST_ACTIVITY],
        (result) => {
            const lastActivity = result[STORAGE_KEYS.LAST_ACTIVITY] || 0;
            const isExpired = (Date.now() - lastActivity) > CONFIG.SESSION_TIMEOUT;
            
            sendResponse({
                sessionId: result[STORAGE_KEYS.SESSION_ID] || null,
                lastActivity: lastActivity,
                isExpired: isExpired
            });
        }
    );
}

// ==================== TAB MANAGEMENT ====================

/**
 * Redirect all tabs to lock page
 */
function redirectAllTabs() {
    chrome.tabs.query({}, (tabs) => {
        const lockPageUrl = chrome.runtime.getURL('lock.html');
        
        tabs.forEach(tab => {
            // Don't redirect if already on lock page
            if (!tab.url.includes('lock.html')) {
                chrome.tabs.update(tab.id, { url: lockPageUrl }, () => {
                    if (chrome.runtime.lastError) {
                        console.log('Could not update tab:', chrome.runtime.lastError);
                    }
                });
            }
        });
    });
}

/**
 * Redirect to homepage or new tab
 */
function redirectToHomepage() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs.length > 0) {
            const activeTab = tabs[0];
            // Redirect to homepage or new tab page
            chrome.tabs.update(activeTab.id, { url: 'chrome://newtab' }, () => {
                if (chrome.runtime.lastError) {
                    console.log('Could not redirect tab:', chrome.runtime.lastError);
                }
            });
        }
    });
}

// ==================== SESSION TIMEOUT ====================

/**
 * Check for session timeout periodically
 */
setInterval(() => {
    chrome.storage.local.get(
        [STORAGE_KEYS.IS_LOCKED, STORAGE_KEYS.LAST_ACTIVITY],
        (result) => {
            if (!result[STORAGE_KEYS.IS_LOCKED]) {
                const lastActivity = result[STORAGE_KEYS.LAST_ACTIVITY] || 0;
                const timeSinceActivity = Date.now() - lastActivity;
                
                // Auto-lock if inactive for too long
                if (timeSinceActivity > CONFIG.SESSION_TIMEOUT && lastActivity > 0) {
                    lockBrowser();
                }
            }
        }
    );
}, 60000); // Check every minute

// ==================== CONTEXT MENU ==================== 

/**
 * Add context menu option to lock profile
 */
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: 'lock_profile',
        title: 'Lock Profile',
        contexts: ['all']
    });
});

/**
 * Handle context menu clicks
 */
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'lock_profile') {
        lockBrowser();
    }
});
const state = {
    nickname: '',
    seenIds: new Set(),
    socket: null,
    reconnectTimer: null,
    reconnectDelay: 1000
};

const elements = {};

const API_BASE = window.CHAT_API_BASE || '';
const WS_URL = window.CHAT_WS_URL || '';

document.addEventListener('DOMContentLoaded', () => {
    cacheElements();
    bindEvents();

    const savedNickname = localStorage.getItem('chat.nickname');
    if (savedNickname && savedNickname.trim()) {
        state.nickname = savedNickname.trim();
        updateCurrentUser();
        startChat();
    } else {
        showNicknameModal();
    }
});

function cacheElements() {
    elements.sidebar = document.getElementById('sidebar');
    elements.sidebarOverlay = document.getElementById('sidebarOverlay');
    elements.menuButton = document.getElementById('menuButton');
    elements.changeNickname = document.getElementById('changeNickname');
    elements.statusDot = document.getElementById('statusDot');
    elements.statusText = document.getElementById('statusText');
    elements.sidebarDot = document.getElementById('sidebarDot');
    elements.sidebarStatus = document.getElementById('sidebarStatus');
    elements.messages = document.getElementById('messages');
    elements.emptyState = document.getElementById('emptyState');
    elements.chatForm = document.getElementById('chatForm');
    elements.messageInput = document.getElementById('messageInput');
    elements.sendButton = document.getElementById('sendButton');
    elements.nicknameModal = document.getElementById('nicknameModal');
    elements.nicknameForm = document.getElementById('nicknameForm');
    elements.nicknameInput = document.getElementById('nicknameInput');
    elements.nicknameError = document.getElementById('nicknameError');
    elements.currentUser = document.getElementById('currentUser');
    elements.toast = document.getElementById('toast');
}

function bindEvents() {
    elements.nicknameForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const nickname = elements.nicknameInput.value.trim().slice(0, 20);
        if (!nickname) {
            elements.nicknameError.textContent = '请输入昵称';
            return;
        }
        state.nickname = nickname;
        localStorage.setItem('chat.nickname', nickname);
        elements.nicknameError.textContent = '';
        hideNicknameModal();
        updateCurrentUser();
        if (!state.socket) {
            startChat();
        } else {
            showToast('昵称已更新');
        }
    });

    elements.changeNickname.addEventListener('click', showNicknameModal);
    elements.menuButton.addEventListener('click', () => toggleSidebar(true));
    elements.sidebarOverlay.addEventListener('click', () => toggleSidebar(false));

    elements.chatForm.addEventListener('submit', sendMessage);

    elements.messageInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            elements.chatForm.requestSubmit();
        }
    });

    elements.messageInput.addEventListener('input', autoResizeInput);
    window.addEventListener('resize', autoResizeInput);
}

function showNicknameModal() {
    elements.nicknameInput.value = state.nickname;
    elements.nicknameError.textContent = '';
    elements.nicknameModal.classList.add('show');
    setTimeout(() => elements.nicknameInput.focus(), 50);
}

function hideNicknameModal() {
    elements.nicknameModal.classList.remove('show');
}

function updateCurrentUser() {
    elements.currentUser.textContent = `当前用户：${state.nickname}`;
}

function toggleSidebar(open) {
    elements.sidebar.classList.toggle('open', open);
    elements.sidebarOverlay.classList.toggle('show', open);
}

function startChat() {
    setStatus('connecting');
    loadHistory();
    connectWebSocket();
    autoResizeInput();
}

function setStatus(type) {
    const textMap = {
        connecting: '连接中',
        online: '实时连接',
        offline: '连接断开'
    };
    const text = textMap[type] || textMap.connecting;
    elements.statusText.textContent = text;
    elements.sidebarStatus.textContent = text;
    elements.statusDot.className = `status-dot ${type}`;
    elements.sidebarDot.className = `presence-dot ${type}`;
}

function connectWebSocket() {
    if (state.socket && (state.socket.readyState === WebSocket.OPEN || state.socket.readyState === WebSocket.CONNECTING)) {
        return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socketUrl = WS_URL || `${protocol}//${window.location.host}/ws/chat`;
    const socket = new WebSocket(socketUrl);
    state.socket = socket;
    setStatus('connecting');

    socket.addEventListener('open', () => {
        state.reconnectDelay = 1000;
        setStatus('online');
        loadHistory();
    });

    socket.addEventListener('message', (event) => {
        try {
            appendMessage(JSON.parse(event.data));
        } catch (error) {
            console.warn('忽略无效的 WebSocket 消息', error);
        }
    });

    socket.addEventListener('close', () => {
        setStatus('offline');
        scheduleReconnect();
    });

    socket.addEventListener('error', () => {
        socket.close();
    });
}

function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connectWebSocket, state.reconnectDelay);
    state.reconnectDelay = Math.min(state.reconnectDelay * 2, 10000);
}

async function loadHistory() {
    try {
        const response = await fetch(`${API_BASE}/api/chat/messages?limit=100`);
        if (!response.ok) {
            throw new Error('加载历史消息失败');
        }
        const messages = await response.json();
        const shouldScroll = isNearBottom();
        messages.forEach(appendMessage);
        if (shouldScroll) {
            scrollToBottom();
        }
    } catch (error) {
        showToast(error.message || '加载历史消息失败');
    }
}

async function sendMessage(event) {
    event.preventDefault();
    const content = elements.messageInput.value.trim();
    if (!content) {
        return;
    }

    elements.sendButton.disabled = true;
    try {
        const response = await fetch(`${API_BASE}/api/chat/messages`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                nickname: state.nickname,
                content: content
            })
        });

        if (!response.ok) {
            let message = '发送失败';
            try {
                const error = await response.json();
                message = error.message || message;
            } catch (ignored) {
                // 响应不是 JSON 时使用默认错误提示
            }
            throw new Error(message);
        }

        elements.messageInput.value = '';
        autoResizeInput();
        loadHistory();
    } catch (error) {
        showToast(error.message || '发送失败');
    } finally {
        elements.sendButton.disabled = false;
        elements.messageInput.focus();
    }
}

function appendMessage(message) {
    if (!message || !message.id || state.seenIds.has(message.id)) {
        return;
    }
    state.seenIds.add(message.id);

    if (elements.emptyState) {
        elements.emptyState.remove();
        elements.emptyState = null;
    }

    const mine = message.nickname === state.nickname;
    const row = document.createElement('article');
    row.className = mine ? 'message mine' : 'message';

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.textContent = firstCharacter(message.nickname);

    const body = document.createElement('div');
    body.className = 'message-body';

    const meta = document.createElement('div');
    meta.className = 'message-meta';

    const name = document.createElement('span');
    name.className = 'message-name';
    name.textContent = message.nickname || '匿名用户';

    const time = document.createElement('time');
    time.textContent = formatTime(message.timestamp);

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = message.content || '';

    meta.append(name, time);
    body.append(meta, bubble);
    row.append(avatar, body);
    elements.messages.appendChild(row);

    if (isNearBottom()) {
        scrollToBottom();
    }
}

function firstCharacter(text) {
    const value = (text || '匿').trim();
    return value ? value.charAt(0).toUpperCase() : '匿';
}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return new Intl.DateTimeFormat('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).format(date);
}

function isNearBottom() {
    const remaining = elements.messages.scrollHeight - elements.messages.scrollTop - elements.messages.clientHeight;
    return remaining < 120;
}

function scrollToBottom() {
    elements.messages.scrollTop = elements.messages.scrollHeight;
}

function autoResizeInput() {
    elements.messageInput.style.height = 'auto';
    elements.messageInput.style.height = `${Math.min(elements.messageInput.scrollHeight, 140)}px`;
}

let toastTimer = null;
function showToast(text) {
    elements.toast.textContent = text;
    elements.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2400);
}

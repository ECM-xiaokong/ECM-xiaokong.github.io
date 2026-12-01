// 页面初始化：等待 DOM 就绪后注册所有交互功能
document.addEventListener('DOMContentLoaded', () => {
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    const ACCESS_STORAGE_KEY = 'meow_access_granted_at';
    const ACCESS_TOKEN_KEY = 'meow_access_token';
    const ACCESS_ROLE_KEY = 'meow_access_role';
    const LAST_TAB_STORAGE_KEY = 'meow_last_tab';
    const ACCESS_DURATION = 30 * 24 * 60 * 60 * 1000;
    let pendingTabName = null;
    let linkEditMode = false;

    function setLinkEditMode(enabled) {
        linkEditMode = Boolean(enabled) && window.hasAdminAccess();
        document.body.classList.toggle('link-edit-mode', linkEditMode);
        const editModeButton = document.getElementById('editModeBtn');
        if (editModeButton) {
            const label = editModeButton.querySelector('.btn-label');
            if (label) label.textContent = linkEditMode ? '✅ 完成编辑' : '✏️ 编辑模式';
            editModeButton.title = linkEditMode ? '退出编辑模式' : '开启编辑模式';
            editModeButton.setAttribute('aria-pressed', String(linkEditMode));
        }
    }

    const confirmModal = document.getElementById('confirmModal');
    const confirmMessage = document.getElementById('confirmMessage');
    const confirmCancel = document.getElementById('confirmCancel');
    const confirmDelete = document.getElementById('confirmDelete');
    let confirmResolver = null;
    let confirmReturnFocus = null;
    const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function trapModalFocus(modal, event) {
        const focusable = [...modal.querySelectorAll(FOCUSABLE_SELECTOR)]
            .filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function bindModalKeys(modal, onEscape) {
        modal.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onEscape();
            } else if (event.key === 'Tab') {
                trapModalFocus(modal, event);
            }
        });
    }

    function closeConfirmModal(result) {
        confirmModal.classList.remove('active');
        confirmModal.setAttribute('aria-hidden', 'true');
        if (confirmReturnFocus?.isConnected) confirmReturnFocus.focus();
        confirmReturnFocus = null;
        if (confirmResolver) {
            const resolve = confirmResolver;
            confirmResolver = null;
            resolve(result);
        }
    }

    window.requestDeleteConfirmation = (message) => new Promise((resolve) => {
        confirmResolver = resolve;
        confirmReturnFocus = document.activeElement;
        confirmMessage.textContent = message || '确定要删除这条链接吗？';
        confirmModal.classList.add('active');
        confirmModal.setAttribute('aria-hidden', 'false');
        confirmCancel.focus();
    });

    bindModalKeys(confirmModal, () => closeConfirmModal(false));

    confirmCancel.addEventListener('click', () => closeConfirmModal(false));
    confirmDelete.addEventListener('click', () => closeConfirmModal(true));
    confirmModal.addEventListener('click', (event) => {
        if (event.target === confirmModal) closeConfirmModal(false);
    });

    function hasValidAccess() {
        const grantedAt = Number(localStorage.getItem(ACCESS_STORAGE_KEY));
        const valid = Number.isFinite(grantedAt)
            && Date.now() - grantedAt < ACCESS_DURATION
            && Boolean(localStorage.getItem(ACCESS_TOKEN_KEY));
        if (!valid) {
            localStorage.removeItem(ACCESS_STORAGE_KEY);
            localStorage.removeItem(ACCESS_TOKEN_KEY);
            localStorage.removeItem(ACCESS_ROLE_KEY);
            document.body.classList.remove('is-access-granted', 'is-admin');
        }
        return valid;
    }

    function applyAccessState() {
        const valid = hasValidAccess();
        document.body.classList.toggle('is-access-granted', valid);
        const isAdmin = valid && localStorage.getItem(ACCESS_ROLE_KEY) === 'admin';
        document.body.classList.toggle('is-admin', isAdmin);
        const accessButton = document.getElementById('accessButton');
        if (accessButton) {
            const label = accessButton.querySelector('.btn-label');
            if (label) label.textContent = isAdmin ? '🔑 管理员' : valid ? '🔑 已授权' : '🔑 暗号';
        }
        setLinkEditMode(false);
        if (valid) document.dispatchEvent(new Event('accessGranted'));
    }

    function getAccessToken() {
        return hasValidAccess() ? localStorage.getItem(ACCESS_TOKEN_KEY) : null;
    }

    window.getAccessToken = getAccessToken;
    window.hasAdminAccess = () => hasValidAccess() && localStorage.getItem(ACCESS_ROLE_KEY) === 'admin';

    document.getElementById('editModeBtn')?.addEventListener('click', () => {
        if (window.hasAdminAccess()) setLinkEditMode(!linkEditMode);
    });

    document.addEventListener('click', (event) => {
        if (linkEditMode && event.target.closest('.category-links a, #recommendationLinks a')) event.preventDefault();
    }, true);

    function moveItemSmoothly(list, item, target, insertBefore) {
        const positions = new Map([...list.children].map((child) => [child, child.getBoundingClientRect()]));
        target.parentNode.insertBefore(item, insertBefore ? target : target.nextSibling);

        for (const [child, previousRect] of positions) {
            const nextRect = child.getBoundingClientRect();
            const offsetY = previousRect.top - nextRect.top;
            if (!offsetY) continue;
            child.animate([
                { transform: `translateY(${offsetY}px)` },
                { transform: 'translateY(0)' }
            ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        }
    }

    function addLongPressSorting(list, itemSelector, saveOrder) {
        let pressTimer = null;
        let draggedItem = null;
        let moved = false;

        list.addEventListener('pointerdown', (event) => {
            if (!linkEditMode || event.target.closest('button, a')) return;
            const item = event.target.closest(itemSelector);
            if (!item) return;
            moved = false;
            pressTimer = window.setTimeout(() => {
                draggedItem = item;
                draggedItem.classList.add('is-dragging');
                if (event.pointerType === 'touch') list.setPointerCapture(event.pointerId);
            }, 350);
        });

        list.addEventListener('pointermove', (event) => {
            if (!draggedItem) return;
            moved = true;
            event.preventDefault();
            const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(itemSelector);
            if (!target || target === draggedItem || !list.contains(target)) return;
            const rect = target.getBoundingClientRect();
            moveItemSmoothly(list, draggedItem, target, event.clientY < rect.top + rect.height / 2);
        });

        const finish = async (event) => {
            window.clearTimeout(pressTimer);
            if (!draggedItem) return;
            draggedItem.classList.remove('is-dragging');
            draggedItem = null;
            if (moved) await saveOrder();
            if (event.pointerId && list.hasPointerCapture?.(event.pointerId)) list.releasePointerCapture(event.pointerId);
        };

        list.addEventListener('pointerup', finish);
        list.addEventListener('pointercancel', finish);
    }

    // 讨论区组件按需加载，避免首屏就请求 Giscus 脚本
    function loadGiscusIfNeeded() {
        const container = document.getElementById('giscus-container');
        if (!container || container.dataset.giscusLoaded === 'true') return;
        container.dataset.giscusLoaded = 'true';
        container.innerHTML = '';
        const script = document.createElement('script');
        script.src = 'https://giscus.app/client.js';
        script.async = true;
        script.crossOrigin = 'anonymous';
        const mapping = {
            repo: 'data-repo',
            repoId: 'data-repo-id',
            category: 'data-category',
            categoryId: 'data-category-id',
            mapping: 'data-mapping',
            strict: 'data-strict',
            reactionsEnabled: 'data-reactions-enabled',
            emitMetadata: 'data-emit-metadata',
            inputPosition: 'data-input-position',
            theme: 'data-theme',
            lang: 'data-lang'
        };
        Object.entries(mapping).forEach(([datasetKey, attrName]) => {
            const value = container.dataset[datasetKey];
            if (value !== undefined) script.setAttribute(attrName, value);
        });
        container.appendChild(script);
    }

    // 右下角小工具：日历与音乐各自独立，分别可收起
    function setPanelOpen(panelId, bodyId, toggleId, storageKey, open) {
        const panel = document.getElementById(panelId);
        const body = document.getElementById(bodyId);
        const toggle = document.getElementById(toggleId);
        if (!panel || !body || !toggle) return;
        panel.classList.toggle('is-collapsed', !open);
        body.inert = !open;
        body.setAttribute('aria-hidden', String(!open));
        toggle.setAttribute('aria-expanded', String(open));
        localStorage.setItem(storageKey, open ? '1' : '0');
    }

    window.setCalendarOpen = (open) => setPanelOpen('calendarPanel', 'calendarBody', 'calendarToggle', 'meow_calendar_open', open);
    window.setMusicOpen = (open) => setPanelOpen('musicPanel', 'musicBody', 'musicToggle', 'meow_music_open', open);
    window.openCalendarPanel = () => window.setCalendarOpen(true);

    document.getElementById('calendarToggle')?.addEventListener('click', () => {
        const panel = document.getElementById('calendarPanel');
        window.setCalendarOpen(panel ? panel.classList.contains('is-collapsed') : true);
    });
    document.getElementById('musicToggle')?.addEventListener('click', () => {
        const panel = document.getElementById('musicPanel');
        window.setMusicOpen(panel ? panel.classList.contains('is-collapsed') : true);
    });
    window.setCalendarOpen(localStorage.getItem('meow_calendar_open') !== '0');
    window.setMusicOpen(localStorage.getItem('meow_music_open') !== '0');

    // 标签页切换：同步内容面板、导航按钮和无障碍状态
    function switchTab(tabName, event) {
        if (event) event.preventDefault();
        if (tabName === 'other') {
            window.openCalendarPanel();
            return;
        }

        const requestedContent = document.getElementById(tabName);
        if (requestedContent?.hasAttribute('data-access-required') && !hasValidAccess()) {
            pendingTabName = tabName;
            window.openAccessModal();
            return;
        }

        tabContents.forEach((content) => content.classList.remove('active'));
        tabButtons.forEach((btn) => {
            btn.classList.remove('active');
            btn.setAttribute('aria-selected', 'false');
            btn.setAttribute('tabindex', '-1');
        });

        const selectedContent = document.getElementById(tabName);
        if (selectedContent) selectedContent.classList.add('active');

        const activeButton = [...tabButtons].find((btn) => btn.dataset.tab === tabName);
        if (activeButton) {
            activeButton.classList.add('active');
            activeButton.setAttribute('aria-selected', 'true');
            activeButton.setAttribute('tabindex', '0');
        }

        document.querySelectorAll('.side-nav-link').forEach((link) => {
            link.classList.toggle('active', link.dataset.tab === tabName);
        });

        if (tabName === 'message') document.dispatchEvent(new Event('messageTabVisible'));
        if (tabName === 'discuss') loadGiscusIfNeeded();

        localStorage.setItem(LAST_TAB_STORAGE_KEY, tabName);
    }

    window.switchTab = switchTab;

    document.querySelector('.tab-nav')?.addEventListener('keydown', (event) => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (!keys.includes(event.key)) return;
        const buttons = [...tabButtons];
        const current = buttons.indexOf(document.activeElement);
        if (current < 0) return;
        event.preventDefault();
        let next = current;
        if (event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
        if (event.key === 'ArrowRight') next = (current + 1) % buttons.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = buttons.length - 1;
        buttons[next].focus();
        switchTab(buttons[next].dataset.tab);
    });

    // 设置面板开关：点击齿轮或关闭按钮显示/隐藏设置面板
    function setSettingsOpen(open) {
        const panel = document.getElementById('settingsPanel');
        const button = document.getElementById('settingsBtn');
        if (!panel) return;
        panel.classList.toggle('active', open);
        button?.setAttribute('aria-expanded', String(open));
    }

    function toggleSettings() {
        const panel = document.getElementById('settingsPanel');
        if (!panel) return;
        setSettingsOpen(!panel.classList.contains('active'));
    }

    window.toggleSettings = toggleSettings;

    // 顶栏下拉：悬停/聚焦展开时同步 aria-expanded（展开本身由 CSS :hover 驱动）
    document.querySelectorAll('.top-group').forEach((group) => {
        const title = group.querySelector('.top-group-title');
        if (!title) return;
        const setExpanded = (value) => title.setAttribute('aria-expanded', String(value));
        group.addEventListener('mouseenter', () => setExpanded(true));
        group.addEventListener('mouseleave', () => setExpanded(false));
        title.addEventListener('focus', () => setExpanded(true));
        group.addEventListener('focusout', (event) => {
            if (!group.contains(event.relatedTarget)) setExpanded(false);
        });
    });

    // 访问暗号：通过 Supabase RPC 校验，成功后 30 天内免重复输入
    (function() {
        const accessButton = document.getElementById('accessButton');
        const accessModal = document.getElementById('accessModal');
        const accessClose = document.getElementById('accessClose');
        const accessForm = document.getElementById('accessForm');
        const accessStatus = document.getElementById('accessStatus');
        const accessSubmit = document.getElementById('accessSubmit');
        const accessPassword = document.getElementById('accessPassword');
        const accessLogout = document.getElementById('accessLogout');
        const changeCodeForm = document.getElementById('changeCodeForm');
        const newNormalCode = document.getElementById('newNormalCode');
        const confirmNormalCode = document.getElementById('confirmNormalCode');
        const changeCodeSubmit = document.getElementById('changeCodeSubmit');
        const changeCodeStatus = document.getElementById('changeCodeStatus');
        const supabaseClient = window.supabaseClient;
        let accessReturnFocus = null;

        function setAccessStatus(message, isError = false) {
            accessStatus.textContent = message;
            accessStatus.classList.toggle('status-error', isError);
        }

        function openAccessModal() {
            accessReturnFocus = document.activeElement;
            accessModal.classList.add('active');
            accessModal.setAttribute('aria-hidden', 'false');
            accessPassword.focus();
        }

        function closeAccessModal() {
            accessModal.classList.remove('active');
            accessModal.setAttribute('aria-hidden', 'true');
            if (accessReturnFocus?.isConnected) accessReturnFocus.focus();
            accessReturnFocus = null;
        }

        bindModalKeys(accessModal, closeAccessModal);

        function logoutAccess() {
            localStorage.removeItem(ACCESS_STORAGE_KEY);
            localStorage.removeItem(ACCESS_TOKEN_KEY);
            localStorage.removeItem(ACCESS_ROLE_KEY);
            applyAccessState();
            accessForm.reset();
            setAccessStatus('已退出暗号授权喵~');
            closeAccessModal();
        }

        window.openAccessModal = openAccessModal;

        accessButton.addEventListener('click', openAccessModal);
        accessLogout.addEventListener('click', logoutAccess);
        accessClose.addEventListener('click', closeAccessModal);
        accessModal.addEventListener('click', (event) => {
            if (event.target === accessModal) closeAccessModal();
        });

        document.querySelectorAll('details[data-access-required]').forEach((details) => {
            details.addEventListener('click', (event) => {
                if (!hasValidAccess()) {
                    event.preventDefault();
                    details.open = false;
                    pendingTabName = 'recommendations';
                    openAccessModal();
                }
            }, true);
        });

        accessForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!supabaseClient) {
                setAccessStatus('Supabase 尚未配置完成喵~', true);
                return;
            }

            accessSubmit.disabled = true;
            const { data, error } = await supabaseClient.rpc('verify_site_password', {
                p_password: accessPassword.value
            });
            accessSubmit.disabled = false;

            if (error || !data?.granted || !data?.token) {
                setAccessStatus(error?.message || '暗号不正确，请联系管理员喵~', true);
                return;
            }

            localStorage.setItem(ACCESS_STORAGE_KEY, String(Date.now()));
            localStorage.setItem(ACCESS_TOKEN_KEY, data.token);
            localStorage.setItem(ACCESS_ROLE_KEY, data.role === 'admin' ? 'admin' : 'normal');
            applyAccessState();
            setAccessStatus(data.role === 'admin' ? '管理员暗号验证成功喵~' : '暗号验证成功喵~');
            accessForm.reset();
            closeAccessModal();
            const targetTab = pendingTabName;
            pendingTabName = null;
            if (targetTab === 'recommendations') {
                document.querySelector('details[data-access-required]')?.setAttribute('open', '');
            } else if (targetTab) {
                switchTab(targetTab);
            }
        });

        changeCodeForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!window.hasAdminAccess()) {
                changeCodeStatus.textContent = '需要管理员暗号喵~';
                return;
            }

            const nextCode = newNormalCode.value;
            if (nextCode !== confirmNormalCode.value) {
                changeCodeStatus.textContent = '两次输入的暗号不一致喵~';
                return;
            }
            if (nextCode.length < 6) {
                changeCodeStatus.textContent = '普通暗号至少需要 6 个字符喵~';
                return;
            }
            if (!window.confirm('第一次确认：确定要修改普通暗号吗？')
                || !window.confirm('第二次确认：旧普通暗号将立即失效，仍要继续吗？')) return;

            changeCodeSubmit.disabled = true;
            const { error } = await supabaseClient.rpc('admin_update_normal_password', {
                p_access_token: window.getAccessToken(),
                p_new_password: nextCode
            });
            changeCodeSubmit.disabled = false;
            if (error) {
                changeCodeStatus.textContent = error.message || '普通暗号修改失败喵~';
                return;
            }

            changeCodeForm.reset();
            changeCodeStatus.textContent = '普通暗号已更新喵~';
        });
    })();

    applyAccessState();

    const savedTab = localStorage.getItem(LAST_TAB_STORAGE_KEY);
    if (savedTab && document.getElementById(savedTab)) {
        switchTab(savedTab);
    }

    // 点击面板外部自动关闭设置面板
    document.addEventListener('click', (event) => {
        const panel = document.getElementById('settingsPanel');
        const button = document.getElementById('settingsBtn');
        if (!panel || !button) return;
        if (!panel.contains(event.target) && !button.contains(event.target)) {
            setSettingsOpen(false);
        }
    });

    // 通过 CSS 变量实时换色，无需改文件或重新部署
    function applyThemeHue(hue) {
        const root = document.documentElement.style;
        root.setProperty('--primary', `hsl(${hue} 90% 60%)`);
        root.setProperty('--primary-light', `hsl(${hue} 90% 76%)`);
        root.setProperty('--primary-dark', `hsl(${hue} 82% 46%)`);
        root.setProperty('--accent', `hsl(${(hue + 24) % 360} 90% 70%)`);
        root.setProperty('--glass-shadow', `hsla(${hue} 80% 55% / 0.12)`);
    }

    // 效果设置同步：更新背景亮度、粒子参数和点击文字开关，并持久化到本地
    function updateEffects() {
        const brightness = document.getElementById('bgBrightness').value;
        const themeHue = document.getElementById('themeHue').value;
        const trailCount = document.getElementById('trailCount').value;
        const trailMinSize = document.getElementById('trailMinSize').value;
        const trailMaxSize = document.getElementById('trailMaxSize').value;
        const trailSpeed = document.getElementById('trailSpeed').value;
        const trailLife = document.getElementById('trailLife').value;
        const trailGravity = document.getElementById('trailGravity').value;
        const trailSpread = document.getElementById('trailSpread').value;
        const particleEnabled = document.getElementById('particleToggle').checked;
        const clickTextEnabled = document.getElementById('clickTextToggle').checked;

        document.getElementById('brightnessValue').textContent = brightness;
        document.getElementById('themeHueValue').textContent = `${themeHue}°`;
        applyThemeHue(Number(themeHue));
        document.getElementById('trailCountValue').textContent = trailCount;
        document.getElementById('trailMinSizeValue').textContent = trailMinSize;
        document.getElementById('trailMaxSizeValue').textContent = trailMaxSize;
        document.getElementById('trailSpeedValue').textContent = trailSpeed;
        document.getElementById('trailLifeValue').textContent = trailLife;
        document.getElementById('trailGravityValue').textContent = trailGravity;
        document.getElementById('trailSpreadValue').textContent = `${trailSpread}°`;

        document.documentElement.style.setProperty('--bg-brightness', (brightness / 100).toFixed(2));

        window.__trailEnabled = particleEnabled;
        window.__clickTextEnabled = clickTextEnabled;

        localStorage.setItem('effectSettings', JSON.stringify({
            brightness,
            themeHue,
            particleEnabled,
            clickTextEnabled,
            trailCount,
            trailMinSize,
            trailMaxSize,
            trailSpeed,
            trailLife,
            trailGravity,
            trailSpread
        }));
    }

    window.updateEffects = updateEffects;

    // 加载上次保存的效果设置；没有历史记录时使用 HTML 中的默认值
    function loadEffectSettings() {
        const saved = localStorage.getItem('effectSettings');
        if (saved) {
            try {
                const settings = JSON.parse(saved);
                document.getElementById('bgBrightness').value = settings.brightness || 100;
                document.getElementById('themeHue').value = settings.themeHue ?? 210;
                document.getElementById('particleToggle').checked = settings.particleEnabled !== false;
                document.getElementById('clickTextToggle').checked = settings.clickTextEnabled !== false;
                document.getElementById('trailCount').value = settings.trailCount || 2;
                document.getElementById('trailMinSize').value = settings.trailMinSize ?? 2.5;
                document.getElementById('trailMaxSize').value = settings.trailMaxSize ?? 8;
                document.getElementById('trailSpeed').value = settings.trailSpeed ?? 0.6;
                document.getElementById('trailLife').value = settings.trailLife ?? 50;
                document.getElementById('trailGravity').value = settings.trailGravity ?? 0.05;
                document.getElementById('trailSpread').value = settings.trailSpread ?? 10;
            } catch (error) {
                console.error('Failed to load effect settings:', error);
            }
        }

        updateEffects();
    }

    document.querySelectorAll('input[type="range"]').forEach((input) => {
        input.addEventListener('input', updateEffects);
    });

    document.getElementById('particleToggle').addEventListener('change', updateEffects);
    document.getElementById('clickTextToggle').addEventListener('change', updateEffects);
    document.getElementById('themeReset')?.addEventListener('click', () => {
        document.getElementById('themeHue').value = 210;
        updateEffects();
    });

    loadEffectSettings();

    // 鼠标粒子系统：创建、更新和绘制跟随指针的粒子
    (function() {
        const canvas = document.getElementById('cursor-fx-canvas');
        const ctx = canvas.getContext('2d');
        let particles = [];
        let mouseX = -100;
        let mouseY = -100;
        let moveDirectionX = 0;
        let moveDirectionY = -1;
        let mouseInPage = false;
        let lastMoveTime = 0;
        let lastFrameTime = performance.now();

        const MAX_PARTICLES = 800;
        const COLORS = ['#0077b6', '#00b4d8', '#48cae4', '#90e0ef', '#023e8a', '#0096c7', '#00a8e8', '#7ec8e3'];
        const RGB_CACHE = new Map(COLORS.map((hex) => {
            const value = hex.replace('#', '');
            return [hex, `${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}`];
        }));
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let rafId = null;
        let resizeTimer = null;

        function clearCanvas() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
        }

        function ensureAnimating() {
            if (reduceMotion || !window.__trailEnabled || rafId !== null) return;
            lastFrameTime = performance.now();
            rafId = requestAnimationFrame(animate);
        }

        function readTrailSettings() {
            return {
                count: Number(document.getElementById('trailCount').value || 2),
                minSize: Number(document.getElementById('trailMinSize').value || 5),
                maxSize: Number(document.getElementById('trailMaxSize').value || 12.5),
                speed: Number(document.getElementById('trailSpeed').value || 0.3),
                life: Number(document.getElementById('trailLife').value || 90),
                gravity: Number(document.getElementById('trailGravity').value || 0),
                spread: Number(document.getElementById('trailSpread').value || 70)
            };
        }

        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = window.innerWidth * dpr;
            canvas.height = window.innerHeight * dpr;
            canvas.style.width = window.innerWidth + 'px';
            canvas.style.height = window.innerHeight + 'px';
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.scale(dpr, dpr);
        }

        function getColor(particle, lifeRatio) {
            return `rgba(${particle.rgb}, ${0.95 * lifeRatio})`;
        }

        function drawShape(x, y, size, lifeRatio, shape) {
            const s = size * (0.3 + 0.7 * lifeRatio);
            ctx.beginPath();

            switch (shape) {
                case 'circle':
                    ctx.arc(x, y, s, 0, Math.PI * 2);
                    break;
                case 'square':
                    ctx.rect(x - s, y - s, s * 2, s * 2);
                    break;
                case 'star':
                    for (let i = 0; i < 5; i++) {
                        const a = (i * 4 * Math.PI) / 5 - Math.PI / 2;
                        const ox = x + Math.cos(a) * s;
                        const oy = y + Math.sin(a) * s;
                        if (i === 0) ctx.moveTo(ox, oy);
                        else ctx.lineTo(ox, oy);
                        const ia = a + (2 * Math.PI) / 10;
                        ctx.lineTo(x + Math.cos(ia) * s * 0.38, y + Math.sin(ia) * s * 0.38);
                    }
                    ctx.closePath();
                    break;
                case 'diamond':
                    ctx.moveTo(x, y - s);
                    ctx.lineTo(x + s, y);
                    ctx.lineTo(x, y + s);
                    ctx.lineTo(x - s, y);
                    ctx.closePath();
                    break;
                default:
                    ctx.arc(x, y, s, 0, Math.PI * 2);
            }

            ctx.fill();
        }

        function spawnParticles(x, y, config) {
            const count = Math.max(1, Math.round(config.count));
            const baseAngle = Math.atan2(-moveDirectionY, -moveDirectionX);
            const spreadRadians = config.spread * Math.PI / 180;
            for (let i = 0; i < count; i++) {
                if (particles.length >= MAX_PARTICLES) break;
                const angle = baseAngle + (Math.random() - 0.5) * spreadRadians;
                const speed = (0.5 + Math.random() * 2.5) * config.speed;
                const size = config.minSize + Math.random() * (config.maxSize - config.minSize);
                const life = config.life + Math.floor(Math.random() * config.life * 0.6);
                const color = COLORS[Math.floor(Math.random() * COLORS.length)];
                particles.push({
                    x,
                    y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    size,
                    life,
                    maxLife: life,
                    color,
                    rgb: RGB_CACHE.get(color),
                    shape: 'star',
                    rot: Math.random() * Math.PI * 2,
                    rS: (Math.random() - 0.5) * 0.15
                });
            }
        }

        function updateParticles(dt, config) {
            for (let i = particles.length - 1; i >= 0; i--) {
                const p = particles[i];
                p.x += p.vx * dt * 60;
                p.y += p.vy * dt * 60;
                p.vy += config.gravity * dt * 60;
                p.life -= dt * 60;
                p.rot += p.rS;
                if (p.life <= 0) particles.splice(i, 1);
            }
        }

        function drawParticles() {
            clearCanvas();

            for (const p of particles) {
                const lifeRatio = Math.max(0, p.life / p.maxLife);
                ctx.save();
                ctx.globalAlpha = Math.max(0, 0.95 * lifeRatio);
                ctx.fillStyle = getColor(p, lifeRatio);
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                drawShape(0, 0, p.size * lifeRatio, lifeRatio, p.shape);
                ctx.restore();
            }
        }

        function animate(ts) {
            const dt = Math.min(0.032, (ts - lastFrameTime) / 1000 || 0.016);
            lastFrameTime = ts;
            rafId = null;

            const config = readTrailSettings();
            const spawning = mouseInPage && ts - lastMoveTime < 80 && !reduceMotion;
            if (spawning) spawnParticles(mouseX, mouseY, config);

            updateParticles(dt, config);
            drawParticles();

            // 没有粒子且鼠标已停止时暂停动画，避免空转
            if (particles.length > 0 || spawning) rafId = requestAnimationFrame(animate);
        }

        document.addEventListener('mousemove', (event) => {
            const deltaX = event.clientX - mouseX;
            const deltaY = event.clientY - mouseY;
            const distance = Math.hypot(deltaX, deltaY);
            if (distance > 0) {
                moveDirectionX = deltaX / distance;
                moveDirectionY = deltaY / distance;
            }
            mouseX = event.clientX;
            mouseY = event.clientY;
            mouseInPage = true;
            lastMoveTime = performance.now();
            ensureAnimating();
        });

        document.addEventListener('mouseleave', () => {
            mouseInPage = false;
        });

        document.addEventListener('mouseenter', (event) => {
            mouseX = event.clientX;
            mouseY = event.clientY;
            mouseInPage = true;
            lastMoveTime = performance.now();
            ensureAnimating();
        });

        document.addEventListener('touchmove', (event) => {
            if (event.touches[0]) {
                mouseX = event.touches[0].clientX;
                mouseY = event.touches[0].clientY;
                mouseInPage = true;
                lastMoveTime = performance.now();
                ensureAnimating();
            }
        }, { passive: true });

        document.addEventListener('touchend', () => {
            mouseInPage = false;
        });

        document.getElementById('particleToggle').addEventListener('change', () => {
            const enabled = document.getElementById('particleToggle').checked && !reduceMotion;
            if (!enabled) {
                particles = [];
                clearCanvas();
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
            } else {
                ensureAnimating();
            }
        });

        window.addEventListener('resize', () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(resize, 150);
        });
        resize();
    })();

    // 点击文字特效：左键点击时生成平滑上浮并淡出的文字
    (function() {
        const clickTextToggle = document.getElementById('clickTextToggle');
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const words = ['✨', '🐱', '喵', '❤', '萌', '可爱', '太赞了', '棒棒哒', '喜欢', '美', '舒服', '绝了', '✓'];
        let clickIndex = 0;

        document.addEventListener('click', (event) => {
            if (event.button !== 0 || !clickTextToggle.checked || reduceMotion) return;

            const clickX = event.clientX;
            const clickY = event.clientY;

            const word = words[clickIndex % words.length];
            clickIndex += 1;

            const span = document.createElement('span');
            span.textContent = word;
            span.style.cssText = `
                position: fixed;
                left: ${clickX}px;
                top: ${clickY}px;
                z-index: 99999999;
                pointer-events: none;
                font-size: ${16 + Math.random() * 16}px;
                font-weight: bold;
                color: rgb(${Math.floor(Math.random() * 255)}, ${Math.floor(Math.random() * 255)}, ${Math.floor(Math.random() * 255)});
                text-shadow: 0 0 10px rgba(74, 158, 255, 0.5);
                user-select: none;
                will-change: transform, opacity;
            `;

            document.body.appendChild(span);

            const startX = clickX;
            const startY = clickY;
            const driftX = (Math.random() - 0.5) * 24;
            const driftY = -30 - Math.random() * 18;
            const rotation = (Math.random() - 0.5) * 18;
            const startTime = performance.now();
            const duration = 650;

            function tick(now) {
                const elapsed = now - startTime;
                const progress = Math.min(elapsed / duration, 1);
                const eased = 1 - Math.pow(1 - progress, 3);

                const x = startX + driftX * eased;
                const y = startY + driftY * eased;
                const opacity = 1 - progress;

                span.style.left = `${x}px`;
                span.style.top = `${y}px`;
                span.style.opacity = opacity;
                span.style.transform = `translate(-50%, -100%) rotate(${rotation * (1 - progress)}deg)`;

                if (progress < 1) {
                    requestAnimationFrame(tick);
                } else {
                    span.remove();
                }
            }

            requestAnimationFrame(tick);
        });
    })();

    // 站长推荐：内容从 Supabase 加载，管理员可增删改链接
    (function() {
        const list = document.getElementById('recommendationLinks');
        const form = document.getElementById('recommendationForm');
        const idInput = document.getElementById('recommendationId');
        const titleInput = document.getElementById('recommendationTitle');
        const urlInput = document.getElementById('recommendationUrl');
        const cancelButton = document.getElementById('recommendationCancel');
        const deleteButton = document.getElementById('recommendationDelete');
        const supabaseClient = window.supabaseClient;

        function getWebUrl(value) {
            const text = String(value || '').trim();
            if (/^https?:\/\//i.test(text)) return text;
            return /^[\w-]+(\.[\w-]+)+(\/[^\s]*)?$/i.test(text) ? `https://${text}` : '';
        }

        function escapeHtml(text) {
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }

        function clearForm() {
            form.reset();
            idInput.value = '';
            deleteButton.disabled = true;
        }

        async function loadRecommendations() {
            if (!supabaseClient || !window.getAccessToken()) {
                list.innerHTML = '<li class="empty-recommendations">请先输入暗号查看推荐链接喵~</li>';
                return;
            }

            const { data, error } = await supabaseClient.rpc('get_recommendations', {
                p_access_token: window.getAccessToken()
            });
            if (error) {
                list.innerHTML = '<li class="empty-recommendations">推荐链接加载失败喵~</li>';
                return;
            }

            list.innerHTML = data?.length ? data.map((item) => {
                const webUrl = getWebUrl(item.url);
                const faviconUrl = webUrl
                    ? `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(webUrl)}&sz=32`
                    : 'Resources/TX.png';
                return `
                <li draggable="true" data-recommendation-id="${item.id}">
                    <a href="${escapeHtml(webUrl || item.url)}" target="_blank" rel="noopener noreferrer"><img class="link-favicon" src="${escapeHtml(faviconUrl)}" alt="" width="16" height="16" loading="lazy" onerror="this.onerror=null;this.src='Resources/TX.png';">${escapeHtml(item.title)}</a>
                    <span class="recommendation-drag-handle admin-only" title="点击连接编辑，拖动六点排序" aria-label="点击连接编辑，拖动六点排序">⠿</span>
                </li>
            `;
            }).join('') : '<li class="empty-recommendations">暂无推荐链接喵~</li>';
            document.body.classList.toggle('is-admin', window.hasAdminAccess());
        }

        async function saveRecommendationOrder() {
            if (!window.hasAdminAccess() || !linkEditMode) return;
            const ids = [...list.querySelectorAll('[data-recommendation-id]')]
                .map((item) => Number(item.dataset.recommendationId));
            const { error } = await supabaseClient.rpc('admin_reorder_recommendations', {
                p_access_token: window.getAccessToken(),
                p_ids: ids
            });
            if (error) {
                window.alert(error.message || '推荐链接排序保存失败喵~');
                await loadRecommendations();
            }
        }

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!window.hasAdminAccess()) return window.openAccessModal();
            const payload = {
                p_access_token: window.getAccessToken(),
                p_id: idInput.value ? Number(idInput.value) : null,
                p_title: titleInput.value.trim(),
                p_url: urlInput.value.trim()
            };
            const { error } = await supabaseClient.rpc('admin_upsert_recommendation', payload);
            if (error) return window.alert(error.message);
            clearForm();
            await loadRecommendations();
        });

        cancelButton.addEventListener('click', clearForm);
        list.addEventListener('dragstart', (event) => {
            const item = event.target.closest('[data-recommendation-id]');
            if (!window.hasAdminAccess() || !linkEditMode || !item) return event.preventDefault();
            item.classList.add('is-dragging');
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', item.dataset.recommendationId);
        });
        list.addEventListener('dragover', (event) => {
            if (!linkEditMode) return;
            event.preventDefault();
            const dragging = list.querySelector('.is-dragging');
            const target = event.target.closest('[data-recommendation-id]');
            if (!dragging || !target || dragging === target) return;
            const targetRect = target.getBoundingClientRect();
            moveItemSmoothly(list, dragging, target, event.clientY < targetRect.top + targetRect.height / 2);
        });
        list.addEventListener('dragend', async () => {
            if (!linkEditMode) return;
            const dragging = list.querySelector('.is-dragging');
            if (!dragging) return;
            dragging.classList.remove('is-dragging');
            await saveRecommendationOrder();
        });
        addLongPressSorting(list, '[data-recommendation-id]', saveRecommendationOrder);
        document.addEventListener('click', async (event) => {
            const recommendationLink = event.target.closest('#recommendationLinks a');
            if (recommendationLink && window.hasAdminAccess() && linkEditMode) {
                event.preventDefault();
                const recommendation = recommendationLink.closest('[data-recommendation-id]');
                const { data } = await supabaseClient.rpc('get_recommendation', {
                    p_access_token: window.getAccessToken(),
                    p_id: Number(recommendation.dataset.recommendationId)
                });
                const item = Array.isArray(data) ? data[0] : data;
                if (item) {
                    idInput.value = item.id;
                    titleInput.value = item.title;
                    urlInput.value = item.url;
                    deleteButton.disabled = false;
                    form.style.display = 'flex';
                    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
                return;
            }
        });

        deleteButton.addEventListener('click', async () => {
            if (!window.hasAdminAccess() || !idInput.value) return;
            if (!await window.requestDeleteConfirmation('确定要删除这条推荐链接吗？')) return;
            const { error } = await supabaseClient.rpc('admin_delete_recommendation', {
                p_access_token: window.getAccessToken(),
                p_id: Number(idInput.value)
            });
            if (error) return window.alert(error.message);
            clearForm();
            form.style.display = 'none';
            await loadRecommendations();
        });

        document.addEventListener('accessGranted', loadRecommendations);
        loadRecommendations();
    })();

    // 普通分类链接公开读取，管理员可增删改
    (function() {
        const supabaseClient = window.supabaseClient;
        const CATEGORIES = ['contact', 'study', 'ai', 'article'];
        const CATEGORY_NAMES = {
            contact: '📞 联系方式喵',
            study: '📚 学习网站',
            ai: '🤖 AI',
            article: '📝 文章'
        };

        function ensureCategoryShells() {
            const container = document.getElementById('categoryList');
            if (!container || container.children.length) return;
            container.innerHTML = CATEGORIES.map((categoryId) => `
                <details class="category-item">
                    <summary class="category-summary"><span>${CATEGORY_NAMES[categoryId]}</span></summary>
                    <ul class="category-links" data-category-id="${categoryId}"><li class="category-loading">加载中喵~</li></ul>
                    <form class="category-admin-form admin-only" data-category-id="${categoryId}">
                        <input type="hidden" class="cat-link-id">
                        <input type="text" class="cat-link-title" placeholder="链接名称" required>
                        <input type="text" class="cat-link-url" placeholder="网址或联系方式（选填）">
                        <div class="admin-form-actions">
                            <button class="btn cat-save-btn" type="submit">保存</button>
                            <button class="delete-link-button cat-delete-form-btn" type="button" disabled>删除</button>
                            <button class="admin-cancel-button cat-cancel-btn" type="button">取消</button>
                        </div>
                    </form>
                </details>
            `).join('');
        }

        function getWebUrl(value) {
            const text = String(value || '').trim();
            if (/^https?:\/\//i.test(text)) return text;
            return /^[\w-]+(\.[\w-]+)+(\/[^\s]*)?$/i.test(text) ? `https://${text}` : '';
        }

        function getFaviconUrl(url) {
            if (!url) return '';
            try {
                new URL(url);
                return `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(url)}&sz=32`;
            } catch {
                return '';
            }
        }

        function escapeHtml(text) {
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }

        function getCategoryList(categoryId) {
            return document.querySelector(`.category-links[data-category-id="${categoryId}"]`);
        }

        function getCategoryForm(categoryId) {
            return document.querySelector(`.category-admin-form[data-category-id="${categoryId}"]`);
        }

        function clearCategoryForm(categoryId) {
            const form = getCategoryForm(categoryId);
            if (!form) return;
            form.querySelector('.cat-link-id').value = '';
            form.querySelector('.cat-link-title').value = '';
            form.querySelector('.cat-link-url').value = '';
            form.querySelector('.cat-delete-form-btn').disabled = true;
        }

        function renderCategoryLinks(categoryId, links) {
            const list = getCategoryList(categoryId);
            if (!list) return;

            if (!links || links.length === 0) {
                list.innerHTML = `<li class="category-loading">暂无链接，管理员可点击编辑添加喵~</li>`;
                return;
            }

            list.innerHTML = links.map((item) => {
                const contactValue = escapeHtml(item.url || '');
                const webUrl = getWebUrl(item.url);
                const isWebUrl = Boolean(webUrl);
                const favicon = isWebUrl ? getFaviconUrl(webUrl) : '';
                const faviconSource = favicon || 'Resources/TX.png';
                const faviconHtml = `<img class="link-favicon" src="${escapeHtml(faviconSource)}" alt="" width="16" height="16" loading="lazy" onerror="this.onerror=null;this.src='Resources/TX.png';">`;
                const contactPrefix = categoryId === 'contact' && contactValue ? `${escapeHtml(item.title)} : ` : '';
                const displayTitle = categoryId === 'contact' && contactValue ? contactValue : escapeHtml(item.title);
                const linkHtml = isWebUrl
                    ? `<a href="${escapeHtml(webUrl)}" target="_blank" rel="noopener noreferrer">${faviconHtml}${contactPrefix}${displayTitle}</a>`
                    : `<span class="editable-link">${faviconHtml}${contactPrefix}${displayTitle || escapeHtml(item.title)}</span>`;
                return `<li draggable="true" data-cat-link-id="${item.id}" data-cat-category="${categoryId}" data-cat-order="${Number(item.display_order) || 0}" data-cat-title="${escapeHtml(item.title)}" data-cat-url="${contactValue}">${linkHtml}<span class="recommendation-drag-handle admin-only" title="长按并拖动排序" aria-label="长按并拖动排序">⠿</span></li>`;
            }).join('');
        }

        async function saveCategoryOrder(categoryId) {
            if (!window.hasAdminAccess() || !linkEditMode) return;
            const list = getCategoryList(categoryId);
            const ids = [...list.querySelectorAll('[data-cat-link-id]')]
                .map((item) => Number(item.dataset.catLinkId));
            const { error } = await supabaseClient.rpc('admin_reorder_category_links', {
                p_access_token: window.getAccessToken(),
                p_category_id: categoryId,
                p_ids: ids
            });
            if (error) {
                window.alert(error.message || '链接排序保存失败喵~');
                await loadCategoryLinks(categoryId);
            }
        }

        function addCategorySorting(categoryId) {
            const list = getCategoryList(categoryId);
            if (!list) return;
            list.addEventListener('dragstart', (event) => {
                const item = event.target.closest('[data-cat-link-id]');
                if (!window.hasAdminAccess() || !linkEditMode || !item) return event.preventDefault();
                item.classList.add('is-dragging');
                event.dataTransfer.effectAllowed = 'move';
            });
            list.addEventListener('dragover', (event) => {
                if (!linkEditMode) return;
                event.preventDefault();
                const dragging = list.querySelector('.is-dragging');
                const target = event.target.closest('[data-cat-link-id]');
                if (!dragging || !target || dragging === target) return;
                const rect = target.getBoundingClientRect();
                moveItemSmoothly(list, dragging, target, event.clientY < rect.top + rect.height / 2);
            });
            list.addEventListener('dragend', async () => {
                const dragging = list.querySelector('.is-dragging');
                if (!dragging) return;
                dragging.classList.remove('is-dragging');
                await saveCategoryOrder(categoryId);
            });
            addLongPressSorting(list, '[data-cat-link-id]', () => saveCategoryOrder(categoryId));
        }

        async function loadCategoryLinks(categoryId) {
            if (!supabaseClient) {
                const list = getCategoryList(categoryId);
                if (list) list.innerHTML = '<li class="category-loading">数据库尚未配置喵~</li>';
                return;
            }

            const { data, error } = await supabaseClient.rpc('get_category_links', {
                p_category_id: categoryId
            });

            if (error) {
                console.error('加载分类链接失败:', error);
                const list = getCategoryList(categoryId);
                if (list) list.innerHTML = '<li class="category-loading">链接加载失败喵~</li>';
                return;
            }

            renderCategoryLinks(categoryId, data);
            window.__categoryLinksCache = window.__categoryLinksCache || {};
            window.__categoryLinksCache[categoryId] = data || [];
            document.body.classList.toggle('is-admin', window.hasAdminAccess());
        }

        async function loadAllCategoryLinks() {
            ensureCategoryShells();
            await Promise.all(CATEGORIES.map((catId) => loadCategoryLinks(catId)));
            document.dispatchEvent(new CustomEvent('categoryLinksLoaded', {
                detail: window.__categoryLinksCache || {}
            }));
        }

        ensureCategoryShells();
        CATEGORIES.forEach(addCategorySorting);

        // 管理员直接点击链接进入编辑
        document.addEventListener('click', (event) => {
            const link = event.target.closest('.category-links a, .category-links .editable-link');
            if (link && window.hasAdminAccess() && linkEditMode) {
                event.preventDefault();
                const item = link.closest('[data-cat-link-id]');
                const form = getCategoryForm(item.dataset.catCategory);
                if (form) {
                    form.querySelector('.cat-link-id').value = item.dataset.catLinkId;
                    form.querySelector('.cat-link-title').value = item.dataset.catTitle;
                    form.querySelector('.cat-link-url').value = item.dataset.catUrl;
                    form.querySelector('.cat-delete-form-btn').disabled = false;
                    form.closest('details')?.setAttribute('open', '');
                    form.style.display = 'flex';
                    form.querySelector('.cat-link-title').focus();
                }
                return;
            }
        });

        document.addEventListener('click', async (event) => {
            const deleteButton = event.target.closest('.cat-delete-form-btn');
            if (!deleteButton || !window.hasAdminAccess()) return;
            const form = deleteButton.closest('.category-admin-form');
            const idInput = form?.querySelector('.cat-link-id');
            if (!form || !idInput?.value) return;
            if (!await window.requestDeleteConfirmation('确定要删除这条链接吗？')) return;

            const { error } = await supabaseClient.rpc('admin_delete_category_link', {
                p_access_token: window.getAccessToken(),
                p_id: Number(idInput.value)
            });
            if (error) return window.alert(error.message);
            const categoryId = form.dataset.categoryId;
            clearCategoryForm(categoryId);
            form.style.display = 'none';
            await loadCategoryLinks(categoryId);
        });

        // 保存链接
        document.addEventListener('submit', async (event) => {
            const form = event.target.closest('.category-admin-form');
            if (!form || !window.hasAdminAccess()) return;
            event.preventDefault();

            const categoryId = form.dataset.categoryId;
            const idInput = form.querySelector('.cat-link-id');
            const titleInput = form.querySelector('.cat-link-title');
            const urlInput = form.querySelector('.cat-link-url');

            // 新建时排到末尾；编辑时保留原位置
            const list = getCategoryList(categoryId);
            const existingItems = list ? [...list.querySelectorAll('[data-cat-link-id]')] : [];
            const maxOrder = existingItems.length
                ? Math.max(...existingItems.map((item) => Number(item.dataset.catOrder) || 0))
                : 0;
            const editingItem = idInput.value
                ? existingItems.find((item) => item.dataset.catLinkId === idInput.value)
                : null;

            const payload = {
                p_access_token: window.getAccessToken(),
                p_id: idInput.value ? Number(idInput.value) : null,
                p_category_id: categoryId,
                p_title: titleInput.value.trim(),
                p_url: urlInput.value.trim(),
                p_display_order: editingItem ? Number(editingItem.dataset.catOrder || 0) : maxOrder + 1
            };

            const { error } = await supabaseClient.rpc('admin_upsert_category_link', payload);
            if (error) return window.alert(error.message);

            clearCategoryForm(categoryId);
            // 关闭编辑表单
            form.style.display = 'none';
            await loadCategoryLinks(categoryId);
        });

        // 取消编辑
        document.addEventListener('click', (event) => {
            const cancelBtn = event.target.closest('.cat-cancel-btn');
            if (!cancelBtn) return;

            const form = cancelBtn.closest('.category-admin-form');
            if (!form) return;

            const categoryId = form.dataset.categoryId;
            clearCategoryForm(categoryId);
            form.style.display = 'none';
        });

        // 删除链接
        document.addEventListener('click', async (event) => {
            const deleteBtn = event.target.closest('[data-cat-delete]');
            if (!deleteBtn || !window.hasAdminAccess()) return;

            if (!await window.requestDeleteConfirmation('确定要删除这条链接吗？')) return;

            const { error } = await supabaseClient.rpc('admin_delete_category_link', {
                p_access_token: window.getAccessToken(),
                p_id: Number(deleteBtn.dataset.catDelete)
            });

            if (error) return window.alert(error.message);
            await loadCategoryLinks(deleteBtn.dataset.catCategory);
        });

        loadAllCategoryLinks();
    })();

    // 留言板逻辑：校验、提交、转义并渲染 Supabase 云端留言
    (function() {
        const form = document.getElementById('messageForm');
        const list = document.getElementById('messageList');
        const supabaseClient = window.supabaseClient;
        const MAX_CONTENT_LENGTH = 600;

        function escapeHtml(text) {
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }

        function formatMessageTime(value) {
            if (!value) return '';
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return '';
            return new Intl.DateTimeFormat('zh-CN', {
                year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', hour12: false
            }).format(date);
        }

        async function loadMessages() {
            if (!supabaseClient) return [];

            const { data, error } = await supabaseClient
                .from('messages')
                .select('id, name, contact, content, image_url, link_url, created_at')
                .order('created_at', { ascending: true });

            if (error) {
                console.error('Failed to load Supabase messages:', error);
                list.innerHTML = '<div class="message-status">留言服务暂时不可用，请稍后再试喵~</div>';
                return [];
            }

            const messages = data || [];
            window.__messagesCache = messages;
            document.dispatchEvent(new CustomEvent('messagesLoaded', { detail: messages }));
            return messages;
        }

        function showMessageNotice(message) {
            window.alert(message);
        }

        function setupExpandableMessages() {
            list.querySelectorAll('.message-item').forEach((item) => {
                const content = item.querySelector('.msg-content');
                const toggle = item.querySelector('.msg-expand');
                if (!content || !toggle) return;
                if (item.dataset.expandReady === 'true') return;
                if (content.offsetParent === null) return;

                const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
                const isMultiLine = content.scrollHeight > lineHeight * 1.25;
                if (!isMultiLine) {
                    toggle.remove();
                    return;
                }

                item.classList.add('has-expand');
                content.classList.add('is-collapsed');
                item.dataset.expandReady = 'true';
                toggle.addEventListener('click', () => {
                    const expanded = content.classList.toggle('is-expanded');
                    content.classList.toggle('is-collapsed', !expanded);
                    toggle.textContent = expanded ? '⌃' : '⌄';
                    toggle.setAttribute('aria-label', expanded ? '收起留言' : '展开留言');
                });
            });
        }

        document.addEventListener('messageTabVisible', setupExpandableMessages);

        async function renderMessages() {
            const messages = await loadMessages();
            if (messages.length === 0) {
                list.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-secondary);">还没有留言呢~ 快来写第一条吧喵 (ฅ´ωฅ)</div>';
                return;
            }

            list.innerHTML = messages.slice().reverse().map((message) => `
                <div class="message-item">
                    <span class="msg-author">${escapeHtml(message.name)}</span>
                    <span class="msg-time">${formatMessageTime(message.created_at)}</span>
                    ${message.contact ? `<div class="msg-contact">联系方式：${escapeHtml(message.contact)}</div>` : ''}
                    <div class="msg-content">${escapeHtml(message.content).replace(/\n/g, '<br>')}</div>
                    ${message.image_url ? `<img class="msg-image" src="${escapeHtml(message.image_url)}" alt="留言图片" loading="lazy">` : ''}
                    ${message.link_url ? `<a class="msg-link" href="${escapeHtml(message.link_url)}" target="_blank" rel="nofollow noopener noreferrer ugc">🔗 打开留言链接</a>` : ''}
                    <div class="message-admin-actions admin-only">
                        <button class="recommendation-admin-action" type="button" data-message-delete="${message.id}">删除留言</button>
                    </div>
                    <button class="msg-expand" type="button" aria-label="展开留言">⌄</button>
                </div>
            `).join('');
            setupExpandableMessages();
        }

        document.addEventListener('accessGranted', renderMessages);

        document.addEventListener('click', async (event) => {
            const deleteButton = event.target.closest('[data-message-delete]');
            if (!deleteButton || !window.hasAdminAccess()) return;
            if (!await window.requestDeleteConfirmation('确定要删除这条留言吗？')) return;
            deleteButton.disabled = true;
            const { error } = await supabaseClient.rpc('admin_delete_message', {
                p_access_token: window.getAccessToken(),
                p_id: Number(deleteButton.dataset.messageDelete)
            });
            if (error) window.alert(error.message);
            await renderMessages();
        });

        form.addEventListener('submit', async (event) => {
            event.preventDefault();

            const name = document.getElementById('msgName').value.trim();
            const contact = document.getElementById('msgContact').value.trim();
            const content = document.getElementById('msgContent').value.trim();
            const imageInput = document.getElementById('msgImage');
            const link = document.getElementById('msgLink').value.trim();
            const uploadStatus = document.getElementById('uploadStatus');
            if (!name || !content) return;

            if (Array.from(content).length > MAX_CONTENT_LENGTH) {
                showMessageNotice('留言不能超过 600 个字符喵~');
                return;
            }

            if (!supabaseClient) {
                showMessageNotice('留言服务尚未配置完成喵~');
                return;
            }

            if (link && !/^https?:\/\//i.test(link)) {
                showMessageNotice('留言超链接必须以 http:// 或 https:// 开头喵~');
                return;
            }

            const submitButton = form.querySelector('button[type="submit"]');
            submitButton.disabled = true;

            let imageUrl = '';
            const imageFile = imageInput.files[0];
            if (imageFile) {
                const allowedTypes = {
                    'image/png': 'png',
                    'image/jpeg': 'jpg',
                    'image/gif': 'gif',
                    'image/webp': 'webp'
                };
                const extension = allowedTypes[imageFile.type];
                if (!extension || imageFile.size > 5 * 1024 * 1024) {
                    submitButton.disabled = false;
                    showMessageNotice('只支持 PNG/JPG/GIF/WEBP 图片，且不能超过 5MB 喵~');
                    return;
                }
                uploadStatus.textContent = '图片上传中喵~';
                const path = `guest/${crypto.randomUUID()}.${extension}`;
                const upload = await supabaseClient.storage.from('message-images').upload(path, imageFile, { upsert: false });
                if (upload.error) {
                    submitButton.disabled = false;
                    uploadStatus.textContent = '';
                    showMessageNotice(upload.error.message || '图片上传失败，请稍后再试喵~');
                    return;
                }
                imageUrl = supabaseClient.storage.from('message-images').getPublicUrl(path).data.publicUrl;
            }

            const { error } = await supabaseClient.rpc('submit_message', {
                p_name: name,
                p_contact: contact,
                p_content: content,
                p_image_url: imageUrl,
                p_link_url: link
            });

            submitButton.disabled = false;
            if (error) {
                if (error.code === 'PGRST202') {
                    showMessageNotice('留言功能还没有完成 Supabase 配置，请在 SQL Editor 运行 supabase-schema.sql 后再试喵~');
                    return;
                }
                showMessageNotice(error.message || '留言发送失败，请稍后再试喵~');
                return;
            }

            await renderMessages();
            form.reset();
            uploadStatus.textContent = '';
            list.scrollTop = list.scrollHeight;
        });

        renderMessages();
    })();

    // 月历：按留言日期高亮，思路与 Mizuki 主题按文章日期标记一致
    (function() {
        const grid = document.getElementById('calendarGrid');
        const title = document.getElementById('calendarTitle');
        const prev = document.getElementById('calendarPrev');
        const next = document.getElementById('calendarNext');
        if (!grid || !title || !prev || !next) return;

        const now = new Date();
        let year = now.getFullYear();
        let month = now.getMonth();
        let dayCounts = new Map();

        function dateKey(value) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return '';
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        }

        function render() {
            title.textContent = `${year} 年 ${month + 1} 月`;
            grid.innerHTML = '';

            const firstWeekday = new Date(year, month, 1).getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            for (let i = 0; i < firstWeekday; i++) {
                const empty = document.createElement('div');
                empty.className = 'calendar-day is-empty';
                grid.appendChild(empty);
            }

            const todayKey = dateKey(new Date());
            for (let day = 1; day <= daysInMonth; day++) {
                const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const count = dayCounts.get(key) || 0;
                const cell = document.createElement('div');
                cell.className = 'calendar-day';
                cell.textContent = String(day);
                if (key === todayKey) cell.classList.add('is-today');
                if (count > 0) {
                    cell.classList.add('has-messages');
                    cell.setAttribute('role', 'button');
                    cell.tabIndex = 0;
                    cell.title = `${key}：${count} 条留言`;
                    cell.setAttribute('aria-label', cell.title);
                }
                grid.appendChild(cell);
            }
        }

        function update(messages) {
            dayCounts = new Map();
            (messages || []).forEach((message) => {
                const key = dateKey(message.created_at);
                if (key) dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
            });
            render();
        }

        function openDay(event) {
            if (event.target.closest('.has-messages')) switchTab('message');
        }

        grid.addEventListener('click', openDay);
        grid.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') openDay(event);
        });
        prev.addEventListener('click', () => {
            month -= 1;
            if (month < 0) { month = 11; year -= 1; }
            render();
        });
        next.addEventListener('click', () => {
            month += 1;
            if (month > 11) { month = 0; year += 1; }
            render();
        });

        document.addEventListener('messagesLoaded', (event) => update(event.detail));
        if (window.__messagesCache) update(window.__messagesCache);
        else render();
    })();

    // 音乐播放器：本地 mp3 列表，用户点击后才播放（浏览器禁止自动播放）
    (function() {
        const audio = new Audio();
        audio.preload = 'none';
        const playlist = [
            { title: 'Track 01', artist: '未知歌手', url: 'Resources/music/track-01.mp3', cover: '' },
            { title: 'Track 02', artist: '未知歌手', url: 'Resources/music/track-02.mp3', cover: '' },
            { title: 'Track 03', artist: '未知歌手', url: 'Resources/music/track-03.mp3', cover: '' }
        ];
        let index = 0;

        const cover = document.getElementById('musicCover');
        const title = document.getElementById('musicTitle');
        const artist = document.getElementById('musicArtist');
        const playButton = document.getElementById('musicPlay');
        const prevButton = document.getElementById('musicPrev');
        const nextButton = document.getElementById('musicNext');
        const listButton = document.getElementById('musicListBtn');
        const list = document.getElementById('musicPlaylist');
        const progress = document.getElementById('musicProgress');
        const volume = document.getElementById('musicVolume');
        const currentLabel = document.getElementById('musicCurrent');
        const durationLabel = document.getElementById('musicDuration');
        const status = document.getElementById('musicStatus');
        if (!cover || !title || !playButton || !list) return;

        audio.volume = Number(volume?.value || 0.7);

        function formatTime(seconds) {
            if (!Number.isFinite(seconds)) return '0:00';
            const total = Math.floor(seconds);
            return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
        }

        function renderList() {
            list.innerHTML = '';
            playlist.forEach((track, trackIndex) => {
                const item = document.createElement('li');
                item.textContent = `${String(trackIndex + 1).padStart(2, '0')}. ${track.title} - ${track.artist}`;
                if (trackIndex === index) item.classList.add('is-current');
                item.addEventListener('click', () => setTrack(trackIndex, true));
                list.appendChild(item);
            });
        }

        function setTrack(nextIndex, autoplay) {
            index = (nextIndex + playlist.length) % playlist.length;
            const track = playlist[index];
            audio.src = track.url;
            title.textContent = track.title;
            artist.textContent = track.artist;
            cover.innerHTML = track.cover
                ? `<img src="${escapeHtmlAttr(track.cover)}" alt="" loading="lazy">`
                : '';
            progress.value = 0;
            currentLabel.textContent = '0:00';
            durationLabel.textContent = '0:00';
            status.textContent = '';
            renderList();
            if (autoplay) play();
        }

        function escapeHtmlAttr(value) {
            const div = document.createElement('div');
            div.textContent = value;
            return div.innerHTML;
        }

        function updatePlayButton() {
            playButton.textContent = audio.paused ? '播放' : '暂停';
            playButton.setAttribute('aria-label', audio.paused ? '播放' : '暂停');
        }

        function play() {
            const promise = audio.play();
            if (promise?.catch) {
                promise.then(updatePlayButton).catch(() => {
                    status.textContent = '无法播放：请确认 Resources/music 目录中有对应 mp3 文件喵~';
                    updatePlayButton();
                });
            }
        }

        playButton.addEventListener('click', () => {
            if (audio.paused) play();
            else audio.pause();
        });
        prevButton?.addEventListener('click', () => setTrack(index - 1, !audio.paused));
        nextButton?.addEventListener('click', () => setTrack(index + 1, !audio.paused));
        listButton?.addEventListener('click', () => {
            const expanded = !list.hidden;
            list.hidden = expanded;
            listButton.setAttribute('aria-expanded', String(!expanded));
        });

        progress?.addEventListener('input', () => {
            if (Number.isFinite(audio.duration)) {
                audio.currentTime = (Number(progress.value) / 100) * audio.duration;
            }
        });
        volume?.addEventListener('input', () => {
            audio.volume = Number(volume.value);
        });

        audio.addEventListener('timeupdate', () => {
            currentLabel.textContent = formatTime(audio.currentTime);
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
                progress.value = Math.round((audio.currentTime / audio.duration) * 100);
            }
        });
        audio.addEventListener('loadedmetadata', () => {
            durationLabel.textContent = formatTime(audio.duration);
        });
        audio.addEventListener('ended', () => setTrack(index + 1, true));
        audio.addEventListener('play', updatePlayButton);
        audio.addEventListener('pause', updatePlayButton);
        audio.addEventListener('error', () => {
            status.textContent = '音乐文件加载失败，请把 mp3 放到 Resources/music 目录喵~';
            updatePlayButton();
        });

        setTrack(0, false);
    })();

    // 站点统计：留言数、分类数、链接数、字数、运行天数、最后活动
    (function() {
        const SITE_START_DATE = new Date('2026-08-19T00:00:00');
        const els = {
            messages: document.getElementById('statMessages'),
            categories: document.getElementById('statCategories'),
            links: document.getElementById('statLinks'),
            words: document.getElementById('statWords'),
            days: document.getElementById('statDays'),
            last: document.getElementById('statLastActivity')
        };
        if (!els.messages) return;

        function daysBetween(date) {
            return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
        }

        function render() {
            const messages = window.__messagesCache || [];
            const categoryLinks = window.__categoryLinksCache || {};
            const categories = Object.keys(categoryLinks).filter((key) => (categoryLinks[key] || []).length > 0);
            const linkCount = categories.reduce((sum, key) => sum + categoryLinks[key].length, 0);
            const wordCount = messages.reduce((sum, msg) => sum + Array.from(msg.content || '').length, 0);

            els.messages.textContent = String(messages.length);
            els.categories.textContent = String(categories.length);
            els.links.textContent = String(linkCount);
            els.words.textContent = String(wordCount);
            els.days.textContent = `${daysBetween(SITE_START_DATE)} 天`;

            if (messages.length) {
                const latest = messages.reduce((max, msg) => {
                    const date = new Date(msg.created_at);
                    return date > max ? date : max;
                }, new Date(0));
                const days = daysBetween(latest);
                els.last.textContent = days === 0 ? '今天' : days === 1 ? '昨天' : `${days} 天前`;
            } else {
                els.last.textContent = '暂无';
            }
        }

        document.addEventListener('messagesLoaded', render);
        document.addEventListener('categoryLinksLoaded', render);
        render();
    })();

    // 网站访问次数：每个浏览器会话只记一次，结果存 Supabase
    (async function() {
        const counter = document.getElementById('siteVisitCount');
        if (!counter) return;
        const storageKey = 'meow_site_visit_count';
        const cached = sessionStorage.getItem(storageKey);
        if (cached) {
            counter.textContent = cached;
            return;
        }
        if (!window.supabaseClient) {
            counter.textContent = '统计未配置';
            return;
        }

        const { data, error } = await window.supabaseClient.rpc('record_site_visit');
        if (error || data == null) {
            counter.textContent = '统计暂不可用';
            console.error('Failed to record site visit:', error);
            return;
        }
        const count = String(data);
        counter.textContent = count;
        sessionStorage.setItem(storageKey, count);
    })();
});

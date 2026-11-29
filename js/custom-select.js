/**
 * === ЯРОСЛАВИЯ: ФИРМЕННЫЕ ВЫПАДАЮЩИЕ ОКНА ВЫБОРА (custom-select.js) ===
 * Доступная замена стандартным системным popup-спискам <select>
 * в стилистике проекта (золото, пергамент, глубокий тёмно-синий).
 */
(function (global) {
    const instances = new WeakMap();
    const allInstances = new Set();
    let uidCounter = 0;

    function splitLabelAndCount(text) {
        const match = String(text || '').match(/^(.*?)\s*\(([\d\s\u00a0]+)\)\s*$/);
        if (!match) {
            return { main: String(text || ''), count: '' };
        }
        return { main: match[1].trim(), count: match[2].trim() };
    }

    function closeAll(except) {
        allInstances.forEach((inst) => {
            if (inst !== except && inst.isOpen) {
                inst.close(false);
            }
        });
    }

    class YaroSelectInstance {
        constructor(selectEl) {
            this.selectEl = selectEl;
            this.isOpen = false;
            this.activeIndex = -1;
            this.uid = ++uidCounter;
            this.optionNodes = [];

            this.build();
            this.syncOptions();
            this.syncSelection();
            this.bindEvents();
        }

        build() {
            const select = this.selectEl;
            const wrapper = document.createElement('div');
            wrapper.className = 'yaro-select';
            if (select.classList.contains('yaro-select-lg') || select.closest('.settings-card')) {
                wrapper.classList.add('yaro-select-lg');
            }

            select.parentNode.insertBefore(wrapper, select);
            wrapper.appendChild(select);
            select.classList.add('yaro-native-select');
            select.setAttribute('tabindex', '-1');
            select.setAttribute('aria-hidden', 'true');

            const listboxId = `yaro-listbox-${this.uid}`;
            const labelEl = select.id ? document.querySelector(`label[for="${select.id}"]`) : null;
            if (labelEl && !labelEl.id) {
                labelEl.id = `yaro-label-${this.uid}`;
            }

            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'yaro-select-trigger';
            trigger.setAttribute('role', 'combobox');
            trigger.setAttribute('aria-haspopup', 'listbox');
            trigger.setAttribute('aria-expanded', 'false');
            trigger.setAttribute('aria-controls', listboxId);
            if (labelEl) {
                trigger.setAttribute('aria-labelledby', `${labelEl.id} yaro-val-${this.uid}`);
            } else if (select.getAttribute('aria-label')) {
                trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
            }

            const valueSpan = document.createElement('span');
            valueSpan.id = `yaro-val-${this.uid}`;
            valueSpan.className = 'yaro-select-value';

            const chevronSpan = document.createElement('span');
            chevronSpan.className = 'yaro-select-chevron';
            chevronSpan.setAttribute('aria-hidden', 'true');
            chevronSpan.innerHTML =
                '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
                    '<polyline points="6 9 12 15 18 9"/>' +
                '</svg>';

            trigger.appendChild(valueSpan);
            trigger.appendChild(chevronSpan);

            const popup = document.createElement('div');
            popup.className = 'yaro-select-popup';
            popup.hidden = true;

            const list = document.createElement('div');
            list.id = listboxId;
            list.className = 'yaro-select-list';
            list.setAttribute('role', 'listbox');
            if (labelEl) {
                list.setAttribute('aria-labelledby', labelEl.id);
            }

            popup.appendChild(list);
            wrapper.appendChild(trigger);
            wrapper.appendChild(popup);

            this.wrapper = wrapper;
            this.trigger = trigger;
            this.valueSpan = valueSpan;
            this.popup = popup;
            this.list = list;
            this.labelEl = labelEl;
        }

        syncOptions() {
            const options = Array.from(this.selectEl.options);
            this.list.innerHTML = '';
            this.optionNodes = [];

            options.forEach((opt, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'yaro-select-option';
                btn.id = `yaro-opt-${this.uid}-${idx}`;
                btn.setAttribute('role', 'option');
                btn.setAttribute('data-value', opt.value);
                btn.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
                if (opt.disabled) {
                    btn.disabled = true;
                }

                const { main, count } = splitLabelAndCount(opt.textContent);

                const labelSpan = document.createElement('span');
                labelSpan.className = 'yaro-option-label';
                labelSpan.textContent = main;

                const rightWrap = document.createElement('span');
                rightWrap.className = 'yaro-option-right';

                if (count) {
                    const countSpan = document.createElement('span');
                    countSpan.className = 'yaro-option-count';
                    countSpan.textContent = count;
                    rightWrap.appendChild(countSpan);
                }

                const checkSpan = document.createElement('span');
                checkSpan.className = 'yaro-option-check';
                checkSpan.setAttribute('aria-hidden', 'true');
                checkSpan.innerHTML =
                    '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
                        '<polyline points="20 6 9 17 4 12"/>' +
                    '</svg>';
                rightWrap.appendChild(checkSpan);

                btn.appendChild(labelSpan);
                btn.appendChild(rightWrap);

                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.selectByIndex(idx, true);
                });

                btn.addEventListener('mouseenter', () => {
                    this.setActiveIndex(idx, false);
                });

                this.list.appendChild(btn);
                this.optionNodes.push(btn);
            });

            this.syncSelection();
        }

        syncSelection() {
            const selectedIdx = this.selectEl.selectedIndex;
            const selectedOpt = this.selectEl.options[selectedIdx] || this.selectEl.options[0];
            if (selectedOpt) {
                const { main, count } = splitLabelAndCount(selectedOpt.textContent);
                this.valueSpan.textContent = count ? `${main} (${count})` : main;
                this.trigger.title = selectedOpt.textContent || '';
            } else {
                this.valueSpan.textContent = '';
                this.trigger.title = '';
            }

            const isFiltered = selectedOpt && selectedOpt.value !== 'all' && this.selectEl.id !== 'okn-sort-select' && this.selectEl.id !== 'total-rounds';
            this.wrapper.classList.toggle('has-selection', Boolean(isFiltered));

            this.optionNodes.forEach((node, idx) => {
                const isSelected = idx === selectedIdx;
                node.classList.toggle('is-selected', isSelected);
                node.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });

            this.activeIndex = selectedIdx >= 0 ? selectedIdx : 0;
        }

        setActiveIndex(idx, scrollIntoView) {
            if (this.optionNodes.length === 0) return;
            const clamped = Math.max(0, Math.min(idx, this.optionNodes.length - 1));
            this.activeIndex = clamped;
            this.optionNodes.forEach((node, i) => {
                node.classList.toggle('is-focused', i === clamped);
            });
            const activeNode = this.optionNodes[clamped];
            if (activeNode) {
                this.trigger.setAttribute('aria-activedescendant', activeNode.id);
                if (scrollIntoView) {
                    activeNode.scrollIntoView({ block: 'nearest' });
                }
            }
        }

        selectByIndex(idx, emitChange) {
            const opt = this.selectEl.options[idx];
            if (!opt || opt.disabled) return;
            const changed = this.selectEl.value !== opt.value;
            this.selectEl.selectedIndex = idx;
            this.syncSelection();
            this.close(true);
            if (emitChange && changed) {
                this.selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }

        positionPopup() {
            const rect = this.trigger.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const spaceAbove = rect.top;
            const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
            this.wrapper.classList.toggle('open-up', openUp);

            const alignRight = rect.left + Math.max(rect.width, 240) > window.innerWidth - 12;
            this.wrapper.classList.toggle('align-right', alignRight);
        }

        open() {
            if (this.isOpen) return;
            closeAll(this);
            this.positionPopup();
            this.isOpen = true;
            this.popup.hidden = false;
            this.wrapper.classList.add('is-open');
            this.trigger.setAttribute('aria-expanded', 'true');
            const selectedIdx = this.selectEl.selectedIndex >= 0 ? this.selectEl.selectedIndex : 0;
            this.setActiveIndex(selectedIdx, true);
        }

        close(restoreFocus) {
            if (!this.isOpen) return;
            this.isOpen = false;
            this.popup.hidden = true;
            this.wrapper.classList.remove('is-open', 'open-up', 'align-right');
            this.trigger.setAttribute('aria-expanded', 'false');
            this.trigger.removeAttribute('aria-activedescendant');
            if (restoreFocus) {
                this.trigger.focus();
            }
        }

        toggle() {
            if (this.isOpen) this.close(false);
            else this.open();
        }

        bindEvents() {
            this.trigger.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.toggle();
            });

            if (this.labelEl) {
                this.labelEl.addEventListener('click', (e) => {
                    e.preventDefault();
                    this.trigger.focus();
                    this.open();
                });
            }

            this.trigger.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!this.isOpen) this.open();
                    else this.setActiveIndex(this.activeIndex + 1, true);
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (!this.isOpen) this.open();
                    else this.setActiveIndex(this.activeIndex - 1, true);
                } else if (e.key === 'Home' && this.isOpen) {
                    e.preventDefault();
                    this.setActiveIndex(0, true);
                } else if (e.key === 'End' && this.isOpen) {
                    e.preventDefault();
                    this.setActiveIndex(this.optionNodes.length - 1, true);
                } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!this.isOpen) this.open();
                    else this.selectByIndex(this.activeIndex, true);
                } else if (e.key === 'Escape' && this.isOpen) {
                    e.preventDefault();
                    this.close(true);
                } else if (e.key === 'Tab' && this.isOpen) {
                    this.close(false);
                }
            });

            this.selectEl.addEventListener('change', () => {
                this.syncSelection();
            });
        }
    }

    document.addEventListener('click', (e) => {
        allInstances.forEach((inst) => {
            if (inst.isOpen && !inst.wrapper.contains(e.target)) {
                inst.close(false);
            }
        });
    });

    window.addEventListener('resize', () => {
        closeAll(null);
    });

    function enhance(selectEl) {
        if (!selectEl || selectEl.tagName !== 'SELECT') return null;
        const existing = instances.get(selectEl);
        if (existing) {
            existing.syncOptions();
            return existing;
        }
        const inst = new YaroSelectInstance(selectEl);
        instances.set(selectEl, inst);
        allInstances.add(inst);
        return inst;
    }

    function enhanceAll(root) {
        const scope = root || document;
        scope.querySelectorAll('select').forEach((sel) => enhance(sel));
    }

    function refresh(selectEl) {
        if (!selectEl) return;
        const inst = instances.get(selectEl);
        if (inst) {
            inst.syncOptions();
        }
    }

    function syncValue(selectEl) {
        if (!selectEl) return;
        const inst = instances.get(selectEl);
        if (inst) {
            inst.syncSelection();
        }
    }

    global.YaroSelect = {
        enhance,
        enhanceAll,
        refresh,
        syncValue,
        closeAll: () => closeAll(null)
    };
})(typeof window !== 'undefined' ? window : globalThis);

// @ts-nocheck
import { eventSource, event_types, getRequestHeaders, saveSettingsDebounced } from '../../../../script.js';
import { extension_settings, getContext, renderExtensionTemplateAsync } from '../../../extensions.js';
import { SECRET_KEYS, secret_state } from '../../../secrets.js';
import { getBase64Async } from '../../../utils.js';

export { MODULE_NAME };

const MODULE_NAME = 'character-expression-images';
const TEMPLATE_MODULE = 'third-party/character-expression-images';
const SETTINGS_KEY = 'characterExpressionImages';
const SETTINGS_VERSION = 2;
const EXPRESSIONS_FILE = '/scripts/extensions/third-party/character-expression-images/expressions.json';
const DEFAULT_EXPRESSIONS = [
    'admiration',
    'amusement',
    'anger',
    'annoyance',
    'approval',
    'caring',
    'confusion',
    'curiosity',
    'desire',
    'disappointment',
    'disapproval',
    'disgust',
    'embarrassment',
    'excitement',
    'fear',
    'gratitude',
    'grief',
    'joy',
    'love',
    'nervousness',
    'neutral',
    'optimism',
    'pride',
    'realization',
    'relief',
    'remorse',
    'sadness',
    'surprise',
];

const DEFAULT_SETTINGS = {
    settingsVersion: SETTINGS_VERSION,
    enabled: true,
    characterName: '',
    expressionGroup: 'expressions',
    model: 'qwen-image',
    resolution: '768x1024',
    steps: 50,
    guidanceScale: 1.5,
    seed: '42',
    delaySeconds: 30,
    promptTemplate: 'The character in the sample image is looking at the camera. They have an expression of {{expression}}.',
    negativePrompt: '',
    showQuickButton: true,
    selectedExpressions: [...DEFAULT_EXPRESSIONS],
};

const runtimeState = {
    initialized: false,
    running: false,
    observer: null,
    fileInput: null,
    availableExpressions: [...DEFAULT_EXPRESSIONS],
};

const MODEL_LOAD_TIMEOUT = 5000;

function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
        return fallback;
    }

    return Math.min(max, Math.max(min, number));
}

function getSettings() {
    if (!extension_settings[SETTINGS_KEY] || typeof extension_settings[SETTINGS_KEY] !== 'object') {
        extension_settings[SETTINGS_KEY] = structuredClone(DEFAULT_SETTINGS);
    }

    const settings = extension_settings[SETTINGS_KEY];
    extension_settings[SETTINGS_KEY] = Object.assign({}, DEFAULT_SETTINGS, settings);
    extension_settings[SETTINGS_KEY].settingsVersion = SETTINGS_VERSION;
    extension_settings[SETTINGS_KEY].enabled = Boolean(extension_settings[SETTINGS_KEY].enabled);
    extension_settings[SETTINGS_KEY].characterName = String(extension_settings[SETTINGS_KEY].characterName ?? '').trim();
    extension_settings[SETTINGS_KEY].expressionGroup = String(extension_settings[SETTINGS_KEY].expressionGroup ?? 'expressions').trim() || 'expressions';
    extension_settings[SETTINGS_KEY].model = String(extension_settings[SETTINGS_KEY].model ?? DEFAULT_SETTINGS.model).trim() || DEFAULT_SETTINGS.model;
    extension_settings[SETTINGS_KEY].resolution = String(extension_settings[SETTINGS_KEY].resolution ?? DEFAULT_SETTINGS.resolution).trim() || DEFAULT_SETTINGS.resolution;
    extension_settings[SETTINGS_KEY].steps = clampNumber(extension_settings[SETTINGS_KEY].steps, 1, 100, DEFAULT_SETTINGS.steps);
    extension_settings[SETTINGS_KEY].guidanceScale = clampNumber(extension_settings[SETTINGS_KEY].guidanceScale, 0, 20, DEFAULT_SETTINGS.guidanceScale);
    extension_settings[SETTINGS_KEY].seed = String(extension_settings[SETTINGS_KEY].seed ?? DEFAULT_SETTINGS.seed).trim() || DEFAULT_SETTINGS.seed;
    extension_settings[SETTINGS_KEY].delaySeconds = clampNumber(extension_settings[SETTINGS_KEY].delaySeconds, 0, 300, DEFAULT_SETTINGS.delaySeconds);
    extension_settings[SETTINGS_KEY].promptTemplate = String(extension_settings[SETTINGS_KEY].promptTemplate ?? DEFAULT_SETTINGS.promptTemplate).trim() || DEFAULT_SETTINGS.promptTemplate;
    extension_settings[SETTINGS_KEY].negativePrompt = String(extension_settings[SETTINGS_KEY].negativePrompt ?? '').trim();
    extension_settings[SETTINGS_KEY].showQuickButton = Boolean(extension_settings[SETTINGS_KEY].showQuickButton);

    const hasSavedSelection = Array.isArray(extension_settings[SETTINGS_KEY].selectedExpressions);
    const selected = hasSavedSelection
        ? extension_settings[SETTINGS_KEY].selectedExpressions.map(x => String(x).trim()).filter(Boolean)
        : [...DEFAULT_EXPRESSIONS];

    extension_settings[SETTINGS_KEY].selectedExpressions = hasSavedSelection ? selected : [...DEFAULT_EXPRESSIONS];
    return extension_settings[SETTINGS_KEY];
}

async function loadExpressions() {
    try {
        const response = await fetch(EXPRESSIONS_FILE, { cache: 'no-cache' });
        if (!response.ok) {
            throw new Error('Could not load expressions file.');
        }

        const data = await response.json();
        if (!Array.isArray(data)) {
            throw new Error('Expressions file is invalid.');
        }

        const cleaned = data.map(item => String(item ?? '').trim()).filter(Boolean);
        if (cleaned.length > 0) {
            runtimeState.availableExpressions = cleaned;
            const settings = getSettings();
            if (!Array.isArray(settings.selectedExpressions)) {
                settings.selectedExpressions = [...cleaned];
            } else {
                settings.selectedExpressions = settings.selectedExpressions.filter(item => cleaned.includes(item));
            }
            renderExpressionCheckboxes();
        }
    } catch (error) {
        console.warn('[Character Expression Images] Expression file load failed', error);
        runtimeState.availableExpressions = [...DEFAULT_EXPRESSIONS];
        renderExpressionCheckboxes();
    }
}

function getSelectedExpressions() {
    const settings = getSettings();
    const liveInputs = Array.from(document.querySelectorAll('#character_expression_images_expression_list input[type="checkbox"]'));

    if (liveInputs.length > 0) {
        const checked = liveInputs
            .filter(input => input instanceof HTMLInputElement && input.checked)
            .map(input => input instanceof HTMLInputElement ? String(input.dataset.expression || '').trim() : '')
            .filter(item => runtimeState.availableExpressions.includes(item));

        settings.selectedExpressions = [...checked];
        return checked;
    }

    return Array.isArray(settings.selectedExpressions)
        ? settings.selectedExpressions.filter(item => runtimeState.availableExpressions.includes(item))
        : [];
}

function renderExpressionCheckboxes() {
    const container = document.getElementById('character_expression_images_expression_list');
    if (!(container instanceof HTMLElement)) {
        return;
    }

    const settings = getSettings();
    container.innerHTML = '';

    for (const expression of runtimeState.availableExpressions) {
        const label = document.createElement('label');
        label.className = 'checkbox_label character-expression-images-checkbox';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.expression = expression;
        input.checked = settings.selectedExpressions.includes(expression);
        input.addEventListener('change', () => {
            if (input.checked) {
                if (!settings.selectedExpressions.includes(expression)) {
                    settings.selectedExpressions.push(expression);
                }
            } else {
                settings.selectedExpressions = settings.selectedExpressions.filter(item => item !== expression);
            }

            saveSettingsDebounced();
        });

        const text = document.createElement('span');
        text.textContent = expression;
        label.append(input, text);
        container.appendChild(label);
    }
}

function showToast(level, message) {
    if (globalThis.toastr?.[level]) {
        globalThis.toastr[level](message, 'Character Expression Images');
    }
}

function setStatus(text, running = false) {
    const element = document.getElementById('character_expression_images_status');
    if (element) {
        element.textContent = text;
        element.classList.toggle('running', running);
    }
}

function updateButtonState() {
    const running = runtimeState.running;
    const settingsButton = document.getElementById('character_expression_images_start');
    const quickButton = document.getElementById('character_expression_images_quick_action');

    if (settingsButton instanceof HTMLElement) {
        settingsButton.classList.toggle('disabled', running);
        settingsButton.textContent = running ? 'Generating…' : 'Generate Expression Images';
    }

    if (quickButton instanceof HTMLElement) {
        quickButton.classList.toggle('disabled', running);
        quickButton.textContent = running ? 'Generating…' : 'Generate Expression Images';
    }
}

function sanitizeSegment(value, fallback = '') {
    const cleaned = String(value ?? '')
        .replace(/[<>:"|?*\x00-\x1F]/g, ' ')
        .replace(/[\\/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    return cleaned || fallback;
}

function getInputValue(id, fallback = '') {
    const element = document.getElementById(id);
    return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
        ? String(element.value ?? '').trim() || fallback
        : fallback;
}

function getCurrentCharacterName() {
    const settingsName = getInputValue('character_expression_images_character_name', '');
    if (settingsName) {
        return settingsName;
    }

    const editorField = document.getElementById('character_name_pole');
    if (editorField instanceof HTMLInputElement && editorField.value.trim()) {
        return editorField.value.trim();
    }

    const context = getContext();
    const character = context?.characters?.[context.characterId];
    return String(character?.name ?? getSettings().characterName ?? '').trim();
}

function getCurrentExpressionGroup() {
    const settings = getSettings();
    return sanitizeSegment(
        getInputValue('character_expression_images_quick_group', '')
        || getInputValue('character_expression_images_expression_group', '')
        || settings.expressionGroup,
        'expressions',
    );
}

function syncQuickCharacterName(value) {
    const quickName = document.getElementById('character_expression_images_quick_name');
    if (quickName instanceof HTMLInputElement) {
        quickName.value = value;
    }
}

function syncQuickExpressionGroup(value) {
    const quickGroup = document.getElementById('character_expression_images_quick_group');
    if (quickGroup instanceof HTMLInputElement) {
        quickGroup.value = value;
    }
}

function applyCurrentCharacterName() {
    const characterName = sanitizeSegment(getCurrentCharacterName(), '');
    const input = document.getElementById('character_expression_images_character_name');

    if (input instanceof HTMLInputElement && characterName) {
        input.value = characterName;
        syncQuickCharacterName(characterName);
        getSettings().characterName = characterName;
        setStatus(`Using ${characterName}`);
    }
}

function parseResolution(value) {
    const match = String(value ?? '').match(/(\d+)\s*x\s*(\d+)/i);
    if (!match) {
        return { width: 768, height: 1024, resolution: '768x1024' };
    }

    const width = clampNumber(match[1], 64, 4096, 768);
    const height = clampNumber(match[2], 64, 4096, 1024);
    return { width, height, resolution: `${width}x${height}` };
}

function buildPrompt(expression, characterName, settings) {
    return settings.promptTemplate
        .replaceAll('{{expression}}', expression)
        .replaceAll('{{character}}', characterName || 'the character');
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function createFileInput() {
    if (runtimeState.fileInput instanceof HTMLInputElement) {
        return runtimeState.fileInput;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    document.body.appendChild(input);
    runtimeState.fileInput = input;
    return input;
}

async function selectSampleImage() {
    const input = createFileInput();

    return await new Promise((resolve) => {
        let settled = false;

        const finish = (file) => {
            if (settled) {
                return;
            }

            settled = true;
            input.onchange = null;
            resolve(file);
        };

        input.value = '';
        input.onchange = () => finish(input.files?.[0] ?? null);

        const handleFocus = () => {
            setTimeout(() => {
                if (!input.files?.length) {
                    finish(null);
                }
            }, 0);
        };

        window.addEventListener('focus', handleFocus, { once: true });
        input.click();
    });
}

async function loadModels() {
    const select = document.getElementById('character_expression_images_model');
    if (!(select instanceof HTMLSelectElement)) {
        return;
    }

    const settings = getSettings();
    select.innerHTML = '';

    const addOption = (value, text) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        select.appendChild(option);
    };

    const setFallbackOption = (labelSuffix = '') => {
        addOption(settings.model, `${settings.model}${labelSuffix}`.trim());
        select.value = settings.model;
    };

    if (!secret_state[SECRET_KEYS.NANOGPT]) {
        setFallbackOption(' (set NanoGPT API key first)');
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), MODEL_LOAD_TIMEOUT);

    try {
        const response = await fetch('/api/sd/nanogpt/models', {
            method: 'POST',
            headers: getRequestHeaders({ omitContentType: true }),
            signal: controller.signal,
        });

        if (!response.ok) {
            throw new Error('Could not load NanoGPT models.');
        }

        const models = await response.json();
        if (Array.isArray(models) && models.length > 0) {
            models.forEach(model => addOption(model.value, model.text || model.value));
            if (!models.some(model => model.value === settings.model)) {
                addOption(settings.model, settings.model);
            }
            select.value = settings.model;
        } else {
            setFallbackOption();
        }
    } catch (error) {
        console.warn('[Character Expression Images] Model load failed', error);
        setFallbackOption(error?.name === 'AbortError' ? ' (model list timeout)' : '');
    } finally {
        clearTimeout(timeoutId);
    }
}

function bindSettings() {
    const settings = getSettings();
    const enabled = document.getElementById('character_expression_images_enabled');
    const characterName = document.getElementById('character_expression_images_character_name');
    const expressionGroup = document.getElementById('character_expression_images_expression_group');
    const model = document.getElementById('character_expression_images_model');
    const resolution = document.getElementById('character_expression_images_resolution');
    const steps = document.getElementById('character_expression_images_steps');
    const guidance = document.getElementById('character_expression_images_guidance');
    const delaySeconds = document.getElementById('character_expression_images_delay');
    const promptTemplate = document.getElementById('character_expression_images_prompt_template');
    const negativePrompt = document.getElementById('character_expression_images_negative_prompt');
    const showQuickButton = document.getElementById('character_expression_images_show_quick_button');
    const fillCurrent = document.getElementById('character_expression_images_fill_current');
    const startButton = document.getElementById('character_expression_images_start');

    if (enabled instanceof HTMLInputElement) {
        enabled.checked = settings.enabled;
        enabled.addEventListener('input', () => {
            settings.enabled = enabled.checked;
            saveSettingsDebounced();
            upsertQuickAction();
        });
    }

    if (characterName instanceof HTMLInputElement) {
        characterName.value = settings.characterName;
        characterName.addEventListener('input', () => {
            settings.characterName = characterName.value.trim();
            syncQuickCharacterName(settings.characterName);
            saveSettingsDebounced();
        });
    }

    if (expressionGroup instanceof HTMLInputElement) {
        expressionGroup.value = settings.expressionGroup;
        expressionGroup.addEventListener('input', () => {
            settings.expressionGroup = expressionGroup.value.trim() || 'expressions';
            syncQuickExpressionGroup(settings.expressionGroup);
            saveSettingsDebounced();
        });
    }

    if (model instanceof HTMLSelectElement) {
        model.addEventListener('change', () => {
            settings.model = model.value || DEFAULT_SETTINGS.model;
            saveSettingsDebounced();
        });
    }

    if (resolution instanceof HTMLInputElement) {
        resolution.value = settings.resolution;
        resolution.addEventListener('input', () => {
            settings.resolution = resolution.value.trim() || DEFAULT_SETTINGS.resolution;
            saveSettingsDebounced();
        });
    }

    if (steps instanceof HTMLInputElement) {
        steps.value = String(settings.steps);
        steps.addEventListener('input', () => {
            settings.steps = clampNumber(steps.value, 1, 100, DEFAULT_SETTINGS.steps);
            saveSettingsDebounced();
        });
    }

    if (guidance instanceof HTMLInputElement) {
        guidance.value = String(settings.guidanceScale);
        guidance.addEventListener('input', () => {
            settings.guidanceScale = clampNumber(guidance.value, 0, 20, DEFAULT_SETTINGS.guidanceScale);
            saveSettingsDebounced();
        });
    }

    if (delaySeconds instanceof HTMLInputElement) {
        delaySeconds.value = String(settings.delaySeconds);
        delaySeconds.addEventListener('input', () => {
            settings.delaySeconds = clampNumber(delaySeconds.value, 0, 300, DEFAULT_SETTINGS.delaySeconds);
            saveSettingsDebounced();
        });
    }

    if (promptTemplate instanceof HTMLTextAreaElement) {
        promptTemplate.value = settings.promptTemplate;
        promptTemplate.addEventListener('input', () => {
            settings.promptTemplate = promptTemplate.value.trim() || DEFAULT_SETTINGS.promptTemplate;
            saveSettingsDebounced();
        });
    }

    if (negativePrompt instanceof HTMLTextAreaElement) {
        negativePrompt.value = settings.negativePrompt;
        negativePrompt.addEventListener('input', () => {
            settings.negativePrompt = negativePrompt.value.trim();
            saveSettingsDebounced();
        });
    }

    if (showQuickButton instanceof HTMLInputElement) {
        showQuickButton.checked = settings.showQuickButton;
        showQuickButton.addEventListener('input', () => {
            settings.showQuickButton = showQuickButton.checked;
            saveSettingsDebounced();
            upsertQuickAction();
        });
    }

    fillCurrent?.addEventListener('click', () => applyCurrentCharacterName());
    startButton?.addEventListener('click', () => void startGenerationFlow());
}

async function renderSettings() {
    if (!document.getElementById('character_expression_images_container')) {
        const html = await renderExtensionTemplateAsync(TEMPLATE_MODULE, 'settings');
        const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');

        if (!container) {
            return;
        }

        container.insertAdjacentHTML('beforeend', html);
        bindSettings();
    }

    applyCurrentCharacterName();
    renderExpressionCheckboxes();
    void loadModels();
    void loadExpressions();
    updateButtonState();
    setStatus(runtimeState.running ? 'Generation in progress…' : 'Idle', runtimeState.running);
}

function upsertQuickAction() {
    const existing = document.getElementById('character_expression_images_quick_action');
    const existingWrapper = document.getElementById('character_expression_images_quick_panel');
    const settings = getSettings();

    if (!settings.enabled || !settings.showQuickButton) {
        existingWrapper?.remove();
        existing?.remove();
        return;
    }

    const anchor = document.querySelector('#avatar_div, #rm_ch_create_block .buttons_block, #rm_button_selected_ch');
    if (!(anchor instanceof HTMLElement)) {
        return;
    }

    let wrapper = document.getElementById('character_expression_images_quick_panel');

    if (!(wrapper instanceof HTMLElement)) {
        wrapper = document.createElement('div');
        wrapper.id = 'character_expression_images_quick_panel';
        wrapper.className = 'character-expression-images-quick-panel flex-container alignItemsCenter';

        const nameInput = document.createElement('input');
        nameInput.id = 'character_expression_images_quick_name';
        nameInput.className = 'text_pole';
        nameInput.type = 'text';
        nameInput.placeholder = 'Character name';
        nameInput.value = settings.characterName || getCurrentCharacterName();
        nameInput.addEventListener('input', () => {
            settings.characterName = nameInput.value.trim();
            const settingsInput = document.getElementById('character_expression_images_character_name');
            if (settingsInput instanceof HTMLInputElement) {
                settingsInput.value = settings.characterName;
            }
            saveSettingsDebounced();
        });

        const input = document.createElement('input');
        input.id = 'character_expression_images_quick_group';
        input.className = 'text_pole';
        input.type = 'text';
        input.placeholder = 'Expression group';
        input.value = settings.expressionGroup;
        input.addEventListener('input', () => {
            settings.expressionGroup = input.value.trim() || 'expressions';
            const settingsInput = document.getElementById('character_expression_images_expression_group');
            if (settingsInput instanceof HTMLInputElement) {
                settingsInput.value = settings.expressionGroup;
            }
            saveSettingsDebounced();
        });

        const button = document.createElement('div');
        button.id = 'character_expression_images_quick_action';
        button.className = 'menu_button';
        button.textContent = 'Generate Expression Images';
        button.title = 'Generate character expression images from a sample image';

        wrapper.append(nameInput, input, button);
    }

    if (!anchor.contains(wrapper)) {
        anchor.appendChild(wrapper);
    }

    updateButtonState();
}

function observeCharacterPanel() {
    if (runtimeState.observer) {
        return;
    }

    const root = document.getElementById('rm_ch_create_block')
        || document.getElementById('right-nav-panel')
        || document.getElementById('rightSendForm');

    if (!(root instanceof HTMLElement)) {
        return;
    }

    runtimeState.observer = new MutationObserver(() => {
        upsertQuickAction();
    });

    runtimeState.observer.observe(root, {
        childList: true,
        subtree: true,
    });
}

function ensureRequirements() {
    if (!getSettings().enabled) {
        throw new Error('The extension is disabled in settings.');
    }

    if (!secret_state[SECRET_KEYS.NANOGPT]) {
        throw new Error('NanoGPT API key is not set in API Connections.');
    }
}

async function uploadCharacterSprite(base64Image, characterName, expressionGroup, expression, format = 'jpg') {
    const mimeType = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
    const imageResponse = await fetch(`data:${mimeType};base64,${base64Image}`);
    const blob = await imageResponse.blob();
    const file = new File([blob], `${expression}.${format}`, { type: mimeType });
    const formData = new FormData();
    const spriteFolder = expressionGroup ? `${characterName}/${expressionGroup}` : characterName;

    formData.append('name', spriteFolder);
    formData.append('label', expression);
    formData.append('spriteName', expression);
    formData.append('avatar', file);

    const response = await fetch('/api/sprites/upload', {
        method: 'POST',
        headers: getRequestHeaders({ omitContentType: true }),
        body: formData,
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `Failed to save sprite for ${expression}.`);
    }
}

async function generateExpressionImage(expression, sampleDataUrl, characterName, settings) {
    const { width, height, resolution } = parseResolution(settings.resolution);
    const response = await fetch('/api/sd/nanogpt/generate', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({
            prompt: buildPrompt(expression, characterName, settings),
            model: settings.model,
            showExplicitContent: true,
            seed: settings.seed,
            negative_prompt: settings.negativePrompt,
            resolution,
            width,
            height,
            nImages: 1,
            num_inference_steps: settings.steps,
            num_steps: settings.steps,
            response_format: 'b64_json',
            guidance_scale: settings.guidanceScale,
            scale: settings.guidanceScale,
            imageDataUrls: [sampleDataUrl],
            enable_safety_checker: true,
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `NanoGPT request failed for ${expression}.`);
    }

    const data = await response.json();
    const image = data?.image;

    if (!image) {
        throw new Error(`NanoGPT did not return image data for ${expression}.`);
    }

    return image;
}

async function startGenerationFlow() {
    if (runtimeState.running) {
        return;
    }

    try {
        ensureRequirements();

        const settings = getSettings();
        const selectedCharacterName = sanitizeSegment(getCurrentCharacterName(), 'character');
        const selectedExpressionGroup = getCurrentExpressionGroup();

        settings.characterName = selectedCharacterName;
        settings.expressionGroup = selectedExpressionGroup;
        saveSettingsDebounced();

        const sampleImage = await selectSampleImage();
        if (!sampleImage) {
            setStatus('No sample image selected.');
            return;
        }

        runtimeState.running = true;
        updateButtonState();

        const expressionsToGenerate = getSelectedExpressions();
        if (expressionsToGenerate.length === 0) {
            throw new Error('Select at least one expression before generating.');
        }

        const loadingToast = globalThis.toastr?.info?.(
            `Generating ${expressionsToGenerate.length} expression images for ${selectedCharacterName}.`,
            'Character Expression Images',
            { timeOut: 0, extendedTimeOut: 0, closeButton: true },
        );

        const sampleDataUrl = await getBase64Async(sampleImage);
        const targetFolder = `${selectedCharacterName}/${selectedExpressionGroup}`;
        let savedCount = 0;
        let failedCount = 0;

        for (let index = 0; index < expressionsToGenerate.length; index++) {
            const expression = expressionsToGenerate[index];
            setStatus(`Generating ${index + 1}/${expressionsToGenerate.length}: ${expression}`, true);

            try {
                const base64Image = await generateExpressionImage(expression, sampleDataUrl, selectedCharacterName, settings);
                await uploadCharacterSprite(base64Image, selectedCharacterName, selectedExpressionGroup, expression, 'jpg');
                savedCount += 1;
                setStatus(`Saved ${expression} in characters/${selectedCharacterName}/${selectedExpressionGroup}`, true);
            } catch (error) {
                failedCount += 1;
                console.error('[Character Expression Images] Generation failed', expression, error);
                showToast('error', `Failed to generate ${expression}: ${error instanceof Error ? error.message : String(error)}`);
                setStatus(`Failed ${expression}`, true);
            }

            if (index < expressionsToGenerate.length - 1) {
                setStatus(`Waiting ${settings.delaySeconds} seconds before the next request…`, true);
                await sleep(settings.delaySeconds * 1000);
            }
        }

        if (loadingToast) {
            globalThis.toastr?.clear?.(loadingToast);
        }

        if (savedCount > 0) {
            showToast('success', `Saved ${savedCount} images to ${selectedCharacterName}/${selectedExpressionGroup}.`);
        }

        if (failedCount > 0) {
            showToast('warning', `${failedCount} expressions failed during generation.`);
        }

        setStatus(`Finished. Saved ${savedCount}/${expressionsToGenerate.length} images.`, false);
    } catch (error) {
        console.error('[Character Expression Images] Batch failed', error);
        showToast('error', error instanceof Error ? error.message : 'Image generation failed.');
        setStatus('Generation failed.', false);
    } finally {
        runtimeState.running = false;
        updateButtonState();
    }
}

function handleDocumentClick(event) {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) {
        return;
    }

    if (target.closest('#character_expression_images_quick_action')) {
        event.preventDefault();
        void startGenerationFlow();
    }
}

async function initialize() {
    if (runtimeState.initialized) {
        await renderSettings();
        upsertQuickAction();
        return;
    }

    runtimeState.initialized = true;
    getSettings();
    document.addEventListener('click', handleDocumentClick);
    observeCharacterPanel();

    eventSource.on(event_types.APP_READY, () => {
        void renderSettings();
        upsertQuickAction();
    });
    eventSource.on(event_types.EXTENSION_SETTINGS_LOADED, () => void renderSettings());
    eventSource.on(event_types.CHAT_CHANGED, () => {
        applyCurrentCharacterName();
        observeCharacterPanel();
        upsertQuickAction();
    });
    eventSource.on(event_types.CHAT_LOADED, () => {
        applyCurrentCharacterName();
        observeCharacterPanel();
        upsertQuickAction();
    });

    await renderSettings();
    upsertQuickAction();
}

void initialize();

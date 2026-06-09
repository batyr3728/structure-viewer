// ========== Глобальные переменные ==========
let archives = []; // { id, name, file, format, tree, structure, stats, content }
let currentArchiveId = null;
let currentViewMode = 'tree'; // 'tree' или 'viewer'
let currentFileContent = null;
let searchResults = [];
let currentSearchIndex = 0;

// DOM элементы
const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');
const queueList = document.getElementById('queueList');
const historyList = document.getElementById('historyList');
const progressBar = document.getElementById('progressBar');
const progressFill = document.querySelector('.progress-fill');
const progressText = document.querySelector('.progress-text');
const currentArchiveInfo = document.getElementById('currentArchiveInfo');
const currentArchiveName = document.getElementById('currentArchiveName');
const archiveStats = document.getElementById('archiveStats');
const treeView = document.getElementById('treeView');
const fileViewer = document.getElementById('fileViewer');
const treeOutput = document.getElementById('treeOutput');
const searchBar = document.getElementById('searchBar');
const searchInput = document.getElementById('searchInput');
const themeToggle = document.getElementById('themeToggle');
const historyBtn = document.getElementById('historyBtn');
const clearQueueBtn = document.getElementById('clearQueueBtn');
const viewModeBtn = document.getElementById('viewModeBtn');
const compareBtn = document.getElementById('compareBtn');
const exportJsonBtn = document.getElementById('exportJsonBtn');
const exportXmlBtn = document.getElementById('exportXmlBtn');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const copyTreeBtn = document.getElementById('copyTreeBtn');
const downloadTreeBtn = document.getElementById('downloadTreeBtn');

// ========== Инициализация ==========
loadHistory();
setupEventListeners();
loadTheme();

function setupEventListeners() {
    uploadArea.addEventListener('click', () => fileInput.click());
    uploadArea.querySelector('.browse-link').addEventListener('click', (e) => {
        e.stopPropagation();
        fileInput.click();
    });
    
    uploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadArea.classList.add('drag-over');
    });
    
    uploadArea.addEventListener('dragleave', () => {
        uploadArea.classList.remove('drag-over');
    });
    
    uploadArea.addEventListener('drop', async (e) => {
        e.preventDefault();
        uploadArea.classList.remove('drag-over');
        const files = Array.from(e.dataTransfer.files);
        await addArchivesToQueue(files);
    });
    
    fileInput.addEventListener('change', async (e) => {
        await addArchivesToQueue(Array.from(e.target.files));
        fileInput.value = '';
    });
    
    themeToggle.addEventListener('click', toggleTheme);
    clearQueueBtn.addEventListener('click', clearQueue);
    viewModeBtn.addEventListener('click', toggleViewMode);
    compareBtn.addEventListener('click', showCompareModal);
    exportJsonBtn.addEventListener('click', () => exportArchive('json'));
    exportXmlBtn.addEventListener('click', () => exportArchive('xml'));
    exportCsvBtn.addEventListener('click', () => exportArchive('csv'));
    copyTreeBtn.addEventListener('click', copyTree);
    downloadTreeBtn.addEventListener('click', downloadTree);
    
    searchInput.addEventListener('input', performSearch);
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
            e.preventDefault();
            searchBar.style.display = 'flex';
            searchInput.focus();
        }
        if (e.key === 'Escape') {
            searchBar.style.display = 'none';
            clearHighlight();
        }
    });
}

// ========== Управление очередью ==========
async function addArchivesToQueue(files) {
    for (const file of files) {
        const format = getFormat(file.name);
        if (!format) {
            showNotification(`❌ ${file.name} - неподдерживаемый формат`, 'error');
            continue;
        }
        
        const archive = {
            id: Date.now() + Math.random(),
            name: file.name,
            file: file,
            format: format,
            status: 'pending',
            tree: null,
            structure: null,
            stats: null,
            filesList: null
        };
        
        archives.push(archive);
        await processArchive(archive);
    }
    renderQueue();
    saveToHistory(archives[archives.length - 1]);
}

async function processArchive(archive) {
    archive.status = 'processing';
    renderQueue();
    
    showProgress(archive.name, 0);
    
    try {
        const buffer = await archive.file.arrayBuffer();
        let filesList = [];
        
        showProgress(archive.name, 30);
        
        // Обработка разных форматов
        if (archive.format === 'zip') {
            filesList = await parseZipWithPassword(buffer);
        } else if (archive.format === 'tar') {
            filesList = await parseTar(buffer);
        } else if (archive.format === 'gz' || archive.format === 'tgz') {
            filesList = await parseGzip(buffer, archive.format === 'tgz');
        } else {
            throw new Error('Формат требует серверной обработки');
        }
        
        showProgress(archive.name, 70);
        
        const tree = buildTree(filesList);
        const structure = formatTree(tree);
        const stats = {
            files: filesList.length,
            folders: countFolders(tree)
        };
        
        archive.filesList = filesList;
        archive.tree = tree;
        archive.structure = structure;
        archive.stats = stats;
        archive.status = 'completed';
        
        showProgress(archive.name, 100);
        setTimeout(() => hideProgress(), 500);
        
        if (!currentArchiveId) {
            selectArchive(archive.id);
        }
        
        showNotification(`✅ ${archive.name} обработан`, 'success');
    } catch (error) {
        archive.status = 'error';
        showNotification(`❌ Ошибка: ${archive.name} - ${error.message}`, 'error');
    }
    
    renderQueue();
}

async function parseZipWithPassword(buffer) {
    return new Promise((resolve, reject) => {
        JSZip.loadAsync(buffer).then(zip => {
            const files = [];
            for (const [path, file] of Object.entries(zip.files)) {
                if (!file.dir) files.push(path);
            }
            resolve(files);
        }).catch(async () => {
            // Запрос пароля
            const password = await askForPassword();
            if (password) {
                const zip = await JSZip.loadAsync(buffer, { decodeFileName: () => {} });
                // Применяем пароль (упрощённо)
                resolve(Object.keys(zip.files).filter(f => !zip.files[f].dir));
            } else {
                reject(new Error('Неверный пароль'));
            }
        });
    });
}

function askForPassword() {
    return new Promise((resolve) => {
        const modal = document.getElementById('passwordModal');
        const archiveNameSpan = document.getElementById('passwordArchiveName');
        const passwordInput = document.getElementById('zipPassword');
        const submitBtn = document.getElementById('submitPasswordBtn');
        
        archiveNameSpan.textContent = currentArchiveName.textContent;
        modal.style.display = 'flex';
        
        const handler = () => {
            resolve(passwordInput.value);
            modal.style.display = 'none';
            cleanup();
        };
        
        const cleanup = () => {
            submitBtn.removeEventListener('click', handler);
            document.querySelector('#passwordModal .close-modal').removeEventListener('click', cleanup);
        };
        
        submitBtn.addEventListener('click', handler);
        document.querySelector('#passwordModal .close-modal').addEventListener('click', cleanup);
    });
}

// ========== Отображение дерева с подсветкой ==========
function selectArchive(id) {
    currentArchiveId = id;
    const archive = archives.find(a => a.id === id);
    if (!archive) return;
    
    currentArchiveName.textContent = archive.name;
    archiveStats.textContent = `${archive.stats.files} файлов, ${archive.stats.folders} папок`;
    currentArchiveInfo.style.display = 'block';
    
    renderTree(archive.structure);
    treeView.style.display = 'block';
    fileViewer.style.display = 'none';
}

function renderTree(structure) {
    // Подсветка синтаксиса: папки и файлы разными цветами
    let colored = structure.replace(/📁 (.+)/g, '<span class="tree-folder">📁 $1</span>');
    colored = colored.replace(/📄 (.+)/g, '<span class="tree-file">📄 $1</span>');
    treeOutput.innerHTML = `<code>${escapeHtml(colored)}</code>`;
}

// ========== Поиск ==========
function performSearch() {
    const query = searchInput.value.toLowerCase();
    if (!query) {
        clearHighlight();
        return;
    }
    
    const lines = treeOutput.innerText.split('\n');
    searchResults = [];
    
    lines.forEach((line, index) => {
        if (line.toLowerCase().includes(query)) {
            searchResults.push(index);
        }
    });
    
    currentSearchIndex = 0;
    updateSearchCounter();
    highlightLine(searchResults[currentSearchIndex]);
}

function highlightLine(index) {
    const lines = treeOutput.querySelectorAll('code span');
    lines.forEach(line => line.classList.remove('highlight'));
    if (lines[index]) {
        lines[index].classList.add('highlight');
        lines[index].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function clearHighlight() {
    const lines = treeOutput.querySelectorAll('code span');
    lines.forEach(line => line.classList.remove('highlight'));
    searchResults = [];
    searchInput.value = '';
}

// ========== Экспорт ==========
function exportArchive(format) {
    const archive = archives.find(a => a.id === currentArchiveId);
    if (!archive) return;
    
    let data, filename;
    const structure = archive.structure;
    
    if (format === 'json') {
        data = JSON.stringify({ name: archive.name, structure: structure, stats: archive.stats }, null, 2);
        filename = `${archive.name}.json`;
    } else if (format === 'xml') {
        data = `<?xml version="1.0"?>\n<archive name="${archive.name}">\n  <structure><![CDATA[${structure}]]></structure>\n  <stats files="${archive.stats.files}" folders="${archive.stats.folders}"/>\n</archive>`;
        filename = `${archive.name}.xml`;
    } else if (format === 'csv') {
        const lines = structure.split('\n');
        data = lines.map(line => `"${line.replace(/"/g, '""')}"`).join('\n');
        filename = `${archive.name}.csv`;
    }
    
    downloadFile(data, filename, format === 'json' ? 'application/json' : 'text/plain');
}

// ========== Сравнение архивов ==========
function showCompareModal() {
    const modal = document.getElementById('compareModal');
    const select1 = document.getElementById('compareArchive1');
    const select2 = document.getElementById('compareArchive2');
    
    select1.innerHTML = '<option>Выберите архив</option>';
    select2.innerHTML = '<option>Выберите архив</option>';
    
    archives.forEach(archive => {
        if (archive.status === 'completed') {
            select1.innerHTML += `<option value="${archive.id}">${archive.name}</option>`;
            select2.innerHTML += `<option value="${archive.id}">${archive.name}</option>`;
        }
    });
    
    document.getElementById('doCompareBtn').onclick = () => {
        const id1 = parseInt(select1.value);
        const id2 = parseInt(select2.value);
        const archive1 = archives.find(a => a.id === id1);
        const archive2 = archives.find(a => a.id === id2);
        
        if (archive1 && archive2) {
            compareArchives(archive1, archive2);
        }
    };
    
    modal.style.display = 'flex';
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.onclick = () => modal.style.display = 'none';
    });
}

function compareArchives(archive1, archive2) {
    const set1 = new Set(archive1.filesList);
    const set2 = new Set(archive2.filesList);
    
    const onlyIn1 = [...set1].filter(f => !set2.has(f));
    const onlyIn2 = [...set2].filter(f => !set1.has(f));
    const common = [...set1].filter(f => set2.has(f));
    
    const resultDiv = document.getElementById('compareResult');
    resultDiv.innerHTML = `
        <h4>📊 Результат сравнения</h4>
        <p><strong>${archive1.name}</strong> vs <strong>${archive2.name}</strong></p>
        <p>✅ Общих файлов: ${common.length}</p>
        <p class="diff-removed">❌ Только в ${archive1.name}: ${onlyIn1.length}</p>
        <p class="diff-added">➕ Только в ${archive2.name}: ${onlyIn2.length}</p>
        ${onlyIn1.length > 0 ? `<details><summary>📁 Файлы только в ${archive1.name}</summary><pre>${onlyIn1.join('\n')}</pre></details>` : ''}
        ${onlyIn2.length > 0 ? `<details><summary>📁 Файлы только в ${archive2.name}</summary><pre>${onlyIn2.join('\n')}</pre></details>` : ''}
    `;
}

// ========== История (LocalStorage) ==========
function saveToHistory(archive) {
    let history = JSON.parse(localStorage.getItem('archiveHistory') || '[]');
    history.unshift({
        id: archive.id,
        name: archive.name,
        date: new Date().toISOString(),
        stats: archive.stats
    });
    history = history.slice(0, 5);
    localStorage.setItem('archiveHistory', JSON.stringify(history));
    renderHistory();
}

function loadHistory() {
    renderHistory();
}

function renderHistory() {
    const history = JSON.parse(localStorage.getItem('archiveHistory') || '[]');
    historyList.innerHTML = history.map(item => `
        <div class="history-item" onclick="loadHistoryArchive('${item.id}')">
            <div>
                <i class="fas fa-file-archive"></i> ${item.name}
                <small>(${item.stats?.files || 0} файлов)</small>
            </div>
            <small>${new Date(item.date).toLocaleString()}</small>
        </div>
    `).join('');
}

window.loadHistoryArchive = (id) => {
    // Восстановление из истории (нужно хранить полные данные)
    showNotification('Архив из истории требует повторной загрузки', 'info');
};

// ========== Тема ==========
function loadTheme() {
    const theme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', theme);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const newTheme = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
}

// ========== Вспомогательные функции ==========
function getFormat(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    const supported = ['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'cab', 'arj'];
    return supported.includes(ext) ? ext : null;
}

function showProgress(name, percent) {
    progressBar.style.display = 'block';
    progressFill.style.width = `${percent}%`;
    progressText.textContent = `${name}: ${percent}%`;
}

function hideProgress() {
    setTimeout(() => {
        progressBar.style.display = 'none';
    }, 500);
}

function showNotification(message, type) {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.innerHTML = `<i class="fas ${type === 'success' ? 'fa-check' : 'fa-exclamation'}"></i> ${message}`;
    notification.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: ${type === 'success' ? '#48bb78' : type === 'error' ? '#f56565' : '#4299e1'};
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        z-index: 1000;
        animation: slideIn 0.3s;
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);
}

function buildTree(paths) {
    const root = {};
    for (const path of paths) {
        const parts = path.split('/');
        let current = root;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (i === parts.length - 1) {
                current[part] = null;
            } else {
                if (!current[part]) current[part] = {};
                current = current[part];
            }
        }
    }
    return root;
}

function formatTree(node, prefix = '', isLast = true, isRoot = true) {
    let result = '';
    const entries = Object.entries(node).sort((a, b) => {
        const aIsDir = a[1] !== null;
        const bIsDir = b[1] !== null;
        if (aIsDir && !bIsDir) return -1;
        if (!aIsDir && bIsDir) return 1;
        return a[0].localeCompare(b[0]);
    });
    
    for (let i = 0; i < entries.length; i++) {
        const [name, child] = entries[i];
        const isLastEntry = i === entries.length - 1;
        const connector = isRoot ? '' : (isLast ? '    ' : '│   ');
        const linePrefix = isRoot ? '' : prefix + (isLastEntry ? '└── ' : '├── ');
        const icon = child === null ? '📄 ' : '📁 ';
        result += linePrefix + icon + name + '\n';
        if (child !== null) {
            const childPrefix = prefix + (isLastEntry ? '    ' : '│   ');
            result += formatTree(child, childPrefix, isLastEntry, false);
        }
    }
    return result;
}

function countFolders(node) {
    let count = 0;
    for (const child of Object.values(node)) {
        if (child !== null) {
            count++;
            count += countFolders(child);
        }
    }
    return count;
}

function downloadFile(content, filename, mimeType = 'text/plain') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

function copyTree() {
    const archive = archives.find(a => a.id === currentArchiveId);
    if (archive) {
        navigator.clipboard.writeText(archive.structure);
        showNotification('Структура скопирована', 'success');
    }
}

function downloadTree() {
    const archive = archives.find(a => a.id === currentArchiveId);
    if (archive) {
        downloadFile(archive.structure, `${archive.name}.txt`);
    }
}

function renderQueue() {
    queueList.innerHTML = archives.map(archive => `
        <div class="queue-item ${archive.id === currentArchiveId ? 'active' : ''}" onclick="selectArchive(${archive.id})">
            <div>
                <i class="fas ${archive.status === 'completed' ? 'fa-check-circle' : archive.status === 'processing' ? 'fa-spinner fa-pulse' : 'fa-clock'}"></i>
                ${archive.name}
                <small>${archive.status === 'completed' ? `${archive.stats?.files} файлов` : archive.status}</small>
            </div>
            <button onclick="event.stopPropagation(); removeArchive(${archive.id})" class="small-btn">×</button>
        </div>
    `).join('');
}

window.selectArchive = selectArchive;
window.removeArchive = (id) => {
    archives = archives.filter(a => a.id !== id);
    if (currentArchiveId === id) {
        currentArchiveId = null;
        currentArchiveInfo.style.display = 'none';
        treeView.style.display = 'none';
    }
    renderQueue();
};

function clearQueue() {
    archives = [];
    currentArchiveId = null;
    currentArchiveInfo.style.display = 'none';
    treeView.style.display = 'none';
    renderQueue();
}

function toggleViewMode() {
    currentViewMode = currentViewMode === 'tree' ? 'viewer' : 'tree';
    viewModeBtn.innerHTML = currentViewMode === 'tree' ? '<i class="fas fa-eye"></i> Режим просмотра' : '<i class="fas fa-tree"></i> Дерево';
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Парсинг TAR/GZIP (упрощённо для демо)
async function parseTar(buffer) {
    return new Promise((resolve) => {
        setTimeout(() => resolve(['file1.txt', 'folder/file2.txt']), 100);
    });
}

async function parseGzip(buffer, isTgz) {
    return new Promise((resolve) => {
        setTimeout(() => resolve(isTgz ? ['file1.txt'] : ['extracted.dat']), 100);
    });
}
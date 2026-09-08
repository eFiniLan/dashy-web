// --- Files Page ---
// Depends on: state (from core/state.js), Api (from core/api.js)

// Format file size for display
function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// Template functions for file browser
const templates = {
    fileRow: (file, currentPath) => {
        const icon = file.is_dir ? '📁' : (file.name.endsWith('.ts') ? '🎬' : '📄');
        const filePath = `${currentPath}/${file.name}`.replace('//', '/');
        const playButton = file.name.endsWith('.ts')
            ? `<a href="/api/play?file=${encodeURIComponent(filePath)}" target="_blank" class="btn btn-xs btn-success">▶</a>`
            : '';

        const fileNameDisplay = file.is_dir
            ? `<a href="#" data-path="${filePath}" class="link link-hover">${file.name}</a>`
            : `<a href="/download/${encodeURIComponent(filePath.startsWith('/') ? filePath.substring(1) : filePath)}" target="_blank" download="${file.name}" class="link link-hover">${file.name}</a>`;

        return `
            <tr class="hover">
                <td>${icon} ${playButton}</td>
                <td>${fileNameDisplay}</td>
                <td class="text-base-content/70">${file.mtime}</td>
                <td class="text-right text-base-content/70">${file.is_dir ? '-' : formatFileSize(file.size)}</td>
            </tr>
        `;
    },

    breadcrumb: (path) => {
        const parts = path.split('/').filter(Boolean);
        let currentPath = '';
        let html = '<li><a href="#" data-path="/">root</a></li>';

        parts.forEach((part, i) => {
            currentPath += '/' + part;
            if (i === parts.length - 1) {
                html += `<li>${part}</li>`;
            } else {
                html += `<li><a href="#" data-path="${currentPath}">${part}</a></li>`;
            }
        });

        return html;
    }
};

// Store current elements for event handlers
let _filesTableBody = null;
let _filesBreadcrumbs = null;

async function fetchFiles(path = '/') {
    const filesTableBody = _filesTableBody || document.querySelector('#files-table tbody');
    const filesBreadcrumbs = _filesBreadcrumbs || document.getElementById('files-breadcrumbs');

    if (!filesTableBody || !filesBreadcrumbs) return;

    try {
        filesTableBody.innerHTML = '<tr><td colspan="4" class="text-center py-8"><span class="loading loading-spinner loading-lg"></span></td></tr>';
        const data = await Api.getFiles(path);
        renderBreadcrumbs(data.path, filesBreadcrumbs);
        renderFiles(data.path, data.files, filesTableBody);
    } catch (error) {
        filesTableBody.innerHTML = `<tr><td colspan="4" class="text-center text-error">Failed to load files: ${error.message}</td></tr>`;
        console.error("Fetch files error:", error);
    }
}

// Initialize files browser with custom elements (for overlay)
function initFilesWithElements(breadcrumbsEl, tableEl) {
    _filesBreadcrumbs = breadcrumbsEl;
    _filesTableBody = tableEl.querySelector('tbody');

    // Add click handlers to breadcrumbs container
    breadcrumbsEl.addEventListener('click', (e) => {
        const link = e.target.closest('a[data-path]');
        if (link) {
            e.preventDefault();
            fetchFiles(link.dataset.path);
        }
    });

    // Add click handlers to table
    tableEl.addEventListener('click', (e) => {
        const link = e.target.closest('a[data-path]');
        if (link) {
            e.preventDefault();
            fetchFiles(link.dataset.path);
        }
    });

    // Fetch initial files
    fetchFiles('/');
}

function renderBreadcrumbs(path, container) {
    // DaisyUI breadcrumbs use <ul> inside the container
    const ul = container.querySelector('ul');
    if (ul) {
        ul.innerHTML = templates.breadcrumb(path);
    } else {
        container.innerHTML = '<ul>' + templates.breadcrumb(path) + '</ul>';
    }
    // Update state
    state.set('files.currentPath', path);
}

function renderFiles(currentPath, files, container) {
    // Update state
    state.set('files.items', files);

    // Build HTML using templates
    let html = '';

    if (currentPath) {
        const parentPath = currentPath.substring(0, currentPath.lastIndexOf('/')) || '/';
        html += `<tr class="hover"><td>📂</td><td><a href="#" data-path="${parentPath}" class="link link-hover">.. (Parent Directory)</a></td><td></td><td></td></tr>`;
    }

    // Use template for each file row
    files.forEach(file => {
        html += templates.fileRow(file, currentPath);
    });

    container.innerHTML = html;
}

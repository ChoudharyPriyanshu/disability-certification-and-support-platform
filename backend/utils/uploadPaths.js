const path = require('path');

const UPLOADS_DIR = path.resolve(__dirname, '..', 'uploads');

/**
 * Resolve a stored upload URL (e.g. "/uploads/<userId>/file.pdf") to an absolute
 * path on disk. Returns null if the URL is empty or would resolve outside the
 * uploads directory (path traversal).
 */
const resolveUploadPath = (storedUrl) => {
    if (!storedUrl || typeof storedUrl !== 'string') return null;
    const relative = storedUrl.replace(/^\/+/, '');
    const absolute = path.resolve(__dirname, '..', relative);
    if (absolute !== UPLOADS_DIR && !absolute.startsWith(UPLOADS_DIR + path.sep)) {
        return null;
    }
    return absolute;
};

module.exports = { UPLOADS_DIR, resolveUploadPath };

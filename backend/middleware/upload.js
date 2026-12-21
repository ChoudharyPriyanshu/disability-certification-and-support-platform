const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const EXTENSION_BY_MIME = {
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
};

// S-7: content signatures ("magic bytes") for each allowed type
const SIGNATURE_CHECKS = {
    'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
    'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/jpg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

const readHeader = (filePath) => {
    const fd = fs.openSync(filePath, 'r');
    try {
        const buf = Buffer.alloc(16);
        const n = fs.readSync(fd, buf, 0, 16, 0);
        return buf.subarray(0, n);
    } finally {
        fs.closeSync(fd);
    }
};

/**
 * Runs after multer: rejects (and deletes) any file whose content does not match its
 * declared type — e.g. an executable or HTML page renamed to .pdf.
 */
const verifyFileSignatures = (req, res, next) => {
    const files = Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat();
    if (req.file) files.push(req.file);

    const bad = files.find((f) => {
        try {
            const check = SIGNATURE_CHECKS[f.mimetype];
            return !check || !check(readHeader(f.path));
        } catch {
            return true;
        }
    });

    if (bad) {
        files.forEach((f) => fs.unlink(f.path, () => {}));
        return res.status(400).json({
            success: false,
            message: `"${bad.originalname}" is not a valid ${EXTENSION_BY_MIME[bad.mimetype]?.slice(1).toUpperCase() || 'supported'} file. Only genuine PDF, JPEG, PNG and WebP files are allowed.`,
        });
    }
    next();
};

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// Storage configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Organize uploads into subdirectories
        const subDir = path.join(uploadDir, req.user?.id || 'anonymous');
        if (!fs.existsSync(subDir)) {
            fs.mkdirSync(subDir, { recursive: true });
        }
        cb(null, subDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
        // S-7: the extension comes from the (verified) type, never from the user's file name
        const ext = EXTENSION_BY_MIME[file.mimetype] || '.bin';
        cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
    },
});

// File filter — allow only specific types
const fileFilter = (req, file, cb) => {
    const allowedTypes = [
        'application/pdf',
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/webp',
    ];

    if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(
            new Error(
                'Invalid file type. Only PDF, JPEG, PNG, and WebP files are allowed.'
            ),
            false
        );
    }
};

// Multer instance
const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024, // 5MB limit
    },
});

/** multer.array + content verification, as one middleware chain */
upload.verifiedArray = (field, maxCount) => [upload.array(field, maxCount), verifyFileSignatures];

module.exports = upload;
module.exports.verifyFileSignatures = verifyFileSignatures;

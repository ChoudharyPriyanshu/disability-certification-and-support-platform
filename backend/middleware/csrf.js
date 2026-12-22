const crypto = require('crypto');

/**
 * Double-Submit Cookie CSRF Protection Middleware for stateless JWT application
 * 
 * 1. Generates an XSRF-TOKEN cookie if not present on incoming request.
 * 2. For state-mutating HTTP methods (POST, PUT, DELETE, PATCH), validates that the
 *    `x-xsrf-token` (or `x-csrf-token`) request header matches the `XSRF-TOKEN` cookie.
 * 3. Excludes safe read-only methods (GET, HEAD, OPTIONS) and unauthenticated auth routes.
 */
const csrfProtection = (req, res, next) => {
    let csrfCookie = req.cookies ? req.cookies['XSRF-TOKEN'] : null;

    // Issue new XSRF-TOKEN cookie if missing
    if (!csrfCookie) {
        csrfCookie = crypto.randomBytes(32).toString('hex');
        res.cookie('XSRF-TOKEN', csrfCookie, {
            httpOnly: false, // Allowed for frontend JS (Axios) to read
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/',
        });
    }

    // Safe methods do not mutate server state
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }

    // Public authentication routes (user does not have cookie before registering/logging in)
    const exemptPaths = [
        '/api/auth/login',
        '/api/auth/register',
        // Public pre-registration step (multipart); authenticated use relies on the Bearer token
        '/api/aadhaar/offline-ekyc/verify',
    ];

    if (exemptPaths.includes(req.path)) {
        return next();
    }

    const headerToken = req.headers['x-xsrf-token'] || req.headers['x-csrf-token'];

    if (!headerToken || !csrfCookie || headerToken !== csrfCookie) {
        return res.status(403).json({
            success: false,
            message: 'CSRF validation failed: Token missing or invalid.',
        });
    }

    next();
};

module.exports = csrfProtection;

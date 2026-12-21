/**
 * Centralized error handling middleware
 */
const errorHandler = (err, req, res, next) => {
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Internal Server Error';
    let errors = undefined;

    // Mongoose bad ObjectId
    if (err.name === 'CastError') {
        statusCode = 400;
        message = 'Resource not found — invalid ID format';
    }

    // Mongoose duplicate key — return 409 Conflict
    if (err.code === 11000) {
        statusCode = 409;
        const field = Object.keys(err.keyValue)[0];
        const fieldLabels = {
            email: 'email address',
            phone: 'phone number',
            aadhaar: 'Aadhaar number',
            aadhaarHash: 'Aadhaar number',
        };
        const label = fieldLabels[field] || field;
        message = `An account with this ${label} already exists`;
        errors = [{ field, message: `This ${label} is already registered` }];
    }

    // W-6: optimistic concurrency — someone else saved this record after it was loaded
    if (err.name === 'VersionError') {
        statusCode = 409;
        message = 'This record was changed by someone else while you were working on it. Please refresh and try again.';
    }

    // Mongoose validation error
    if (err.name === 'ValidationError') {
        statusCode = 400;
        errors = Object.entries(err.errors).map(([field, val]) => ({
            field,
            message: val.message,
        }));
        message = errors.map((e) => e.message).join(', ');
    }

    // JWT errors
    if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Invalid token';
    }

    if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Token expired';
    }

    // Log error (never log sensitive data)
    if (process.env.NODE_ENV === 'development') {
        console.error(`[ERROR] ${statusCode} — ${message}`);
        console.error(err.stack);
    } else {
        // Production: log minimal info, never expose stack
        console.error(`[ERROR] ${statusCode} — ${message}`);
    }

    // Sanitize response — never expose stack in production
    res.status(statusCode).json({
        success: false,
        message,
        ...(errors && { errors }),
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    });
};

module.exports = { errorHandler };

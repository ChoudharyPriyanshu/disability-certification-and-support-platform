const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();

const cookieParser = require('cookie-parser');
const { errorHandler } = require('./middleware/errorHandler');
const csrfProtection = require('./middleware/csrf');
const blockchainService = require('./services/blockchainService');
const { protect, authorize } = require('./middleware/auth');

// Route imports (imports)
const authRoutes = require('./routes/authRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const doctorRoutes = require('./routes/doctorRoutes');
const certificateRoutes = require('./routes/certificateRoutes');
const schemeRoutes = require('./routes/schemeRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const fileRoutes = require('./routes/fileRoutes');
const aadhaarRoutes = require('./routes/aadhaarRoutes');

const app = express();

// --------------- Middleware ---------------
app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
}));
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(csrfProtection);

// Only product images are public. Applicant documents, doctor evidence and
// certificate PDFs contain personal/medical data and are served exclusively via
// authenticated endpoints (/api/files/*, /api/certificates/:id/download).
app.use('/uploads/products', express.static(path.join(__dirname, 'uploads', 'products')));

// Disable caching for all API responses so DB changes sync in real-time
app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
});

// --------------- Routes ---------------
app.use('/api/auth', authRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/doctor', doctorRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/schemes', schemeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/aadhaar', aadhaarRoutes);

// Health check — public part is minimal; admins also get blockchain details (B-14)
app.get('/api/health', async (req, res) => {
    const chain = await blockchainService.getHealth();
    res.json({
        status: mongoose.connection.readyState === 1 && chain.reachable ? 'ok' : 'degraded',
        database: mongoose.connection.readyState === 1 ? 'up' : 'down',
        blockchain: chain.status,
        timestamp: new Date().toISOString(),
    });
});
app.get('/api/health/details', protect, authorize('ADMIN'), async (req, res) => {
    const chain = await blockchainService.getHealth();
    res.json({
        success: true,
        data: {
            database: mongoose.connection.readyState === 1 ? 'up' : 'down',
            blockchain: chain,
            timestamp: new Date().toISOString(),
        },
    });
});

// --------------- Error Handler ---------------
app.use(errorHandler);

// --------------- Database & Server ---------------
const PORT = process.env.PORT || 5000;

const { assertEncryptionConfigured } = require('./utils/encryption');

// Fail fast: never run with a missing/weak field-encryption key (no built-in fallback)
try {
    assertEncryptionConfigured();
} catch (encErr) {
    console.error(`✗ ${encErr.message}`);
    process.exit(1);
}

mongoose
    .connect(process.env.MONGO_URI)
    .then(async () => {
        console.log('✓ MongoDB connected successfully');

        // Validate Polygon Amoy Blockchain Network & Contract Configuration
        try {
            await blockchainService.validateBlockchainConfig();
        } catch (chainErr) {
            console.warn('⚠️ Blockchain config validation warning:', chainErr.message);
        }

        // Aadhaar Offline e-KYC: say clearly whether it is usable and why not
        const ekyc = require('./services/aadhaarVerificationService').describeConfiguration();
        if (ekyc.available) {
            console.log(`✓ Aadhaar Offline e-KYC enabled (${ekyc.certificates.filter((c) => !c.expired).length} valid UIDAI certificate(s))`);
        } else {
            console.warn(`⚠️ Aadhaar Offline e-KYC disabled: ${ekyc.reason}`);
        }

        app.listen(PORT, () => {
            console.log(`✓ Server running on port ${PORT}`);
            console.log(`  Environment: ${process.env.NODE_ENV}`);
        });
    })
    .catch((err) => {
        console.error('✗ MongoDB connection error:', err.message);
        process.exit(1);
    });

module.exports = app;

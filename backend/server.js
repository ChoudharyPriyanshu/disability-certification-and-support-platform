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

// Route imports (imports)
const authRoutes = require('./routes/authRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const doctorRoutes = require('./routes/doctorRoutes');
const certificateRoutes = require('./routes/certificateRoutes');
const schemeRoutes = require('./routes/schemeRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');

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

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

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

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// --------------- Error Handler ---------------
app.use(errorHandler);

// --------------- Database & Server ---------------
const PORT = process.env.PORT || 5000;

const blockchainService = require('./services/blockchainService');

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

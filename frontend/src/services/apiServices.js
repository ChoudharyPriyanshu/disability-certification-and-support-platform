import api from '../utils/api'

export const authService = {
    register: (data) => api.post('/auth/register', data),
    registerAdmin: (data) => api.post('/auth/admin/register', data),
    login: (data) => api.post('/auth/login', data),
    getProfile: () => api.get('/auth/profile'),
    updateProfile: (data) => api.put('/auth/profile', data),
    changePassword: (data) => api.put('/auth/change-password', data),
}

export const applicationService = {
    submit: (data) => api.post('/applications', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    saveDraft: (data) => api.post('/applications/draft', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    deleteDraft: (id) => api.delete(`/applications/${id}/draft`),
    submitDraft: (id, data) => api.post(`/applications/${id}/submit-draft`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    getMyApplications: () => api.get('/applications/my'),
    getById: (id) => api.get(`/applications/${id}`),
    getHistory: (id) => api.get(`/applications/${id}/history`),
    uploadDocuments: (id, data) => api.post(`/applications/${id}/documents`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    resubmitDocuments: (id, data) => api.post(`/applications/${id}/resubmit-documents`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    requestReschedule: (id, data) => api.post(`/applications/${id}/request-reschedule`, data),
    // Admin
    getAll: (params) => api.get('/applications', { params }),
    review: (id, data) => api.put(`/applications/${id}/review`, data),
    assignDoctor: (id, data) => api.put(`/applications/${id}/assign-doctor`, data),
    schedule: (id, data) => api.put(`/applications/${id}/schedule`, data),
    approve: (id, data) => api.put(`/applications/${id}/approve`, data),
    reject: (id, data) => api.put(`/applications/${id}/reject`, data),
    addRemarks: (id, data) => api.put(`/applications/${id}/remarks`, data),
    acceptRejection: (id, data) => api.put(`/applications/${id}/accept-rejection`, data),
    overrideReassign: (id, data) => api.put(`/applications/${id}/override-reassign`, data),
}

export const doctorService = {
    getCases: () => api.get('/doctor/cases'),
    getCaseDetail: (id) => api.get(`/doctor/cases/${id}`),
    evaluate: (id, data) => {
        const config = data instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : {};
        return api.put(`/doctor/cases/${id}/evaluate`, data, config);
    },
    verifyDocument: (id, docId, data) => api.put(`/doctor/cases/${id}/documents/${docId}/verify`, data),
    submitDecision: (id, data) => api.post(`/doctor/cases/${id}/decision`, data),
    requestReschedule: (id, data) => api.post(`/doctor/cases/${id}/request-reschedule`, data),
}

const BACKEND_BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';

export const certificateService = {
    generate: (applicationId) => api.post(`/certificates/generate/${applicationId}`),
    getMyCertificates: () => api.get('/certificates/my'),
    getAll: () => api.get('/certificates'),
    verify: (hash) => api.get(`/certificates/verify/${hash}`),
    getDownloadUrl: (cert) => {
        if (!cert) return '#';
        const rawPath = typeof cert === 'string'
            ? (cert.startsWith('/') || cert.startsWith('http') ? cert : `/uploads/certificates/certificate-${cert}.pdf`)
            : (cert.pdfUrl || cert.pdfPath || (cert.certificateNumber ? `/uploads/certificates/certificate-${cert.certificateNumber}.pdf` : null));

        if (!rawPath) return '#';
        if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) {
            return rawPath;
        }
        const cleanPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
        return `${BACKEND_BASE_URL}${cleanPath}`;
    },
}

export const schemeService = {
    getAll: (params) => api.get('/schemes', { params }),
    getById: (id) => api.get(`/schemes/${id}`),
    create: (data) => api.post('/schemes', data),
    update: (id, data) => api.put(`/schemes/${id}`, data),
    remove: (id) => api.delete(`/schemes/${id}`),
}

export const productService = {
    getAll: (params) => api.get('/products', { params }),
    getById: (id) => api.get(`/products/${id}`),
    create: (data) => api.post('/products', data),
    update: (id, data) => api.put(`/products/${id}`, data),
    remove: (id) => api.delete(`/products/${id}`),
}

export const orderService = {
    placeOrder: (data) => api.post('/orders', data),
    getMyOrders: () => api.get('/orders/my'),
    getById: (id) => api.get(`/orders/${id}`),
    createPayment: (id) => api.post(`/orders/${id}/payment`),
    verifyPayment: (id, data) => api.post(`/orders/${id}/verify-payment`, data),
    getAll: () => api.get('/orders'),
}

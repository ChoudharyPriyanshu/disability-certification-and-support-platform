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
    getAdminOverview: () => api.get('/applications/admin/overview'),
    getAll: (params) => api.get('/applications', { params }),
    review: (id, data) => api.put(`/applications/${id}/review`, data),
    assignDoctor: (id, data) => api.put(`/applications/${id}/assign-doctor`, data),
    schedule: (id, data) => api.put(`/applications/${id}/schedule`, data),
    approve: (id, data) => api.put(`/applications/${id}/approve`, data),
    reject: (id, data) => api.put(`/applications/${id}/reject`, data),
    addRemarks: (id, data) => api.put(`/applications/${id}/remarks`, data),
    acceptRejection: (id, data) => api.put(`/applications/${id}/accept-rejection`, data),
    overrideReassign: (id, data) => api.put(`/applications/${id}/override-reassign`, data),
    reassignDoctor: (id, data) => api.put(`/applications/${id}/reassign-doctor`, data),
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

export const certificateService = {
    // `reason` is required only when re-issuing after a revocation
    generate: (applicationId, data = {}) => api.post(`/certificates/generate/${applicationId}`, data),
    revoke: (id, data) => api.put(`/certificates/${id}/revoke`, data),
    getForApplication: (applicationId) => api.get(`/certificates/application/${applicationId}`),
    getMyCertificates: () => api.get('/certificates/my'),
    getAll: () => api.get('/certificates'),
    verify: (hash) => api.get(`/certificates/verify/${hash}`),
    verifyByHash: (sha256) => api.get(`/certificates/verify/hash/${sha256}`),
    // PDFs are served only via the authenticated download endpoint —
    // use downloadProtectedFile(certificateDownloadPath(cert._id), ...) from utils/fileAccess.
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

export const healthService = {
    getDetails: () => api.get('/health/details'),
}

// Aadhaar Paperless Offline e-KYC
export const aadhaarService = {
    availability: () => api.get('/aadhaar/offline-ekyc/availability'),
    // formData: ekycZip (File), shareCode, consent ('true'), mobile (optional),
    // aadhaar (12 digits — required when signed in, for re-verification)
    verifyOffline: (formData) => api.post('/aadhaar/offline-ekyc/verify', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }),
    status: () => api.get('/aadhaar/status'),
    // Photos need the auth header, so they are fetched as blobs (not <img src="/api/...">)
    photo: () => api.get('/aadhaar/photo', { responseType: 'blob' }),
    requestCorrection: (message) => api.post('/aadhaar/correction-request', { message }),
    // Admin
    getUserIdentity: (userId) => api.get(`/aadhaar/users/${userId}`),
    getUserPhoto: (userId) => api.get(`/aadhaar/users/${userId}/photo`, { responseType: 'blob' }),
    correctIdentity: (userId, changes, reason) => api.put(`/aadhaar/users/${userId}/identity`, { changes, reason }),
    rejectCorrection: (userId, reason) => api.post(`/aadhaar/users/${userId}/correction-request/reject`, { reason }),
    revoke: (userId, reason) => api.post(`/aadhaar/users/${userId}/revoke`, { reason }),
}

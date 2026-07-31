import axios from 'axios'

const getCookie = (name) => {
    const value = `; ${document.cookie}`
    const parts = value.split(`; ${name}=`)
    if (parts.length === 2) return parts.pop().split(';').shift()
    return null
}

const api = axios.create({
    baseURL: '/api',
    headers: { 'Content-Type': 'application/json' },
    withCredentials: true,
})

// Attach JWT token & CSRF header to every request
api.interceptors.request.use((config) => {
    const user = JSON.parse(localStorage.getItem('user') || 'null')
    if (user?.token) {
        config.headers.Authorization = `Bearer ${user.token}`
    }

    const csrfToken = getCookie('XSRF-TOKEN')
    if (csrfToken) {
        config.headers['X-XSRF-TOKEN'] = csrfToken
    }

    return config
})

// Handle 401 — clear session and redirect to login
api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            localStorage.removeItem('user')
            window.location.href = '/login'
        }
        return Promise.reject(error)
    }
)

export default api

import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const ProtectedRoute = ({ children, roles }) => {
    const { isAuthenticated, role, user } = useAuth()
    const location = useLocation()

    if (!isAuthenticated) {
        return <Navigate to="/login" replace />
    }

    // Lock platform access if mandatory password change is required
    if (user?.mustChangePassword && location.pathname !== '/change-password') {
        return <Navigate to="/change-password" replace />
    }

    if (roles && !roles.includes(role)) {
        // Redirect to appropriate dashboard
        const redirectMap = {
            PWD_USER: '/dashboard',
            ADMIN: '/admin/dashboard',
            DOCTOR: '/doctor/dashboard',
        }
        return <Navigate to={redirectMap[role] || '/login'} replace />
    }

    return children
}

export default ProtectedRoute

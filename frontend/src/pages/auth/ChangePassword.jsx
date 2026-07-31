import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { authService } from '../../services/apiServices'
import { Shield, Lock, Eye, EyeOff, Check, X, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'

const ChangePassword = () => {
    const { user, updateUser, logout } = useAuth()
    const navigate = useNavigate()

    const [currentPassword, setCurrentPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')

    const [showCurrent, setShowCurrent] = useState(false)
    const [showNew, setShowNew] = useState(false)

    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    // Password criteria checks
    const rules = [
        { label: 'At least 8 characters', valid: newPassword.length >= 8 },
        { label: 'At least one uppercase letter (A-Z)', valid: /[A-Z]/.test(newPassword) },
        { label: 'At least one lowercase letter (a-z)', valid: /[a-z]/.test(newPassword) },
        { label: 'At least one number (0-9)', valid: /\d/.test(newPassword) },
        { label: 'At least one special character (!@#$%^&*)', valid: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(newPassword) },
    ]

    const allRulesMet = rules.every((r) => r.valid)
    const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')

        if (!allRulesMet) {
            setError('Please ensure your new password meets all security requirements.')
            return
        }

        if (!passwordsMatch) {
            setError('New password and confirm password do not match.')
            return
        }

        if (currentPassword === newPassword) {
            setError('New password cannot be the same as your temporary password.')
            return
        }

        setLoading(true)
        try {
            const { data } = await authService.changePassword({
                currentPassword,
                newPassword,
                confirmPassword,
            })

            toast.success('Password changed successfully!')
            updateUser({
                token: data.data.token,
                mustChangePassword: false,
            })

            // Redirect to appropriate dashboard
            const redirectMap = {
                PWD_USER: '/dashboard',
                ADMIN: '/admin/dashboard',
                DOCTOR: '/doctor/dashboard',
            }
            navigate(redirectMap[user?.role] || '/login', { replace: true })
        } catch (err) {
            const msg = err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Failed to change password. Please try again.'
            setError(msg)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div style={{
            minHeight: '100vh',
            background: 'var(--color-ivory)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
        }}>
            <div style={{ width: '100%', maxWidth: '480px' }}>
                {/* Header */}
                <div style={{ textAlign: 'center', marginBottom: '28px' }}>
                    <div style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '12px',
                        background: 'var(--color-green-800)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 16px',
                    }}>
                        <Shield size={24} color="white" />
                    </div>
                    <h1 style={{ fontSize: '1.5rem', color: 'var(--color-slate-900)', marginBottom: '8px' }}>
                        Change Your Password
                    </h1>
                    <p style={{ fontSize: '14px', color: 'var(--color-slate-500)', lineHeight: 1.5 }}>
                        You are logged in with a temporary password. You must update your password to continue using the SAKSHAM platform.
                    </p>
                </div>

                {/* Main Card */}
                <div className="card">
                    {error && (
                        <div className="alert alert-danger" style={{ marginBottom: '20px' }}>
                            <AlertCircle size={16} style={{ flexShrink: 0 }} />
                            <span>{error}</span>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                        {/* Current Password */}
                        <div className="form-field">
                            <label className="form-label" htmlFor="currentPassword">Current / Temporary Password</label>
                            <div style={{ position: 'relative' }}>
                                <input
                                    id="currentPassword"
                                    type={showCurrent ? 'text' : 'password'}
                                    className="form-input"
                                    placeholder="Enter your temporary password"
                                    value={currentPassword}
                                    onChange={(e) => setCurrentPassword(e.target.value)}
                                    required
                                    style={{ paddingRight: '40px' }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowCurrent((v) => !v)}
                                    style={{
                                        position: 'absolute',
                                        right: '10px',
                                        top: '50%',
                                        transform: 'translateY(-50%)',
                                        background: 'none',
                                        border: 'none',
                                        cursor: 'pointer',
                                        color: 'var(--color-slate-400)',
                                        padding: '4px',
                                    }}
                                >
                                    {showCurrent ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        {/* New Password */}
                        <div className="form-field">
                            <label className="form-label" htmlFor="newPassword">New Password</label>
                            <div style={{ position: 'relative' }}>
                                <input
                                    id="newPassword"
                                    type={showNew ? 'text' : 'password'}
                                    className="form-input"
                                    placeholder="Enter new strong password"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    required
                                    style={{ paddingRight: '40px' }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNew((v) => !v)}
                                    style={{
                                        position: 'absolute',
                                        right: '10px',
                                        top: '50%',
                                        transform: 'translateY(-50%)',
                                        background: 'none',
                                        border: 'none',
                                        cursor: 'pointer',
                                        color: 'var(--color-slate-400)',
                                        padding: '4px',
                                    }}
                                >
                                    {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        {/* Password Strength Checklist */}
                        {newPassword.length > 0 && (
                            <div style={{
                                background: 'var(--color-slate-50)',
                                padding: '12px 14px',
                                borderRadius: '6px',
                                border: '1px solid var(--border-color)',
                                fontSize: '12px',
                            }}>
                                <div style={{ fontWeight: 700, color: 'var(--color-slate-700)', marginBottom: '8px' }}>
                                    Password Requirements
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                    {rules.map((r) => (
                                        <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '8px', color: r.valid ? 'var(--color-green-700)' : 'var(--color-slate-500)' }}>
                                            {r.valid ? <Check size={14} color="var(--color-green-700)" /> : <X size={14} color="var(--color-slate-400)" />}
                                            <span style={{ fontWeight: r.valid ? 600 : 400 }}>{r.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Confirm New Password */}
                        <div className="form-field">
                            <label className="form-label" htmlFor="confirmPassword">Confirm New Password</label>
                            <input
                                id="confirmPassword"
                                type="password"
                                className="form-input"
                                placeholder="Re-enter new password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                required
                            />
                            {confirmPassword.length > 0 && !passwordsMatch && (
                                <span className="form-hint" style={{ color: 'var(--color-danger)' }}>
                                    Passwords do not match
                                </span>
                            )}
                        </div>

                        {/* Buttons */}
                        <div style={{ marginTop: '8px', display: 'flex', gap: '12px' }}>
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={logout}
                                style={{ flexShrink: 0 }}
                            >
                                Log Out
                            </button>
                            <button
                                type="submit"
                                className="btn btn-primary"
                                disabled={loading || !allRulesMet || !passwordsMatch}
                                style={{ flex: 1, justifyContent: 'center' }}
                            >
                                {loading ? <span className="spinner spinner-sm" /> : <><Lock size={15} /> Update Password & Continue</>}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    )
}

export default ChangePassword

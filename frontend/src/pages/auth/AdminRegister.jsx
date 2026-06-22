import { useState, useRef, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { authService } from '../../services/apiServices'
import AuthLayout from '../../layouts/AuthLayout'
import { AlertCircle, Eye, EyeOff, Building2, ShieldCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import {
    validateName, validateEmail, validatePassword, validateConfirmPassword,
    validateInstitution, validateDesignation, validateAdminForm,
    getPasswordStrength, sanitizeInput,
} from '../../utils/validators'

const AdminRegister = () => {
    const [form, setForm] = useState({
        name: '', email: '', password: '', confirmPassword: '',
        institution: '', designation: '',
    })
    const [showPassword, setShowPassword] = useState(false)
    const [showConfirm, setShowConfirm] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [fieldErrors, setFieldErrors] = useState({})
    const [touched, setTouched] = useState({})
    const isSubmitting = useRef(false)
    const navigate = useNavigate()

    // ─── Helpers ─────────────────────────────────────────────
    const setField = (key) => (e) => {
        const raw = e.target.value
        setForm((f) => ({ ...f, [key]: raw }))

        // Live re-validation after first blur
        if (touched[key]) {
            validateFieldSingle(key, raw)
        }

        // Re-validate confirmPassword when password changes
        if (key === 'password' && touched.confirmPassword) {
            const cpErr = validateConfirmPassword(raw, form.confirmPassword)
            setFieldErrors((prev) => ({ ...prev, confirmPassword: cpErr }))
        }
    }

    const validateFieldSingle = useCallback((key, value) => {
        let err = ''
        switch (key) {
            case 'name': err = validateName(value); break
            case 'email': err = validateEmail(value); break
            case 'password': err = validatePassword(value); break
            case 'confirmPassword': err = validateConfirmPassword(form.password, value); break
            case 'institution': err = validateInstitution(value); break
            case 'designation': err = validateDesignation(value); break
            default: break
        }
        setFieldErrors((prev) => ({ ...prev, [key]: err }))
        return err
    }, [form.password])

    const handleBlur = (key) => () => {
        setTouched((prev) => ({ ...prev, [key]: true }))
        validateFieldSingle(key, form[key])
    }

    // ─── Submit ──────────────────────────────────────────────
    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')

        // Validate all fields
        const errs = validateAdminForm(form)
        setFieldErrors(errs)
        setTouched({
            name: true, email: true, password: true, confirmPassword: true,
            institution: true, designation: true,
        })

        const hasErrors = Object.values(errs).some((e) => e !== '')
        if (hasErrors) {
            const firstErrKey = Object.keys(errs).find((k) => errs[k])
            document.getElementById(firstErrKey)?.focus()
            return
        }

        // Prevent duplicate submissions
        if (isSubmitting.current) return
        isSubmitting.current = true
        setLoading(true)

        try {
            const payload = {
                name: form.name.replace(/\s+/g, ' ').trim(),
                email: form.email.trim().toLowerCase(),
                password: form.password,
                institution: form.institution.replace(/\s+/g, ' ').trim(),
                designation: form.designation.replace(/\s+/g, ' ').trim(),
            }
            await authService.registerAdmin(payload)
            toast.success('Medical Authority account created! Please sign in.')
            navigate('/login')
        } catch (err) {
            const resData = err.response?.data
            // Handle structured field errors from backend
            if (resData?.errors && Array.isArray(resData.errors)) {
                const backendErrors = {}
                resData.errors.forEach((e) => {
                    backendErrors[e.field] = e.message
                })
                setFieldErrors((prev) => ({ ...prev, ...backendErrors }))
            }
            setError(resData?.message || 'Registration failed. Please try again.')
        } finally {
            setLoading(false)
            isSubmitting.current = false
        }
    }

    const pwStrength = getPasswordStrength(form.password)
    const hasFieldError = (field) => touched[field] && fieldErrors[field]

    // ─── Inline error renderer ──────────────────────────────
    const FieldError = ({ field }) => {
        const msg = fieldErrors[field]
        if (!msg || !touched[field]) return null
        return (
            <p className="form-error" id={`${field}-error`} role="alert" aria-live="assertive">
                <AlertCircle size={13} style={{ flexShrink: 0 }} />
                {msg}
            </p>
        )
    }

    return (
        <AuthLayout
            title="Register as Medical Authority"
            subtitle="Create a government medical authority account"
        >
            <div style={{
                display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px',
                background: 'var(--color-green-50)', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-green-200)', marginBottom: '24px',
            }}>
                <ShieldCheck size={18} color="var(--color-green-700)" style={{ flexShrink: 0 }} />
                <p style={{ fontSize: '12.5px', color: 'var(--color-green-800)', lineHeight: 1.5, margin: 0 }}>
                    Medical Authority accounts can review applications, assign doctors, approve certificates, and manage the platform.
                </p>
            </div>

            {error && (
                <div className="alert alert-danger" role="alert" aria-live="assertive" style={{ marginBottom: '20px' }}>
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{sanitizeInput(error)}</span>
                </div>
            )}

            <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Full Name */}
                <div className="form-field">
                    <label className="form-label" htmlFor="name">
                        Full Name <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <input
                        id="name" type="text"
                        className={`form-input${hasFieldError('name') ? ' error' : ''}`}
                        placeholder="Dr. Priya Sharma"
                        value={form.name}
                        onChange={setField('name')}
                        onBlur={handleBlur('name')}
                        autoComplete="name"
                        maxLength={100}
                        aria-required="true"
                        aria-invalid={!!hasFieldError('name')}
                        aria-describedby={hasFieldError('name') ? 'name-error' : undefined}
                    />
                    <FieldError field="name" />
                </div>

                {/* Official Email */}
                <div className="form-field">
                    <label className="form-label" htmlFor="email">
                        Official Email <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <input
                        id="email" type="email"
                        className={`form-input${hasFieldError('email') ? ' error' : ''}`}
                        placeholder="you@aiims.gov.in"
                        value={form.email}
                        onChange={setField('email')}
                        onBlur={handleBlur('email')}
                        autoComplete="email"
                        aria-required="true"
                        aria-invalid={!!hasFieldError('email')}
                        aria-describedby={hasFieldError('email') ? 'email-error' : undefined}
                    />
                    <FieldError field="email" />
                </div>

                {/* Institution / Hospital */}
                <div className="form-field">
                    <label className="form-label" htmlFor="institution">
                        Institution / Hospital <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                        <Building2 size={15} color="var(--color-slate-400)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                        <input
                            id="institution" type="text"
                            className={`form-input${hasFieldError('institution') ? ' error' : ''}`}
                            placeholder="AIIMS, New Delhi"
                            style={{ paddingLeft: '36px' }}
                            value={form.institution}
                            onChange={setField('institution')}
                            onBlur={handleBlur('institution')}
                            maxLength={200}
                            aria-required="true"
                            aria-invalid={!!hasFieldError('institution')}
                            aria-describedby={hasFieldError('institution') ? 'institution-error' : undefined}
                        />
                    </div>
                    <FieldError field="institution" />
                </div>

                {/* Designation / Post */}
                <div className="form-field">
                    <label className="form-label" htmlFor="designation">
                        Designation / Post <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <input
                        id="designation" type="text"
                        className={`form-input${hasFieldError('designation') ? ' error' : ''}`}
                        placeholder="Chief Medical Officer / Civil Surgeon"
                        value={form.designation}
                        onChange={setField('designation')}
                        onBlur={handleBlur('designation')}
                        maxLength={100}
                        aria-required="true"
                        aria-invalid={!!hasFieldError('designation')}
                        aria-describedby={hasFieldError('designation') ? 'designation-error' : undefined}
                    />
                    <FieldError field="designation" />
                </div>

                {/* Password */}
                <div className="form-field">
                    <label className="form-label" htmlFor="password">
                        Password <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                        <input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            className={`form-input${hasFieldError('password') ? ' error' : ''}`}
                            placeholder="Minimum 8 characters"
                            value={form.password}
                            onChange={setField('password')}
                            onBlur={handleBlur('password')}
                            autoComplete="new-password"
                            style={{ paddingRight: '44px' }}
                            aria-required="true"
                            aria-invalid={!!hasFieldError('password')}
                            aria-describedby={`password-strength${hasFieldError('password') ? ' password-error' : ''}`}
                        />
                        <button type="button" onClick={() => setShowPassword((v) => !v)}
                            style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-slate-400)', padding: '4px', lineHeight: 0 }}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            tabIndex={0}>
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>
                    {/* Password strength meter */}
                    {form.password && (
                        <div id="password-strength" aria-live="polite">
                            <div className="password-strength-track">
                                <div className="password-strength-bar" style={{
                                    width: `${(pwStrength.score / 4) * 100}%`,
                                    background: pwStrength.color,
                                }} />
                            </div>
                            <span className="password-strength-label" style={{ color: pwStrength.color }}>
                                {pwStrength.label}
                            </span>
                        </div>
                    )}
                    <FieldError field="password" />
                </div>

                {/* Confirm Password */}
                <div className="form-field">
                    <label className="form-label" htmlFor="confirmPassword">
                        Confirm Password <span className="required-star" aria-hidden="true">*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                        <input
                            id="confirmPassword"
                            type={showConfirm ? 'text' : 'password'}
                            className={`form-input${hasFieldError('confirmPassword') ? ' error' : ''}`}
                            placeholder="Re-enter password"
                            value={form.confirmPassword}
                            onChange={setField('confirmPassword')}
                            onBlur={handleBlur('confirmPassword')}
                            autoComplete="new-password"
                            style={{ paddingRight: '44px' }}
                            aria-required="true"
                            aria-invalid={!!hasFieldError('confirmPassword')}
                            aria-describedby={hasFieldError('confirmPassword') ? 'confirmPassword-error' : undefined}
                        />
                        <button type="button" onClick={() => setShowConfirm((v) => !v)}
                            style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-slate-400)', padding: '4px', lineHeight: 0 }}
                            aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                            tabIndex={0}>
                            {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>
                    <FieldError field="confirmPassword" />
                </div>

                {/* Submit */}
                <button type="submit" className="btn btn-primary"
                    disabled={loading}
                    style={{ width: '100%', marginTop: '4px', justifyContent: 'center' }}
                    aria-label="Create authority account">
                    {loading ? <span className="spinner spinner-sm" aria-label="Creating account…" /> : 'Create Authority Account'}
                </button>
            </form>

            <p style={{ textAlign: 'center', marginTop: '20px', fontSize: '14px', color: 'var(--color-slate-500)' }}>
                Already have an account?{' '}
                <Link to="/login" style={{ fontWeight: 600, color: 'var(--color-green-700)' }}>Sign in</Link>
            </p>
        </AuthLayout>
    )
}

export default AdminRegister

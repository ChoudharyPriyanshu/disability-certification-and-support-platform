import { useState, useRef, useCallback, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { authService } from '../../services/apiServices'
import AuthLayout from '../../layouts/AuthLayout'
import AadhaarOfflineKyc from '../../components/AadhaarOfflineKyc'
import { AlertCircle, Eye, EyeOff, CheckCircle2, ShieldCheck } from 'lucide-react'
import { CONSISTENCY_NOTE } from '../../utils/aadhaarText'
import toast from 'react-hot-toast'
import {
    validateName, validateEmail, validatePassword, validateConfirmPassword,
    validatePhone, validateAadhaar, validateDateOfBirth, validateGender,
    validateAddress, validateStep1, validateStep2, getPasswordStrength,
    maskAadhaar, sanitizeInput, getMaxDobStr, getMinDobStr,
} from '../../utils/validators'

const Register = () => {
    const [step, setStep] = useState(1)
    const [step1Complete, setStep1Complete] = useState(false)
    const [form, setForm] = useState({
        name: '', email: '', password: '', confirmPassword: '',
        phone: '', aadhaar: '', address: '', dateOfBirth: '', gender: '',
    })
    const [showPassword, setShowPassword] = useState(false)
    const [showConfirm, setShowConfirm] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [fieldErrors, setFieldErrors] = useState({})
    const [touched, setTouched] = useState({})
    const isSubmitting = useRef(false) // Prevent duplicate submissions
    // Aadhaar Offline e-KYC result: { token, prefill } once verified
    const [ekyc, setEkyc] = useState(null)
    const [ekycKey, setEkycKey] = useState(0) // remounts the e-KYC panel after an expired token
    const verified = ekyc?.prefill || null
    const lockDob = Boolean(verified?.dateOfBirth)
    const lockGender = Boolean(verified?.gender)
    const lockAddress = Boolean(verified?.address && verified.address.length >= 10)
    // e-KYC path: Review step before the account is created
    const [reviewing, setReviewing] = useState(false)
    const reviewRef = useRef(null)
    useEffect(() => {
        if (reviewing) {
            reviewRef.current?.focus()
            reviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
    }, [reviewing])
    const last4Status = verified && form.aadhaar.length === 12 && !validateAadhaar(form.aadhaar)
        ? (form.aadhaar.slice(-4) === verified.aadhaarLast4 ? 'match' : 'mismatch')
        : null

    const handleEkycVerified = (data) => {
        const p = data.prefill || {}
        setEkyc({ token: data.verificationToken, prefill: p })
        setForm((f) => ({
            ...f,
            name: p.name || f.name,
            dateOfBirth: p.dateOfBirth || f.dateOfBirth,
            gender: p.gender || f.gender,
            address: p.address && p.address.length >= 10 ? p.address : f.address,
        }))
        setFieldErrors((prev) => ({ ...prev, name: '', dateOfBirth: '', gender: '', address: '' }))
    }

    const { login } = useAuth()
    const navigate = useNavigate()

    // ─── Helpers ─────────────────────────────────────────────
    const setField = (key) => (e) => {
        const raw = e.target.value
        setForm((f) => ({ ...f, [key]: raw }))
        setReviewing(false)

        // Live re-validation after first blur
        if (touched[key]) {
            validateField(key, raw)
        }

        // Special: re-validate confirmPassword when password changes
        if (key === 'password' && touched.confirmPassword) {
            const cpErr = validateConfirmPassword(raw, form.confirmPassword)
            setFieldErrors((prev) => ({ ...prev, confirmPassword: cpErr }))
        }
    }

    const validateField = useCallback((key, value) => {
        let err = ''
        switch (key) {
            case 'name': err = validateName(value); break
            case 'email': err = validateEmail(value); break
            case 'password': err = validatePassword(value); break
            case 'confirmPassword': err = validateConfirmPassword(form.password, value); break
            case 'phone': err = validatePhone(value); break
            case 'aadhaar':
                err = validateAadhaar(value)
                if (!err && ekyc?.prefill?.aadhaarLast4 && value.slice(-4) !== ekyc.prefill.aadhaarLast4) {
                    err = `Must end in ${ekyc.prefill.aadhaarLast4}, as in your verified e-KYC file`
                }
                break
            case 'dateOfBirth': err = validateDateOfBirth(value); break
            case 'gender': err = validateGender(value); break
            case 'address': err = validateAddress(value); break
            default: break
        }
        setFieldErrors((prev) => ({ ...prev, [key]: err }))
        return err
    }, [form.password, ekyc])

    const handleBlur = (key) => () => {
        setTouched((prev) => ({ ...prev, [key]: true }))
        validateField(key, form[key])
    }

    // ─── Phone: digits-only input masking ────────────────────
    const handlePhoneInput = (e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 10)
        setForm((f) => ({ ...f, phone: digits }))
        if (touched.phone) {
            const err = validatePhone(digits)
            setFieldErrors((prev) => ({ ...prev, phone: err }))
        }
    }

    // ─── Aadhaar: digits-only input masking ──────────────────
    const handleAadhaarInput = (e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 12)
        setForm((f) => ({ ...f, aadhaar: digits }))
        setReviewing(false)
        if (touched.aadhaar) {
            const err = validateAadhaar(digits)
            setFieldErrors((prev) => ({ ...prev, aadhaar: err }))
        }
    }

    // ─── Step 1 → Step 2 ────────────────────────────────────
    const handleContinue = () => {
        setError('')
        const errs = validateStep1(form)
        setFieldErrors((prev) => ({ ...prev, ...errs }))
        setTouched((prev) => ({ ...prev, name: true, email: true, password: true, confirmPassword: true }))

        const hasErrors = Object.values(errs).some((e) => e !== '')
        if (hasErrors) {
            // Focus first error field
            const firstErrKey = Object.keys(errs).find((k) => errs[k])
            document.getElementById(firstErrKey)?.focus()
            return
        }
        setStep1Complete(true)
        setStep(2)
    }

    // ─── Final submission ───────────────────────────────────
    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')

        // Guard Step 2 access
        if (!step1Complete) {
            setStep(1)
            return
        }

        // Validate Step 2
        const errs = validateStep2(form)
        if (!errs.aadhaar && verified?.aadhaarLast4 && form.aadhaar.slice(-4) !== verified.aadhaarLast4) {
            errs.aadhaar = `Must end in ${verified.aadhaarLast4}, as in your verified e-KYC file`
        }
        if (!errs.dateOfBirth && verified && !verified.dateOfBirth && verified.yearOfBirth
            && new Date(form.dateOfBirth).getFullYear() !== verified.yearOfBirth) {
            errs.dateOfBirth = `Year of birth must be ${verified.yearOfBirth}, as in your verified e-KYC file`
        }
        setFieldErrors((prev) => ({ ...prev, ...errs }))
        setTouched((prev) => ({
            ...prev, phone: true, aadhaar: true, dateOfBirth: true, gender: true, address: true,
        }))

        const hasErrors = Object.values(errs).some((e) => e !== '')
        if (hasErrors) {
            const firstErrKey = Object.keys(errs).find((k) => errs[k])
            document.getElementById(firstErrKey)?.focus()
            return
        }

        // Verified path: show the Review step once before creating the account
        if (ekyc && !reviewing) {
            setReviewing(true)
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
                phone: form.phone.trim(),
                aadhaar: form.aadhaar.trim(),
                dateOfBirth: form.dateOfBirth,
                gender: form.gender,
                address: form.address.trim(),
                ...(ekyc?.token && { aadhaarVerificationToken: ekyc.token }),
            }
            const { data } = await authService.register(payload)
            login(data.data)
            toast.success('Account created successfully')
            navigate('/dashboard')
        } catch (err) {
            const resData = err.response?.data
            // Expired / already-used e-KYC verification: ask the user to verify again
            if (resData?.errors?.some((e) => e.field === 'aadhaarVerification')) {
                setEkyc(null)
                setEkycKey((k) => k + 1)
            }
            setReviewing(false)
            // Handle structured field errors from backend
            if (resData?.errors && Array.isArray(resData.errors)) {
                const backendErrors = {}
                resData.errors.forEach((e) => {
                    backendErrors[e.field] = e.message
                })
                setFieldErrors((prev) => ({ ...prev, ...backendErrors }))
                // If error is on a Step 1 field, go back
                const step1Fields = ['name', 'email', 'password']
                const hasStep1Error = resData.errors.some((e) => step1Fields.includes(e.field))
                if (hasStep1Error) setStep(1)
            }
            setError(resData?.message || 'Registration failed. Please try again.')
        } finally {
            setLoading(false)
            isSubmitting.current = false
        }
    }

    // ─── Computed: today's date for max on DOB input ────────
    const todayStr = new Date().toISOString().split('T')[0]
    const pwStrength = getPasswordStrength(form.password)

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

    const hasFieldError = (field) => touched[field] && fieldErrors[field]

    return (
        <AuthLayout
            title="Create account"
            subtitle="Register as a Person with Disability"
        >
            {error && (
                <div className="alert alert-danger" role="alert" aria-live="assertive" style={{ marginBottom: '20px' }}>
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{sanitizeInput(error)}</span>
                </div>
            )}

            {/* Step indicator */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '28px' }}
                role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={2}
                aria-label={`Registration step ${step} of 2`}>
                {[1, 2].map((s) => (
                    <div key={s} style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: s === 1 ? 'none' : 1 }}>
                        {s > 1 && (
                            <div style={{ flex: 1, height: '2px', background: step >= s ? 'var(--color-green-400)' : 'var(--border-color)', transition: 'background 0.3s ease' }} />
                        )}
                        <div style={{
                            width: '28px', height: '28px', borderRadius: '50%',
                            background: step >= s ? 'var(--color-green-700)' : 'var(--surface-secondary)',
                            border: `2px solid ${step >= s ? 'var(--color-green-700)' : 'var(--border-color)'}`,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '12px', fontWeight: 700, fontFamily: 'var(--font-mono)',
                            color: step >= s ? 'white' : 'var(--color-slate-400)',
                            transition: 'all 0.25s ease',
                        }}>
                            {step > s ? <CheckCircle2 size={14} /> : s}
                        </div>
                    </div>
                ))}
                <div style={{ flex: 1, height: '2px', background: 'var(--border-color)' }} />
                <div style={{ fontSize: '12px', color: 'var(--color-slate-400)', whiteSpace: 'nowrap' }}>
                    Step {step} of 2
                </div>
            </div>

            {/* ── STEP 1 — Account details ── */}
            {step === 1 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    {/* Full Name */}
                    <div className="form-field">
                        <label className="form-label" htmlFor="name">
                            Full name <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="name" type="text"
                            className={`form-input${hasFieldError('name') ? ' error' : ''}`}
                            placeholder="As on Aadhaar card"
                            value={form.name}
                            onChange={setField('name')}
                            readOnly={Boolean(verified)}
                            title={verified ? 'Verified through Aadhaar e-KYC' : undefined}
                            onBlur={handleBlur('name')}
                            autoComplete="name"
                            aria-required="true"
                            aria-invalid={!!hasFieldError('name')}
                            aria-describedby={hasFieldError('name') ? 'name-error' : undefined}
                            maxLength={100}
                        />
                        <FieldError field="name" />
                    </div>

                    {/* Email */}
                    <div className="form-field">
                        <label className="form-label" htmlFor="email">
                            Email address <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="email" type="email"
                            className={`form-input${hasFieldError('email') ? ' error' : ''}`}
                            placeholder="you@example.com"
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
                            Confirm password <span className="required-star" aria-hidden="true">*</span>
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

                    {/* Continue Button */}
                    <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%', marginTop: '4px', justifyContent: 'center' }}
                        onClick={handleContinue}
                        aria-label="Continue to step 2"
                    >
                        Continue
                    </button>
                </div>
            )}

            {/* ── STEP 2 — Personal details ── */}
            {step === 2 && (
                <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    {/* Phone */}
                    <div className="form-field">
                        <label className="form-label" htmlFor="phone">
                            Phone number <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="phone" type="tel"
                            className={`form-input${hasFieldError('phone') ? ' error' : ''}`}
                            placeholder="9876543210"
                            value={form.phone}
                            onChange={handlePhoneInput}
                            onBlur={handleBlur('phone')}
                            autoComplete="tel"
                            inputMode="numeric"
                            maxLength={10}
                            aria-required="true"
                            aria-invalid={!!hasFieldError('phone')}
                            aria-describedby={hasFieldError('phone') ? 'phone-error' : undefined}
                        />
                        <FieldError field="phone" />
                    </div>

                    {/* Aadhaar Paperless Offline e-KYC (optional) */}
                    <AadhaarOfflineKyc
                        key={ekycKey}
                        mode="register"
                        mobile={form.phone}
                        onVerified={handleEkycVerified}
                        onReset={() => { setEkyc(null); setReviewing(false) }}
                    />

                    {reviewing && verified && (
                        <div className="card-inset" role="region" aria-labelledby="review-heading" tabIndex={-1}
                            ref={reviewRef}
                            style={{ padding: '16px', border: '1.5px solid var(--color-green-300, #86efac)' }}>
                            <h3 id="review-heading" style={{ fontSize: '15px', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <ShieldCheck size={16} color="var(--color-green-700)" aria-hidden="true" /> Review your details
                            </h3>
                            <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                                {verified.photo && (
                                    <img src={verified.photo} alt="Your Aadhaar photograph"
                                        style={{ width: '72px', height: '90px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--border-color)', flexShrink: 0 }} />
                                )}
                                <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: '13px', margin: 0, flex: 1 }}>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Name</dt><dd style={{ margin: 0, fontWeight: 600 }}>{form.name}</dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Email</dt><dd style={{ margin: 0 }}>{form.email}</dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Phone</dt><dd style={{ margin: 0 }}>{form.phone}</dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Aadhaar</dt><dd style={{ margin: 0, fontFamily: 'var(--font-mono)' }}>{maskAadhaar(form.aadhaar)} <span style={{ color: 'var(--color-green-700)', fontFamily: 'inherit' }}>· last 4 match</span></dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Date of birth</dt><dd style={{ margin: 0 }}>{form.dateOfBirth ? new Date(`${form.dateOfBirth}T00:00:00`).toLocaleDateString('en-IN') : '—'}</dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Gender</dt><dd style={{ margin: 0 }}>{form.gender}</dd>
                                    <dt style={{ color: 'var(--color-slate-500)' }}>Address</dt><dd style={{ margin: 0 }}>{form.address}</dd>
                                </dl>
                            </div>
                            <p style={{ fontSize: '12px', color: 'var(--color-slate-600)', margin: '10px 0 0' }}>
                                After you create your account, your name, date of birth, gender, address and Aadhaar reference are locked.
                                To change them later, re-verify with a fresh UIDAI file or ask for a correction.
                            </p>
                        </div>
                    )}

                    {/* Aadhaar */}
                    <div className="form-field">
                        <label className="form-label" htmlFor="aadhaar">
                            Aadhaar number <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="aadhaar" type="text"
                            className={`form-input${hasFieldError('aadhaar') ? ' error' : ''}`}
                            placeholder="Enter 12-digit Aadhaar number"
                            value={form.aadhaar}
                            onChange={handleAadhaarInput}
                            onBlur={handleBlur('aadhaar')}
                            inputMode="numeric"
                            maxLength={12}
                            autoComplete="off"
                            aria-required="true"
                            aria-invalid={!!hasFieldError('aadhaar')}
                            aria-describedby="aadhaar-hint"
                        />
                        {form.aadhaar.length > 0 && (
                            <span className="aadhaar-masked" aria-hidden="true">
                                {maskAadhaar(form.aadhaar)}
                            </span>
                        )}
                        {last4Status === 'match' && (
                            <span className="form-hint" style={{ color: 'var(--color-green-700)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <CheckCircle2 size={13} aria-hidden="true" /> Last 4 digits match your UIDAI file
                            </span>
                        )}
                        {last4Status === 'mismatch' && (
                            <span className="form-hint" role="alert" style={{ color: 'var(--color-red-600, #dc2626)', fontWeight: 600 }}>
                                Last 4 digits do not match your UIDAI file (expected …{verified.aadhaarLast4})
                            </span>
                        )}
                        <span className="form-hint" id="aadhaar-hint">
                            {verified
                                ? `Must end in ${verified.aadhaarLast4}. ${CONSISTENCY_NOTE} With e-KYC your Aadhaar number is not stored — only a one-way fingerprint that prevents duplicate accounts.`
                                : 'Encrypted with AES-256 before storage. Never stored in plain text.'}
                        </span>
                        <FieldError field="aadhaar" />
                    </div>

                    {/* DOB + Gender row */}
                    <div className="form-grid-2col">
                        <div className="form-field">
                            <label className="form-label" htmlFor="dateOfBirth">
                                Date of birth <span className="required-star" aria-hidden="true">*</span>
                            </label>
                            <input
                                id="dateOfBirth" type="date"
                                className={`form-input${hasFieldError('dateOfBirth') ? ' error' : ''}`}
                                value={form.dateOfBirth}
                                onChange={setField('dateOfBirth')}
                                readOnly={lockDob}
                                onBlur={handleBlur('dateOfBirth')}
                                max={getMaxDobStr()}
                                min={getMinDobStr()}
                                aria-required="true"
                                aria-invalid={!!hasFieldError('dateOfBirth')}
                                aria-describedby={hasFieldError('dateOfBirth') ? 'dateOfBirth-error' : undefined}
                            />
                            <FieldError field="dateOfBirth" />
                        </div>
                        <div className="form-field">
                            <label className="form-label" htmlFor="gender">
                                Gender <span className="required-star" aria-hidden="true">*</span>
                            </label>
                            <select
                                id="gender"
                                className={`form-input form-select${hasFieldError('gender') ? ' error' : ''}`}
                                value={form.gender}
                                onChange={setField('gender')}
                                disabled={lockGender}
                                onBlur={handleBlur('gender')}
                                aria-required="true"
                                aria-invalid={!!hasFieldError('gender')}
                                aria-describedby={hasFieldError('gender') ? 'gender-error' : undefined}
                            >
                                <option value="">Select gender</option>
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                                <option value="Other">Other</option>
                                <option value="Prefer not to say">Prefer not to say</option>
                            </select>
                            <FieldError field="gender" />
                        </div>
                    </div>

                    {/* Address */}
                    <div className="form-field">
                        <label className="form-label" htmlFor="address">
                            Address <span className="required-star" aria-hidden="true">*</span>
                        </label>
                        <textarea
                            id="address"
                            className={`form-input form-textarea${hasFieldError('address') ? ' error' : ''}`}
                            rows={3}
                            placeholder="Full residential address (min. 10 characters)"
                            value={form.address}
                            onChange={setField('address')}
                            readOnly={lockAddress}
                            onBlur={handleBlur('address')}
                            maxLength={500}
                            aria-required="true"
                            aria-invalid={!!hasFieldError('address')}
                            aria-describedby="address-count"
                        />
                        <span className="form-hint" id="address-count">
                            {form.address.length}/500 characters
                        </span>
                        <FieldError field="address" />
                    </div>

                    {/* Action buttons */}
                    <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
                        <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ flex: 1 }}
                            onClick={() => { if (reviewing) { setReviewing(false) } else { setStep(1) } setError('') }}
                            disabled={loading}
                            aria-label={reviewing ? 'Edit details' : 'Go back to step 1'}
                        >
                            {reviewing ? 'Edit' : 'Back'}
                        </button>
                        <button
                            type="submit"
                            className="btn btn-primary"
                            style={{ flex: 2, justifyContent: 'center' }}
                            disabled={loading}
                            aria-label={reviewing ? 'Confirm and create account' : ekyc ? 'Review details' : 'Create account'}
                        >
                            {loading ? <span className="spinner spinner-sm" aria-label="Creating account…" /> : reviewing ? 'Confirm & create account' : ekyc ? 'Review details' : 'Create account'}
                        </button>
                    </div>
                </form>
            )}

            <p style={{ textAlign: 'center', marginTop: '20px', fontSize: '14px', color: 'var(--color-slate-500)' }}>
                Already have an account?{' '}
                <Link to="/login" style={{ fontWeight: 600, color: 'var(--color-green-700)' }}>Sign in</Link>
            </p>
        </AuthLayout>
    )
}

export default Register

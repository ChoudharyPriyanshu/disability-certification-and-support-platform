import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { applicationService, authService } from '../../services/apiServices'
import { useAuth } from '../../context/AuthContext'
import DashboardLayout from '../../layouts/DashboardLayout'
import { AlertCircle, Upload, X, FileText, CheckCircle2, UserCheck, Save, Bookmark } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import toast from 'react-hot-toast'
import { getMaxDobStr, getMinDobStr, validateDateOfBirth } from '../../utils/validators'

const STEPS = ['Personal Details', 'Disability Info', 'Documents', 'Review & Submit']

const DISABILITY_TYPES = [
    'Locomotor', 'Visual', 'Hearing', 'Speech & Language',
    'Intellectual', 'Mental Illness', 'Multiple Disabilities', 'Other',
]

const formatDateForInput = (dStr) => {
    if (!dStr) return ''
    if (typeof dStr === 'string' && dStr.match(/^\d{4}-\d{2}-\d{2}/)) {
        return dStr.split('T')[0]
    }
    try {
        const d = new Date(dStr)
        if (isNaN(d.getTime())) return ''
        const year = d.getFullYear()
        const month = String(d.getMonth() + 1).padStart(2, '0')
        const day = String(d.getDate()).padStart(2, '0')
        return `${year}-${month}-${day}`
    } catch {
        return ''
    }
}

const ApplicationForm = () => {
    const { user: authUser, updateUser } = useAuth()
    const [searchParams] = useSearchParams()
    const urlDraftId = searchParams.get('draftId')
    const [draftId, setDraftId] = useState(urlDraftId || null)
    const [activeApp, setActiveApp] = useState(null)
    const [step, setStep] = useState(0)
    const [files, setFiles] = useState([])
    const [loading, setLoading] = useState(false)
    const [savingDraft, setSavingDraft] = useState(false)
    const [error, setError] = useState('')
    const [declarationAccepted, setDeclarationAccepted] = useState(false)
    // Identity fields locked by Aadhaar e-KYC (profile field names)
    const [lockedFields, setLockedFields] = useState(() => authUser?.identityVerification?.lockedFields || [])
    const isLocked = (field) => lockedFields.includes(field)
    const lockProps = (field) => isLocked(field)
        ? { readOnly: true, 'aria-readonly': true, title: 'Verified through Aadhaar e-KYC — change it from your profile' }
        : {}
    const [form, setForm] = useState(() => ({
        applicantName: authUser?.name || '',
        dateOfBirth: formatDateForInput(authUser?.dateOfBirth),
        gender: authUser?.gender || '',
        address: authUser?.address || '',
        phone: authUser?.phone || '',
        disabilityType: '',
        disabilityDescription: '',
        congenitalOrAcquired: '',
    }))
    const navigate = useNavigate()

    // Auto-fetch profile & draft/active app details on component load
    useEffect(() => {
        const initForm = async () => {
            try {
                // 1. Fetch profile first
                let userProfile = authUser || {}
                try {
                    const res = await authService.getProfile()
                    if (res.data?.data) {
                        userProfile = res.data.data
                    }
                } catch (pErr) {
                    console.error('Error fetching profile:', pErr)
                }

                // 2. Fetch user applications independently
                let myApps = []
                try {
                    const myAppsRes = await applicationService.getMyApplications()
                    myApps = myAppsRes.data?.data || []
                } catch (appsErr) {
                    console.error('Error fetching my applications:', appsErr)
                }
                
                const existingActive = myApps.find((a) => a.status !== 'DRAFT' && a.status !== 'APPROVED' && a.status !== 'REJECTED')
                if (existingActive) {
                    setActiveApp(existingActive)
                }

                let draftData = null
                // ONLY load draft data if user explicitly passed draftId in URL query param
                if (urlDraftId) {
                    try {
                        const draftRes = await applicationService.getById(urlDraftId)
                        if (draftRes.data?.data?.status === 'DRAFT') {
                            draftData = draftRes.data.data
                            setDraftId(urlDraftId)
                            toast.success('Loaded saved draft details', { id: 'draft-loaded' })
                        }
                    } catch (err) {
                        console.error('Error fetching draft:', err)
                    }
                }

                // 3. Extract fallback details across all sources (profile, auth context, existing apps, draft)
                const latestApp = myApps.find((a) => a.applicantName || a.phone || a.address || a.dateOfBirth) || myApps[0]

                const fetchedName = draftData?.applicantName || userProfile.name || authUser?.name || latestApp?.applicantName || ''
                const fetchedDob = formatDateForInput(draftData?.dateOfBirth || userProfile.dateOfBirth || authUser?.dateOfBirth || latestApp?.dateOfBirth)
                const fetchedGender = draftData?.gender || userProfile.gender || authUser?.gender || latestApp?.gender || ''
                const fetchedAddress = draftData?.address || userProfile.address || authUser?.address || latestApp?.address || ''
                const fetchedPhone = draftData?.phone || userProfile.phone || authUser?.phone || latestApp?.phone || ''

                // Verified identity always comes from the profile (the server enforces this too)
                const iv = userProfile.identityVerification
                const locked = iv?.status === 'VERIFIED'
                    ? (iv.verifiedFields?.length ? iv.verifiedFields : ['name', 'dateOfBirth', 'gender', 'address'])
                    : []
                setLockedFields(locked)

                setForm((prev) => ({
                    ...prev,
                    applicantName: prev.applicantName || fetchedName,
                    dateOfBirth: prev.dateOfBirth || fetchedDob,
                    gender: prev.gender || fetchedGender,
                    address: prev.address || fetchedAddress,
                    phone: prev.phone || fetchedPhone,
                    disabilityType: prev.disabilityType || draftData?.disabilityType || '',
                    disabilityDescription: prev.disabilityDescription || draftData?.disabilityDescription || '',
                    congenitalOrAcquired: prev.congenitalOrAcquired || draftData?.congenitalOrAcquired || '',
                    ...(locked.includes('name') && { applicantName: userProfile.name || '' }),
                    ...(locked.includes('dateOfBirth') && userProfile.dateOfBirth && { dateOfBirth: formatDateForInput(userProfile.dateOfBirth) }),
                    ...(locked.includes('gender') && userProfile.gender && { gender: userProfile.gender }),
                    ...(locked.includes('address') && userProfile.address && { address: userProfile.address }),
                }))

                if (!draftData && (fetchedName || fetchedPhone || fetchedAddress || fetchedDob)) {
                    toast.success('Personal details auto-fetched from your account profile', { id: 'profile-autofetch' })
                }
            } catch (err) {
                console.error('Error initializing form:', err)
            }
        }
        initForm()
    }, [urlDraftId])

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

    const addFiles = (e) => {
        const selected = Array.from(e.target.files)
        setFiles((prev) => [...prev, ...selected].slice(0, 5))
    }

    const removeFile = (i) => setFiles((prev) => prev.filter((_, idx) => idx !== i))

    const nextStep = () => {
        setError('')
        if (step === 0) {
            if (!form.applicantName || !form.applicantName.trim()) { setError('Please enter your full name'); return }
            if (!form.dateOfBirth) { setError('Please select your date of birth'); return }
            const dobErr = validateDateOfBirth(form.dateOfBirth)
            if (dobErr) { setError(dobErr); return }
        }
        if (step === 1 && !form.disabilityType) { setError('Please select a disability type'); return }
        setStep((s) => Math.min(s + 1, STEPS.length - 1))
    }

    const handleSaveDraft = async () => {
        setSavingDraft(true)
        setError('')
        try {
            const formData = new FormData()
            if (draftId) formData.append('draftId', draftId)
            Object.entries(form).forEach(([k, v]) => { if (v) formData.append(k, v) })
            files.forEach((f) => formData.append('documents', f))

            const res = await applicationService.saveDraft(formData)
            if (res.data?.data?._id) {
                setDraftId(res.data.data._id)
            }
            toast.success('Draft application saved successfully')
            navigate('/my-applications')
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to save draft.')
        } finally {
            setSavingDraft(false)
        }
    }

    const handleSubmit = async () => {
        if (!declarationAccepted) {
            setError('You must accept the self-declaration to submit your application.')
            toast.error('Please accept the declaration before submitting.')
            return
        }

        setLoading(true)
        setError('')
        try {
            const formData = new FormData()
            if (draftId) formData.append('draftId', draftId)
            Object.entries(form).forEach(([k, v]) => { if (v) formData.append(k, v) })
            files.forEach((f) => formData.append('documents', f))

            await applicationService.submit(formData)
            toast.success('Application submitted successfully')
            navigate('/my-applications')
        } catch (err) {
            setError(err.response?.data?.message || 'Submission failed. Please try again.')
        } finally {
            setLoading(false)
        }
    }

    return (
        <DashboardLayout pageTitle={draftId ? "Edit Application Draft" : "Apply for Certificate"} pageSubtitle="Disability certificate application">
            <div style={{ maxWidth: '680px' }}>
                {/* Active Application Warning Banner */}
                {activeApp && (
                    <div className="card" style={{ marginBottom: '20px', background: 'var(--color-amber-50)', borderColor: 'var(--color-amber-200)', borderLeft: '4px solid var(--color-amber-600)' }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                            <AlertCircle size={20} color="var(--color-amber-700)" style={{ flexShrink: 0, marginTop: '2px' }} />
                            <div>
                                <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--color-amber-900)', margin: 0 }}>
                                    Duplicate Application Blocked: Active Application Exists
                                </h3>
                                <p style={{ fontSize: '13px', color: 'var(--color-amber-800)', margin: '4px 0 10px 0', lineHeight: 1.5 }}>
                                    You already have an active application (<strong>Ref: #{activeApp._id.slice(-8).toUpperCase()}</strong>) currently in status <strong>{activeApp.status.replace(/_/g, ' ')}</strong>. You cannot submit a duplicate application while an existing application is in progress.
                                </p>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/my-applications')}>
                                    View Active Application
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Step indicator */}
                <div className="card" style={{ marginBottom: '24px', padding: '20px 24px' }}>
                    <div className="step-container">
                        {STEPS.map((label, i) => (
                            <div key={i} className="step-item">
                                {i > 0 && <div className={`step-line ${i <= step ? 'done' : ''}`} />}
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                                    <div className={`step-circle ${i === step ? 'active' : i < step ? 'done' : ''}`}>
                                        {i < step ? '✓' : i + 1}
                                    </div>
                                    <span style={{ fontSize: '11px', fontWeight: 600, color: i === step ? 'var(--color-green-700)' : 'var(--color-slate-400)', whiteSpace: 'nowrap' }}>
                                        {label}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {error && (
                    <div className="alert alert-danger" style={{ marginBottom: '20px' }}>
                        <AlertCircle size={16} style={{ flexShrink: 0 }} /><span>{error}</span>
                    </div>
                )}

                <AnimatePresence mode="wait">
                    <motion.div
                        key={step}
                        initial={{ opacity: 0, x: 16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -16 }}
                        transition={{ duration: 0.22 }}
                    >
                        <div className="card">
                            {/* Step 0 — Personal Details */}
                            {step === 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                                    <h3 style={{ marginBottom: '4px' }}>Personal Details</h3>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', background: 'var(--color-green-50)', border: '1px solid var(--color-green-200)', borderRadius: '6px', fontSize: '12px', color: 'var(--color-green-800)', marginBottom: '4px' }}>
                                        <CheckCircle2 size={15} color="var(--color-green-700)" style={{ flexShrink: 0 }} />
                                        <span>{lockedFields.length
                                            ? 'Your name, date of birth, gender and address are verified through Aadhaar e-KYC and cannot be changed here.'
                                            : 'Personal details auto-fetched from your user profile. Verify or update if needed.'}</span>
                                    </div>
                                    <p style={{ fontSize: '13px', color: 'var(--color-slate-400)', marginBottom: '8px' }}>
                                        Enter your details exactly as they appear on your Aadhaar card.
                                    </p>
                                    <div className="form-field">
                                        <label className="form-label" htmlFor="applicantName">Full name</label>
                                        <input id="applicantName" type="text" className="form-input" placeholder="Full legal name"
                                            value={form.applicantName} onChange={set('applicantName')} required {...lockProps('name')} />
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                        <div className="form-field">
                                            <label className="form-label" htmlFor="dob">Date of birth</label>
                                            <input
                                                id="dob"
                                                type="date"
                                                className="form-input"
                                                value={form.dateOfBirth}
                                                onChange={set('dateOfBirth')}
                                                {...lockProps('dateOfBirth')}
                                                max={getMaxDobStr()}
                                                min={getMinDobStr()}
                                                required
                                            />
                                        </div>
                                        <div className="form-field">
                                            <label className="form-label">Gender</label>
                                            <select className="form-input form-select" value={form.gender} onChange={set('gender')}
                                                disabled={isLocked('gender')} title={isLocked('gender') ? 'Verified through Aadhaar e-KYC' : undefined}>
                                                <option value="">Select</option>
                                                <option>Male</option><option>Female</option><option>Other</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div className="form-field">
                                        <label className="form-label" htmlFor="phone">Phone number</label>
                                        <input id="phone" type="tel" className="form-input" placeholder="+91 XXXXXXXXXX"
                                            value={form.phone} onChange={set('phone')} />
                                    </div>
                                    <div className="form-field">
                                        <label className="form-label" htmlFor="address">Residential address</label>
                                        <textarea id="address" className="form-input form-textarea" rows={3} placeholder="Full address"
                                            value={form.address} onChange={set('address')} {...lockProps('address')} />
                                    </div>
                                </div>
                            )}

                            {/* Step 1 — Disability Info */}
                            {step === 1 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                                    <h3 style={{ marginBottom: '4px' }}>Disability Information</h3>
                                    <div className="form-field">
                                        <label className="form-label">Disability type</label>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                                            {DISABILITY_TYPES.map((type) => (
                                                <button
                                                    key={type}
                                                    type="button"
                                                    onClick={() => setForm((f) => ({ ...f, disabilityType: type }))}
                                                    style={{
                                                        padding: '10px 12px',
                                                        borderRadius: 'var(--radius-md)',
                                                        border: `1.5px solid ${form.disabilityType === type ? 'var(--color-green-600)' : 'var(--border-color)'}`,
                                                        background: form.disabilityType === type ? 'var(--color-green-50)' : 'var(--surface-secondary)',
                                                        color: form.disabilityType === type ? 'var(--color-green-700)' : 'var(--color-slate-600)',
                                                        fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-sans)',
                                                        cursor: 'pointer', textAlign: 'left',
                                                        transition: 'all 0.15s ease',
                                                    }}
                                                >
                                                    {type}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="form-field">
                                        <label className="form-label">Nature of disability</label>
                                        <div style={{ display: 'flex', gap: '10px' }}>
                                            {['Congenital', 'Acquired'].map((opt) => (
                                                <button
                                                    key={opt}
                                                    type="button"
                                                    onClick={() => setForm((f) => ({ ...f, congenitalOrAcquired: opt }))}
                                                    style={{
                                                        flex: 1, padding: '10px', borderRadius: 'var(--radius-md)',
                                                        border: `1.5px solid ${form.congenitalOrAcquired === opt ? 'var(--color-green-600)' : 'var(--border-color)'}`,
                                                        background: form.congenitalOrAcquired === opt ? 'var(--color-green-50)' : 'var(--surface-secondary)',
                                                        color: form.congenitalOrAcquired === opt ? 'var(--color-green-700)' : 'var(--color-slate-600)',
                                                        fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-sans)', cursor: 'pointer',
                                                        transition: 'all 0.15s ease',
                                                    }}
                                                >
                                                    {opt}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="form-field">
                                        <label className="form-label" htmlFor="desc">Description</label>
                                        <textarea
                                            id="desc"
                                            className="form-input form-textarea"
                                            rows={4}
                                            placeholder="Describe the nature, extent, and history of your disability..."
                                            value={form.disabilityDescription}
                                            onChange={set('disabilityDescription')}
                                            required
                                        />
                                        <span className="form-hint">Provide clear details to help the assessment doctor.</span>
                                    </div>
                                </div>
                            )}

                            {/* Step 2 — Documents */}
                            {step === 2 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                    <h3 style={{ marginBottom: '4px' }}>Supporting Documents</h3>
                                    <p style={{ fontSize: '14px', color: 'var(--color-slate-400)' }}>
                                        Upload relevant medical reports, prescriptions, and identity documents. Max 5 files, 5MB each.
                                    </p>

                                    <label className="upload-zone" htmlFor="file-upload">
                                        <Upload size={32} color="var(--color-slate-400)" style={{ margin: '0 auto 12px' }} />
                                        <div style={{ fontWeight: 600, color: 'var(--color-slate-700)', marginBottom: '4px' }}>
                                            Drop files here or click to browse
                                        </div>
                                        <div style={{ fontSize: '13px', color: 'var(--color-slate-400)' }}>
                                            PDF, JPEG, PNG — up to 5MB each
                                        </div>
                                        <input id="file-upload" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp"
                                            style={{ display: 'none' }} onChange={addFiles} />
                                    </label>

                                    {files.length > 0 && (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {files.map((file, i) => (
                                                <div key={i} className="card-inset" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px' }}>
                                                    <FileText size={16} color="var(--color-green-600)" />
                                                    <span style={{ flex: 1, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {file.name}
                                                    </span>
                                                    <span style={{ fontSize: '12px', color: 'var(--color-slate-400)' }}>
                                                        {(file.size / 1024).toFixed(0)} KB
                                                    </span>
                                                    <button type="button" onClick={() => removeFile(i)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-danger)', padding: '2px' }}>
                                                        <X size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="alert alert-info">
                                        <AlertCircle size={16} style={{ flexShrink: 0 }} />
                                        <span>Documents are encrypted and only accessible to authorized medical personnel during review.</span>
                                    </div>
                                </div>
                            )}

                            {/* Step 3 — Review */}
                            {step === 3 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                    <h3 style={{ marginBottom: '4px' }}>Review Your Application</h3>
                                    <p style={{ fontSize: '14px', color: 'var(--color-slate-400)' }}>
                                        Please review your information before submitting. You cannot edit after submission.
                                    </p>

                                    {[
                                        { label: 'Full Name', value: form.applicantName },
                                        { label: 'Date of Birth', value: form.dateOfBirth },
                                        { label: 'Gender', value: form.gender },
                                        { label: 'Phone', value: form.phone },
                                        { label: 'Address', value: form.address },
                                        { label: 'Disability Type', value: form.disabilityType },
                                        { label: 'Nature', value: form.congenitalOrAcquired },
                                        { label: 'Documents', value: `${files.length} file(s) attached` },
                                    ].map(({ label, value }) => (
                                        <div key={label} style={{ display: 'flex', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid var(--border-light)' }}>
                                            <span style={{ width: '140px', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-400)', flexShrink: 0, paddingTop: '2px' }}>
                                                {label}
                                            </span>
                                            <span style={{ fontSize: '14px', color: 'var(--color-slate-800)', fontWeight: 500 }}>
                                                {value || '—'}
                                            </span>
                                        </div>
                                    ))}

                                    <div className="form-field" style={{ background: declarationAccepted ? 'var(--color-green-50)' : 'var(--color-slate-50)', padding: '14px', borderRadius: '8px', border: `1.5px solid ${declarationAccepted ? 'var(--color-green-600)' : 'var(--border-color)'}`, transition: 'all 0.2s ease' }}>
                                        <label style={{ display: 'flex', gap: '12px', cursor: 'pointer', alignItems: 'flex-start' }}>
                                            <input
                                                type="checkbox"
                                                id="declarationCheckbox"
                                                checked={declarationAccepted}
                                                onChange={(e) => {
                                                    setDeclarationAccepted(e.target.checked)
                                                    if (e.target.checked) setError('')
                                                }}
                                                style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: 'var(--color-green-700)', cursor: 'pointer' }}
                                                required
                                            />
                                            <span style={{ fontSize: '13px', color: declarationAccepted ? 'var(--color-green-900)' : 'var(--color-slate-700)', fontWeight: declarationAccepted ? 600 : 400, lineHeight: 1.6 }}>
                                                I hereby declare that all information provided in this application is true, complete, and correct to the best of my knowledge. I understand that submitting false or misleading information is punishable under applicable laws. <span className="required-star" style={{ color: 'var(--color-danger)' }}>*</span>
                                            </span>
                                        </label>
                                    </div>
                                </div>
                            )}

                            {/* Navigation & Save Draft Buttons */}
                            <div style={{ display: 'flex', gap: '12px', marginTop: '28px', paddingTop: '20px', borderTop: '1px solid var(--border-light)', flexWrap: 'wrap', alignItems: 'center' }}>
                                {step > 0 && (
                                    <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => s - 1)}>
                                        Back
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={handleSaveDraft}
                                    disabled={savingDraft || loading || !!activeApp}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                >
                                    <Save size={15} /> {savingDraft ? 'Saving Draft...' : 'Save Draft'}
                                </button>
                                <div style={{ flex: 1 }} />
                                {step < STEPS.length - 1 ? (
                                    <button type="button" className="btn btn-primary" onClick={nextStep} disabled={!!activeApp}>
                                        Continue
                                    </button>
                                ) : (
                                    <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={loading || !declarationAccepted || !!activeApp}>
                                        {loading ? <span className="spinner spinner-sm" /> : 'Submit Application'}
                                    </button>
                                )}
                            </div>
                        </div>
                    </motion.div>
                </AnimatePresence>
            </div>
        </DashboardLayout>
    )
}

export default ApplicationForm

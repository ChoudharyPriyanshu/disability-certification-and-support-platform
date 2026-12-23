import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import { authService, aadhaarService } from '../../services/apiServices'
import AadhaarOfflineKyc from '../../components/AadhaarOfflineKyc'
import DashboardLayout from '../../layouts/DashboardLayout'
import { User, Mail, Phone, MapPin, Calendar, Hash, Briefcase, Award, Building, Save, Edit2, X, ShieldCheck, Lock, RefreshCw, MessageSquare, BadgeCheck } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { getMaxDobStr, getMinDobStr, validateDateOfBirth } from '../../utils/validators'

const IDENTITY_FIELDS = ['name', 'dateOfBirth', 'gender', 'address']
const EDITABLE_FIELDS = ['name', 'phone', 'address', 'dateOfBirth', 'gender']
const FIELD_LABELS = { name: 'name', dateOfBirth: 'date of birth', gender: 'gender', address: 'address' }

const Profile = () => {
    const { user: authUser, role, updateUser } = useAuth()
    const [profile, setProfile] = useState(null)
    const [loading, setLoading] = useState(true)
    const [isEditing, setIsEditing] = useState(false)
    const [formData, setFormData] = useState({})
    const [saving, setSaving] = useState(false)

    const [idStatus, setIdStatus] = useState(null)
    const [photoUrl, setPhotoUrl] = useState(null)
    const photoUrlRef = useRef(null)
    const [showReverify, setShowReverify] = useState(false)
    const [showCorrection, setShowCorrection] = useState(false)
    const [correctionText, setCorrectionText] = useState('')
    const [sendingCorrection, setSendingCorrection] = useState(false)

    // Replace the photo object URL, releasing the previous one
    const setPhoto = (url) => {
        if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
        photoUrlRef.current = url
        setPhotoUrl(url)
    }

    const loadIdStatus = async () => {
        try {
            const res = await aadhaarService.status()
            const status = res.data.data
            setIdStatus(status)
            if (status?.hasPhoto) {
                const photo = await aadhaarService.photo()
                setPhoto(URL.createObjectURL(photo.data))
            } else {
                setPhoto(null)
            }
            return status
        } catch {
            setIdStatus(null)
            return null
        }
    }

    useEffect(() => {
        if (role === 'PWD_USER') loadIdStatus()
        return () => { if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [role])

    const refreshProfile = async () => {
        const res = await authService.getProfile()
        setProfile(res.data.data)
        setFormData(res.data.data)
        return res.data.data
    }

    const handleEkycVerified = async (data) => {
        setShowReverify(false)
        const status = await loadIdStatus()
        try {
            const fresh = await refreshProfile()
            updateUser({
                name: fresh.name,
                identityVerification: { status: 'VERIFIED', lockedFields: status?.lockedFields || data.lockedFields || [] },
            })
        } catch { /* profile refresh is best-effort */ }
        toast.success(data?.prefill && idStatus?.status === 'VERIFIED'
            ? 'Aadhaar re-verified — your profile shows your latest UIDAI details'
            : 'Aadhaar verified — your profile now shows your verified details')
    }

    const submitCorrection = async (e) => {
        e.preventDefault()
        if (correctionText.trim().length < 10) {
            toast.error('Describe what is wrong and what it should be (at least 10 characters)')
            return
        }
        setSendingCorrection(true)
        try {
            const res = await aadhaarService.requestCorrection(correctionText.trim())
            setIdStatus((s) => ({ ...s, ...res.data.data }))
            setCorrectionText('')
            setShowCorrection(false)
            toast.success('Correction request sent')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not send the request')
        } finally {
            setSendingCorrection(false)
        }
    }

    useEffect(() => {
        const fetchProfile = async () => {
            try {
                await refreshProfile()
            } catch (error) {
                console.error('Error fetching profile:', error)
                toast.error('Failed to load profile details')
            } finally {
                setLoading(false)
            }
        }
        fetchProfile()
    }, [])

    const isIdVerified = role === 'PWD_USER' && (idStatus?.status || profile?.identityVerification?.status) === 'VERIFIED'
    const lockedFields = isIdVerified
        ? (idStatus?.lockedFields?.length ? idStatus.lockedFields : IDENTITY_FIELDS)
        : []
    const isLocked = (name) => lockedFields.includes(name)

    const handleChange = (e) => {
        const { name, value } = e.target
        if (isLocked(name)) return
        setFormData(prev => ({ ...prev, [name]: value }))
    }

    const handleSubmit = async (e) => {
        e.preventDefault()

        if (formData.dateOfBirth && !isLocked('dateOfBirth')) {
            const dobErr = validateDateOfBirth(formData.dateOfBirth)
            if (dobErr) {
                toast.error(dobErr)
                return
            }
        }

        // Send only fields the user may edit; locked identity fields are never sent
        const payload = {}
        EDITABLE_FIELDS.forEach((f) => {
            if (!isLocked(f) && formData[f] !== undefined) payload[f] = formData[f]
        })

        setSaving(true)
        try {
            const res = await authService.updateProfile(payload)
            setProfile(res.data.data)
            if (res.data.data.name !== authUser.name) {
                updateUser({ name: res.data.data.name })
            }
            setIsEditing(false)
            toast.success('Profile updated successfully')
        } catch (error) {
            console.error('Error updating profile:', error)
            toast.error(error.response?.data?.message || 'Failed to update profile')
        } finally {
            setSaving(false)
        }
    }

    if (loading) {
        return (
            <DashboardLayout pageTitle="Profile">
                <div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}>
                    <div className="spinner" />
                </div>
            </DashboardLayout>
        )
    }

    const LockHint = ({ name }) => isLocked(name) ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: 'var(--color-green-700)', fontWeight: 600, marginLeft: 'auto' }}>
            <Lock size={11} aria-hidden="true" /> Verified
        </span>
    ) : null

    const renderField = (label, value, Icon, name, type = "text", { readOnly = false } = {}) => (
        <div className="form-field" style={{ marginBottom: '16px' }}>
            <label className="form-label" htmlFor={`profile-${name}`} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon size={14} aria-hidden="true" /> {label} <LockHint name={name} />
            </label>
            {isEditing && !readOnly ? (
                <input
                    id={`profile-${name}`}
                    type={type}
                    name={name}
                    className="form-input"
                    value={type === 'date' && formData[name] ? new Date(formData[name]).toISOString().split('T')[0] : (formData[name] || '')}
                    onChange={handleChange}
                    max={type === 'date' ? getMaxDobStr() : undefined}
                    min={type === 'date' ? getMinDobStr() : undefined}
                    disabled={name === 'email' || isLocked(name)}
                    readOnly={isLocked(name)}
                    title={isLocked(name) ? 'Verified through Aadhaar e-KYC — locked' : undefined}
                />
            ) : (
                <div className="card-inset" style={{ fontSize: '0.9375rem', color: 'var(--color-slate-800)' }}>
                    {type === 'date' && value ? new Date(value).toLocaleDateString('en-IN') : (value || <span style={{ color: 'var(--color-slate-400)', fontStyle: 'italic' }}>Not provided</span>)}
                </div>
            )}
        </div>
    )

    const aadhaarLast4 = profile?.identityVerification?.referenceLast4
    const correction = idStatus?.correctionRequest

    return (
        <DashboardLayout pageTitle="My Profile" pageSubtitle="View and manage your personal information">
            <div className="container-content" style={{ maxWidth: '700px', margin: '0 auto' }}>
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="card"
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', gap: '12px', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            {photoUrl ? (
                                <img src={photoUrl} alt={`Aadhaar photograph of ${profile?.name}`}
                                    style={{ width: '64px', height: '80px', borderRadius: '10px', objectFit: 'cover', border: '2px solid var(--color-green-600)', background: 'white' }} />
                            ) : (
                                <div aria-hidden="true" style={{
                                    width: '64px', height: '64px', borderRadius: '50%',
                                    background: 'var(--color-green-700)', display: 'flex',
                                    alignItems: 'center', justifyContent: 'center',
                                    color: 'white', fontSize: '24px', fontWeight: 700
                                }}>
                                    {profile?.name?.charAt(0)?.toUpperCase()}
                                </div>
                            )}
                            <div>
                                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    {profile?.name}
                                    {isIdVerified && (
                                        <span className="badge badge-approved" title="Identity verified with Aadhaar Offline e-KYC (UIDAI digital signature)"
                                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                                            <BadgeCheck size={12} aria-hidden="true" /> Aadhaar verified{idStatus?.adminCorrected ? ' · corrected' : ''}
                                        </span>
                                    )}
                                </h3>
                                <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-green-600)', fontWeight: 600 }}>
                                    {role === 'PWD_USER' ? 'Candidate' : role.charAt(0) + role.slice(1).toLowerCase()}
                                </p>
                            </div>
                        </div>
                        {!isEditing ? (
                            <button onClick={() => setIsEditing(true)} className="btn btn-secondary btn-sm">
                                <Edit2 size={16} /> Edit Profile
                            </button>
                        ) : (
                            <button onClick={() => { setIsEditing(false); setFormData(profile); }} className="btn btn-ghost btn-sm">
                                <X size={16} /> Cancel
                            </button>
                        )}
                    </div>

                    {isEditing && lockedFields.length > 0 && (
                        <div className="alert alert-info" style={{ marginBottom: '16px', fontSize: '13px' }}>
                            <Lock size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                            <span>Your {lockedFields.map((f) => FIELD_LABELS[f]).join(', ')} came from UIDAI and are locked. You can still update your phone number{isLocked('address') ? '' : ' and address'}.</span>
                        </div>
                    )}

                    <form onSubmit={handleSubmit}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 20px' }}>
                            <div style={{ gridColumn: 'span 2' }}>
                                {renderField('Full Name', profile?.name, User, 'name')}
                            </div>
                            <div style={{ gridColumn: 'span 2' }}>
                                {renderField('Email Address', profile?.email, Mail, 'email', 'email')}
                            </div>

                            {role === 'PWD_USER' && (
                                <>
                                    {renderField('Phone Number', profile?.phone, Phone, 'phone', 'tel')}
                                    {renderField('Date of Birth', profile?.dateOfBirth ? new Date(profile.dateOfBirth).toISOString().split('T')[0] : '', Calendar, 'dateOfBirth', 'date')}
                                    <div style={{ gridColumn: 'span 2' }}>
                                        {renderField(
                                            isIdVerified ? 'Aadhaar (verified reference)' : 'Aadhaar Number (Last 4 digits)',
                                            aadhaarLast4 ? 'XXXX XXXX ' + aadhaarLast4 : '',
                                            Hash, 'aadhaar', 'text', { readOnly: true }
                                        )}
                                    </div>
                                    <div style={{ gridColumn: 'span 2' }}>
                                        <div className="form-field" style={{ marginBottom: '16px' }}>
                                            <label className="form-label" htmlFor="profile-gender" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <User size={14} aria-hidden="true" /> Gender <LockHint name="gender" />
                                            </label>
                                            {isEditing ? (
                                                <select id="profile-gender" name="gender" className="form-input form-select" value={formData.gender || ''} onChange={handleChange} disabled={isLocked('gender')} title={isLocked('gender') ? 'Verified through Aadhaar e-KYC — locked' : undefined}>
                                                    <option value="">Select Gender</option>
                                                    <option value="Male">Male</option>
                                                    <option value="Female">Female</option>
                                                    <option value="Other">Other</option>
                                                </select>
                                            ) : (
                                                <div className="card-inset">{profile?.gender || 'Not specified'}</div>
                                            )}
                                        </div>
                                    </div>
                                    <div style={{ gridColumn: 'span 2' }}>
                                        <div className="form-field" style={{ marginBottom: '16px' }}>
                                            <label className="form-label" htmlFor="profile-address" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <MapPin size={14} aria-hidden="true" /> Address <LockHint name="address" />
                                            </label>
                                            {isEditing ? (
                                                <textarea id="profile-address" name="address" className="form-input form-textarea" value={formData.address || ''} onChange={handleChange}
                                                    readOnly={isLocked('address')} disabled={isLocked('address')}
                                                    title={isLocked('address') ? 'Verified through Aadhaar e-KYC — locked' : undefined} />
                                            ) : (
                                                <div className="card-inset">{profile?.address || 'Not specified'}</div>
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}

                            {role === 'ADMIN' && (
                                <>
                                    {renderField('Institution', profile?.institution, Building, 'institution')}
                                    {renderField('Designation', profile?.designation, Briefcase, 'designation')}
                                </>
                            )}

                            {role === 'DOCTOR' && (
                                <>
                                    {renderField('Specialization', profile?.specialization, Award, 'specialization')}
                                    {renderField('Hospital', profile?.hospital, Building, 'hospital')}
                                    <div style={{ gridColumn: 'span 2' }}>
                                        {renderField('License Number', profile?.licenseNumber, Hash, 'licenseNumber')}
                                    </div>
                                </>
                            )}
                        </div>

                        {isEditing && (
                            <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                                <button type="button" onClick={() => { setIsEditing(false); setFormData(profile); }} className="btn btn-secondary">
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary" disabled={saving}>
                                    {saving ? <><div className="spinner spinner-sm" style={{ marginRight: '8px' }} /> Saving...</> : <><Save size={18} /> Save Changes</>}
                                </button>
                            </div>
                        )}
                    </form>
                </motion.div>

                {/* Identity verification (applicants only) */}
                {role === 'PWD_USER' && (
                    <div className="card" style={{ marginTop: '20px' }}>
                        <h3 style={{ fontSize: '1rem', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <ShieldCheck size={17} color="var(--color-green-700)" aria-hidden="true" /> Identity Verification
                        </h3>
                        {idStatus?.status === 'VERIFIED' ? (
                            <div style={{ fontSize: '13.5px', color: 'var(--color-slate-700)', lineHeight: 1.7 }}>
                                <span className="badge badge-approved" style={{ marginBottom: '6px' }}>Verified · Aadhaar Offline e-KYC</span>
                                <div>Aadhaar: <span style={{ fontFamily: 'var(--font-mono)' }}>{idStatus.aadhaarMasked}</span></div>
                                {idStatus.referenceId && (
                                    <div>UIDAI reference ID: <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12.5px', wordBreak: 'break-all' }}>{idStatus.referenceId}</span></div>
                                )}
                                <div>Verified on: {idStatus.verifiedAt ? new Date(idStatus.verifiedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</div>
                                {idStatus.adminCorrected && (
                                    <div style={{ color: 'var(--color-amber-800, #92400e)' }}>Some details were corrected by an administrator after verification.</div>
                                )}
                                <div style={{ fontSize: '12px', color: 'var(--color-slate-400)', marginTop: '4px' }}>
                                    Your {lockedFields.map((f) => FIELD_LABELS[f]).join(', ')} and Aadhaar reference come from UIDAI and are locked.
                                    If something changed (for example, you updated your address with UIDAI), re-verify with a fresh file. If something is wrong, ask for a correction.
                                </div>

                                {correction && (
                                    <div className="card-inset" style={{ marginTop: '10px', fontSize: '13px' }}>
                                        <strong>Correction request: </strong>
                                        <span className={`badge ${correction.status === 'PENDING' ? 'badge-pending' : correction.status === 'RESOLVED' ? 'badge-approved' : 'badge-rejected'}`}>
                                            {correction.status === 'PENDING' ? 'Waiting for review' : correction.status === 'RESOLVED' ? 'Resolved' : 'Not accepted'}
                                        </span>
                                        <div style={{ color: 'var(--color-slate-600)', marginTop: '4px' }}>&ldquo;{correction.message}&rdquo;</div>
                                        {correction.resolutionNote && <div style={{ color: 'var(--color-slate-500)', marginTop: '2px' }}>Response: {correction.resolutionNote}</div>}
                                    </div>
                                )}

                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
                                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setShowReverify((v) => !v); setShowCorrection(false) }} aria-expanded={showReverify}>
                                        <RefreshCw size={14} aria-hidden="true" /> Re-verify with a fresh file
                                    </button>
                                    {correction?.status !== 'PENDING' && (
                                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setShowCorrection((v) => !v); setShowReverify(false) }} aria-expanded={showCorrection}>
                                            <MessageSquare size={14} aria-hidden="true" /> Request a correction
                                        </button>
                                    )}
                                </div>

                                {showReverify && (
                                    <div style={{ marginTop: '12px' }}>
                                        <AadhaarOfflineKyc mode="profile" reverify mobile={profile?.phone || ''} onVerified={handleEkycVerified} />
                                    </div>
                                )}

                                {showCorrection && (
                                    <form onSubmit={submitCorrection} style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        <label className="form-label" htmlFor="correction-text">What is wrong, and what should it be?</label>
                                        <textarea id="correction-text" className="form-input form-textarea" rows={3} maxLength={500}
                                            value={correctionText} onChange={(e) => setCorrectionText(e.target.value)}
                                            placeholder="e.g. My name is spelled 'Kumary' on my documents, not 'Kumari'" />
                                        <span className="form-hint">An administrator reviews the request. Every correction is recorded. {correctionText.length}/500</span>
                                        <div>
                                            <button type="submit" className="btn btn-primary btn-sm" disabled={sendingCorrection}>
                                                {sendingCorrection ? 'Sending…' : 'Send request'}
                                            </button>
                                        </div>
                                    </form>
                                )}
                            </div>
                        ) : (
                            <>
                                <p style={{ fontSize: '13px', color: 'var(--color-slate-500)', marginBottom: '12px' }}>
                                    Your identity is not verified yet. Verifying with Aadhaar Offline e-KYC confirms your details with UIDAI and can speed up your application.
                                </p>
                                <AadhaarOfflineKyc mode="profile" mobile={profile?.phone || ''} onVerified={handleEkycVerified} />
                            </>
                        )}
                    </div>
                )}
            </div>
        </DashboardLayout>
    )
}

export default Profile

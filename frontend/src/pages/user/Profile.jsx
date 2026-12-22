import { useState, useEffect } from 'react'
import { useAuth } from '../../context/AuthContext'
import { authService, aadhaarService } from '../../services/apiServices'
import AadhaarOfflineKyc from '../../components/AadhaarOfflineKyc'
import DashboardLayout from '../../layouts/DashboardLayout'
import { User, Mail, Phone, MapPin, Calendar, Hash, Briefcase, Award, Building, Save, Edit2, X, ShieldCheck } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { getMaxDobStr, getMinDobStr, validateDateOfBirth } from '../../utils/validators'

const Profile = () => {
    const { user: authUser, role, updateUser } = useAuth()
    const [profile, setProfile] = useState(null)
    const [loading, setLoading] = useState(true)
    const [isEditing, setIsEditing] = useState(false)
    const [formData, setFormData] = useState({})
    const [saving, setSaving] = useState(false)

    const [idStatus, setIdStatus] = useState(null)

    const loadIdStatus = () => aadhaarService.status()
        .then((res) => setIdStatus(res.data.data))
        .catch(() => setIdStatus(null))

    useEffect(() => {
        if (role === 'PWD_USER') loadIdStatus()
    }, [role])

    const handleEkycVerified = async (data) => {
        setIdStatus(data)
        try {
            const res = await authService.getProfile()
            setProfile(res.data.data)
            setFormData(res.data.data)
            updateUser({ name: res.data.data.name })
        } catch { /* profile refresh is best-effort */ }
        toast.success('Aadhaar verified — your profile now shows your verified details')
    }

    useEffect(() => {
        const fetchProfile = async () => {
            try {
                const res = await authService.getProfile()
                setProfile(res.data.data)
                setFormData(res.data.data)
            } catch (error) {
                console.error('Error fetching profile:', error)
                toast.error('Failed to load profile details')
            } finally {
                setLoading(false)
            }
        }
        fetchProfile()
    }, [])

    const handleChange = (e) => {
        const { name, value } = e.target
        setFormData(prev => ({ ...prev, [name]: value }))
    }

    const handleSubmit = async (e) => {
        e.preventDefault()

        if (formData.dateOfBirth) {
            const dobErr = validateDateOfBirth(formData.dateOfBirth)
            if (dobErr) {
                toast.error(dobErr)
                return
            }
        }

        setSaving(true)
        try {
            const res = await authService.updateProfile(formData)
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

    const isIdVerified = role === 'PWD_USER' && profile?.identityVerification?.status === 'VERIFIED'
    const lockedFields = isIdVerified ? ['name', 'dateOfBirth'] : []

    const renderField = (label, value, Icon, name, type = "text") => (
        <div className="form-field" style={{ marginBottom: '16px' }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon size={14} /> {label}
            </label>
            {isEditing ? (
                <input
                    type={type}
                    name={name}
                    className="form-input"
                    value={type === 'date' && formData[name] ? new Date(formData[name]).toISOString().split('T')[0] : (formData[name] || '')}
                    onChange={handleChange}
                    max={type === 'date' ? getMaxDobStr() : undefined}
                    min={type === 'date' ? getMinDobStr() : undefined}
                    disabled={name === 'email' || lockedFields.includes(name)}
                    title={lockedFields.includes(name) ? 'Verified through Aadhaar e-KYC' : undefined}
                />
            ) : (
                <div className="card-inset" style={{ fontSize: '0.9375rem', color: 'var(--color-slate-800)' }}>
                    {type === 'date' && value ? new Date(value).toLocaleDateString('en-IN') : (value || <span style={{ color: 'var(--color-slate-400)', fontStyle: 'italic' }}>Not provided</span>)}
                </div>
            )}
        </div>
    )

    return (
        <DashboardLayout pageTitle="My Profile" pageSubtitle="View and manage your personal information">
            <div className="container-content" style={{ maxWidth: '700px', margin: '0 auto' }}>
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="card"
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div style={{
                                width: '64px', height: '64px', borderRadius: '50%',
                                background: 'var(--color-green-700)', display: 'flex',
                                alignItems: 'center', justifyContent: 'center',
                                color: 'white', fontSize: '24px', fontWeight: 700
                            }}>
                                {profile?.name?.charAt(0)?.toUpperCase()}
                            </div>
                            <div>
                                <h3 style={{ margin: 0 }}>{profile?.name}</h3>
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
                                        {renderField('Aadhaar Number (Last 4 digits)', profile?.identityVerification?.referenceLast4 ? '•••• •••• ' + profile.identityVerification.referenceLast4 : (profile?.aadhaar ? '•••• •••• ' + profile.aadhaar.slice(-4) : ''), Hash, 'aadhaar')}
                                    </div>
                                    <div style={{ gridColumn: 'span 2' }}>
                                        <div className="form-field" style={{ marginBottom: '16px' }}>
                                            <label className="form-label">Gender</label>
                                            {isEditing ? (
                                                <select name="gender" className="form-input form-select" value={formData.gender || ''} onChange={handleChange} disabled={isIdVerified} title={isIdVerified ? 'Verified through Aadhaar e-KYC' : undefined}>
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
                                            <label className="form-label">Address</label>
                                            {isEditing ? (
                                                <textarea name="address" className="form-input form-textarea" value={formData.address || ''} onChange={handleChange} />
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
                                <div>Verified on: {idStatus.verifiedAt ? new Date(idStatus.verifiedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</div>
                                <div style={{ fontSize: '12px', color: 'var(--color-slate-400)', marginTop: '4px' }}>
                                    Your name, date of birth and gender come from UIDAI and can&apos;t be edited here.
                                </div>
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

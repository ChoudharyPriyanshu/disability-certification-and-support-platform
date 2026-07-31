import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import DashboardLayout from '../../layouts/DashboardLayout'
import { AlertCircle, Stethoscope, CheckCircle, Mail, ShieldCheck } from 'lucide-react'
import toast from 'react-hot-toast'

const SPECIALIZATIONS = [
    'General Medicine', 'Orthopedics', 'Neurology', 'Ophthalmology',
    'ENT', 'Psychiatry', 'Physical Medicine & Rehabilitation', 'Other',
]

const RegisterDoctor = () => {
    const [form, setForm] = useState({
        name: '',
        email: '',
        specialization: '',
        licenseNumber: '',
        hospital: '',
    })
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [created, setCreated] = useState(null)
    const navigate = useNavigate()

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')
        setLoading(true)
        try {
            const { name, email, specialization, licenseNumber, hospital } = form
            const { data } = await api.post('/auth/doctor/register', {
                name,
                email,
                specialization,
                licenseNumber,
                hospital,
            })
            setCreated(data.data)
            toast.success(`Dr. ${data.data.name} onboarded successfully! Email sent to ${data.data.email}`)
            setForm({ name: '', email: '', specialization: '', licenseNumber: '', hospital: '' })
        } catch (err) {
            const errMsg = err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Doctor registration failed.'
            setError(errMsg)
        } finally {
            setLoading(false)
        }
    }

    if (created) return (
        <DashboardLayout pageTitle="Register Doctor" pageSubtitle="Add a new doctor to the platform">
            <div style={{ maxWidth: '520px' }}>
                <div className="card" style={{ textAlign: 'center', padding: '40px 32px', background: 'var(--color-green-50)', borderColor: 'var(--color-green-200)' }}>
                    <CheckCircle size={48} color="var(--color-green-700)" style={{ margin: '0 auto 16px' }} />
                    <h3 style={{ fontSize: '1.25rem', color: 'var(--color-green-800)', marginBottom: '8px' }}>
                        Doctor Onboarded Successfully
                    </h3>
                    <p style={{ fontSize: '14px', color: 'var(--color-green-700)', marginBottom: '24px', lineHeight: 1.5 }}>
                        <strong>Dr. {created.name}</strong> has been registered on the platform.<br />
                        An onboarding email containing their temporary credentials and login link has been dispatched to <strong>{created.email}</strong>.
                    </p>

                    <div className="card-inset" style={{ background: 'white', padding: '16px', marginBottom: '24px', textAlign: 'left', borderRadius: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-green-800)', marginBottom: '10px' }}>
                            <Mail size={16} /> Onboarding Status
                        </div>
                        <div style={{ fontSize: '13.5px', color: 'var(--color-slate-700)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div><strong>Doctor Name:</strong> Dr. {created.name}</div>
                            <div><strong>Registered Email:</strong> {created.email}</div>
                            <div><strong>Specialization:</strong> {created.specialization}</div>
                            <div><strong>Hospital:</strong> {created.hospital}</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-green-700)', fontSize: '12px', marginTop: '6px', fontWeight: 600 }}>
                                <ShieldCheck size={14} /> Temporary password issued — Password change mandatory on first login.
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '12px' }}>
                        <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setCreated(null)}>
                            Register Another Doctor
                        </button>
                        <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => navigate('/admin/doctors')}>
                            View All Doctors
                        </button>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    )

    return (
        <DashboardLayout pageTitle="Register Doctor" pageSubtitle="Add a new medical authority doctor to the platform">
            <div style={{ maxWidth: '540px' }}>
                {error && (
                    <div className="alert alert-danger" style={{ marginBottom: '20px' }}>
                        <AlertCircle size={16} style={{ flexShrink: 0 }} />
                        <span>{error}</span>
                    </div>
                )}
                <div className="card">
                    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                        <div className="form-field">
                            <label className="form-label" htmlFor="name">Full Name</label>
                            <input id="name" type="text" className="form-input" placeholder="Dr. Rajesh Kumar"
                                value={form.name} onChange={set('name')} required />
                        </div>
                        <div className="form-field">
                            <label className="form-label" htmlFor="email">Email Address</label>
                            <input id="email" type="email" className="form-input" placeholder="doctor@hospital.gov.in"
                                value={form.email} onChange={set('email')} required autoComplete="off" />
                            <span className="form-hint">Temporary login credentials will be emailed to this address</span>
                        </div>
                        <div className="form-field">
                            <label className="form-label" htmlFor="specialization">Specialization</label>
                            <select id="specialization" className="form-input form-select"
                                value={form.specialization} onChange={set('specialization')} required>
                                <option value="">Select specialization...</option>
                                {SPECIALIZATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                        </div>
                        <div className="form-field">
                            <label className="form-label" htmlFor="licenseNumber">Medical License Number</label>
                            <input id="licenseNumber" type="text" className="form-input" placeholder="MCI-XXXXXXXXXX"
                                value={form.licenseNumber} onChange={set('licenseNumber')} required />
                            <span className="form-hint">Stored with AES-256 encryption</span>
                        </div>
                        <div className="form-field">
                            <label className="form-label" htmlFor="hospital">Hospital / Institute</label>
                            <input id="hospital" type="text" className="form-input" placeholder="AIIMS, New Delhi"
                                value={form.hospital} onChange={set('hospital')} required />
                        </div>

                        <div className="alert alert-info" style={{ margin: '4px 0 8px 0', fontSize: '13px' }}>
                            <Mail size={16} style={{ flexShrink: 0 }} />
                            <span>A cryptographically secure temporary password will be automatically generated and emailed to the doctor.</span>
                        </div>

                        <button type="submit" className="btn btn-primary" disabled={loading}
                            style={{ width: '100%', marginTop: '4px', justifyContent: 'center' }}>
                            {loading ? <span className="spinner spinner-sm" /> : <><Stethoscope size={15} /> Onboard Doctor & Send Email</>}
                        </button>
                    </form>
                </div>
            </div>
        </DashboardLayout>
    )
}

export default RegisterDoctor

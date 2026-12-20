import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import api from '../../utils/api'
import DashboardLayout from '../../layouts/DashboardLayout'
import { Stethoscope, Plus, UserX, UserCheck } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'

const AdminDoctors = () => {
    const [doctors, setDoctors] = useState([])
    const [loading, setLoading] = useState(true)

    const fetchDoctors = () => {
        setLoading(true)
        api.get('/auth/doctors')
            .then(res => setDoctors(res.data.data || []))
            .catch(() => {
                // Fallback: try alternate route
                api.get('/auth/doctor/list')
                    .then(res => setDoctors(res.data.data || []))
                    .catch(console.error)
            })
            .finally(() => setLoading(false))
    }

    useEffect(() => { fetchDoctors() }, [])

    // Doctors are deactivated, never deleted, so their past cases and certificates stay intact
    const handleDeactivate = async (id, name) => {
        if (!window.confirm(`Deactivate Dr. ${name}? They will no longer be able to sign in or receive cases.`)) return
        try {
            const res = await api.put(`/auth/doctors/${id}/deactivate`)
            setDoctors(prev => prev.map(d => d._id === id ? { ...d, isActive: false } : d))
            toast.success(res.data?.message || `Dr. ${name} deactivated`)
        } catch (err) {
            const data = err.response?.data
            const refs = data?.openCases?.map(c => `#${c.ref}`).join(', ')
            toast.error(refs ? `${data.message} Open cases: ${refs}` : (data?.message || 'Could not deactivate doctor'), { duration: 7000 })
        }
    }

    const handleActivate = async (id, name) => {
        try {
            const res = await api.put(`/auth/doctors/${id}/activate`)
            setDoctors(prev => prev.map(d => d._id === id ? { ...d, isActive: true } : d))
            toast.success(res.data?.message || `Dr. ${name} reactivated`)
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not reactivate doctor')
        }
    }

    return (
        <DashboardLayout pageTitle="Doctors" pageSubtitle={`${doctors.length} registered doctors`}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '20px' }}>
                <Link to="/admin/doctors/register" className="btn btn-primary btn-sm">
                    <Plus size={15} /> Register Doctor
                </Link>
            </div>

            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                    <div className="spinner" />
                </div>
            ) : doctors.length === 0 ? (
                <div className="empty-state">
                    <Stethoscope size={48} className="empty-state-icon" />
                    <h3>No doctors registered yet</h3>
                    <p style={{ fontSize: '14px', marginBottom: '16px' }}>Register doctors to assign them to PwD assessment cases.</p>
                    <Link to="/admin/doctors/register" className="btn btn-primary btn-sm">
                        Register First Doctor
                    </Link>
                </div>
            ) : (
                <div className="card" style={{ padding: 0 }}>
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Doctor</th>
                                <th>Specialization</th>
                                <th>Hospital</th>
                                <th>Open Cases</th>
                                <th>Status</th>
                                <th>Joined</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {doctors.map((doc, i) => (
                                <motion.tr key={doc._id}
                                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.04 }}>
                                    <td>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <div style={{
                                                width: '32px', height: '32px', borderRadius: '50%',
                                                background: 'var(--color-green-50)', border: '1px solid var(--color-green-200)',
                                                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                                            }}>
                                                <Stethoscope size={14} color="var(--color-green-700)" />
                                            </div>
                                            <div>
                                                <div style={{ fontWeight: 600, color: 'var(--color-slate-800)', fontSize: '13.5px' }}>
                                                    Dr. {doc.name}
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--color-slate-400)' }}>{doc.email}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td style={{ fontSize: '13px' }}>{doc.specialization}</td>
                                    <td style={{ fontSize: '13px', color: 'var(--color-slate-600)' }}>{doc.hospital}</td>
                                    <td>
                                        <span className="badge badge-assigned">
                                            {doc.activeCaseCount ?? 0} open
                                        </span>
                                    </td>
                                    <td>
                                        <span className={`badge ${doc.isActive === false ? 'badge-rejected' : 'badge-approved'}`}>
                                            {doc.isActive === false ? 'Deactivated' : 'Active'}
                                        </span>
                                    </td>
                                    <td style={{ fontSize: '12px', color: 'var(--color-slate-400)' }}>
                                        {new Date(doc.createdAt).toLocaleDateString('en-IN')}
                                    </td>
                                    <td>
                                        {doc.isActive === false ? (
                                            <button
                                                onClick={() => handleActivate(doc._id, doc.name)}
                                                className="btn btn-ghost btn-sm"
                                                style={{ padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                                                title="Reactivate doctor"
                                            >
                                                <UserCheck size={14} /> Reactivate
                                            </button>
                                        ) : (
                                            <button
                                                onClick={() => handleDeactivate(doc._id, doc.name)}
                                                className="btn btn-ghost btn-sm"
                                                style={{ color: 'var(--color-danger)', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
                                                title="Deactivate doctor"
                                            >
                                                <UserX size={14} /> Deactivate
                                            </button>
                                        )}
                                    </td>
                                </motion.tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </DashboardLayout>
    )
}

export default AdminDoctors

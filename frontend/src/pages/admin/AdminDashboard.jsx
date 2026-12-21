import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { applicationService, healthService } from '../../services/apiServices'
import DashboardLayout from '../../layouts/DashboardLayout'
import { FileText, Award, Clock, CheckCircle, AlertTriangle, CalendarX, CalendarClock, UserX, ServerCrash } from 'lucide-react'
import { motion } from 'framer-motion'

const STATUS_BADGE = {
    SUBMITTED: 'badge-submitted', UNDER_REVIEW: 'badge-review',
    DOCTOR_ASSIGNED: 'badge-assigned', ASSESSMENT_SCHEDULED: 'badge-scheduled',
    EVALUATION_SUBMITTED: 'badge-completed', ASSESSMENT_COMPLETED: 'badge-completed',
    DOCUMENTS_REQUESTED: 'badge-scheduled', DOCTOR_REJECTED: 'badge-rejected',
    SECONDARY_REVIEW: 'badge-assigned', APPROVED: 'badge-approved', REJECTED: 'badge-rejected',
}

const CERT_STATE_LABEL = {
    NOT_GENERATED: 'Not generated',
    PENDING: 'Transaction pending',
    FAILED: 'Issuance failed — retry',
    NONE: 'Not on-chain',
}

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—')

// One group in the "Needs attention" panel
const AttentionGroup = ({ icon: Icon, color, title, hint, items, renderMeta }) => {
    if (!items?.length) return null
    return (
        <div style={{ borderLeft: `3px solid ${color}`, paddingLeft: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px' }}>
                <Icon size={15} color={color} aria-hidden="true" />
                <h4 style={{ fontSize: '13.5px', margin: 0 }}>{title} <span style={{ color: 'var(--color-slate-400)', fontWeight: 600 }}>({items.length})</span></h4>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--color-slate-500)', margin: '0 0 8px' }}>{hint}</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {items.slice(0, 5).map((a) => (
                    <li key={a._id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                        <Link to={`/admin/applications/${a._id}`} style={{ fontWeight: 600, color: 'var(--color-slate-800)' }}>
                            {a.applicantName}
                        </Link>
                        <span style={{ color: 'var(--color-slate-400)', fontSize: '12px' }}>{renderMeta(a)}</span>
                    </li>
                ))}
                {items.length > 5 && (
                    <li style={{ fontSize: '12px', color: 'var(--color-slate-400)' }}>+ {items.length - 5} more</li>
                )}
            </ul>
        </div>
    )
}

const AdminDashboard = () => {
    const [overview, setOverview] = useState(null)
    const [recent, setRecent] = useState([])
    const [chain, setChain] = useState(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        Promise.all([
            applicationService.getAdminOverview(),
            applicationService.getAll({ limit: 5 }),
        ]).then(([overviewRes, appRes]) => {
            setOverview(overviewRes.data.data)
            setRecent(appRes.data.data || [])
        }).catch(console.error).finally(() => setLoading(false))

        // Health is slower (RPC calls) — load it separately so it never blocks the page
        healthService.getDetails()
            .then((res) => setChain(res.data.data.blockchain))
            .catch(() => setChain({ status: 'down', reachable: false, error: 'Health check failed' }))
    }, [])

    const stats = overview?.stats
    const attention = overview?.attention
    const attentionCount = attention
        ? attention.awaitingCertificate.length + attention.overdueAssessments.length + attention.rescheduleRequests.length + attention.doctorRejected.length
        : 0

    const cards = [
        { icon: FileText, value: stats?.total, label: 'Total Applications', color: 'var(--color-green-600)', to: '/admin/applications' },
        { icon: Clock, value: stats?.inProgress, label: 'In Progress', color: 'var(--color-warning)', to: '/admin/applications' },
        { icon: CheckCircle, value: stats?.approved, label: 'Approved', color: 'var(--color-success)', to: '/admin/applications?status=APPROVED' },
        { icon: Award, value: stats?.certificates.active, label: 'Active Certificates', color: '#1e4a6e', to: '/admin/certificates' },
    ]

    return (
        <DashboardLayout pageTitle="Admin Dashboard" pageSubtitle="Medical Authority Control Panel">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
                {/* Blockchain health banner (only when something is wrong) */}
                {chain && chain.status !== 'ok' && (
                    <div className={`alert ${chain.reachable ? 'alert-warning' : 'alert-danger'}`} role="status" style={{ alignItems: 'flex-start' }}>
                        <ServerCrash size={16} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
                        <span style={{ fontSize: '13px' }}>
                            {!chain.reachable ? (
                                <><strong>Blockchain unreachable.</strong> Certificates cannot be issued, revoked or verified until the RPC connection is restored.</>
                            ) : chain.lowBalance ? (
                                <><strong>Issuer wallet is running low.</strong> {chain.balance} POL left — about {chain.issuancesLeft} more certificate issuances. Top up {chain.walletAddress}.</>
                            ) : (
                                <><strong>Blockchain degraded.</strong> {chain.error}</>
                            )}
                        </span>
                    </div>
                )}

                {/* Stat cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
                    {cards.map(({ icon: Icon, value, label, color, to }, i) => (
                        <motion.div
                            key={label}
                            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.07 }}
                        >
                            <Link to={to} style={{ textDecoration: 'none' }}>
                                <div className="stat-card" style={{ cursor: 'pointer' }}
                                    onMouseEnter={(e) => e.currentTarget.style.boxShadow = 'var(--shadow-md)'}
                                    onMouseLeave={(e) => e.currentTarget.style.boxShadow = 'var(--shadow-sm)'}>
                                    <div className="stat-icon" style={{ background: `color-mix(in srgb, ${color} 12%, white)` }}>
                                        <Icon size={20} color={color} />
                                    </div>
                                    <div>
                                        <div className="stat-value">{loading ? '—' : (value ?? 0)}</div>
                                        <div className="stat-label">{label}</div>
                                    </div>
                                </div>
                            </Link>
                        </motion.div>
                    ))}
                </div>

                {/* Needs attention */}
                {!loading && attention && (
                    <div className="card">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                            <AlertTriangle size={16} color={attentionCount ? 'var(--color-warning)' : 'var(--color-success)'} aria-hidden="true" />
                            <h3 style={{ fontSize: '1rem', margin: 0 }}>Needs attention</h3>
                        </div>
                        {attentionCount === 0 ? (
                            <p style={{ fontSize: '13px', color: 'var(--color-slate-500)', margin: 0 }}>Nothing is waiting on the Medical Authority right now.</p>
                        ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
                                <AttentionGroup
                                    icon={Award} color="var(--color-green-700)"
                                    title="Approved — certificate not issued"
                                    hint="Generate (or retry) the certificate for these approved cases."
                                    items={attention.awaitingCertificate}
                                    renderMeta={(a) => CERT_STATE_LABEL[a.certificateState] || a.certificateState}
                                />
                                <AttentionGroup
                                    icon={CalendarClock} color="var(--color-blue-600, #2563eb)"
                                    title="Reschedule requested"
                                    hint="The applicant or doctor asked for a new assessment slot."
                                    items={attention.rescheduleRequests}
                                    renderMeta={(a) => `by ${a.rescheduleRequest?.requestedByRole === 'DOCTOR' ? 'doctor' : 'applicant'} · ${fmtDate(a.rescheduleRequest?.requestedAt)}`}
                                />
                                <AttentionGroup
                                    icon={CalendarX} color="var(--color-warning)"
                                    title="Possible no-show"
                                    hint="Assessment slot ended over a day ago with no evaluation or reschedule request."
                                    items={attention.overdueAssessments}
                                    renderMeta={(a) => `slot ${fmtDate(a.assessmentStartAt || a.assessmentDate)}${a.assignedDoctor?.name ? ` · Dr. ${a.assignedDoctor.name}` : ''}`}
                                />
                                <AttentionGroup
                                    icon={UserX} color="var(--color-danger)"
                                    title="Doctor rejected"
                                    hint="Accept the rejection or override with a second doctor."
                                    items={attention.doctorRejected}
                                    renderMeta={(a) => `${a.assignedDoctor?.name ? `Dr. ${a.assignedDoctor.name} · ` : ''}${fmtDate(a.updatedAt)}`}
                                />
                            </div>
                        )}
                    </div>
                )}

                {/* Recent applications */}
                <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                        <h3 style={{ fontSize: '1rem' }}>Recent Applications</h3>
                        <Link to="/admin/applications" className="btn btn-ghost btn-sm">View all</Link>
                    </div>
                    {loading ? (
                        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
                            <div className="spinner" />
                        </div>
                    ) : recent.length === 0 ? (
                        <div className="empty-state" style={{ padding: '32px' }}>
                            <p>No applications yet</p>
                        </div>
                    ) : (
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Applicant</th>
                                    <th>Disability Type</th>
                                    <th>Status</th>
                                    <th>Date</th>
                                    <th><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {recent.map((app) => (
                                    <tr key={app._id}>
                                        <td style={{ fontWeight: 600, color: 'var(--color-slate-800)' }}>
                                            {app.applicant?.name || app.applicantName}
                                        </td>
                                        <td>{app.disabilityType}</td>
                                        <td>
                                            <span className={`badge ${STATUS_BADGE[app.status] || 'badge-submitted'}`}>
                                                {app.status?.replace(/_/g, ' ')}
                                            </span>
                                        </td>
                                        <td style={{ color: 'var(--color-slate-400)', fontSize: '12px' }}>
                                            {new Date(app.createdAt).toLocaleDateString('en-IN')}
                                        </td>
                                        <td>
                                            <Link to={`/admin/applications/${app._id}`} className="btn btn-ghost btn-sm">
                                                Review
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        </DashboardLayout>
    )
}

export default AdminDashboard

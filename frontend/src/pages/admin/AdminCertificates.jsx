import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { certificateService } from '../../services/apiServices'
import DashboardLayout from '../../layouts/DashboardLayout'
import { Award, Download, Eye, Ban, X } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { downloadProtectedFile, certificateDownloadPath } from '../../utils/fileAccess'

// Badge for the combined DB + chain state of a certificate
const certificateBadge = (cert) => {
    if (cert.status === 'revoked') return { label: cert.supersededBy ? 'Revoked · replaced' : 'Revoked', className: 'badge-rejected' }
    switch (cert.blockchainStatus) {
        case 'CONFIRMED': return { label: 'Active · on-chain', className: 'badge-approved' }
        case 'PENDING': return { label: 'Pending', className: 'badge-scheduled' }
        case 'FAILED': return { label: 'Failed', className: 'badge-rejected' }
        default: return { label: cert.blockchainStatus || 'Unknown', className: 'badge-submitted' }
    }
}

const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'revoked', label: 'Revoked' },
    { id: 'issues', label: 'Pending / Failed' },
]

const AdminCertificates = () => {
    const [certificates, setCertificates] = useState([])
    const [loading, setLoading] = useState(true)
    const [filter, setFilter] = useState('all')

    // Revoke dialog
    const [revokeTarget, setRevokeTarget] = useState(null)
    const [revokeReason, setRevokeReason] = useState('')
    const [revoking, setRevoking] = useState(false)

    const load = () => certificateService.getAll()
        .then(res => setCertificates(res.data.data || []))
        .catch(console.error)
        .finally(() => setLoading(false))

    useEffect(() => { load() }, [])

    const visible = useMemo(() => certificates.filter((c) => {
        if (filter === 'active') return c.status !== 'revoked' && c.blockchainStatus === 'CONFIRMED'
        if (filter === 'revoked') return c.status === 'revoked'
        if (filter === 'issues') return ['PENDING', 'FAILED', 'NONE'].includes(c.blockchainStatus)
        return true
    }), [certificates, filter])

    const activeCount = certificates.filter((c) => c.status !== 'revoked' && c.blockchainStatus === 'CONFIRMED').length

    const closeRevoke = () => {
        if (revoking) return
        setRevokeTarget(null)
        setRevokeReason('')
    }

    const handleRevoke = async () => {
        if (!revokeReason.trim()) { toast.error('A reason is required'); return }
        setRevoking(true)
        try {
            const res = await certificateService.revoke(revokeTarget._id, { reason: revokeReason.trim() })
            toast.success(res.data?.message || 'Certificate revoked')
            setRevokeTarget(null)
            setRevokeReason('')
            await load()
        } catch (err) {
            toast.error(err.response?.data?.message || 'Revocation failed')
        } finally {
            setRevoking(false)
        }
    }

    return (
        <DashboardLayout pageTitle="Certificates" pageSubtitle={`${activeCount} active · ${certificates.length} records`}>
            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                    <div className="spinner" />
                </div>
            ) : certificates.length === 0 ? (
                <div className="empty-state">
                    <Award size={48} className="empty-state-icon" />
                    <h3>No certificates issued yet</h3>
                    <p style={{ fontSize: '14px' }}>Certificates are generated from approved applications.</p>
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div role="tablist" aria-label="Filter certificates" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {FILTERS.map((f) => (
                            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id}
                                className={`btn btn-sm ${filter === f.id ? 'btn-primary' : 'btn-ghost'}`}
                                onClick={() => setFilter(f.id)}>
                                {f.label}
                            </button>
                        ))}
                    </div>

                    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Certificate No.</th>
                                    <th>Holder</th>
                                    <th>Disability</th>
                                    <th>Issued</th>
                                    <th>Valid Until</th>
                                    <th>Status</th>
                                    <th><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((cert, i) => {
                                    const badge = certificateBadge(cert)
                                    const canRevoke = cert.status !== 'revoked' && cert.blockchainStatus === 'CONFIRMED'
                                    return (
                                        <motion.tr key={cert._id}
                                            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
                                            <td>
                                                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-slate-700)' }}>
                                                    {cert.certificateNumber}
                                                </span>
                                                {cert.certificateVersion > 1 && (
                                                    <div style={{ fontSize: '11px', color: 'var(--color-slate-400)' }}>v{cert.certificateVersion} (re-issue)</div>
                                                )}
                                            </td>
                                            <td>
                                                <div style={{ fontWeight: 600, color: 'var(--color-slate-800)', fontSize: '13.5px' }}>
                                                    {cert.user?.name || '—'}
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--color-slate-400)' }}>
                                                    {cert.user?.email}
                                                </div>
                                            </td>
                                            <td>
                                                <div style={{ fontSize: '13px' }}>{cert.disabilityType}</div>
                                                <span style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, color: 'var(--color-green-700)' }}>
                                                    {cert.disabilityPercentage}%
                                                </span>
                                            </td>
                                            <td style={{ fontSize: '12px', color: 'var(--color-slate-500)' }}>
                                                {cert.issuedDate ? new Date(cert.issuedDate).toLocaleDateString('en-IN') : '—'}
                                                <div style={{ fontSize: '11px', color: 'var(--color-slate-400)' }}>{cert.issuedBy?.name || ''}</div>
                                            </td>
                                            <td style={{ fontSize: '12px', color: 'var(--color-slate-500)' }}>
                                                {cert.validUntil ? new Date(cert.validUntil).toLocaleDateString('en-IN') : 'Lifetime'}
                                            </td>
                                            <td>
                                                <span className={`badge ${badge.className}`} style={{ fontSize: '10px' }}>{badge.label}</span>
                                                {cert.status === 'revoked' && cert.revocationReason && (
                                                    <div style={{ fontSize: '11px', color: 'var(--color-slate-400)', marginTop: '4px', maxWidth: '180px' }} title={cert.revocationReason}>
                                                        {cert.revocationReason.length > 40 ? `${cert.revocationReason.slice(0, 40)}…` : cert.revocationReason}
                                                    </div>
                                                )}
                                            </td>
                                            <td>
                                                <div style={{ display: 'flex', gap: '4px' }}>
                                                    <a href={`/verify/${cert.certificateNumber}`} target="_blank" rel="noreferrer"
                                                        className="btn btn-ghost btn-sm" style={{ padding: '4px 8px' }}
                                                        title="Open public verification" aria-label={`Verify ${cert.certificateNumber}`}>
                                                        <Eye size={13} />
                                                    </a>
                                                    <button type="button"
                                                        onClick={() => downloadProtectedFile(certificateDownloadPath(cert._id), `certificate-${cert.certificateNumber || 'pdf'}.pdf`)}
                                                        className="btn btn-ghost btn-sm" style={{ padding: '4px 8px' }}
                                                        title="Download PDF" aria-label={`Download ${cert.certificateNumber}`}>
                                                        <Download size={13} />
                                                    </button>
                                                    {canRevoke && (
                                                        <button type="button"
                                                            onClick={() => setRevokeTarget(cert)}
                                                            className="btn btn-ghost btn-sm" style={{ padding: '4px 8px', color: 'var(--color-danger)' }}
                                                            title="Revoke certificate" aria-label={`Revoke ${cert.certificateNumber}`}>
                                                            <Ban size={13} />
                                                        </button>
                                                    )}
                                                    {cert.application && (
                                                        <Link to={`/admin/applications/${cert.application}`} className="btn btn-ghost btn-sm" style={{ padding: '4px 8px', fontSize: '12px' }}>
                                                            Case
                                                        </Link>
                                                    )}
                                                </div>
                                            </td>
                                        </motion.tr>
                                    )
                                })}
                                {visible.length === 0 && (
                                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: 'var(--color-slate-400)' }}>No certificates in this view</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Revoke dialog */}
            {revokeTarget && (
                <div role="dialog" aria-modal="true" aria-labelledby="revoke-title"
                    onClick={closeRevoke}
                    onKeyDown={(e) => e.key === 'Escape' && closeRevoke()}
                    style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
                    <div className="card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px', width: '100%' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <h3 id="revoke-title" style={{ fontSize: '1rem', color: 'var(--color-danger)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Ban size={16} /> Revoke certificate
                            </h3>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={closeRevoke} aria-label="Close" disabled={revoking}>
                                <X size={14} />
                            </button>
                        </div>
                        <p style={{ fontSize: '13px', color: 'var(--color-slate-600)', marginBottom: '12px', lineHeight: 1.5 }}>
                            <strong style={{ fontFamily: 'var(--font-mono)' }}>{revokeTarget.certificateNumber}</strong> ({revokeTarget.user?.name || 'holder'}) will be
                            marked revoked on the blockchain. This cannot be undone. To correct a mistake, revoke it and then
                            re-issue a new version from the application page.
                        </p>
                        <label className="form-label" htmlFor="revoke-reason">Reason (required)</label>
                        <textarea id="revoke-reason" className="form-input form-textarea" rows={3} autoFocus
                            maxLength={500}
                            value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)}
                            placeholder="e.g. Incorrect disability percentage recorded; to be re-issued" />
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '14px' }}>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={closeRevoke} disabled={revoking}>Cancel</button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={handleRevoke} disabled={revoking || !revokeReason.trim()}>
                                {revoking ? <span className="spinner spinner-sm" /> : 'Revoke on blockchain'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </DashboardLayout>
    )
}

export default AdminCertificates

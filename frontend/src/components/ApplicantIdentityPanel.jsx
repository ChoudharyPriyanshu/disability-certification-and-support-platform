import { useEffect, useRef, useState } from 'react'
import { ShieldCheck, ShieldOff, Edit2, History, AlertTriangle, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { aadhaarService } from '../services/apiServices'

/**
 * Admin view of an applicant's Aadhaar e-KYC identity: photo, status, audit trail, and the
 * controlled actions — audited correction (reason required), rejecting a correction
 * request, and revoking the verification.
 */
const FIELD_LABELS = { name: 'Name', dateOfBirth: 'Date of birth', gender: 'Gender', address: 'Address' }
const ACTION_LABELS = {
    VERIFIED: 'Verified with Offline e-KYC',
    REVERIFIED: 'Re-verified with a fresh file',
    ADMIN_CORRECTION: 'Corrected by admin',
    REVOKED: 'Verification revoked',
    CORRECTION_REQUESTED: 'Applicant requested a correction',
    CORRECTION_REJECTED: 'Correction request rejected',
}

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')

const ApplicantIdentityPanel = ({ userId, onChanged }) => {
    const [data, setData] = useState(null)
    const [photoUrl, setPhotoUrl] = useState(null)
    const photoRef = useRef(null)
    const [mode, setMode] = useState(null) // null | 'correct' | 'reject' | 'revoke'
    const [changes, setChanges] = useState({})
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [showHistory, setShowHistory] = useState(false)

    const setPhoto = (url) => {
        if (photoRef.current) URL.revokeObjectURL(photoRef.current)
        photoRef.current = url
        setPhotoUrl(url)
    }

    const load = async () => {
        try {
            const res = await aadhaarService.getUserIdentity(userId)
            setData(res.data.data)
            if (res.data.data.hasPhoto) {
                const p = await aadhaarService.getUserPhoto(userId)
                setPhoto(URL.createObjectURL(p.data))
            } else {
                setPhoto(null)
            }
        } catch {
            setData(null)
        }
    }

    useEffect(() => {
        if (userId) load()
        return () => { if (photoRef.current) URL.revokeObjectURL(photoRef.current) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId])

    if (!data) return null

    const verified = data.status === 'VERIFIED'
    const pending = data.correctionRequest?.status === 'PENDING'
    const profile = data.profile || {}

    const openCorrect = () => {
        setChanges({
            name: profile.name || '',
            dateOfBirth: toDateInput(profile.dateOfBirth),
            gender: profile.gender || '',
            address: profile.address || '',
        })
        setReason('')
        setMode('correct')
    }

    const submit = async (e) => {
        e.preventDefault()
        if (reason.trim().length < 10) {
            toast.error('Give a reason of at least 10 characters — it is kept in the audit trail')
            return
        }
        setBusy(true)
        try {
            if (mode === 'correct') {
                // Send only fields that actually changed
                const diff = {}
                if (changes.name !== (profile.name || '')) diff.name = changes.name
                if (changes.dateOfBirth !== toDateInput(profile.dateOfBirth)) diff.dateOfBirth = changes.dateOfBirth
                if (changes.gender !== (profile.gender || '')) diff.gender = changes.gender
                if (changes.address !== (profile.address || '')) diff.address = changes.address
                if (Object.keys(diff).length === 0) {
                    toast.error('No details were changed')
                    setBusy(false)
                    return
                }
                await aadhaarService.correctIdentity(userId, diff, reason.trim())
                toast.success('Details corrected and recorded in the audit trail')
            } else if (mode === 'reject') {
                await aadhaarService.rejectCorrection(userId, reason.trim())
                toast.success('Correction request rejected')
            } else if (mode === 'revoke') {
                await aadhaarService.revoke(userId, reason.trim())
                toast.success('Verification revoked')
            }
            setMode(null)
            await load()
            onChanged?.()
        } catch (err) {
            toast.error(err.response?.data?.message || 'Action failed')
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="card">
            <h3 style={{ fontSize: '14px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={16} color="var(--color-green-700)" aria-hidden="true" /> Applicant Identity
            </h3>

            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                {photoUrl && (
                    <img src={photoUrl} alt={`Aadhaar photograph of ${profile.name}`}
                        style={{ width: '84px', height: '105px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--border-color)' }} />
                )}
                <div style={{ fontSize: '13px', lineHeight: 1.7, flex: 1, minWidth: '200px' }}>
                    <span className={`badge ${verified ? 'badge-approved' : 'badge-submitted'}`}>
                        {verified ? `Verified · Aadhaar Offline e-KYC${data.adminCorrected ? ' · admin-corrected' : ''}` : 'Not verified (self-declared)'}
                    </span>
                    {data.aadhaarMasked && <div>Aadhaar: <span style={{ fontFamily: 'var(--font-mono)' }}>{data.aadhaarMasked}</span></div>}
                    {verified && data.referenceId && <div>UIDAI reference: <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{data.referenceId}</span></div>}
                    {verified && data.verifiedAt && <div>Verified on {new Date(data.verifiedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>}
                    {verified && data.lockedFields?.length > 0 && (
                        <div style={{ color: 'var(--color-slate-500)' }}>Locked: {data.lockedFields.map((f) => FIELD_LABELS[f]).join(', ')}</div>
                    )}
                    {data.mobileMatched === false && <div style={{ color: 'var(--color-amber-800, #92400e)' }}>Phone number differs from the one registered with Aadhaar.</div>}
                </div>
            </div>

            {pending && (
                <div className="alert alert-warning" style={{ marginTop: '12px', alignItems: 'flex-start', fontSize: '13px' }}>
                    <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span>
                        <strong>Correction requested</strong> on {new Date(data.correctionRequest.requestedAt).toLocaleDateString('en-IN')}:
                        {' '}&ldquo;{data.correctionRequest.message}&rdquo;
                    </span>
                </div>
            )}

            {verified && !mode && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={openCorrect}>
                        <Edit2 size={13} aria-hidden="true" /> Correct details
                    </button>
                    {pending && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReason(''); setMode('reject') }}>
                            <X size={13} aria-hidden="true" /> Reject request
                        </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--color-red-600, #dc2626)' }} onClick={() => { setReason(''); setMode('revoke') }}>
                        <ShieldOff size={13} aria-hidden="true" /> Revoke verification
                    </button>
                </div>
            )}

            {mode && (
                <form onSubmit={submit} className="card-inset" style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <strong style={{ fontSize: '13px' }}>
                        {mode === 'correct' ? 'Correct verified details' : mode === 'reject' ? 'Reject correction request' : 'Revoke identity verification'}
                    </strong>
                    {mode === 'correct' && (
                        <>
                            <p style={{ fontSize: '12px', color: 'var(--color-slate-500)', margin: 0 }}>
                                Correct only what you have checked against original documents. The previous and new values, your name and the reason are recorded.
                                Open applications are updated too.
                            </p>
                            <div className="form-field">
                                <label className="form-label" htmlFor="idc-name">Name</label>
                                <input id="idc-name" className="form-input" value={changes.name} maxLength={100}
                                    onChange={(e) => setChanges((c) => ({ ...c, name: e.target.value }))} />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                <div className="form-field">
                                    <label className="form-label" htmlFor="idc-dob">Date of birth</label>
                                    <input id="idc-dob" type="date" className="form-input" value={changes.dateOfBirth}
                                        onChange={(e) => setChanges((c) => ({ ...c, dateOfBirth: e.target.value }))} />
                                </div>
                                <div className="form-field">
                                    <label className="form-label" htmlFor="idc-gender">Gender</label>
                                    <select id="idc-gender" className="form-input form-select" value={changes.gender}
                                        onChange={(e) => setChanges((c) => ({ ...c, gender: e.target.value }))}>
                                        <option value="Male">Male</option>
                                        <option value="Female">Female</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                            </div>
                            <div className="form-field">
                                <label className="form-label" htmlFor="idc-address">Address</label>
                                <textarea id="idc-address" className="form-input form-textarea" rows={2} maxLength={500} value={changes.address}
                                    onChange={(e) => setChanges((c) => ({ ...c, address: e.target.value }))} />
                            </div>
                        </>
                    )}
                    {mode === 'revoke' && (
                        <p style={{ fontSize: '12px', color: 'var(--color-slate-500)', margin: 0 }}>
                            The applicant&apos;s details are unlocked and the stored photograph is deleted. They can verify again with a fresh UIDAI file.
                        </p>
                    )}
                    <div className="form-field">
                        <label className="form-label" htmlFor="idc-reason">Reason (kept in the audit trail)</label>
                        <textarea id="idc-reason" className="form-input form-textarea" rows={2} maxLength={500} value={reason}
                            onChange={(e) => setReason(e.target.value)} placeholder="At least 10 characters" />
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                        <button type="submit" className={`btn btn-sm ${mode === 'revoke' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
                            {busy ? 'Saving…' : mode === 'correct' ? 'Save correction' : mode === 'reject' ? 'Reject request' : 'Revoke verification'}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode(null)} disabled={busy}>Cancel</button>
                    </div>
                </form>
            )}

            {data.history?.length > 0 && (
                <div style={{ marginTop: '12px' }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
                        <History size={13} aria-hidden="true" /> Audit trail ({data.history.length})
                    </button>
                    {showHistory && (
                        <ol style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {[...data.history].reverse().map((h, i) => (
                                <li key={i} className="card-inset" style={{ fontSize: '12.5px', padding: '8px 12px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                                        <strong>{ACTION_LABELS[h.action] || h.action}</strong>
                                        <span style={{ color: 'var(--color-slate-400)' }}>{new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {h.byRole === 'ADMIN' ? 'Admin' : 'Applicant'}</span>
                                    </div>
                                    {h.reason && <div style={{ color: 'var(--color-slate-600)' }}>{h.reason}</div>}
                                    {h.changes?.map((c) => (
                                        <div key={c.field} style={{ color: 'var(--color-slate-500)' }}>
                                            {FIELD_LABELS[c.field] || c.field}: <s>{c.from || '—'}</s> → {c.to || '—'}
                                        </div>
                                    ))}
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}
        </div>
    )
}

export default ApplicantIdentityPanel

import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { applicationService } from '../../services/apiServices'
import DashboardLayout from '../../layouts/DashboardLayout'
import { Clock, User, Stethoscope, CheckCircle, XCircle, AlertCircle, FileQuestion, Upload, FileText, History, ShieldAlert, Calendar, RefreshCw } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { getAssessmentState } from '../../utils/assessmentUtils'

const STATUS_META = {
    SUBMITTED: { label: 'Application Submitted', icon: '○', done: true },
    UNDER_REVIEW: { label: 'Under Medical Review', icon: '◐', done: true },
    DOCTOR_ASSIGNED: { label: 'Doctor Assigned', icon: '◑', done: true },
    ASSESSMENT_SCHEDULED: { label: 'Assessment Scheduled', icon: '◑', done: true },
    EVALUATION_SUBMITTED: { label: 'Medical Evaluation Submitted', icon: '◕', done: true },
    ASSESSMENT_COMPLETED: { label: 'Doctor Approved', icon: '◕', done: true },
    DOCTOR_APPROVED: { label: 'Doctor Approved', icon: '◕', done: true },
    DOCUMENTS_REQUESTED: { label: 'Additional Documents Requested', icon: '?', done: false },
    DOCTOR_REJECTED: { label: 'Doctor Rejected (Under Authority Review)', icon: '✕', done: false },
    SECONDARY_REVIEW: { label: 'Under Secondary Review', icon: '◐', done: true },
    APPROVED: { label: 'Application Approved', icon: '●', done: true },
    REJECTED: { label: 'Application Rejected', icon: '✕', done: true },
}

const ALL_STEPS = [
    'SUBMITTED', 'UNDER_REVIEW', 'DOCTOR_ASSIGNED',
    'ASSESSMENT_SCHEDULED', 'EVALUATION_SUBMITTED', 'DOCTOR_APPROVED', 'APPROVED',
]

const ApplicationDetail = () => {
    const { id } = useParams()
    const [searchParams] = useSearchParams()
    const [app, setApp] = useState(null)
    const [loading, setLoading] = useState(true)

    // Document resubmission state
    const [resubmitFiles, setResubmitFiles] = useState([])
    const [resubmitLoading, setResubmitLoading] = useState(false)

    // Reschedule request state
    const [rescheduleMode, setRescheduleMode] = useState(searchParams.get('reschedule') === '1')
    const [rescheduleReason, setRescheduleReason] = useState('')
    const [rescheduleLoading, setRescheduleLoading] = useState(false)

    useEffect(() => {
        applicationService.getById(id)
            .then((res) => setApp(res.data.data))
            .catch(console.error)
            .finally(() => setLoading(false))
    }, [id])

    const handleFileChange = (e) => {
        setResubmitFiles(Array.from(e.target.files))
    }

    const handleResubmit = async (e) => {
        e.preventDefault()
        if (resubmitFiles.length === 0) {
            toast.error('Please select at least one file to upload')
            return
        }

        setResubmitLoading(true)
        const formData = new FormData()
        resubmitFiles.forEach((file) => {
            formData.append('documents', file)
        })

        try {
            const res = await applicationService.resubmitDocuments(id, formData)
            setApp(res.data.data)
            toast.success('Documents resubmitted successfully. Case routed back to doctor.')
            setResubmitFiles([])
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to resubmit documents')
        } finally {
            setResubmitLoading(false)
        }
    }

    const handleRequestReschedule = async () => {
        if (!rescheduleReason.trim()) {
            toast.error('Please enter a reason for rescheduling')
            return
        }
        setRescheduleLoading(true)
        try {
            const res = await applicationService.requestReschedule(id, { reason: rescheduleReason.trim() })
            setApp(res.data.data)
            toast.success(res.data.message || 'Reschedule request sent to Medical Authority')
            setRescheduleMode(false)
            setRescheduleReason('')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to send reschedule request')
        } finally {
            setRescheduleLoading(false)
        }
    }

    if (loading) return (
        <DashboardLayout pageTitle="Application Detail">
            <div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}>
                <div className="spinner" />
            </div>
        </DashboardLayout>
    )

    if (!app) return (
        <DashboardLayout pageTitle="Application Detail">
            <div className="alert alert-danger">Application not found</div>
        </DashboardLayout>
    )

    const currentIdx = app.status === 'DOCUMENTS_REQUESTED' ? 2 : ALL_STEPS.indexOf(app.status)
    const isRejected = ['REJECTED', 'DOCTOR_REJECTED'].includes(app.status)
    const isDocsRequested = app.status === 'DOCUMENTS_REQUESTED'
    const latestRevision = app.documentRevisions?.length > 0 ? app.documentRevisions[app.documentRevisions.length - 1] : null

    return (
        <DashboardLayout
            pageTitle="Application Detail"
            pageSubtitle={`Ref: ${app._id?.slice(-8).toUpperCase()}`}
        >
            <div style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {/* Status banner */}
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="card"
                    style={{
                        background: isDocsRequested ? 'var(--color-amber-50)' : isRejected ? '#fef2f2' : app.status === 'APPROVED' ? 'var(--color-green-50)' : 'var(--surface-secondary)',
                        borderColor: isDocsRequested ? 'var(--color-amber-200)' : isRejected ? '#fecaca' : app.status === 'APPROVED' ? 'var(--color-green-200)' : 'var(--border-color)',
                        display: 'flex', alignItems: 'center', gap: '16px',
                    }}
                >
                    <div style={{
                        width: '48px', height: '48px', borderRadius: '50%', flexShrink: 0,
                        background: isDocsRequested ? 'var(--color-amber-100)' : isRejected ? '#fee2e2' : app.status === 'APPROVED' ? 'var(--color-green-100)' : 'var(--color-ivory-dark)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                        {app.status === 'APPROVED' ? <CheckCircle size={24} color="var(--color-green-700)" /> :
                            isDocsRequested ? <FileQuestion size={24} color="var(--color-amber-700)" /> :
                                isRejected ? <XCircle size={24} color="var(--color-danger)" /> :
                                    <Clock size={24} color="var(--color-slate-400)" />}
                    </div>
                    <div style={{ flex: 1 }}>
                        <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 600, fontSize: '1.0625rem', marginBottom: '4px' }}>
                            {STATUS_META[app.status]?.label || app.status?.replace(/_/g, ' ')}
                        </div>
                        {isDocsRequested && latestRevision && (
                            <div style={{ fontSize: '13px', color: 'var(--color-amber-900)', fontWeight: 500 }}>
                                Doctor Remarks: "{latestRevision.doctorRemarks}"
                            </div>
                        )}
                        {app.adminRemarks && !isDocsRequested && (
                            <div style={{ fontSize: '13px', color: 'var(--color-slate-500)' }}>{app.adminRemarks}</div>
                        )}
                    </div>
                </motion.div>

                {/* Assessment Schedule / Completion Details Card */}
                {app.assessmentDate && (() => {
                    const { isLive, isPassed, isCompleted: isEvaluationDone } = getAssessmentState(app);
                    const isAssessmentLive = !isEvaluationDone && app.status === 'ASSESSMENT_SCHEDULED' && isLive;
                    const isAssessmentPassed = !isEvaluationDone && app.status === 'ASSESSMENT_SCHEDULED' && isPassed;
                    const canRequestReschedule = isAssessmentLive || isAssessmentPassed;

                    const cardBg = isAssessmentPassed
                        ? 'linear-gradient(135deg, var(--color-amber-50), #ffffff)'
                        : isAssessmentLive
                            ? 'linear-gradient(135deg, #eff6ff, #ffffff)'
                            : 'linear-gradient(135deg, var(--color-green-50), #ffffff)';
                    const cardBorder = isAssessmentPassed ? 'var(--color-amber-200)' : isAssessmentLive ? '#bfdbfe' : 'var(--color-green-200)';
                    const cardAccent = isAssessmentPassed ? 'var(--color-amber-600)' : isAssessmentLive ? '#2563eb' : 'var(--color-green-600)';
                    const titleColor = isAssessmentPassed ? 'var(--color-amber-900)' : isAssessmentLive ? '#1e3a8a' : 'var(--color-green-900)';
                    const subColor = isAssessmentPassed ? 'var(--color-amber-800)' : isAssessmentLive ? '#1e40af' : 'var(--color-green-800)';
                    const boxBorder = isAssessmentPassed ? 'var(--color-amber-200)' : isAssessmentLive ? '#bfdbfe' : 'var(--color-green-200)';

                    return (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="card"
                            style={{
                                background: cardBg,
                                borderColor: cardBorder,
                                borderLeft: `4px solid ${cardAccent}`,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '10px', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    {isEvaluationDone ? (
                                        <CheckCircle size={20} color="var(--color-green-700)" />
                                    ) : (
                                        <Calendar size={20} color={isAssessmentPassed ? 'var(--color-amber-700)' : isAssessmentLive ? '#1d4ed8' : 'var(--color-green-700)'} />
                                    )}
                                    <h3 style={{ fontSize: '15px', fontWeight: 700, color: titleColor, margin: 0 }}>
                                        {isEvaluationDone
                                            ? 'Physical Assessment Completed'
                                            : isAssessmentPassed
                                                ? 'Assessment Passed / Unattended'
                                                : isAssessmentLive
                                                    ? 'Assessment is Live — Please Attend'
                                                    : 'Physical Assessment Appointment Scheduled'}
                                    </h3>
                                </div>
                                {isEvaluationDone ? (
                                    <span className="badge badge-completed" style={{ fontSize: '11.5px', padding: '3px 10px', fontWeight: 700 }}>
                                        Completed
                                    </span>
                                ) : isAssessmentPassed ? (
                                    <span style={{
                                        fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em',
                                        padding: '3px 10px', borderRadius: '999px',
                                        background: 'var(--color-amber-600)', color: 'white',
                                    }}>
                                        Passed / Unattended
                                    </span>
                                ) : isAssessmentLive ? (
                                    <span style={{
                                        fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em',
                                        padding: '3px 10px', borderRadius: '999px',
                                        background: '#2563eb', color: 'white',
                                    }}>
                                        Live Now
                                    </span>
                                ) : null}
                            </div>
                            <p style={{ fontSize: '13px', color: subColor, margin: '0 0 14px 0', lineHeight: 1.5 }}>
                                {isEvaluationDone
                                    ? `Your physical assessment has been completed by Dr. ${app.assignedDoctor?.name || 'the medical officer'} and the medical evaluation form has been submitted for final certificate approval.`
                                    : isAssessmentPassed
                                        ? 'Your scheduled physical assessment window has passed without a completed evaluation. Please request a reschedule below so the Medical Authority can assign a new slot.'
                                        : isAssessmentLive
                                            ? 'Your physical assessment session has started. Please attend at the assessment center with your original documents, or request a reschedule below if you cannot attend.'
                                            : 'Your physical assessment appointment has been scheduled by the Medical Authority. Please appear at the assessment center on time with your original documents.'
                                }
                            </p>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                                <div style={{ background: 'white', padding: '12px 14px', borderRadius: '8px', border: `1px solid ${boxBorder}` }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-slate-400)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        {isEvaluationDone ? 'Assessment Date' : 'Scheduled Date'}
                                    </div>
                                    <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-slate-900)', marginTop: '4px' }}>
                                        📅 {new Date(app.assessmentDate).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                                    </div>
                                </div>

                                <div style={{ background: 'white', padding: '12px 14px', borderRadius: '8px', border: `1px solid ${boxBorder}` }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-slate-400)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        Time Slot
                                    </div>
                                    <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-slate-900)', marginTop: '4px' }}>
                                        ⏰ {app.assessmentTimeSlot || new Date(app.assessmentDate).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                </div>

                                {app.assignedDoctor && (
                                    <div style={{ background: 'white', padding: '12px 14px', borderRadius: '8px', border: `1px solid ${boxBorder}` }}>
                                        <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-slate-400)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                            Evaluating Doctor
                                        </div>
                                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-slate-900)', marginTop: '4px' }}>
                                            👨‍⚕️ Dr. {app.assignedDoctor.name || 'Medical Officer'}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Request Reschedule Option when assessment is live or passed/unattended */}
                            {canRequestReschedule && (
                                <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: `1px solid ${boxBorder}` }}>
                                    {app.rescheduleRequest?.requested ? (
                                        <div style={{
                                            padding: '10px 12px', borderRadius: '8px',
                                            background: 'var(--color-amber-50)', border: '1px solid var(--color-amber-200)',
                                            fontSize: '13px', color: 'var(--color-amber-900)',
                                        }}>
                                            <strong>Reschedule Requested:</strong> Waiting for Medical Authority to assign a new assessment date.
                                            {app.rescheduleRequest.reason && (
                                                <div style={{ marginTop: '4px', fontStyle: 'italic', color: 'var(--color-amber-800)' }}>
                                                    Reason: "{app.rescheduleRequest.reason}"
                                                </div>
                                            )}
                                        </div>
                                    ) : rescheduleMode ? (
                                        <div style={{ padding: '12px', borderRadius: '8px', background: 'white', border: '1px solid var(--border-color)' }}>
                                            <label className="form-label" style={{ fontSize: '12px', marginBottom: '6px' }}>
                                                Reason for Rescheduling *
                                            </label>
                                            <textarea
                                                className="form-input form-textarea"
                                                rows={2}
                                                placeholder="Please explain why you need to reschedule your assessment..."
                                                value={rescheduleReason}
                                                onChange={(e) => setRescheduleReason(e.target.value)}
                                                style={{ marginBottom: '10px', fontSize: '13px' }}
                                            />
                                            <div style={{ display: 'flex', gap: '8px' }}>
                                                <button
                                                    type="button"
                                                    className="btn btn-secondary btn-sm"
                                                    onClick={() => { setRescheduleMode(false); setRescheduleReason('') }}
                                                    disabled={rescheduleLoading}
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-primary btn-sm"
                                                    onClick={handleRequestReschedule}
                                                    disabled={rescheduleLoading || !rescheduleReason.trim()}
                                                    style={{ flex: 1, justifyContent: 'center' }}
                                                >
                                                    {rescheduleLoading ? <span className="spinner spinner-sm" /> : 'Send Reschedule Request'}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '12.5px', color: subColor }}>
                                                {isAssessmentPassed ? 'Missed this session? Request a new assessment slot.' : 'Unable to attend this session?'}
                                            </span>
                                            <button
                                                type="button"
                                                className="btn btn-secondary btn-sm"
                                                onClick={() => setRescheduleMode(true)}
                                            >
                                                <RefreshCw size={13} /> Request Reschedule
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </motion.div>
                    );
                })()}

                {/* Resubmit Documents Panel (if status === DOCUMENTS_REQUESTED) */}
                {isDocsRequested && (
                    <div className="card" style={{ border: '2px solid var(--color-amber-300)', background: 'white' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                            <Upload size={20} color="var(--color-amber-700)" />
                            <h3 style={{ fontSize: '1rem', color: 'var(--color-amber-900)' }}>
                                Upload Requested Documents
                            </h3>
                        </div>
                        <p style={{ fontSize: '13.5px', color: 'var(--color-slate-600)', marginBottom: '16px', lineHeight: 1.5 }}>
                            The evaluating doctor has requested additional documents for your application.<br />
                            <strong>Doctor's Instructions:</strong> <em>"{latestRevision?.doctorRemarks}"</em>
                        </p>

                        <form onSubmit={handleResubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{
                                border: '2px dashed var(--color-amber-300)',
                                borderRadius: '8px',
                                padding: '20px',
                                textAlign: 'center',
                                background: 'var(--color-amber-50)',
                                cursor: 'pointer',
                            }}
                            onClick={() => document.getElementById('resubmit-upload').click()}
                            >
                                <input
                                    id="resubmit-upload"
                                    type="file"
                                    multiple
                                    onChange={handleFileChange}
                                    style={{ display: 'none' }}
                                    accept=".pdf,image/*"
                                />
                                <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-amber-900)' }}>
                                    {resubmitFiles.length > 0 ? `${resubmitFiles.length} file(s) selected` : 'Click to select additional documents'}
                                </div>
                                <div style={{ fontSize: '12px', color: 'var(--color-amber-700)', marginTop: '4px' }}>
                                    PDF, PNG, or JPG up to 5MB
                                </div>
                            </div>

                            {resubmitFiles.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {resubmitFiles.map((f, i) => (
                                        <div key={i} className="card-inset" style={{ padding: '8px 12px', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <FileText size={14} color="var(--color-amber-700)" />
                                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <button
                                type="submit"
                                className="btn btn-primary"
                                disabled={resubmitLoading || resubmitFiles.length === 0}
                                style={{ justifyContent: 'center', background: 'var(--color-amber-700)', borderColor: 'var(--color-amber-800)' }}
                            >
                                {resubmitLoading ? <span className="spinner spinner-sm" /> : 'Submit Requested Documents'}
                            </button>
                        </form>
                    </div>
                )}

                {/* Timeline */}
                <div className="card">
                    <h3 style={{ fontSize: '1rem', marginBottom: '20px' }}>Application Timeline</h3>
                    <div className="timeline">
                        {ALL_STEPS.map((s, i) => {
                            const isPast = i < currentIdx || (s === app.status && !isRejected)
                            const histEntry = app.statusHistory?.find((h) => h.status === s)
                            return (
                                <div key={s} className="timeline-item">
                                    <div className={`timeline-dot ${isPast ? 'active' : ''}`} />
                                    <div>
                                        <div style={{ fontSize: '13.5px', fontWeight: 600, color: isPast ? 'var(--color-slate-800)' : 'var(--color-slate-300)' }}>
                                            {STATUS_META[s]?.label}
                                        </div>
                                        {histEntry && (
                                            <div style={{ fontSize: '12px', color: 'var(--color-slate-400)', marginTop: '2px' }}>
                                                {new Date(histEntry.changedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                {histEntry.remarks && ` — ${histEntry.remarks}`}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                        {isRejected && (
                            <div className="timeline-item">
                                <div className="timeline-dot" style={{ background: 'var(--color-danger)', borderColor: 'var(--color-danger)' }} />
                                <div>
                                    <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-danger)' }}>Application Rejected</div>
                                    {app.adminRemarks && <div style={{ fontSize: '12px', color: 'var(--color-slate-400)', marginTop: '2px' }}>{app.adminRemarks}</div>}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Document Revision History for Applicant */}
                {app.documentRevisions?.length > 0 && (
                    <div className="card">
                        <h3 style={{ fontSize: '1rem', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <History size={16} color="var(--color-slate-500)" />
                            Document Request History
                        </h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {app.documentRevisions.map((rev) => (
                                <div key={rev.revisionNumber} className="card-inset" style={{ padding: '12px 14px', borderRadius: '8px' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '4px' }}>
                                        Revision #{rev.revisionNumber} — Requested on {new Date(rev.requestedAt).toLocaleDateString('en-IN')}
                                    </div>
                                    <div style={{ fontSize: '13px', color: 'var(--color-slate-600)', fontStyle: 'italic', marginBottom: '6px' }}>
                                        "{rev.doctorRemarks}"
                                    </div>
                                    <div style={{ fontSize: '11px', fontWeight: 600, color: rev.resubmittedAt ? 'var(--color-green-700)' : 'var(--color-amber-700)' }}>
                                        {rev.resubmittedAt ? `Resubmitted on ${new Date(rev.resubmittedAt).toLocaleDateString('en-IN')}` : 'Pending your upload'}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Details */}
                <div className="card">
                    <h3 style={{ fontSize: '1rem', marginBottom: '16px' }}>Application Details</h3>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <tbody>
                            {[
                                { label: 'Disability Type', value: app.disabilityType },
                                { label: 'Nature', value: app.congenitalOrAcquired },
                                { label: 'Description', value: app.disabilityDescription },
                                { label: 'Assigned Doctor', value: app.assignedDoctor ? `Dr. ${app.assignedDoctor.name} — ${app.assignedDoctor.specialization}` : 'Pending' },
                                { label: 'Assessment Date', value: app.assessmentDate ? new Date(app.assessmentDate).toLocaleDateString('en-IN') : 'Not scheduled' },
                                { label: 'Uploaded Documents', value: `${app.documents?.length || 0} file(s)` },
                            ].map(({ label, value }) => (
                                <tr key={label}>
                                    <td style={{ padding: '10px 0', borderBottom: '1px solid var(--border-light)', width: '140px', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-400)', verticalAlign: 'top', paddingTop: '12px' }}>
                                        {label}
                                    </td>
                                    <td style={{ padding: '10px 0 10px 12px', borderBottom: '1px solid var(--border-light)', fontSize: '14px', color: 'var(--color-slate-700)' }}>
                                        {value || '—'}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Doctor evaluation result */}
                {app.doctorEvaluation?.disabilityPercentage && (
                    <div className="card" style={{ background: 'var(--color-green-50)', borderColor: 'var(--color-green-200)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                            <Stethoscope size={18} color="var(--color-green-700)" />
                            <h3 style={{ fontSize: '1rem', color: 'var(--color-green-800)' }}>Doctor Evaluation</h3>
                        </div>
                        <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
                            <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-green-600)', marginBottom: '4px' }}>Disability Type</div>
                                <div style={{ fontWeight: 600 }}>{app.doctorEvaluation.disabilityType}</div>
                            </div>
                            <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-green-600)', marginBottom: '4px' }}>Disability Percentage</div>
                                <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-green-800)' }}>
                                    {app.doctorEvaluation.disabilityPercentage}%
                                </div>
                            </div>
                        </div>
                        {app.doctorEvaluation.notes && (
                            <p style={{ marginTop: '12px', fontSize: '13px', color: 'var(--color-green-700)', fontStyle: 'italic' }}>
                                "{app.doctorEvaluation.notes}"
                            </p>
                        )}
                    </div>
                )}
            </div>
        </DashboardLayout>
    )
}

export default ApplicationDetail

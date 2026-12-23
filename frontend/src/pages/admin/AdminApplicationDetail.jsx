import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { applicationService, certificateService } from '../../services/apiServices'
import api from '../../utils/api'
import DashboardLayout from '../../layouts/DashboardLayout'
import ApplicantIdentityPanel from '../../components/ApplicantIdentityPanel'
import { CheckCircle, XCircle, Stethoscope, Calendar, User, AlertCircle, Award, ShieldAlert, RefreshCw, FileQuestion, History, Clock, Sun, Sunset, Check, FileText, Eye, Download } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { getAssessmentState } from '../../utils/assessmentUtils'
import { openProtectedFile, downloadProtectedFile, applicationDocumentPath, evaluationEvidencePath } from '../../utils/fileAccess'

const BADGE_MAP = {
    SUBMITTED: 'badge-submitted', UNDER_REVIEW: 'badge-review',
    DOCTOR_ASSIGNED: 'badge-assigned', ASSESSMENT_SCHEDULED: 'badge-scheduled',
    ASSESSMENT_COMPLETED: 'badge-approved', DOCTOR_APPROVED: 'badge-approved',
    DOCUMENTS_REQUESTED: 'badge-scheduled', DOCTOR_REJECTED: 'badge-rejected',
    SECONDARY_REVIEW: 'badge-assigned', APPROVED: 'badge-approved', REJECTED: 'badge-rejected',
}

const TIME_SLOTS = [
    { id: '09:00', label: '09:00 AM - 10:00 AM', period: 'Morning', hour: 9 },
    { id: '10:00', label: '10:00 AM - 11:00 AM', period: 'Morning', hour: 10 },
    { id: '11:00', label: '11:00 AM - 12:00 PM', period: 'Morning', hour: 11 },
    { id: '12:00', label: '12:00 PM - 01:00 PM', period: 'Afternoon', hour: 12 },
    { id: '14:00', label: '02:00 PM - 03:00 PM', period: 'Afternoon', hour: 14 },
    { id: '15:00', label: '03:00 PM - 04:00 PM', period: 'Afternoon', hour: 15 },
    { id: '16:00', label: '04:00 PM - 05:00 PM', period: 'Afternoon', hour: 16 },
]

const getFormattedDateStr = (dateObj) => {
    const year = dateObj.getFullYear()
    const month = String(dateObj.getMonth() + 1).padStart(2, '0')
    const day = String(dateObj.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

const getTodayStr = () => getFormattedDateStr(new Date())
const getTomorrowStr = () => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return getFormattedDateStr(d)
}
const getInTwoDaysStr = () => {
    const d = new Date()
    d.setDate(d.getDate() + 2)
    return getFormattedDateStr(d)
}

const AdminApplicationDetail = () => {
    const { id } = useParams()
    const navigate = useNavigate()
    const [app, setApp] = useState(null)
    const [doctors, setDoctors] = useState([])
    const [loading, setLoading] = useState(true)
    const [actionLoading, setActionLoading] = useState('')

    // Form inputs
    const [selectedDoctor, setSelectedDoctor] = useState('')
    const [remarks, setRemarks] = useState('')
    const [certLoading, setCertLoading] = useState(false)
    const [certificates, setCertificates] = useState([])
    const [reissueReason, setReissueReason] = useState('')

    // Interactive Assessment Scheduling Inputs
    const todayStr = getTodayStr()
    const [scheduleDate, setScheduleDate] = useState(getTomorrowStr())
    const [selectedSlot, setSelectedSlot] = useState(TIME_SLOTS[1])

    // Override inputs
    const [overrideDoctor, setOverrideDoctor] = useState('')
    const [overrideRemarks, setOverrideRemarks] = useState('')

    // Administrative doctor reassignment inputs
    const [reassignDoctorId, setReassignDoctorId] = useState('')
    const [reassignReason, setReassignReason] = useState('')

    useEffect(() => {
        Promise.all([
            applicationService.getById(id),
            api.get('/auth/doctors'),
        ]).then(([appRes, doctorRes]) => {
            setApp(appRes.data.data)
            setDoctors(doctorRes.data.data || [])
        }).catch(console.error).finally(() => setLoading(false))
    }, [id])

    const refresh = async () => {
        const res = await applicationService.getById(id)
        setApp(res.data.data)
    }

    // Certificate records for this application (latest first) — only relevant once approved
    const loadCertificates = () => certificateService.getForApplication(id)
        .then((res) => setCertificates(res.data.data || []))
        .catch(() => setCertificates([]))

    useEffect(() => {
        if (app?.status === 'APPROVED') loadCertificates()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [app?.status, id])

    const action = async (fn, label) => {
        setActionLoading(label)
        try {
            await fn()
            await refresh()
            toast.success(`${label} successful`)
        } catch (err) {
            toast.error(err.response?.data?.message || `${label} failed`)
        } finally {
            setActionLoading('')
        }
    }

    const handleReview = () => action(() => applicationService.review(id, { remarks }), 'Review started')
    const handleAssignDoctor = () => {
        if (!selectedDoctor) { toast.error('Select a doctor'); return }
        action(() => applicationService.assignDoctor(id, { doctorId: selectedDoctor }), 'Doctor assigned')
    }

    const handleSchedule = () => {
        if (!scheduleDate) { toast.error('Select an assessment date'); return }
        if (!selectedSlot) { toast.error('Select a time slot'); return }

        // Construct date object
        const [year, month, day] = scheduleDate.split('-').map(Number)
        const [slotHour, slotMin] = selectedSlot.id.split(':').map(Number)
        const chosenDateTime = new Date(year, month - 1, day, slotHour, slotMin)

        // Strict past date/time check
        if (chosenDateTime.getTime() < Date.now()) {
            toast.error('Selected assessment date and time slot cannot be in the past')
            return
        }

        // Send absolute UTC instants for both ends of the 1-hour slot, so the
        // server never has to interpret the slot label in its own timezone.
        const slotEnd = new Date(chosenDateTime.getTime() + 60 * 60 * 1000)
        action(() => applicationService.schedule(id, {
            assessmentDate: chosenDateTime.toISOString(),
            assessmentEndAt: slotEnd.toISOString(),
            assessmentTimeSlot: selectedSlot.label,
        }), 'Assessment scheduled')
    }

    const handleAddRemarks = () => {
        if (!remarks || !remarks.trim()) { toast.error('Please enter remarks before saving'); return }
        action(() => applicationService.addRemarks(id, { remarks: remarks.trim() }), 'Add remarks')
    }
    const handleApprove = () => action(() => applicationService.approve(id, { remarks }), 'Application approved')
    const handleReject = () => {
        if (!remarks) { toast.error('Please provide rejection remarks'); return }
        action(() => applicationService.reject(id, { remarks }), 'Application rejected')
    }

    // Medical Authority Override Actions
    const handleAcceptDoctorRejection = () => {
        action(() => applicationService.acceptRejection(id, { remarks: remarks || 'Doctor rejection accepted by Medical Authority' }), 'Doctor rejection accepted')
    }
    const handleReassignDoctor = () => {
        if (!reassignDoctorId) { toast.error('Select the new doctor'); return }
        if (!reassignReason.trim()) { toast.error('A reason is required to reassign'); return }
        action(async () => {
            await applicationService.reassignDoctor(id, { doctorId: reassignDoctorId, remarks: reassignReason.trim() })
            setReassignDoctorId('')
            setReassignReason('')
        }, 'Doctor reassigned')
    }
    const handleOverrideReassign = () => {
        if (!overrideDoctor) { toast.error('Select a secondary doctor'); return }
        if (!overrideRemarks.trim()) { toast.error('Mandatory remarks required for override'); return }
        action(() => applicationService.overrideReassign(id, { doctorId: overrideDoctor, remarks: overrideRemarks.trim() }), 'Medical Authority Override')
    }

    const handleGenerateCert = async () => {
        const isReissue = latestCert?.status === 'revoked'
        if (isReissue && !reissueReason.trim()) { toast.error('A reason is required to re-issue'); return }
        setCertLoading(true)
        try {
            const res = await certificateService.generate(id, isReissue ? { reason: reissueReason.trim() } : {})
            if (res.status === 202) {
                // Transaction broadcast but not yet confirmed — the admin retries to finalise
                toast(res.data?.message || 'Certificate transaction pending. Retry in a minute.', { icon: '⏳', duration: 6000 })
            } else {
                toast.success(res.data?.message || 'Certificate generated successfully')
            }
            setReissueReason('')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Certificate generation failed')
        } finally {
            setCertLoading(false)
            loadCertificates()
        }
    }

    if (loading) return <DashboardLayout pageTitle="Application Review"><div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}><div className="spinner" /></div></DashboardLayout>
    if (!app) return <DashboardLayout pageTitle="Application Review"><div className="alert alert-danger">Application not found</div></DashboardLayout>

    const isRejected = app.status === 'REJECTED'
    const isDoctorRejected = app.status === 'DOCTOR_REJECTED'
    const isApproved = app.status === 'APPROVED'
    const isDoctorApproved = ['DOCTOR_APPROVED', 'EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED'].includes(app.status)
    const isSecondaryReview = app.isSecondaryReview || app.status === 'SECONDARY_REVIEW'
    const isDocsRequested = app.status === 'DOCUMENTS_REQUESTED'

    const isReceivedStage = ['SUBMITTED', 'UNDER_REVIEW'].includes(app.status)
    const isDocApprovedByDoctor = app.documentsApprovedByDoctor === true
    const isAssignedDoctorStage = ['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW'].includes(app.status)
    const assessmentState = getAssessmentState(app)
    const isAssessmentPassed = app.status === 'ASSESSMENT_SCHEDULED' && assessmentState.isPassed
    const isRescheduleRequested = app.status === 'ASSESSMENT_SCHEDULED' && app.rescheduleRequest?.requested === true

    const canReview = app.status === 'SUBMITTED'
    const canAssign = isReceivedStage
    const canSchedule = (isAssignedDoctorStage && isDocApprovedByDoctor) || isRescheduleRequested || isAssessmentPassed
    const canApprove = isDoctorApproved
    const canReject = (isReceivedStage && !app.assignedDoctor) || isDoctorApproved
    const canGenCert = isApproved
    const latestCert = certificates[0] || null
    const evaluation = app.doctorEvaluation
    const BENCHMARK = 40
    const isBelowBenchmark = evaluation?.disabilityPercentage != null && evaluation.disabilityPercentage < BENCHMARK

    // Current time helper to disable past time slots if today is selected
    const currentHour = new Date().getHours()
    const isTodaySelected = scheduleDate === todayStr

    // Only active doctors can receive cases
    const activeDoctors = doctors.filter((d) => d.isActive !== false)

    // Filter available doctors for override / reassignment — exclude current and previously rejecting doctors
    const availableOverrideDoctors = activeDoctors.filter((d) => {
        const assignedId = app.assignedDoctor?._id || app.assignedDoctor
        const prevDocIds = (app.previousDoctors || []).map((pd) => pd.doctor?._id || pd.doctor)
        return d._id !== assignedId && !prevDocIds.includes(d._id)
    })

    // Admin can swap the doctor while the case is still with the doctor (W-1)
    const canReassignDoctor = ['DOCTOR_ASSIGNED', 'DOCUMENTS_REQUESTED', 'SECONDARY_REVIEW', 'ASSESSMENT_SCHEDULED'].includes(app.status)
    const assignedDoctorRecord = doctors.find((d) => d._id === (app.assignedDoctor?._id || app.assignedDoctor))
    const isAssignedDoctorInactive = Boolean(app.assignedDoctor) && (!assignedDoctorRecord || assignedDoctorRecord.isActive === false)

    return (
        <DashboardLayout pageTitle="Application Review" pageSubtitle={`Ref: ${app._id?.slice(-8).toUpperCase()}`}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '24px', alignItems: 'flex-start' }}>
                {/* Left — application info */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

                    {/* Secondary Review Indicator */}
                    {isSecondaryReview && (
                        <div className="card" style={{ background: 'var(--color-blue-50)', borderColor: 'var(--color-blue-200)', borderLeft: '4px solid var(--color-blue-600)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                                <ShieldAlert size={18} color="var(--color-blue-700)" />
                                <h3 style={{ fontSize: '14px', color: 'var(--color-blue-900)' }}>Secondary Medical Review Active</h3>
                            </div>
                            <p style={{ fontSize: '12.5px', color: 'var(--color-blue-800)', margin: 0 }}>
                                Medical Authority override exercised. Application reassigned to <strong>Dr. {app.assignedDoctor?.name}</strong> for secondary evaluation.
                            </p>
                        </div>
                    )}

                    {/* Header */}
                    <div className="card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                            <div>
                                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.25rem', marginBottom: '4px' }}>
                                    {app.applicantName}
                                </h2>
                                <p style={{ fontSize: '13px', color: 'var(--color-slate-400)' }}>
                                    {app.applicant?.email} · {app.applicant?.phone}
                                </p>
                                <span className={`badge ${app.applicant?.identityVerification?.status === 'VERIFIED' ? 'badge-approved' : 'badge-submitted'}`}
                                    style={{ fontSize: '10.5px', marginTop: '6px', display: 'inline-block' }}
                                    title={app.applicant?.identityVerification?.verifiedAt ? `Verified ${new Date(app.applicant.identityVerification.verifiedAt).toLocaleDateString('en-IN')}` : undefined}>
                                    {app.applicant?.identityVerification?.status === 'VERIFIED' ? 'Identity verified · Aadhaar Offline e-KYC' : 'Identity not verified (self-declared)'}
                                </span>
                            </div>
                            <span className={`badge ${BADGE_MAP[app.status]}`}>{app.status?.replace(/_/g, ' ')}</span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                            {[
                                { label: 'Disability Type', value: app.disabilityType },
                                { label: 'Nature', value: app.congenitalOrAcquired || '—' },
                                { label: 'Date of Birth', value: app.dateOfBirth ? new Date(app.dateOfBirth).toLocaleDateString('en-IN') : '—' },
                                { label: 'Gender', value: app.gender || '—' },
                                { label: 'Assigned Doctor', value: app.assignedDoctor ? `Dr. ${app.assignedDoctor.name}` : 'Pending' },
                                { label: 'Assessment Date', value: app.assessmentDate ? new Date(app.assessmentDate).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not Scheduled' },
                            ].map(({ label, value }) => (
                                <div key={label} className="card-inset" style={{ padding: '10px 14px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-400)', marginBottom: '2px' }}>{label}</div>
                                    <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-slate-800)' }}>{value}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Aadhaar e-KYC identity: photo, audit trail, correction / revocation */}
                    {app.applicant?._id && <ApplicantIdentityPanel userId={app.applicant._id} onChanged={refresh} />}

                    {/* Description */}
                    <div className="card">
                        <h3 style={{ fontSize: '14px', marginBottom: '10px' }}>Disability Description</h3>
                        <p style={{ fontSize: '14px', color: 'var(--color-slate-600)', lineHeight: 1.7 }}>{app.disabilityDescription}</p>
                    </div>

                    {/* Documents */}
                    {app.documents?.length > 0 && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '12px' }}>Applicant Documents ({app.documents.length})</h3>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {app.documents.map((doc, i) => (
                                    <div key={i} className="card-inset" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <span style={{ flex: 1, fontSize: '13px', fontWeight: 600, color: 'var(--color-slate-700)' }}>{doc.name}</span>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <button type="button" onClick={() => openProtectedFile(applicationDocumentPath(app._id, doc._id))} className="btn btn-ghost btn-sm" style={{ fontSize: '12px', padding: '4px 8px' }}>View</button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Document Revision History */}
                    {app.documentRevisions?.length > 0 && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <History size={16} color="var(--color-slate-500)" />
                                Document Request Revisions ({app.documentRevisions.length})
                            </h3>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {app.documentRevisions.map((rev) => (
                                    <div key={rev.revisionNumber} className="card-inset" style={{ padding: '12px 14px' }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '4px' }}>
                                            Revision #{rev.revisionNumber} — Requested on {new Date(rev.requestedAt).toLocaleDateString('en-IN')}
                                        </div>
                                        <div style={{ fontSize: '13px', color: 'var(--color-slate-600)', fontStyle: 'italic', marginBottom: '6px' }}>
                                            "{rev.doctorRemarks}"
                                        </div>
                                        <div style={{ fontSize: '11px', fontWeight: 600, color: rev.resubmittedAt ? 'var(--color-green-700)' : 'var(--color-amber-700)' }}>
                                            {rev.resubmittedAt ? `Resubmitted on ${new Date(rev.resubmittedAt).toLocaleDateString('en-IN')}` : 'Pending applicant upload'}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Doctor Evaluation */}
                    {!isRejected && (app.doctorEvaluation?.submittedAt || app.doctorEvaluation?.disabilityPercentage !== undefined) && (
                        <div className="card" style={{ background: 'var(--color-green-50)', borderColor: 'var(--color-green-200)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                                <Stethoscope size={16} color="var(--color-green-700)" />
                                <h3 style={{ fontSize: '14px', color: 'var(--color-green-800)' }}>Doctor Evaluation</h3>
                            </div>
                            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                                <div>
                                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-green-600)', marginBottom: '4px' }}>Type</div>
                                    <div style={{ fontWeight: 600 }}>{app.doctorEvaluation.disabilityType}</div>
                                </div>
                                <div>
                                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-green-600)', marginBottom: '4px' }}>Percentage</div>
                                    <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-green-800)' }}>
                                        {app.doctorEvaluation.disabilityPercentage}%
                                    </div>
                                </div>
                            </div>
                            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', marginTop: '10px', fontSize: '13px', color: 'var(--color-green-800)' }}>
                                <span><strong>Condition:</strong> {app.doctorEvaluation.conditionNature === 'TEMPORARY' ? 'Temporary / progressive' : 'Permanent'}</span>
                                {app.doctorEvaluation.conditionNature === 'TEMPORARY' && app.doctorEvaluation.reassessmentDate && (
                                    <span><strong>Re-assessment due:</strong> {new Date(app.doctorEvaluation.reassessmentDate).toLocaleDateString('en-IN')} (certificate valid until then)</span>
                                )}
                            </div>
                            {isBelowBenchmark && (
                                <div className="alert alert-warning" style={{ marginTop: '10px', fontSize: '12.5px' }}>
                                    <AlertCircle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
                                    <span><strong>Below benchmark disability ({BENCHMARK}%).</strong> A certificate can still be issued, but most RPwD schemes and reservations require at least {BENCHMARK}%.</span>
                                </div>
                            )}
                            {app.doctorEvaluation.notes && (
                                <p style={{ marginTop: '10px', fontSize: '13px', color: 'var(--color-green-700)', fontStyle: 'italic' }}>"{app.doctorEvaluation.notes}"</p>
                            )}
                            {app.doctorEvaluation.supportingDocuments?.length > 0 && (
                                <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--color-green-200)' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-green-700)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <FileText size={13} />
                                        Assessment Evidence Documents ({app.doctorEvaluation.supportingDocuments.length})
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        {app.doctorEvaluation.supportingDocuments.map((doc, i) => (
                                            <div key={doc._id || i} style={{
                                                display: 'flex', alignItems: 'center', gap: '10px',
                                                padding: '10px 12px', borderRadius: '8px',
                                                background: 'white', border: '1px solid var(--color-green-200)',
                                            }}>
                                                <FileText size={15} color="var(--color-green-700)" style={{ flexShrink: 0 }} />
                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-slate-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {doc.name}
                                                    </div>
                                                    {doc.type && (
                                                        <div style={{ fontSize: '10.5px', color: 'var(--color-slate-400)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                            {doc.type.replace(/_/g, ' ')}
                                                        </div>
                                                    )}
                                                </div>
                                                <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                                                    <button type="button" onClick={() => openProtectedFile(evaluationEvidencePath(app._id, doc._id))} className="btn btn-ghost btn-sm" style={{ fontSize: '12px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <Eye size={13} /> View
                                                    </button>
                                                    <button type="button" onClick={() => downloadProtectedFile(evaluationEvidencePath(app._id, doc._id), doc.name)} className="btn btn-ghost btn-sm" style={{ fontSize: '12px', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <Download size={13} /> Download
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Evaluations superseded by a Medical Authority override (W-10) */}
                    {app.evaluationHistory?.length > 0 && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <History size={16} color="var(--color-slate-500)" />
                                Earlier Evaluations ({app.evaluationHistory.length})
                            </h3>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {app.evaluationHistory.map((ev, i) => (
                                    <div key={ev._id || i} className="card-inset" style={{ padding: '12px 14px', fontSize: '13px' }}>
                                        <div style={{ fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '4px' }}>
                                            {ev.disabilityPercentage}% {ev.disabilityType}
                                            <span style={{ fontWeight: 400, color: 'var(--color-slate-400)' }}> · submitted {ev.submittedAt ? new Date(ev.submittedAt).toLocaleDateString('en-IN') : '—'}</span>
                                        </div>
                                        {ev.notes && <div style={{ fontStyle: 'italic', color: 'var(--color-slate-600)' }}>"{ev.notes}"</div>}
                                        <div style={{ fontSize: '11.5px', color: 'var(--color-slate-400)', marginTop: '4px' }}>{ev.archivedReason}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Right — actions panel */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                    {/* DOCTOR REJECTED — Medical Authority Override Card */}
                    {isDoctorRejected && (
                        <div className="card" style={{ background: '#fff5f5', borderColor: '#feb2b2', borderLeft: '4px solid var(--color-danger)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                                <XCircle size={20} color="var(--color-danger)" />
                                <h3 style={{ fontSize: '15px', color: 'var(--color-danger)' }}>Doctor Final Reject Escalation</h3>
                            </div>
                            <p style={{ fontSize: '13px', color: 'var(--color-slate-700)', lineHeight: 1.5, marginBottom: '12px' }}>
                                The assigned doctor rejected this application.<br />
                                <strong>Doctor Remarks:</strong> <em>"{app.doctorRejectionRemarks}"</em>
                            </p>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '12px', borderTop: '1px solid #fecaca' }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-slate-800)' }}>
                                    Medical Authority Action:
                                </div>

                                {/* Option 1: Accept Rejection */}
                                <button
                                    className="btn btn-danger"
                                    style={{ width: '100%', justifyContent: 'center' }}
                                    onClick={handleAcceptDoctorRejection}
                                    disabled={!!actionLoading}
                                >
                                    {actionLoading === 'Doctor rejection accepted' ? <span className="spinner spinner-sm" /> : 'Accept Doctor Rejection'}
                                </button>

                                {/* Option 2: Override & Reassign to Second Doctor */}
                                <div style={{ background: 'white', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0', marginTop: '4px' }}>
                                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <RefreshCw size={14} color="var(--color-blue-600)" /> Exercise Override & Reassign
                                    </div>

                                    {app.isOverrideApplied || app.overrideCount >= 1 ? (
                                        <div style={{ fontSize: '12px', color: 'var(--color-danger)', background: '#fff5f5', padding: '8px 10px', borderRadius: '4px' }}>
                                            <AlertCircle size={14} style={{ display: 'inline', marginRight: '4px' }} />
                                            Medical Authority override has already been exercised once for this application. Re-assignment is prohibited.
                                        </div>
                                    ) : (
                                        <>
                                            <div className="form-field" style={{ marginBottom: '10px' }}>
                                                <label className="form-label" style={{ fontSize: '11px' }}>Select Second Doctor *</label>
                                                <select className="form-input form-select" style={{ fontSize: '12.5px' }}
                                                    value={overrideDoctor} onChange={(e) => setOverrideDoctor(e.target.value)}>
                                                    <option value="">Select doctor for secondary review...</option>
                                                    {availableOverrideDoctors.map((d) => (
                                                        <option key={d._id} value={d._id}>Dr. {d.name} — {d.specialization}</option>
                                                    ))}
                                                </select>
                                                <span className="form-hint" style={{ fontSize: '10px' }}>Prevents re-selecting previous doctor</span>
                                            </div>

                                            <div className="form-field" style={{ marginBottom: '10px' }}>
                                                <label className="form-label" style={{ fontSize: '11px' }}>Override Justification / Remarks *</label>
                                                <textarea
                                                    className="form-input form-textarea"
                                                    rows={2}
                                                    placeholder="Enter medical authority remarks for override..."
                                                    value={overrideRemarks}
                                                    onChange={(e) => setOverrideRemarks(e.target.value)}
                                                    style={{ fontSize: '12px' }}
                                                />
                                            </div>

                                            <button
                                                className="btn btn-primary"
                                                style={{ width: '100%', justifyContent: 'center', background: 'var(--color-blue-700)', borderColor: 'var(--color-blue-800)' }}
                                                onClick={handleOverrideReassign}
                                                disabled={!!actionLoading || !overrideDoctor || !overrideRemarks.trim()}
                                            >
                                                {actionLoading === 'Medical Authority Override' ? <span className="spinner spinner-sm" /> : 'Reassign for Secondary Review'}
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Final Rejection Banner */}
                    {isRejected && (
                        <div className="card" style={{ background: '#fef2f2', borderColor: '#fecaca' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                                <XCircle size={20} color="var(--color-danger)" />
                                <h3 style={{ fontSize: '15px', color: 'var(--color-danger)' }}>Application Finalized as Rejected</h3>
                            </div>
                            <p style={{ fontSize: '13px', color: 'var(--color-slate-600)', lineHeight: 1.6, margin: 0 }}>
                                This application has been rejected.
                            </p>
                            {app.adminRemarks && (
                                <div style={{ marginTop: '12px', padding: '10px 12px', background: 'var(--color-white)', borderRadius: '6px', border: '1px solid #fecaca' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-slate-400)', marginBottom: '4px' }}>Admin Remarks</div>
                                    <div style={{ fontSize: '13px', color: 'var(--color-slate-700)' }}>{app.adminRemarks}</div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Remarks input — for non-terminal states */}
                    {!isRejected && !isApproved && !isDoctorRejected && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '10px' }}>Remarks / Notes</h3>
                            {app.adminRemarks && (
                                <div style={{ fontSize: '12.5px', color: 'var(--color-slate-600)', background: 'var(--color-slate-50)', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '10px', fontStyle: 'italic' }}>
                                    Latest Remark: "{app.adminRemarks}"
                                </div>
                            )}
                            <textarea
                                className="form-input form-textarea"
                                rows={3}
                                placeholder="Add remarks or notes for this application..."
                                value={remarks}
                                onChange={(e) => setRemarks(e.target.value)}
                                style={{ marginBottom: '10px' }}
                            />
                            <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ width: '100%', justifyContent: 'center' }}
                                onClick={handleAddRemarks}
                                disabled={actionLoading === 'Add remarks' || !remarks.trim()}
                            >
                                {actionLoading === 'Add remarks' ? <span className="spinner spinner-sm" /> : 'Save Remarks'}
                            </button>
                        </div>
                    )}

                    {/* Doctor assignment */}
                    {canAssign && !isDoctorRejected && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '10px' }}>Assign Doctor</h3>
                            <select className="form-input form-select" style={{ marginBottom: '10px' }}
                                value={selectedDoctor} onChange={(e) => setSelectedDoctor(e.target.value)}>
                                <option value="">Select doctor...</option>
                                {activeDoctors.map((d) => (
                                    <option key={d._id} value={d._id}>Dr. {d.name} — {d.specialization}</option>
                                ))}
                            </select>
                            <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}
                                onClick={handleAssignDoctor} disabled={actionLoading === 'Doctor assigned'}>
                                {actionLoading === 'Doctor assigned' ? <span className="spinner spinner-sm" /> : <><Stethoscope size={14} /> Assign Doctor</>}
                            </button>
                        </div>
                    )}

                    {/* Reassign Doctor — administrative swap while the case is with the doctor */}
                    {canReassignDoctor && (
                        <div className="card" style={isAssignedDoctorInactive ? { borderColor: '#fca5a5', borderLeft: '4px solid #dc2626' } : undefined}>
                            <h3 style={{ fontSize: '14px', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <RefreshCw size={15} /> Reassign Doctor
                            </h3>
                            {isAssignedDoctorInactive ? (
                                <p style={{ fontSize: '12.5px', color: '#b91c1c', margin: '0 0 12px 0', lineHeight: 1.5 }}>
                                    The assigned doctor is deactivated or no longer exists. Reassign this case so it can continue.
                                </p>
                            ) : (
                                <p style={{ fontSize: '12.5px', color: 'var(--color-slate-500)', margin: '0 0 12px 0', lineHeight: 1.5 }}>
                                    Use if the doctor is unavailable. The new doctor must re-approve the documents, and any scheduled assessment is cancelled.
                                </p>
                            )}
                            <select className="form-select" style={{ marginBottom: '8px' }}
                                value={reassignDoctorId} onChange={(e) => setReassignDoctorId(e.target.value)}>
                                <option value="">— Select new doctor —</option>
                                {availableOverrideDoctors.map((d) => (
                                    <option key={d._id} value={d._id}>Dr. {d.name} — {d.specialization}</option>
                                ))}
                            </select>
                            <textarea className="form-textarea" rows={2} style={{ marginBottom: '8px' }}
                                placeholder="Reason for reassignment (required)"
                                value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} />
                            <button className="btn btn-secondary" style={{ width: '100%', justifyContent: 'center' }}
                                onClick={handleReassignDoctor}
                                disabled={!!actionLoading || !reassignDoctorId || !reassignReason.trim()}>
                                {actionLoading === 'Doctor reassigned' ? <span className="spinner spinner-sm" /> : 'Reassign Doctor'}
                            </button>
                        </div>
                    )}

                    {/* Awaiting Doctor Document Approval Card */}
                    {isAssignedDoctorStage && !isDocApprovedByDoctor && !isDoctorRejected && (
                        <div className="card" style={{ background: 'var(--color-amber-50)', borderColor: 'var(--color-amber-200)', borderLeft: '4px solid var(--color-amber-600)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                                <FileQuestion size={18} color="var(--color-amber-700)" />
                                <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-amber-900)', margin: 0 }}>
                                    Awaiting Doctor Document Approval
                                </h3>
                            </div>
                            <p style={{ fontSize: '12.5px', color: 'var(--color-amber-800)', margin: 0, lineHeight: 1.5 }}>
                                Dr. <strong>{app.assignedDoctor?.name || 'Assigned Doctor'}</strong> is currently evaluating the applicant's submitted documents.
                            </p>
                            <div style={{ marginTop: '10px', padding: '8px 10px', background: 'var(--surface-secondary)', borderRadius: '6px', border: '1px solid var(--color-amber-200)', fontSize: '11.5px', color: 'var(--color-slate-700)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Clock size={13} color="var(--color-amber-600)" />
                                <span>The <strong>Schedule Assessment</strong> option will unlock here automatically once the doctor approves the documents.</span>
                            </div>
                        </div>
                    )}

                    {/* Interactive Assessment Scheduling Card — Visible ONLY after Doctor Approval */}
                    {canSchedule && !isDoctorRejected && (
                        <div className="card" style={{ border: '1.5px solid var(--color-blue-200)', background: 'linear-gradient(to bottom, #ffffff, #f8fafc)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                                <Calendar size={18} color="var(--color-blue-700)" />
                                <h3 style={{ fontSize: '15px', color: 'var(--color-slate-900)' }}>
                                    {(isRescheduleRequested || isAssessmentPassed) ? 'Reschedule Assessment' : 'Schedule Assessment'}
                                </h3>
                            </div>

                            {/* Assessment Passed / Unattended Notice */}
                            {isAssessmentPassed && !isRescheduleRequested && (
                                <div style={{ fontSize: '12.5px', color: 'var(--color-amber-900)', background: 'var(--color-amber-50)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--color-amber-200)', marginBottom: '14px', display: 'flex', alignItems: 'flex-start', gap: '8px', lineHeight: 1.4 }}>
                                    <AlertCircle size={16} color="var(--color-amber-700)" style={{ flexShrink: 0, marginTop: '2px' }} />
                                    <div>
                                        <strong>Assessment Passed / Unattended:</strong> The scheduled assessment window ({new Date(app.assessmentDate).toLocaleDateString('en-IN')}{app.assessmentTimeSlot ? ` · ${app.assessmentTimeSlot}` : ''}) has passed without a submitted doctor evaluation. You can assign a new assessment slot below.
                                    </div>
                                </div>
                            )}

                            {/* Reschedule Request Notice */}
                            {isRescheduleRequested && (
                                <div style={{ fontSize: '12.5px', color: 'var(--color-amber-900)', background: 'var(--color-amber-50)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--color-amber-200)', marginBottom: '14px', display: 'flex', alignItems: 'flex-start', gap: '8px', lineHeight: 1.4 }}>
                                    <AlertCircle size={16} color="var(--color-amber-700)" style={{ flexShrink: 0, marginTop: '2px' }} />
                                    <div>
                                        {app.rescheduleRequest?.requestedByRole === 'PWD_USER' ? (
                                            <><strong>Applicant Requested Reschedule:</strong> {app.applicantName || 'The applicant'} requested a new assessment date.</>
                                        ) : (
                                            <><strong>Doctor Requested Reschedule:</strong> Dr. {app.assignedDoctor?.name || 'Doctor'} requested a new assessment date because the previous date passed.</>
                                        )}
                                        {app.rescheduleRequest?.reason && (
                                            <div style={{ marginTop: '4px', fontStyle: 'italic' }}>Reason: "{app.rescheduleRequest.reason}"</div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Pending Doctor Approval Notice */}
                            {app.revisionCount > 0 && !app.documentsApprovedByDoctor && (
                                <div style={{ fontSize: '12.5px', color: 'var(--color-amber-900)', background: 'var(--color-amber-50)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--color-amber-200)', marginBottom: '14px', display: 'flex', alignItems: 'flex-start', gap: '8px', lineHeight: 1.4 }}>
                                    <AlertCircle size={16} color="var(--color-amber-700)" style={{ flexShrink: 0, marginTop: '2px' }} />
                                    <span><strong>Pending Doctor Approval:</strong> Requested documents were resubmitted by the applicant. Dr. {app.assignedDoctor?.name || 'Doctor'} must review and approve the resubmitted documents before the assessment can be scheduled.</span>
                                </div>
                            )}

                            {/* Date Picker Section with Quick Date Shortcuts */}
                            <div style={{ marginBottom: '14px' }}>
                                <label className="form-label" style={{ fontSize: '12px', marginBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>Assessment Date *</span>
                                    <span style={{ fontSize: '10px', color: 'var(--color-slate-400)' }}>Past dates disabled</span>
                                </label>

                                <input
                                    type="date"
                                    className="form-input"
                                    style={{ marginBottom: '8px', fontSize: '13px' }}
                                    min={todayStr}
                                    value={scheduleDate}
                                    onChange={(e) => setScheduleDate(e.target.value)}
                                    disabled={app.revisionCount > 0 && !app.documentsApprovedByDoctor}
                                />

                                {/* Quick Date Chips */}
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    {[
                                        { label: 'Today', val: todayStr },
                                        { label: 'Tomorrow', val: getTomorrowStr() },
                                        { label: 'In 2 Days', val: getInTwoDaysStr() },
                                    ].map((chip) => (
                                        <button
                                            key={chip.label}
                                            type="button"
                                            onClick={() => setScheduleDate(chip.val)}
                                            disabled={app.revisionCount > 0 && !app.documentsApprovedByDoctor}
                                            style={{
                                                padding: '4px 10px',
                                                borderRadius: '20px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                border: scheduleDate === chip.val ? '1.5px solid var(--color-blue-600)' : '1px solid #cbd5e1',
                                                background: scheduleDate === chip.val ? 'var(--color-blue-50)' : 'white',
                                                color: scheduleDate === chip.val ? 'var(--color-blue-700)' : 'var(--color-slate-600)',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            {chip.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Time Slot Picker Section */}
                            <div style={{ marginBottom: '16px' }}>
                                <label className="form-label" style={{ fontSize: '12px', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <Clock size={13} color="var(--color-slate-500)" />
                                    <span>Select Time Slot *</span>
                                </label>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {TIME_SLOTS.map((slot) => {
                                        const isPastSlot = isTodaySelected && slot.hour <= currentHour
                                        const isSelected = selectedSlot?.id === slot.id

                                        return (
                                            <button
                                                key={slot.id}
                                                type="button"
                                                onClick={() => !isPastSlot && setSelectedSlot(slot)}
                                                disabled={isPastSlot || (app.revisionCount > 0 && !app.documentsApprovedByDoctor)}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justify: 'space-between',
                                                    padding: '8px 12px',
                                                    borderRadius: '6px',
                                                    fontSize: '12px',
                                                    fontWeight: 600,
                                                    textAlign: 'left',
                                                    border: isSelected ? '1.5px solid var(--color-blue-600)' : '1px solid #e2e8f0',
                                                    background: isSelected ? 'var(--color-blue-50)' : isPastSlot ? '#f1f5f9' : 'white',
                                                    color: isPastSlot ? 'var(--color-slate-400)' : isSelected ? 'var(--color-blue-800)' : 'var(--color-slate-700)',
                                                    cursor: isPastSlot ? 'not-allowed' : 'pointer',
                                                    transition: 'all 0.15s ease',
                                                }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    {slot.period === 'Morning' ? <Sun size={13} color={isSelected ? 'var(--color-amber-600)' : 'var(--color-slate-400)'} /> : <Sunset size={13} color={isSelected ? 'var(--color-blue-600)' : 'var(--color-slate-400)'} />}
                                                    <span>{slot.label}</span>
                                                </div>
                                                {isPastSlot ? (
                                                    <span style={{ fontSize: '10px', color: 'var(--color-slate-400)', fontWeight: 500 }}>Time Passed</span>
                                                ) : isSelected ? (
                                                    <Check size={14} color="var(--color-blue-700)" />
                                                ) : null}
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>

                            {/* Summary Confirmation Badge */}
                            {scheduleDate && selectedSlot && (
                                <div style={{ background: 'var(--color-green-50)', borderColor: 'var(--color-green-200)', border: '1px solid', borderRadius: '8px', padding: '10px 12px', marginBottom: '14px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-green-800)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px' }}>
                                        Selected Schedule Preview
                                    </div>
                                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-green-900)' }}>
                                        📅 {new Date(scheduleDate + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                                    </div>
                                    <div style={{ fontSize: '12px', color: 'var(--color-green-700)', marginTop: '2px' }}>
                                        ⏰ Time Slot: <strong>{selectedSlot.label}</strong>
                                    </div>
                                    {app.assignedDoctor && (
                                        <div style={{ fontSize: '11.5px', color: 'var(--color-green-800)', marginTop: '2px' }}>
                                            👨‍⚕️ Doctor: <strong>Dr. {app.assignedDoctor.name}</strong>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Confirm Schedule Button */}
                            <button
                                className="btn btn-primary"
                                style={{ width: '100%', justifyContent: 'center' }}
                                onClick={handleSchedule}
                                disabled={actionLoading === 'Assessment scheduled' || !scheduleDate || !selectedSlot || (app.revisionCount > 0 && !app.documentsApprovedByDoctor)}
                            >
                                {actionLoading === 'Assessment scheduled' ? <span className="spinner spinner-sm" /> : <><Calendar size={14} /> Confirm Assessment Schedule</>}
                            </button>
                        </div>
                    )}

                    {/* Medical Authority Final Decision (Approve / Request Reassessment / Reject) */}
                    {(canReview || canApprove || canReject) && !isDoctorRejected && !isApproved && !isRejected && (
                        <div className="card">
                            <h3 style={{ fontSize: '14px', marginBottom: '10px' }}>Medical Authority Final Decision</h3>

                            {isDoctorApproved && (
                                <div style={{ fontSize: '12.5px', color: 'var(--color-green-900)', background: 'var(--color-green-50)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--color-green-200)', marginBottom: '14px', lineHeight: 1.4 }}>
                                    <CheckCircle size={16} color="var(--color-green-700)" style={{ display: 'inline', marginRight: '6px' }} />
                                    <span><strong>Doctor Evaluation Submitted:</strong> Dr. {app.assignedDoctor?.name || 'Doctor'} evaluated disability as <strong>{app.doctorEvaluation?.disabilityPercentage}% {app.doctorEvaluation?.disabilityType}</strong>. Medical Authority can perform Final Approval, Request Reassessment, or Final Rejection.</span>
                                </div>
                            )}

                            {canReview && (
                                <button className="btn btn-secondary" style={{ width: '100%', justifyContent: 'center', marginBottom: '8px' }}
                                    onClick={handleReview} disabled={!!actionLoading}>
                                    Start Review
                                </button>
                            )}

                            {canApprove && (
                                <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', marginBottom: '8px', background: 'var(--color-green-700)' }}
                                    onClick={handleApprove} disabled={!!actionLoading}>
                                    {actionLoading === 'Application approved' ? <span className="spinner spinner-sm" /> : <><CheckCircle size={14} /> Final Approve Application</>}
                                </button>
                            )}

                            {isDoctorApproved && !app.isOverrideApplied && (
                                <div style={{ background: 'var(--color-slate-50)', padding: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '8px' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <RefreshCw size={13} color="var(--color-blue-600)" /> Request Reassessment (Reassign Doctor)
                                    </div>
                                    <select className="form-input form-select" style={{ fontSize: '12px', marginBottom: '6px' }}
                                        value={overrideDoctor} onChange={(e) => setOverrideDoctor(e.target.value)}>
                                        <option value="">Select new doctor for reassessment...</option>
                                        {availableOverrideDoctors.map((d) => (
                                            <option key={d._id} value={d._id}>Dr. {d.name} — {d.specialization}</option>
                                        ))}
                                    </select>
                                    <textarea
                                        className="form-input form-textarea"
                                        rows={2}
                                        placeholder="Enter reassessment justification remarks..."
                                        value={overrideRemarks}
                                        onChange={(e) => setOverrideRemarks(e.target.value)}
                                        style={{ fontSize: '12px', marginBottom: '6px' }}
                                    />
                                    <button
                                        className="btn btn-secondary"
                                        style={{ width: '100%', justifyContent: 'center', fontSize: '12px' }}
                                        onClick={handleOverrideReassign}
                                        disabled={!!actionLoading || !overrideDoctor || !overrideRemarks.trim()}
                                    >
                                        {actionLoading === 'Medical Authority Override' ? <span className="spinner spinner-sm" /> : 'Reassign for Secondary Reassessment'}
                                    </button>
                                </div>
                            )}

                            {canReject && (
                                <button className="btn btn-danger" style={{ width: '100%', justifyContent: 'center' }}
                                    onClick={handleReject} disabled={!!actionLoading}>
                                    {actionLoading === 'Application rejected' ? <span className="spinner spinner-sm" /> : <><XCircle size={14} /> Final Reject Application</>}
                                </button>
                            )}
                        </div>
                    )}

                    {/* Certificate issuance / re-issue — for approved (B-3, W-13) */}
                    {canGenCert && (() => {
                        const state = !latestCert ? 'NONE'
                            : latestCert.status === 'revoked' ? 'REVOKED'
                            : latestCert.blockchainStatus
                        const busy = <span className="spinner spinner-sm" />
                        return (
                            <div className="card" style={{ background: state === 'REVOKED' ? '#fef2f2' : 'var(--color-green-50)', borderColor: state === 'REVOKED' ? '#fecaca' : 'var(--color-green-200)' }}>
                                <h3 style={{ fontSize: '14px', color: state === 'REVOKED' ? 'var(--color-danger)' : 'var(--color-green-800)', marginBottom: '8px' }}>
                                    <Award size={14} style={{ display: 'inline', marginRight: '6px' }} />
                                    {state === 'CONFIRMED' ? 'Certificate Issued' : state === 'REVOKED' ? 'Certificate Revoked' : 'Generate Certificate'}
                                </h3>

                                {state === 'CONFIRMED' && (
                                    <>
                                        <p style={{ fontSize: '12px', color: 'var(--color-green-700)', marginBottom: '10px' }}>
                                            <span style={{ fontFamily: 'var(--font-mono)' }}>{latestCert.certificateNumber}</span>
                                            {latestCert.certificateVersion > 1 ? ` (v${latestCert.certificateVersion})` : ''} is active on the blockchain
                                            {latestCert.validUntil ? `, valid until ${new Date(latestCert.validUntil).toLocaleDateString('en-IN')}` : ' (lifetime)'}.
                                        </p>
                                        <Link to="/admin/certificates" className="btn btn-secondary btn-sm" style={{ width: '100%', justifyContent: 'center' }}>
                                            Manage in Certificates
                                        </Link>
                                    </>
                                )}

                                {state === 'NONE' && (
                                    <>
                                        <p style={{ fontSize: '12px', color: 'var(--color-green-700)', marginBottom: '12px' }}>
                                            Application approved. Generate and issue the disability certificate.
                                        </p>
                                        <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}
                                            onClick={handleGenerateCert} disabled={certLoading}>
                                            {certLoading ? busy : 'Generate Certificate'}
                                        </button>
                                    </>
                                )}

                                {['PENDING', 'FAILED'].includes(state) && (
                                    <>
                                        <p style={{ fontSize: '12px', color: 'var(--color-slate-700)', marginBottom: '12px' }}>
                                            {state === 'PENDING'
                                                ? 'The blockchain transaction has not been confirmed yet.'
                                                : `The last issuance attempt failed${latestCert.blockchainError ? `: ${latestCert.blockchainError}` : '.'}`}
                                            {' '}Retrying continues the same certificate ({latestCert.certificateNumber}) — no duplicate is created.
                                        </p>
                                        <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}
                                            onClick={handleGenerateCert} disabled={certLoading}>
                                            {certLoading ? busy : 'Retry Issuance'}
                                        </button>
                                    </>
                                )}

                                {state === 'REVOKED' && (
                                    <>
                                        <p style={{ fontSize: '12px', color: 'var(--color-slate-700)', marginBottom: '10px' }}>
                                            <span style={{ fontFamily: 'var(--font-mono)' }}>{latestCert.certificateNumber}</span> was revoked
                                            {latestCert.revokedAt ? ` on ${new Date(latestCert.revokedAt).toLocaleDateString('en-IN')}` : ''}
                                            {latestCert.revocationReason ? ` — "${latestCert.revocationReason}"` : ''}.
                                            {' '}You can issue a corrected certificate as version {(latestCert.certificateVersion || 1) + 1} with a new ID. The revoked one stays revoked.
                                        </p>
                                        <label className="form-label" htmlFor="reissue-reason" style={{ fontSize: '12px' }}>Reason for re-issue (required)</label>
                                        <textarea id="reissue-reason" className="form-input form-textarea" rows={2} maxLength={500}
                                            value={reissueReason} onChange={(e) => setReissueReason(e.target.value)}
                                            placeholder="e.g. Corrected disability percentage after review"
                                            style={{ fontSize: '12px', marginBottom: '8px' }} />
                                        <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}
                                            onClick={handleGenerateCert} disabled={certLoading || !reissueReason.trim()}>
                                            {certLoading ? busy : 'Re-issue Certificate'}
                                        </button>
                                    </>
                                )}
                            </div>
                        )
                    })()}
                </div>
            </div>
        </DashboardLayout>
    )
}

export default AdminApplicationDetail

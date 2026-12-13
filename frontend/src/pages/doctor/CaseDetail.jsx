import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { doctorService } from '../../services/apiServices'
import DashboardLayout from '../../layouts/DashboardLayout'
import { AlertCircle, CheckCircle, FileText, Download, Eye, XCircle, FileQuestion, History, RefreshCw, ShieldAlert, Clock } from 'lucide-react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'

const DISABILITY_TYPES = [
    'Locomotor', 'Visual', 'Hearing', 'Speech & Language',
    'Intellectual', 'Mental Illness', 'Multiple Disabilities', 'Other',
]

const CaseDetail = () => {
    const { id } = useParams()
    const navigate = useNavigate()
    const [caseData, setCaseData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [submitting, setSubmitting] = useState(false)
    const [submitted, setSubmitted] = useState(false)
    const [form, setForm] = useState({ disabilityType: '', disabilityPercentage: '', notes: '' })
    const [files, setFiles] = useState([])

    // Doctor Decision state
    const [decisionMode, setDecisionMode] = useState('') // 'REQUEST_DOCUMENTS' | 'FINAL_REJECT' | 'APPROVE' | ''
    const [decisionRemarks, setDecisionRemarks] = useState('')
    const [decisionLoading, setDecisionLoading] = useState(false)

    // Reschedule Request state
    const [rescheduleMode, setRescheduleMode] = useState(false)
    const [rescheduleReason, setRescheduleReason] = useState('')
    const [rescheduleLoading, setRescheduleLoading] = useState(false)

    const fetchCaseDetail = async () => {
        try {
            const res = await doctorService.getCaseDetail(id)
            const data = res.data.data
            setCaseData(data)
            if (data.doctorEvaluation?.disabilityType) {
                setForm({
                    disabilityType: data.doctorEvaluation.disabilityType,
                    disabilityPercentage: data.doctorEvaluation.disabilityPercentage,
                    notes: data.doctorEvaluation.notes || '',
                })
            } else if (data.disabilityType) {
                setForm((f) => ({
                    ...f,
                    disabilityType: f.disabilityType || data.disabilityType,
                }))
            }
            if (['EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED', 'DOCTOR_APPROVED', 'APPROVED'].includes(data.status) || data.doctorEvaluation?.submittedAt) {
                setSubmitted(true)
            } else {
                setSubmitted(false)
            }
        } catch (err) {
            console.error(err)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchCaseDetail()
    }, [id])

    const handleFileChange = (e) => {
        const selectedFiles = Array.from(e.target.files)
        setFiles((prev) => [...prev, ...selectedFiles])
    }

    const removeFile = (index) => {
        setFiles((prev) => prev.filter((_, i) => i !== index))
    }

    const handleDoctorDecision = async (decision) => {
        if (['REQUEST_DOCUMENTS', 'FINAL_REJECT'].includes(decision) && !decisionRemarks.trim()) {
            toast.error('Remarks are mandatory for this action')
            return
        }

        setDecisionLoading(true)
        try {
            const res = await doctorService.submitDecision(id, {
                decision,
                remarks: decisionRemarks.trim(),
            })
            setCaseData(res.data.data)
            toast.success(res.data.message || 'Decision submitted successfully')
            setDecisionMode('')
            setDecisionRemarks('')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to submit decision')
        } finally {
            setDecisionLoading(false)
        }
    }

    const handleSubmitEvaluation = async (e) => {
        e.preventDefault()
        if (!form.disabilityType || !form.disabilityPercentage) {
            toast.error('Please fill in all required fields')
            return
        }
        setSubmitting(true)

        const formData = new FormData()
        formData.append('disabilityType', form.disabilityType)
        formData.append('disabilityPercentage', form.disabilityPercentage)
        formData.append('notes', form.notes)
        files.forEach((file) => {
            formData.append('evidence', file)
        })

        try {
            const res = await doctorService.evaluate(id, formData)
            if (res.data?.data) {
                setCaseData(res.data.data)
            }
            setSubmitted(true)
            toast.success('Evaluation submitted successfully')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Submission failed')
        } finally {
            setSubmitting(false)
        }
    }

    const handleRequestReschedule = async () => {
        if (!rescheduleReason.trim()) {
            toast.error('Please enter a reason for rescheduling')
            return
        }
        setRescheduleLoading(true)
        try {
            const res = await doctorService.requestReschedule(id, { reason: rescheduleReason.trim() })
            setCaseData(res.data.data)
            toast.success(res.data.message || 'Reschedule request sent to Medical Authority')
            setRescheduleMode(false)
            setRescheduleReason('')
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to send reschedule request')
        } finally {
            setRescheduleLoading(false)
        }
    }

    if (loading) return <DashboardLayout pageTitle="Case Assessment"><div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}><div className="spinner" /></div></DashboardLayout>
    if (!caseData) return <DashboardLayout pageTitle="Case Assessment"><div className="alert alert-danger">Case not found</div></DashboardLayout>

    const patient = caseData.applicant
    const isRejected = ['REJECTED', 'DOCTOR_REJECTED'].includes(caseData.status)
    const isDocsRequested = caseData.status === 'DOCUMENTS_REQUESTED'
    const isSecondaryReview = caseData.isSecondaryReview || caseData.status === 'SECONDARY_REVIEW'

    return (
        <DashboardLayout pageTitle="Case Assessment" pageSubtitle={`Patient: ${caseData.applicantName}`}>
            <div style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                
                {/* Secondary Review Banner */}
                {isSecondaryReview && (
                    <div className="card" style={{ background: 'var(--color-blue-50)', borderColor: 'var(--color-blue-200)', borderLeft: '4px solid var(--color-blue-600)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                            <ShieldAlert size={20} color="var(--color-blue-700)" />
                            <h3 style={{ fontSize: '15px', color: 'var(--color-blue-900)' }}>Secondary Review (Medical Authority Reassignment)</h3>
                        </div>
                        <p style={{ fontSize: '13px', color: 'var(--color-blue-800)', margin: 0, lineHeight: 1.5 }}>
                            This application was previously rejected by another doctor and reassigned to you by the Medical Authority for an independent second review.
                        </p>
                    </div>
                )}

                {/* Patient details */}
                <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                        <h3 style={{ fontSize: '1rem', margin: 0 }}>Patient Information</h3>
                        {(submitted || ['EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED', 'DOCTOR_APPROVED', 'APPROVED'].includes(caseData.status)) && (
                            <span className="badge badge-completed" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', padding: '4px 10px' }}>
                                <CheckCircle size={13} /> Submitted
                            </span>
                        )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                        {[
                            { label: 'Full Name', value: caseData.applicantName },
                            { label: 'DOB', value: caseData.dateOfBirth ? new Date(caseData.dateOfBirth).toLocaleDateString('en-IN') : '—' },
                            { label: 'Gender', value: caseData.gender || '—' },
                            { label: 'Phone', value: patient?.phone || '—' },
                            { label: 'Disability Type (Claimed)', value: caseData.disabilityType },
                            { label: 'Nature', value: caseData.congenitalOrAcquired || '—' },
                        ].map(({ label, value }) => (
                            <div key={label} className="card-inset" style={{ padding: '10px 14px' }}>
                                <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-400)', marginBottom: '2px' }}>{label}</div>
                                <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-slate-800)' }}>{value}</div>
                            </div>
                        ))}
                    </div>
                    {caseData.disabilityDescription && (
                        <div style={{ marginTop: '14px', padding: '12px 16px', background: 'var(--color-ivory)', borderRadius: 'var(--radius-md)', borderLeft: '3px solid var(--color-green-400)' }}>
                            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-slate-400)', marginBottom: '4px' }}>Patient's Description</div>
                            <p style={{ fontSize: '13.5px', color: 'var(--color-slate-700)', lineHeight: 1.6, margin: 0 }}>{caseData.disabilityDescription}</p>
                        </div>
                    )}
                    {!isRejected && caseData.assessmentDate && (
                        <div className="alert alert-info" style={{ marginTop: '12px' }}>
                            <AlertCircle size={15} style={{ flexShrink: 0 }} />
                            <span>Assessment scheduled for <strong>{new Date(caseData.assessmentDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</strong></span>
                        </div>
                    )}
                </div>

                {/* Documents uploaded by patient */}
                <div className="card">
                    <h3 style={{ fontSize: '1rem', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <FileText size={16} color="var(--color-slate-500)" />
                        Uploaded Patient Documents
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-slate-400)', marginLeft: '4px' }}>
                            ({caseData.documents?.length || 0})
                        </span>
                    </h3>
                    {!caseData.documents?.length ? (
                        <p style={{ fontSize: '13.5px', color: 'var(--color-slate-400)', fontStyle: 'italic' }}>
                            No documents uploaded by the patient.
                        </p>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {caseData.documents.map((doc, i) => (
                                <div key={i} className="card-inset" style={{
                                    display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px',
                                }}>
                                    <FileText size={16} color="var(--color-green-600)" style={{ flexShrink: 0 }} />
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-slate-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {doc.name}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            {doc.type && (
                                                <div style={{ fontSize: '11px', color: 'var(--color-slate-400)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                    {doc.type.replace(/_/g, ' ')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                                        <a href={doc.url} target="_blank" rel="noreferrer"
                                            className="btn btn-ghost btn-sm"
                                            style={{ padding: '5px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                            <Eye size={13} /> View
                                        </a>
                                        <a href={doc.url} download={doc.name}
                                            className="btn btn-ghost btn-sm"
                                            style={{ padding: '5px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                            <Download size={13} /> Download
                                        </a>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Doctor Document Review Decision Action Card */}
                {!submitted && !isRejected && !isDocsRequested && (
                    <div className="card" style={{ borderColor: 'var(--color-green-300)' }}>
                        <h3 style={{ fontSize: '1rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <CheckCircle size={18} color="var(--color-green-700)" />
                            Doctor Document Review Decision
                        </h3>
                        <p style={{ fontSize: '13px', color: 'var(--color-slate-500)', marginBottom: '16px' }}>
                            Review the uploaded patient documents and choose your evaluation decision below.
                        </p>

                        {caseData.revisionCount > 0 && !caseData.documentsApprovedByDoctor && (
                            <div className="alert alert-info" style={{ marginBottom: '16px', fontSize: '13px' }}>
                                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                                <span><strong>Resubmitted Documents Pending Approval:</strong> The applicant has resubmitted the requested documents. Please review them and click <strong>Approve Documents</strong> to authorize Medical Authority assessment scheduling.</span>
                            </div>
                        )}

                        {caseData.documentsApprovedByDoctor ? (
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                padding: '14px 16px',
                                borderRadius: '8px',
                                background: 'var(--color-green-50)',
                                border: '1px solid var(--color-green-200)',
                                color: 'var(--color-green-800)',
                                fontWeight: 600,
                                fontSize: '14px',
                            }}>
                                <CheckCircle size={18} color="var(--color-green-700)" style={{ flexShrink: 0 }} />
                                <span>Documents Approved</span>
                            </div>
                        ) : decisionMode === 'APPROVE' ? (
                            <div className="card-inset" style={{ padding: '16px', background: 'var(--color-amber-50, #fffbeb)', borderRadius: '8px', border: '1px solid var(--color-amber-200, #fde68a)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 700, color: 'var(--color-amber-900, #78350f)', marginBottom: '6px' }}>
                                    <AlertCircle size={16} color="var(--color-amber-700, #b45309)" style={{ flexShrink: 0 }} />
                                    Confirm Document Approval
                                </div>
                                <p style={{ fontSize: '13px', color: 'var(--color-amber-800, #92400e)', margin: '0 0 14px', lineHeight: 1.5 }}>
                                    Are you sure you want to approve these documents? Once approved, you will no longer be able to request more documents or reject this case at the document review stage.
                                </p>
                                <div style={{ display: 'flex', gap: '10px' }}>
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => setDecisionMode('')}
                                        disabled={decisionLoading}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => handleDoctorDecision('APPROVE')}
                                        disabled={decisionLoading}
                                        style={{ flex: 1, justifyContent: 'center' }}
                                    >
                                        {decisionLoading ? <span className="spinner spinner-sm" /> : 'Yes, Approve Documents'}
                                    </button>
                                </div>
                            </div>
                        ) : decisionMode ? (
                            <div className="card-inset" style={{ padding: '16px', background: 'var(--color-white)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                <div style={{ fontSize: '13px', fontWeight: 700, color: decisionMode === 'FINAL_REJECT' ? 'var(--color-danger)' : 'var(--color-blue-800)', marginBottom: '8px' }}>
                                    {decisionMode === 'FINAL_REJECT' ? 'Final Reject Case' : 'Request Additional Documents from Applicant'}
                                </div>
                                <label className="form-label" style={{ fontSize: '12px' }}>
                                    Mandatory Remarks / Justification *
                                </label>
                                <textarea
                                    className="form-input form-textarea"
                                    rows={3}
                                    placeholder={decisionMode === 'FINAL_REJECT' ? 'Enter clinical reasons for rejecting this application...' : 'Specify which additional documents are required from the applicant...'}
                                    value={decisionRemarks}
                                    onChange={(e) => setDecisionRemarks(e.target.value)}
                                    required
                                    style={{ marginBottom: '12px', fontSize: '13px' }}
                                />
                                <div style={{ display: 'flex', gap: '10px' }}>
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => { setDecisionMode(''); setDecisionRemarks(''); }}
                                        disabled={decisionLoading}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn btn-sm ${decisionMode === 'FINAL_REJECT' ? 'btn-danger' : 'btn-primary'}`}
                                        onClick={() => handleDoctorDecision(decisionMode)}
                                        disabled={decisionLoading || !decisionRemarks.trim()}
                                        style={{ flex: 1, justifyContent: 'center' }}
                                    >
                                        {decisionLoading ? <span className="spinner spinner-sm" /> : `Confirm ${decisionMode === 'FINAL_REJECT' ? 'Final Reject' : 'Document Request'}`}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ justifyContent: 'center', borderColor: 'var(--color-green-600)', color: 'var(--color-green-700)', background: 'var(--color-green-50)', fontSize: '12.5px', padding: '10px 8px' }}
                                    onClick={() => setDecisionMode('APPROVE')}
                                    disabled={decisionLoading}
                                >
                                    <CheckCircle size={15} /> Approve Documents
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{
                                        justifyContent: 'center',
                                        borderColor: 'var(--color-blue-400)',
                                        color: 'var(--color-blue-700)',
                                        background: 'var(--color-blue-50)',
                                        fontSize: '12.5px',
                                        padding: '10px 8px',
                                    }}
                                    onClick={() => setDecisionMode('REQUEST_DOCUMENTS')}
                                    disabled={decisionLoading}
                                >
                                    <FileQuestion size={15} /> Request More Docs
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-danger"
                                    style={{
                                        justifyContent: 'center',
                                        fontSize: '12.5px',
                                        padding: '10px 8px',
                                    }}
                                    onClick={() => setDecisionMode('FINAL_REJECT')}
                                    disabled={decisionLoading}
                                >
                                    <XCircle size={15} /> Final Reject
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* Documents Requested Banner if state is DOCUMENTS_REQUESTED */}
                {isDocsRequested && (
                    <div className="card" style={{ background: 'var(--color-amber-50)', borderColor: 'var(--color-amber-200)', textAlign: 'center', padding: '24px' }}>
                        <FileQuestion size={36} color="var(--color-amber-700)" style={{ margin: '0 auto 10px' }} />
                        <h3 style={{ fontSize: '1rem', color: 'var(--color-amber-900)', marginBottom: '6px' }}>Additional Documents Requested</h3>
                        <p style={{ fontSize: '13px', color: 'var(--color-amber-800)', margin: 0 }}>
                            You have requested additional documents from the applicant. The application is pending applicant resubmission.
                        </p>
                    </div>
                )}

                {/* Document Revision History */}
                {caseData.documentRevisions?.length > 0 && (
                    <div className="card">
                        <h3 style={{ fontSize: '1rem', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <History size={16} color="var(--color-slate-500)" />
                            Document Revision History ({caseData.documentRevisions.length})
                        </h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {caseData.documentRevisions.map((rev) => (
                                <div key={rev.revisionNumber} className="card-inset" style={{ padding: '14px', borderRadius: '8px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-slate-800)' }}>
                                            Revision #{rev.revisionNumber}
                                        </div>
                                        <div style={{ fontSize: '11px', color: 'var(--color-slate-400)' }}>
                                            Requested: {new Date(rev.requestedAt).toLocaleDateString('en-IN')}
                                        </div>
                                    </div>
                                    <div style={{ fontSize: '13px', color: 'var(--color-slate-700)', background: 'white', padding: '8px 12px', borderRadius: '6px', borderLeft: '3px solid var(--color-amber-500)', marginBottom: '8px' }}>
                                        <strong>Doctor Remarks:</strong> {rev.doctorRemarks}
                                    </div>
                                    <div style={{ fontSize: '11px', color: rev.resubmittedAt ? 'var(--color-green-700)' : 'var(--color-amber-700)', fontWeight: 600 }}>
                                        {rev.resubmittedAt ? `Resubmitted on ${new Date(rev.resubmittedAt).toLocaleDateString('en-IN')}` : 'Pending applicant resubmission'}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Rejection Notice */}
                {isRejected && (
                    <div className="card" style={{ background: '#fef2f2', borderColor: '#fecaca', textAlign: 'center', padding: '32px 24px' }}>
                        <XCircle size={40} color="var(--color-danger)" style={{ margin: '0 auto 12px' }} />
                        <h3 style={{ fontSize: '1rem', color: 'var(--color-danger)', marginBottom: '8px' }}>Application Doctor Rejected</h3>
                        <p style={{ fontSize: '13px', color: 'var(--color-slate-500)', margin: 0 }}>
                            This application was marked as Final Reject and escalated to the Medical Authority for review.
                        </p>
                        {caseData.doctorRejectionRemarks && (
                            <div style={{ marginTop: '12px', padding: '10px 14px', background: 'white', borderRadius: '6px', border: '1px solid #fecaca', textAlign: 'left', fontSize: '13px' }}>
                                <strong>Rejection Reason:</strong> {caseData.doctorRejectionRemarks}
                            </div>
                        )}
                    </div>
                )}

                {/* Evaluation form */}
                {!isRejected && !isDocsRequested && (submitted ? (
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="card"
                        style={{ background: 'var(--color-green-50)', borderColor: 'var(--color-green-200)', textAlign: 'center', padding: '40px 32px' }}
                    >
                        <CheckCircle size={48} color="var(--color-green-700)" style={{ margin: '0 auto 16px' }} />
                        <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--color-green-900)', marginBottom: '8px' }}>
                            Medical Evaluation Submitted
                        </h3>
                        <div style={{ marginBottom: '16px' }}>
                            <span className="badge badge-completed" style={{ fontSize: '13px', padding: '6px 14px', fontWeight: 700 }}>
                                Submitted
                            </span>
                        </div>
                        <p style={{ fontSize: '14px', color: 'var(--color-green-800)', marginBottom: '24px', lineHeight: 1.6 }}>
                            <strong>Confirmed Disability:</strong> {form.disabilityType || caseData.doctorEvaluation?.disabilityType}<br />
                            <strong>Percentage:</strong> {form.disabilityPercentage || caseData.doctorEvaluation?.disabilityPercentage}%<br />
                            <span style={{ fontSize: '12.5px', color: 'var(--color-green-700)' }}>
                                Your evaluation has been submitted to the medical authority for final certificate processing.
                            </span>
                        </p>
                        <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => navigate('/doctor/cases')}
                            style={{ margin: '0 auto', fontSize: '13px', padding: '8px 16px' }}
                        >
                            Back to Assigned Cases
                        </button>
                    </motion.div>
                ) : (
                    <div className="card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                            <h3 style={{ fontSize: '1rem', margin: 0 }}>Medical Evaluation</h3>
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={fetchCaseDetail}
                                title="Sync latest status from DB"
                                style={{ fontSize: '12px', padding: '4px 8px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-slate-500)' }}
                            >
                                <RefreshCw size={13} /> Sync DB State
                            </button>
                        </div>
                        <p style={{ fontSize: '13.5px', color: 'var(--color-slate-400)', marginBottom: '20px' }}>
                            Complete this form after the physical assessment. This information will be used for the final certificate.
                        </p>

                        {(() => {
                            const isScheduled = !!caseData.assessmentDate || ['ASSESSMENT_SCHEDULED', 'EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED', 'DOCTOR_APPROVED', 'APPROVED'].includes(caseData.status)

                            const getTargetTimestamp = (dateVal, slotVal) => {
                                if (!dateVal) return null
                                let d = new Date(dateVal)
                                if (isNaN(d.getTime())) return null

                                if (slotVal && typeof slotVal === 'string') {
                                    const timeMatch = slotVal.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
                                    if (timeMatch) {
                                        let hour = parseInt(timeMatch[1], 10)
                                        const min = parseInt(timeMatch[2], 10)
                                        const period = timeMatch[3]?.toUpperCase()

                                        if (period === 'PM' && hour < 12) hour += 12
                                        if (period === 'AM' && hour === 12) hour = 0

                                        const localDate = new Date(d)
                                        localDate.setHours(hour, min, 0, 0)
                                        return localDate.getTime()
                                    }
                                }
                                return d.getTime()
                            }

                            const targetTs = getTargetTimestamp(caseData.assessmentDate, caseData.assessmentTimeSlot)
                            const isFuture = targetTs ? targetTs > Date.now() : false
                            const isPastDue = Boolean(caseData.assessmentDate && targetTs && targetTs <= Date.now())
                            const isFormInactive = !isScheduled || isFuture

                            return (
                                <div>
                                    {/* Always show Scheduled Evaluation Date & Time when set */}
                                    {caseData.assessmentDate && (
                                        <div style={{
                                            marginBottom: '16px',
                                            padding: '12px 14px',
                                            borderRadius: '8px',
                                            background: isPastDue ? '#f8fafc' : 'var(--color-blue-50)',
                                            border: `1px solid ${isPastDue ? 'var(--border-color)' : 'var(--color-blue-200)'}`,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '10px',
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--color-slate-800)' }}>
                                                    <Clock size={15} color={isPastDue ? 'var(--color-amber-700)' : 'var(--color-blue-700)'} />
                                                    <span>
                                                        <strong>Evaluation Date:</strong>{' '}
                                                        {new Date(caseData.assessmentDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                                                        {caseData.assessmentTimeSlot ? ` (${caseData.assessmentTimeSlot})` : ''}
                                                    </span>
                                                </div>
                                                <span className={`badge ${isPastDue ? 'badge-scheduled' : 'badge-assigned'}`} style={{ fontSize: '11px' }}>
                                                    {isPastDue ? 'Date Passed' : 'Upcoming'}
                                                </span>
                                            </div>

                                            {isPastDue && (
                                                caseData.rescheduleRequest?.requested ? (
                                                    <div style={{
                                                        padding: '8px 10px',
                                                        borderRadius: '6px',
                                                        background: 'var(--color-amber-50)',
                                                        border: '1px solid var(--color-amber-200)',
                                                        fontSize: '12.5px',
                                                        color: 'var(--color-amber-900)',
                                                    }}>
                                                        <strong>Reschedule Requested:</strong> Waiting for Medical Authority to assign a new evaluation date.
                                                        {caseData.rescheduleRequest.reason && (
                                                            <div style={{ marginTop: '4px', fontStyle: 'italic', color: 'var(--color-amber-800)' }}>
                                                                Reason: "{caseData.rescheduleRequest.reason}"
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : rescheduleMode ? (
                                                    <div style={{ padding: '12px', borderRadius: '6px', background: 'white', border: '1px solid var(--border-color)' }}>
                                                        <label className="form-label" style={{ fontSize: '12px', marginBottom: '6px' }}>
                                                            Reason for Rescheduling *
                                                        </label>
                                                        <textarea
                                                            className="form-input form-textarea"
                                                            rows={2}
                                                            placeholder="e.g., Patient did not attend on the scheduled date, requesting Medical Authority to reschedule..."
                                                            value={rescheduleReason}
                                                            onChange={(e) => setRescheduleReason(e.target.value)}
                                                            style={{ marginBottom: '10px', fontSize: '12.5px' }}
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
                                                        <span style={{ fontSize: '12px', color: 'var(--color-slate-500)' }}>
                                                            Scheduled evaluation date has passed. Need a new slot?
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="btn btn-secondary btn-sm"
                                                            onClick={() => setRescheduleMode(true)}
                                                            style={{ fontSize: '12px', padding: '5px 10px' }}
                                                        >
                                                            <RefreshCw size={12} /> Ask Authority to Reschedule
                                                        </button>
                                                    </div>
                                                )
                                            )}
                                        </div>
                                    )}

                                    {isFormInactive && (
                                        <div className="alert alert-warning" style={{ marginBottom: '18px', background: 'var(--color-amber-50)', borderColor: 'var(--color-amber-200)', display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                            <Clock size={18} color="var(--color-amber-700)" style={{ flexShrink: 0, marginTop: '2px' }} />
                                            <div>
                                                <strong style={{ color: 'var(--color-amber-900)' }}>Medical Evaluation Form Inactive:</strong>
                                                {!isScheduled ? (
                                                    <span style={{ display: 'block', marginTop: '2px', color: 'var(--color-amber-800)', fontSize: '12.5px' }}>
                                                        Form will unlock after Medical Authority schedules the physical assessment date and time. (Current Status: {caseData.status.replace(/_/g, ' ')})
                                                    </span>
                                                ) : (
                                                    <span style={{ display: 'block', marginTop: '2px', color: 'var(--color-amber-800)', fontSize: '12.5px' }}>
                                                        Scheduled Assessment in DB: <strong>{new Date(caseData.assessmentDate).toLocaleString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong> {caseData.assessmentTimeSlot ? `(${caseData.assessmentTimeSlot})` : ''}. The form unlocks automatically when this scheduled time arrives.
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    <form
                                        onSubmit={isFormInactive ? (e) => e.preventDefault() : handleSubmitEvaluation}
                                        style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '18px',
                                            opacity: isFormInactive ? 0.5 : 1,
                                            pointerEvents: isFormInactive ? 'none' : 'auto',
                                            userSelect: isFormInactive ? 'none' : 'auto',
                                        }}
                                    >
                                        <div className="form-field">
                                            <label className="form-label">Confirmed Disability Type</label>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                                                {DISABILITY_TYPES.map((type) => (
                                                    <button key={type} type="button"
                                                        disabled={isFormInactive}
                                                        onClick={() => setForm((f) => ({ ...f, disabilityType: type }))}
                                                        style={{
                                                            padding: '8px 12px', borderRadius: 'var(--radius-md)',
                                                            border: `1.5px solid ${form.disabilityType === type ? 'var(--color-green-600)' : 'var(--border-color)'}`,
                                                            background: form.disabilityType === type ? 'var(--color-green-50)' : 'var(--surface-secondary)',
                                                            color: form.disabilityType === type ? 'var(--color-green-700)' : 'var(--color-slate-600)',
                                                            fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-sans)', cursor: 'pointer', textAlign: 'left',
                                                        }}>
                                                        {type}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="form-field">
                                            <label className="form-label" htmlFor="pct">Disability Percentage</label>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                                <input id="pct" type="range" min={0} max={100} step={5}
                                                    disabled={isFormInactive}
                                                    value={form.disabilityPercentage || 0}
                                                    onChange={(e) => setForm((f) => ({ ...f, disabilityPercentage: e.target.value }))}
                                                    style={{ flex: 1, accentColor: 'var(--color-green-600)' }} />
                                                <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-slate-900)', minWidth: '52px', textAlign: 'right' }}>
                                                    {form.disabilityPercentage || 0}%
                                                </div>
                                            </div>
                                            <input type="number" className="form-input" min={0} max={100}
                                                disabled={isFormInactive}
                                                value={form.disabilityPercentage}
                                                onChange={(e) => setForm((f) => ({ ...f, disabilityPercentage: e.target.value }))}
                                                placeholder="Or enter exact percentage"
                                                style={{ marginTop: '6px' }} />
                                        </div>
                                        <div className="form-field">
                                            <label className="form-label">Supporting Evidence (Photographs & Reports)</label>
                                            <div style={{ 
                                                border: '2px dashed var(--border-color)', 
                                                borderRadius: 'var(--radius-md)', 
                                                padding: '24px', 
                                                textAlign: 'center',
                                                background: 'var(--surface-secondary)',
                                                cursor: isFormInactive ? 'not-allowed' : 'pointer',
                                                transition: 'all 0.2s ease'
                                            }}
                                            onClick={() => !isFormInactive && document.getElementById('evidence-upload').click()}
                                            >
                                                <input id="evidence-upload" type="file" multiple 
                                                    disabled={isFormInactive}
                                                    onChange={handleFileChange}
                                                    style={{ display: 'none' }} 
                                                    accept=".pdf,image/*"
                                                />
                                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                                                    <div style={{ padding: '10px', background: 'var(--color-white)', borderRadius: '50%', boxShadow: 'var(--shadow-sm)' }}>
                                                        <Download size={20} color="var(--color-slate-400)" />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-slate-700)' }}>Click to upload files</div>
                                                        <div style={{ fontSize: '11px', color: 'var(--color-slate-400)', marginTop: '2px' }}>PNG, JPG or PDF up to 5MB</div>
                                                    </div>
                                                </div>
                                            </div>

                                            {files.length > 0 && (
                                                <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {files.map((file, i) => (
                                                        <div key={i} className="card-inset" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px' }}>
                                                            <FileText size={14} color="var(--color-slate-400)" />
                                                            <div style={{ flex: 1, fontSize: '12.5px', color: 'var(--color-slate-700)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                {file.name}
                                                            </div>
                                                            <button type="button" onClick={(e) => { e.stopPropagation(); removeFile(i); }} 
                                                                style={{ border: 'none', background: 'none', color: 'var(--color-rose-500)', fontSize: '18px', cursor: 'pointer', padding: '0 4px' }}>
                                                                &times;
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                        <div className="form-field">
                                            <label className="form-label" htmlFor="notes">Clinical Notes</label>
                                            <textarea id="notes" className="form-input form-textarea" rows={4}
                                                disabled={isFormInactive}
                                                placeholder="Describe your clinical findings, assessment observations, and any relevant notes..."
                                                value={form.notes}
                                                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                                        </div>
                                        <div className="alert alert-warning">
                                            <AlertCircle size={15} style={{ flexShrink: 0 }} />
                                            <span>This evaluation is final and will directly determine the disability percentage on the official certificate.</span>
                                        </div>
                                        <button type="submit" className="btn btn-primary" disabled={submitting || isFormInactive} style={{ justifyContent: 'center' }}>
                                            {submitting ? <span className="spinner spinner-sm" /> : 'Submit Evaluation'}
                                        </button>
                                    </form>
                                </div>
                            )
                        })()}
                    </div>
                ))}
            </div>
        </DashboardLayout>
    )
}

export default CaseDetail

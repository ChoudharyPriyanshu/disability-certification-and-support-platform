import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { certificateService } from '../../services/apiServices'
import { Search, CheckCircle, XCircle, AlertTriangle, Shield, ExternalLink, RefreshCw } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

const STATUS_CONFIG = {
    VERIFIED: {
        title: 'VERIFIED',
        badgeText: 'Certificate Verified & Immutable On-Chain',
        borderColor: 'var(--color-green-300, #a7f3d0)',
        bgColor: 'var(--color-green-50, #ecfdf5)',
        textColor: 'var(--color-green-800, #065f46)',
        subTextColor: 'var(--color-green-700, #047857)',
        icon: CheckCircle,
        iconClass: 'success',
    },
    REVOKED: {
        title: 'REVOKED',
        badgeText: 'Certificate Has Been Officially Revoked',
        borderColor: '#fca5a5',
        bgColor: '#fef2f2',
        textColor: '#991b1b',
        subTextColor: '#b91c1c',
        icon: XCircle,
        iconClass: 'failure',
    },
    TAMPERED: {
        title: 'TAMPERED',
        badgeText: 'PDF Content Does Not Match Immutable Blockchain Hash',
        borderColor: '#fca5a5',
        bgColor: '#fff1f2',
        textColor: '#9f1239',
        subTextColor: '#be123c',
        icon: AlertTriangle,
        iconClass: 'failure',
    },
    HASH_MISMATCH: {
        title: 'HASH MISMATCH',
        badgeText: 'Database Hash Differs From On-Chain Hash',
        borderColor: '#fdba74',
        bgColor: '#fff7ed',
        textColor: '#9a3412',
        subTextColor: '#c2410c',
        icon: AlertTriangle,
        iconClass: 'warning',
    },
    BLOCKCHAIN_UNAVAILABLE: {
        title: 'BLOCKCHAIN UNAVAILABLE',
        badgeText: 'Polygon Amoy Node/RPC Endpoint Temporarily Unreachable',
        borderColor: '#fde047',
        bgColor: '#fefce8',
        textColor: '#854d0e',
        subTextColor: '#a16207',
        icon: RefreshCw,
        iconClass: 'warning',
    },
    NOT_FOUND: {
        title: 'NOT FOUND',
        badgeText: 'Certificate Identifier Does Not Exist in Platform Registry',
        borderColor: '#cbd5e1',
        bgColor: '#f8fafc',
        textColor: '#334155',
        subTextColor: '#475569',
        icon: XCircle,
        iconClass: 'failure',
    },
    INVALID: {
        title: 'INVALID',
        badgeText: 'Invalid or Malformed Certificate Identifier',
        borderColor: '#fca5a5',
        bgColor: '#fef2f2',
        textColor: '#991b1b',
        subTextColor: '#b91c1c',
        icon: XCircle,
        iconClass: 'failure',
    },
}

const VerifyCertificate = () => {
    const { certificateNumber } = useParams()
    const initialQuery = certificateNumber || ''

    const [query, setQuery] = useState(initialQuery)
    const [result, setResult] = useState(null)
    const [loading, setLoading] = useState(false)
    const [searched, setSearched] = useState(false)

    const runVerification = useCallback(async (searchId) => {
        const targetId = (searchId !== undefined ? searchId : query).trim()
        if (!targetId) return

        setLoading(true)
        setResult(null)
        setSearched(false)

        try {
            const { data } = await certificateService.verify(targetId)
            setResult(data)
            setSearched(true)
        } catch (err) {
            setResult({
                success: false,
                verificationStatus: 'NOT_FOUND',
                message: err.response?.data?.message || 'Certificate verification query failed.',
            })
            setSearched(true)
        } finally {
            setLoading(false)
        }
    }, [query])

    useEffect(() => {
        if (initialQuery) {
            setQuery(initialQuery)
            runVerification(initialQuery)
        }
    }, [initialQuery, runVerification])

    const handleVerify = (e) => {
        e.preventDefault()
        runVerification()
    }

    const currentStatus = result?.verificationStatus || (result?.verified ? 'VERIFIED' : 'NOT_FOUND')
    const statusCfg = STATUS_CONFIG[currentStatus] || STATUS_CONFIG.INVALID
    const StatusIcon = statusCfg.icon

    return (
        <div style={{ minHeight: '100vh', background: 'var(--color-ivory, #fafaf9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', padding: 'clamp(40px, 8vh, 80px) 24px' }}>
            {/* Header */}
            <div style={{ textAlign: 'center', marginBottom: '40px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', marginBottom: '16px' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: 'var(--color-green-800, #065f46)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Shield size={22} color="white" />
                    </div>
                    <span style={{ fontFamily: 'var(--font-serif)', fontSize: '1.125rem', fontWeight: 600, color: 'var(--color-slate-800, #1e293b)' }}>
                        SAKSHAM Public Certificate Verification
                    </span>
                </div>
                <h1 style={{ fontSize: 'clamp(1.75rem, 4vw, 2.5rem)', marginBottom: '10px', color: 'var(--color-slate-900, #0f172a)' }}>
                    Verify Disability Certificate
                </h1>
                <p style={{ color: 'var(--color-slate-500, #64748b)', fontSize: '15px', maxWidth: '520px', lineHeight: 1.6 }}>
                    Enter a Certificate ID (UDID) or scan the certificate QR code to verify its authenticity against the Polygon Amoy blockchain.
                </p>
            </div>

            {/* Search Form */}
            <div style={{ width: '100%', maxWidth: '560px' }}>
                <form onSubmit={handleVerify} style={{ display: 'flex', gap: '10px', marginBottom: '32px' }}>
                    <div style={{ flex: 1, position: 'relative' }}>
                        <Shield size={16} color="var(--color-slate-400, #94a3b8)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                        <input
                            type="text"
                            className="form-input"
                            style={{ paddingLeft: '40px', fontFamily: 'var(--font-mono, monospace)', fontSize: '13px', width: '100%', height: '46px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                            placeholder="Enter Certificate ID (e.g. UDID-17868...)"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            required
                        />
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={loading} style={{ flexShrink: 0, height: '46px', padding: '0 24px', borderRadius: '8px' }}>
                        {loading ? <span className="spinner spinner-sm" /> : <Search size={16} />}
                        Verify
                    </button>
                </form>

                {/* Result Card */}
                <AnimatePresence mode="wait">
                    {searched && result && (
                        <motion.div
                            key="result"
                            initial={{ opacity: 0, y: 16 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -16 }}
                            transition={{ duration: 0.3 }}
                        >
                            <div className="verification-result" style={{
                                borderRadius: '12px',
                                padding: '28px',
                                borderWidth: '2px',
                                borderStyle: 'solid',
                                borderColor: statusCfg.borderColor,
                                background: statusCfg.bgColor,
                                boxShadow: '0 4px 12px rgba(0,0,0,0.05)'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                                    <StatusIcon size={32} color={statusCfg.textColor} />
                                    <div>
                                        <h2 style={{
                                            fontFamily: 'var(--font-serif)',
                                            fontSize: '1.25rem',
                                            fontWeight: 700,
                                            margin: 0,
                                            color: statusCfg.textColor,
                                        }}>
                                            {statusCfg.title}
                                        </h2>
                                        <span style={{ fontSize: '12px', fontWeight: 600, color: statusCfg.subTextColor }}>
                                            {statusCfg.badgeText}
                                        </span>
                                    </div>
                                </div>

                                <p style={{ fontSize: '14px', color: statusCfg.subTextColor, marginBottom: (result.certificateId || result.data?.certificateNumber) ? '20px' : 0 }}>
                                    {result.message}
                                </p>

                                {/* Safe Metadata Table (Zero PII!) */}
                                {(result.certificateId || result.data?.certificateNumber) && (
                                    <div style={{ borderTop: `1px solid ${statusCfg.borderColor}`, paddingTop: '20px', textAlign: 'left' }}>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {[
                                                { label: 'Certificate ID', value: result.certificateId || result.data?.certificateNumber },
                                                { label: 'Disability Category', value: result.disabilityCategory || result.data?.disabilityType },
                                                { label: 'Disability Percentage', value: result.disabilityPercentage !== undefined ? `${result.disabilityPercentage}%` : (result.data?.disabilityPercentage ? `${result.data.disabilityPercentage}%` : '—') },
                                                { label: 'Issue Date', value: (result.issueDate || result.data?.issuedDate) ? new Date(result.issueDate || result.data?.issuedDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '—' },
                                                { label: 'Issuing Authority', value: result.issuingAuthority || result.data?.institution || result.data?.issuedBy },
                                                { label: 'Assessing Doctor', value: result.assessingDoctor || result.data?.doctorName || 'Medical Officer' },
                                                { label: 'Certificate Version', value: result.version || result.data?.certificateVersion || 1 },
                                                { label: 'Blockchain Network', value: result.blockchainNetwork || result.data?.blockchainNetwork || 'Polygon Amoy Testnet' },
                                                { label: 'On-Chain Status', value: result.blockchainStatus || result.data?.blockchainStatus || 'CONFIRMED' },
                                            ].map(({ label, value }) => (
                                                <div key={label} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                                                    <span style={{ width: '150px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-600, #475569)', flexShrink: 0, paddingTop: '1px' }}>
                                                        {label}
                                                    </span>
                                                    <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-slate-900, #0f172a)' }}>{value || '—'}</span>
                                                </div>
                                            ))}

                                            {/* Transaction Hash link */}
                                            {(result.transactionHash || result.data?.transactionHash || result.data?.blockchainTxHash) && (
                                                <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', marginTop: '4px' }}>
                                                    <span style={{ width: '150px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-slate-600, #475569)', flexShrink: 0, paddingTop: '2px' }}>
                                                        Transaction Hash
                                                    </span>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                                                        <a
                                                            href={`https://amoy.polygonscan.com/tx/${result.transactionHash || result.data?.transactionHash || result.data?.blockchainTxHash}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            style={{ fontSize: '12px', fontFamily: 'var(--font-mono, monospace)', color: 'var(--color-green-800, #065f46)', wordBreak: 'break-all', fontWeight: 600, textDecoration: 'underline' }}
                                                        >
                                                            {result.transactionHash || result.data?.transactionHash || result.data?.blockchainTxHash}
                                                        </a>
                                                        <ExternalLink size={12} color="var(--color-green-800, #065f46)" style={{ flexShrink: 0 }} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                <p style={{ textAlign: 'center', fontSize: '12px', color: 'var(--color-slate-400, #94a3b8)', marginTop: '32px', lineHeight: 1.6 }}>
                    SAKSHAM Disability Certificates are anchored to the Polygon Amoy Testnet.<br />
                    No personally identifiable information (PII) is exposed on-chain or in public verification outputs.
                </p>
            </div>
        </div>
    )
}

export default VerifyCertificate

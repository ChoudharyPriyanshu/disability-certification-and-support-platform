import { useEffect, useRef, useState } from 'react'
import { ShieldCheck, Upload, AlertCircle, RefreshCw, ExternalLink, CheckCircle2, FileArchive, Eye, EyeOff } from 'lucide-react'
import { aadhaarService } from '../services/apiServices'
import { validateAadhaar } from '../utils/validators'
import { CONSISTENCY_NOTE } from '../utils/aadhaarText'

/**
 * Aadhaar Paperless Offline e-KYC verification.
 *
 * The resident uploads the password-protected ZIP downloaded from UIDAI and enters the
 * Share Code. The server verifies UIDAI's digital signature; only then are details returned.
 * Nothing is verified in the browser — the file is sent once and not kept by the app.
 *
 * Props
 *  - mode: 'register' | 'profile'
 *  - reverify: profile mode, the account is already verified (wording only)
 *  - mobile: optional 10-digit mobile, compared with the hash in the file (informational)
 *  - onVerified(data): called with the API `data` on success
 *  - onReset(): called when the user discards a successful verification (register mode)
 *
 * In profile mode the applicant also types their 12-digit Aadhaar. The server checks it is
 * the number linked to the account and that its last 4 digits match the file's reference
 * ID. In register mode the same check happens on the Aadhaar field of the form.
 */

// Keep in sync with CONSENT_TEXT_VERSION (ekyc-offline-consent-v2) on the server when this text changes
const CONSENT_TEXT = 'I voluntarily consent to SAKSHAM reading my Aadhaar Paperless Offline e-KYC file to verify my identity for disability certification. I understand that my name, date of birth, gender, address, photograph and the last 4 digits of my Aadhaar will be used; that my photograph is stored encrypted and shown only to me and authorised officials; that my Share Code, full Aadhaar number and the file itself will not be stored; and that I can register without Aadhaar e-KYC by entering my details manually.'


// What to tell the user for each failure, and whether a simple retry can help
const FAILURE_HELP = {
    INVALID_SHARE_CODE: 'Check the Share Code — it is the 4-character code you chose on the UIDAI site when downloading the file.',
    INVALID_ZIP: 'Upload the ZIP exactly as downloaded from UIDAI. Do not unzip, rename or re-compress it.',
    INVALID_XML: 'The file inside the ZIP is not a UIDAI offline e-KYC file. Download a fresh one from UIDAI.',
    INVALID_SIGNATURE: 'The file could not be confirmed as issued by UIDAI. Download a fresh file directly from UIDAI and try again.',
    CERTIFICATE_NOT_VALID: 'The file\'s signature is outside UIDAI\'s certificate validity. Download a fresh file.',
    XML_TOO_OLD: 'Offline e-KYC files are only accepted for a few days after download. Download a fresh file.',
    MISSING_DATA: 'The file is missing required details. Download a fresh file from UIDAI.',
    AADHAAR_MISMATCH: 'Use the e-KYC file of the Aadhaar number linked to your account, and enter that same number.',
    INVALID_AADHAAR: 'Enter your 12-digit Aadhaar number.',
    AADHAAR_IN_USE: 'If you believe this is a mistake, contact the issuing authority.',
    CONSENT_REQUIRED: 'Tick the consent box to continue.',
    RATE_LIMITED: 'Too many attempts. Please wait 15 minutes before trying again.',
    NOT_CONFIGURED: 'Aadhaar verification is temporarily unavailable. You can continue by entering your details manually.',
}

// myAadhaar home → "Offline e-KYC" (deep links change; link the portal itself)
const UIDAI_DOWNLOAD_URL = 'https://myaadhaar.uidai.gov.in/'

const AadhaarOfflineKyc = ({ mode = 'register', reverify = false, mobile = '', onVerified, onReset }) => {
    const needsAadhaar = mode === 'profile'
    const [aadhaar, setAadhaar] = useState('')
    const [aadhaarTouched, setAadhaarTouched] = useState(false)
    const aadhaarError = needsAadhaar ? validateAadhaar(aadhaar) : ''
    const [available, setAvailable] = useState(null) // null = checking
    const [file, setFile] = useState(null)
    const [shareCode, setShareCode] = useState('')
    const [showCode, setShowCode] = useState(false)
    const [consent, setConsent] = useState(false)
    const [state, setState] = useState('idle') // idle | verifying | success | failure
    const [failure, setFailure] = useState(null) // { code, message }
    const [result, setResult] = useState(null)
    const fileInput = useRef(null)
    const statusRef = useRef(null)

    useEffect(() => {
        aadhaarService.availability()
            .then((res) => setAvailable(Boolean(res.data?.data?.available)))
            .catch(() => setAvailable(false))
    }, [])

    // Move focus to the result so screen-reader users hear the outcome
    useEffect(() => {
        if (state === 'success' || state === 'failure') statusRef.current?.focus()
    }, [state])

    const canSubmit = file && /^[A-Za-z0-9]{4}$/.test(shareCode) && consent && !aadhaarError && state !== 'verifying'

    const handleFile = (e) => {
        const f = e.target.files?.[0] || null
        setFailure(null)
        if (f && !/\.zip$/i.test(f.name)) {
            setFile(null)
            setFailure({ code: 'INVALID_ZIP', message: 'Select the .zip file downloaded from UIDAI.' })
            setState('failure')
            return
        }
        if (f && f.size > 2 * 1024 * 1024) {
            setFile(null)
            setFailure({ code: 'INVALID_ZIP', message: 'The file is too large. A UIDAI offline e-KYC ZIP is under 2 MB.' })
            setState('failure')
            return
        }
        setFile(f)
        if (state === 'failure') setState('idle')
    }

    const verify = async () => {
        if (!canSubmit) return
        setState('verifying')
        setFailure(null)
        const fd = new FormData()
        fd.append('ekycZip', file)
        fd.append('shareCode', shareCode)
        fd.append('consent', 'true')
        if (/^[6-9]\d{9}$/.test(mobile)) fd.append('mobile', mobile)
        if (needsAadhaar) fd.append('aadhaar', aadhaar)
        try {
            const res = await aadhaarService.verifyOffline(fd)
            setResult(res.data.data)
            setState('success')
            // The Share Code and file are no longer needed in the browser either
            setShareCode('')
            setAadhaar('')
            setFile(null)
            if (fileInput.current) fileInput.current.value = ''
            onVerified?.(res.data.data)
        } catch (err) {
            const data = err.response?.data || {}
            setFailure({
                code: data.code || 'UNKNOWN',
                message: data.message || 'Verification failed. Please try again.',
            })
            setState('failure')
            // A wrong Share Code is the common case: clear it so it can be re-typed
            if (data.code === 'INVALID_SHARE_CODE') setShareCode('')
        }
    }

    const reset = () => {
        setResult(null)
        setFailure(null)
        setConsent(false)
        setState('idle')
        onReset?.()
    }

    if (available === null) {
        return (
            <div className="card-inset" style={{ padding: '14px', fontSize: '13px', color: 'var(--color-slate-500)' }}>
                Checking Aadhaar e-KYC availability…
            </div>
        )
    }

    if (available === false) {
        return (
            <div className="card-inset" style={{ padding: '14px', fontSize: '13px', color: 'var(--color-slate-500)', display: 'flex', gap: '8px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>Aadhaar offline e-KYC verification is not available right now. {mode === 'register' ? 'Please enter your details manually below.' : ''}</span>
            </div>
        )
    }

    // ── Success ──
    if (state === 'success' && result) {
        const p = result.prefill || {}
        return (
            <div ref={statusRef} tabIndex={-1} role="status" aria-live="polite"
                style={{ border: '1.5px solid var(--color-green-300, #86efac)', background: 'var(--color-green-50)', borderRadius: 'var(--radius-md)', padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: 'var(--color-green-800)', marginBottom: '8px' }}>
                    <CheckCircle2 size={18} aria-hidden="true" /> UIDAI signature verified (Offline e-KYC)
                </div>
                <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                {p.photo && (
                    <img src={p.photo} alt={`Aadhaar photograph of ${p.name}`}
                        style={{ width: '72px', height: '90px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--border-color)', flexShrink: 0, background: 'white' }} />
                )}
                <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: '13px', margin: 0, flex: 1 }}>
                    <dt style={{ color: 'var(--color-slate-500)' }}>Name</dt><dd style={{ margin: 0, fontWeight: 600 }}>{p.name}</dd>
                    <dt style={{ color: 'var(--color-slate-500)' }}>Date of birth</dt><dd style={{ margin: 0 }}>{p.dateOfBirth ? new Date(`${p.dateOfBirth}T00:00:00`).toLocaleDateString('en-IN') : p.yearOfBirth ? `Year ${p.yearOfBirth}` : '—'}</dd>
                    <dt style={{ color: 'var(--color-slate-500)' }}>Gender</dt><dd style={{ margin: 0 }}>{p.gender || '—'}</dd>
                    <dt style={{ color: 'var(--color-slate-500)' }}>Aadhaar</dt><dd style={{ margin: 0, fontFamily: 'var(--font-mono)' }}>XXXX-XXXX-{p.aadhaarLast4}</dd>
                    <dt style={{ color: 'var(--color-slate-500)' }}>Address</dt><dd style={{ margin: 0 }}>{p.address || '—'}</dd>
                    {p.referenceId && (<>
                        <dt style={{ color: 'var(--color-slate-500)' }}>Reference ID</dt><dd style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: '12px', wordBreak: 'break-all' }}>{p.referenceId}</dd>
                    </>)}
                </dl>
                </div>
                {p.mobileMatched === false && (
                    <p style={{ fontSize: '12px', color: 'var(--color-amber-800, #92400e)', margin: '8px 0 0' }}>
                        Note: the phone number you entered is not the one registered with your Aadhaar. This does not stop registration.
                    </p>
                )}
                {mode === 'register' && (
                    <>
                        <p style={{ fontSize: '12px', color: 'var(--color-green-800)', margin: '8px 0 0' }}>
                            These verified details will be used for your account and locked after registration.
                            {p.dateOfBirth ? '' : ' Your file has only the year of birth — enter the full date below.'}
                            {' '}Next, enter your 12-digit Aadhaar number below — its last 4 digits must be {p.aadhaarLast4}.
                        </p>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={reset} style={{ marginTop: '8px' }}>
                            Use a different file / enter details manually
                        </button>
                    </>
                )}
            </div>
        )
    }

    // ── Form (idle / verifying / failure) ──
    return (
        <div style={{ border: '1.5px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: 'var(--color-slate-800)' }}>
                    <ShieldCheck size={17} color="var(--color-green-700)" aria-hidden="true" />
                    {reverify ? 'Re-verify with a fresh Aadhaar Offline e-KYC file' : 'Verify with Aadhaar Offline e-KYC'} {mode === 'register' && <span style={{ fontWeight: 500, color: 'var(--color-slate-400)', fontSize: '12px' }}>(optional, recommended)</span>}
                </div>
                <ol style={{ fontSize: '12.5px', color: 'var(--color-slate-600)', margin: '6px 0 0', paddingLeft: '18px', lineHeight: 1.6 }}>
                    <li>
                        Download your Offline e-KYC ZIP (&quot;Offline e-KYC&quot; on{' '}
                        <a href={UIDAI_DOWNLOAD_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--color-green-700)', fontWeight: 600 }}>
                            UIDAI (myAadhaar) <ExternalLink size={11} style={{ display: 'inline' }} aria-hidden="true" />
                        </a>), setting a 4-character Share Code.
                    </li>
                    <li>Upload the ZIP as it is (don&apos;t unzip it) and enter the same Share Code.</li>
                </ol>
            </div>

            <div className="form-field">
                <label className="form-label" htmlFor="ekyc-file">Offline e-KYC ZIP file</label>
                <input ref={fileInput} id="ekyc-file" type="file" accept=".zip,application/zip"
                    onChange={handleFile} disabled={state === 'verifying'}
                    className="sr-only" />
                <button type="button" className="btn btn-secondary btn-sm"
                    onClick={() => fileInput.current?.click()} disabled={state === 'verifying'}
                    aria-describedby="ekyc-file-name"
                    style={{ justifyContent: 'flex-start', gap: '8px' }}>
                    {file ? <FileArchive size={14} aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
                    {file ? 'Change file' : 'Choose ZIP file'}
                </button>
                <span id="ekyc-file-name" className="form-hint">{file ? file.name : 'No file selected'}</span>
            </div>

            <div className="form-field">
                <label className="form-label" htmlFor="ekyc-sharecode">Share Code</label>
                <div style={{ position: 'relative', maxWidth: '200px' }}>
                    <input id="ekyc-sharecode" type={showCode ? 'text' : 'password'} className="form-input"
                        value={shareCode} maxLength={4} autoComplete="off" inputMode="text"
                        onChange={(e) => setShareCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 4))}
                        disabled={state === 'verifying'}
                        aria-describedby="ekyc-sharecode-hint"
                        style={{ paddingRight: '40px', fontFamily: 'var(--font-mono)', letterSpacing: '0.2em' }} />
                    <button type="button" onClick={() => setShowCode((v) => !v)}
                        aria-label={showCode ? 'Hide Share Code' : 'Show Share Code'}
                        style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-slate-400)', lineHeight: 0 }}>
                        {showCode ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                </div>
                <span className="form-hint" id="ekyc-sharecode-hint">The 4-character code you set on the UIDAI site. It is not stored.</span>
            </div>

            {needsAadhaar && (
                <div className="form-field">
                    <label className="form-label" htmlFor="ekyc-aadhaar">Your 12-digit Aadhaar number</label>
                    <input id="ekyc-aadhaar" type="text" className={`form-input${aadhaarTouched && aadhaarError ? ' error' : ''}`}
                        value={aadhaar} inputMode="numeric" maxLength={12} autoComplete="off"
                        onChange={(e) => setAadhaar(e.target.value.replace(/\D/g, '').slice(0, 12))}
                        onBlur={() => setAadhaarTouched(true)}
                        disabled={state === 'verifying'}
                        aria-invalid={Boolean(aadhaarTouched && aadhaarError)}
                        aria-describedby="ekyc-aadhaar-hint"
                        style={{ maxWidth: '240px', fontFamily: 'var(--font-mono)', letterSpacing: '0.08em' }} />
                    {aadhaarTouched && aadhaarError && <p className="form-error" role="alert">{aadhaarError}</p>}
                    <span className="form-hint" id="ekyc-aadhaar-hint">
                        Must be the Aadhaar linked to your account. Checked against your account and the file, then discarded — never stored. {CONSISTENCY_NOTE}
                    </span>
                </div>
            )}

            <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '12.5px', color: 'var(--color-slate-600)', lineHeight: 1.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
                    disabled={state === 'verifying'} style={{ marginTop: '3px' }} />
                <span>{CONSENT_TEXT}</span>
            </label>

            {state === 'failure' && failure && (
                <div ref={statusRef} tabIndex={-1} className="alert alert-danger" role="alert" style={{ alignItems: 'flex-start' }}>
                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
                    <span style={{ fontSize: '13px' }}>
                        <strong>Verification failed.</strong> {failure.message}
                        {FAILURE_HELP[failure.code] && failure.message !== FAILURE_HELP[failure.code] && (
                            <span style={{ display: 'block', marginTop: '4px' }}>{FAILURE_HELP[failure.code]}</span>
                        )}
                    </span>
                </div>
            )}

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={verify} disabled={!canSubmit}
                    style={{ gap: '6px' }}>
                    {state === 'verifying' ? (
                        <><span className="spinner spinner-sm" aria-hidden="true" /> Verifying signature…</>
                    ) : state === 'failure' ? (
                        <><RefreshCw size={13} aria-hidden="true" /> Try again</>
                    ) : (
                        <><ShieldCheck size={13} aria-hidden="true" /> {reverify ? 'Re-verify Aadhaar' : 'Verify Aadhaar'}</>
                    )}
                </button>
                {!canSubmit && state !== 'verifying' && (
                    <span style={{ fontSize: '12px', color: 'var(--color-slate-400)' }}>
                        {!file ? 'Choose the ZIP file' : shareCode.length !== 4 ? 'Enter the 4-character Share Code' : aadhaarError ? 'Enter your 12-digit Aadhaar number' : !consent ? 'Tick the consent box' : ''}
                    </span>
                )}
            </div>
            <span className="sr-only" aria-live="polite">{state === 'verifying' ? 'Verifying your Aadhaar file' : ''}</span>
        </div>
    )
}

export default AadhaarOfflineKyc

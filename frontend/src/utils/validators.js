/**
 * Frontend Validation Utilities
 * Defense-in-depth — mirrors backend rules, provides instant UX feedback.
 * NEVER trust these alone — backend always re-validates.
 */

// ─── Verhoeff Checksum (Aadhaar validation) ────────────────────
const d = [
    [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],
    [3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],
    [6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],
    [9,8,7,6,5,4,3,2,1,0],
]
const p = [
    [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],
    [8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],
    [2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8],
]

const verhoeffValidate = (num) => {
    let c = 0
    const digits = String(num).split('').map(Number).reverse()
    for (let i = 0; i < digits.length; i++) {
        c = d[c][p[i % 8][digits[i]]]
    }
    return c === 0
}

// ─── Sanitize ──────────────────────────────────────────────────
export const sanitizeInput = (value) => {
    if (typeof value !== 'string') return value
    return value
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;')
        .replace(/\//g, '&#x2F;')
}

// ─── Name ──────────────────────────────────────────────────────
export const validateName = (value) => {
    if (!value || !value.trim()) return 'Full name is required'
    const trimmed = value.replace(/\s+/g, ' ').trim()
    if (trimmed.length < 2) return 'Name must be at least 2 characters'
    if (trimmed.length > 100) return 'Name cannot exceed 100 characters'
    if (!/^[a-zA-Z\s'.,-]+$/.test(trimmed)) return 'Name contains invalid characters'
    if (/^\d+$/.test(trimmed)) return 'Name cannot be numeric only'
    return ''
}

// ─── Email ─────────────────────────────────────────────────────
export const validateEmail = (value) => {
    if (!value || !value.trim()) return 'Email is required'
    const trimmed = value.trim().toLowerCase()
    // Basic email regex
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Please enter a valid email address'
    // Consecutive dots
    if (/\.\./.test(trimmed.split('@')[0])) return 'Email contains invalid consecutive dots'
    // Missing/short domain
    const domain = trimmed.split('@')[1]
    if (!domain || domain.length < 3) return 'Email has an invalid domain'
    return ''
}

// ─── Password ──────────────────────────────────────────────────
export const validatePassword = (value) => {
    if (!value) return 'Password is required'
    if (/^\s+$/.test(value)) return 'Password cannot be whitespace only'
    if (value.length < 8) return 'Password must be at least 8 characters'
    if (!/[A-Z]/.test(value)) return 'Must contain an uppercase letter'
    if (!/[a-z]/.test(value)) return 'Must contain a lowercase letter'
    if (!/\d/.test(value)) return 'Must contain a number'
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(value)) return 'Must contain a special character'
    return ''
}

/**
 * Returns password strength info for the strength meter.
 * score: 0-4, label: string, color: string
 */
export const getPasswordStrength = (value) => {
    if (!value) return { score: 0, label: '', color: '' }
    let score = 0
    if (value.length >= 8) score++
    if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++
    if (/\d/.test(value)) score++
    if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(value)) score++
    const levels = [
        { label: 'Very weak', color: 'var(--color-danger)' },
        { label: 'Weak', color: '#e07c3a' },
        { label: 'Fair', color: 'var(--color-warning)' },
        { label: 'Good', color: '#5a9e6f' },
        { label: 'Strong', color: 'var(--color-success)' },
    ]
    return { score, ...levels[score] }
}

// ─── Confirm Password ──────────────────────────────────────────
export const validateConfirmPassword = (password, confirm) => {
    if (!confirm) return 'Please confirm your password'
    if (password !== confirm) return 'Passwords do not match'
    return ''
}

// ─── Phone ─────────────────────────────────────────────────────
export const validatePhone = (value) => {
    if (!value || !value.trim()) return 'Phone number is required'
    const digits = value.trim().replace(/\D/g, '')
    if (digits.length !== 10) return 'Phone must be exactly 10 digits'
    if (!/^[6-9]/.test(digits)) return 'Phone must start with 6, 7, 8, or 9'
    return ''
}

// ─── Aadhaar ───────────────────────────────────────────────────
export const validateAadhaar = (value) => {
    if (!value || !value.trim()) return 'Aadhaar number is required'
    const digits = value.trim().replace(/\D/g, '')
    if (digits.length !== 12) return 'Aadhaar must be exactly 12 digits'
    if (!verhoeffValidate(digits)) return 'Invalid Aadhaar number'
    return ''
}

/**
 * Format Aadhaar for masked display: XXXX XXXX 1234
 */
export const maskAadhaar = (value) => {
    const digits = value.replace(/\D/g, '')
    if (digits.length <= 4) return digits
    if (digits.length <= 8) return 'X'.repeat(4) + ' ' + digits.slice(4).replace(/./g, 'X').slice(0, digits.length - 4)
    return 'XXXX XXXX ' + digits.slice(8)
}

// ─── Date of Birth ─────────────────────────────────────────────
export const getMaxDobStr = () => {
    const today = new Date()
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

export const getMinDobStr = () => {
    const today = new Date()
    const year = today.getFullYear() - 120
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

export const validateDateOfBirth = (value) => {
    if (!value) return 'Date of birth is required'
    const dob = new Date(value)
    if (isNaN(dob.getTime())) return 'Invalid date format'
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    if (dob > today) return 'Date of birth cannot be in the future'
    const minDob = new Date()
    minDob.setFullYear(today.getFullYear() - 120)
    if (dob < minDob) return 'Date of birth must be within the last 120 years'
    return ''
}

// ─── Gender ────────────────────────────────────────────────────
const VALID_GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say']

export const validateGender = (value) => {
    if (!value) return 'Gender is required'
    if (!VALID_GENDERS.includes(value)) return 'Invalid gender selection'
    return ''
}

// ─── Address ───────────────────────────────────────────────────
export const validateAddress = (value) => {
    if (!value || !value.trim()) return 'Address is required'
    const trimmed = value.trim()
    if (trimmed.length < 10) return 'Address must be at least 10 characters'
    if (trimmed.length > 500) return 'Address cannot exceed 500 characters'
    return ''
}

// ─── Validate all Step 1 fields ────────────────────────────────
export const validateStep1 = (form) => {
    return {
        name: validateName(form.name),
        email: validateEmail(form.email),
        password: validatePassword(form.password),
        confirmPassword: validateConfirmPassword(form.password, form.confirmPassword),
    }
}

// ─── Validate all Step 2 fields ────────────────────────────────
export const validateStep2 = (form) => {
    return {
        phone: validatePhone(form.phone),
        aadhaar: validateAadhaar(form.aadhaar),
        dateOfBirth: validateDateOfBirth(form.dateOfBirth),
        gender: validateGender(form.gender),
        address: validateAddress(form.address),
    }
}

// ─── Institution ───────────────────────────────────────────────
export const validateInstitution = (value) => {
    if (!value || !value.trim()) return 'Institution is required'
    const trimmed = value.replace(/\s+/g, ' ').trim()
    if (trimmed.length < 3) return 'Institution must be at least 3 characters'
    if (trimmed.length > 200) return 'Institution cannot exceed 200 characters'
    return ''
}

// ─── Designation ───────────────────────────────────────────────
export const validateDesignation = (value) => {
    if (!value || !value.trim()) return 'Designation is required'
    const trimmed = value.replace(/\s+/g, ' ').trim()
    if (trimmed.length < 2) return 'Designation must be at least 2 characters'
    if (trimmed.length > 100) return 'Designation cannot exceed 100 characters'
    return ''
}

// ─── Validate Admin registration form ──────────────────────────
export const validateAdminForm = (form) => {
    return {
        name: validateName(form.name),
        email: validateEmail(form.email),
        password: validatePassword(form.password),
        confirmPassword: validateConfirmPassword(form.password, form.confirmPassword),
        institution: validateInstitution(form.institution),
        designation: validateDesignation(form.designation),
    }
}

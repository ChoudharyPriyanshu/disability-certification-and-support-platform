/**
 * Identity fields that Aadhaar Offline e-KYC verifies, and the rules that protect them.
 *
 * Once a field is verified it is "locked": the applicant cannot change it through the
 * profile or application APIs. It changes only by re-verifying with a fresh UIDAI file
 * (same Aadhaar number) or through an audited admin correction.
 */
const { sanitize } = require('../middleware/validateRegistration');

const IDENTITY_FIELDS = ['name', 'dateOfBirth', 'gender', 'address'];
const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

/** Which profile fields a verification result actually supplies */
const verifiedFieldsFrom = (identity) => [
    identity.name && 'name',
    (identity.dateOfBirth || identity.yearOfBirth) && 'dateOfBirth',
    identity.gender && 'gender',
    identity.address && identity.address.length >= 10 && 'address',
].filter(Boolean);

const isVerified = (user) => user?.identityVerification?.status === 'VERIFIED';

/**
 * Locked fields for a user. Accounts verified before `verifiedFields` existed lock all
 * identity fields.
 */
const lockedFields = (user) => {
    if (!isVerified(user)) return [];
    const list = user.identityVerification.verifiedFields;
    return list && list.length ? [...list] : [...IDENTITY_FIELDS];
};

const dayString = (d) => {
    if (!d) return '';
    const date = new Date(d);
    return isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

/** Display form of a field value, for comparisons and the audit trail */
const fieldToString = (field, value) => {
    if (value === undefined || value === null) return '';
    if (field === 'dateOfBirth') return dayString(value);
    return String(value);
};

const sameValue = (field, a, b) => fieldToString(field, a) === fieldToString(field, b);

/**
 * Validate and normalise one identity field (same rules as registration).
 * @returns {{ value?: any, error?: string }}
 */
const normaliseIdentityField = (field, raw) => {
    switch (field) {
        case 'name': {
            const v = sanitize(String(raw ?? '').replace(/\s+/g, ' ').trim());
            if (v.length < 2 || v.length > 100 || !/^[a-zA-Z\s'.,-]+$/.test(v)) {
                return { error: 'Name must be 2–100 letters (spaces, apostrophes, dots, commas and hyphens allowed)' };
            }
            return { value: v };
        }
        case 'dateOfBirth': {
            const d = new Date(raw);
            if (!raw || isNaN(d.getTime()) || d > new Date()) return { error: 'Invalid date of birth' };
            return { value: d };
        }
        case 'gender':
            if (!GENDERS.includes(raw)) return { error: 'Invalid gender selection' };
            return { value: raw };
        case 'address': {
            const v = sanitize(String(raw ?? '').trim());
            if (v.length < 10 || v.length > 500) return { error: 'Address must be between 10 and 500 characters' };
            return { value: v };
        }
        default:
            return { error: `${field} is not an identity field` };
    }
};

/**
 * Applications copy the applicant's identity. For a verified applicant the locked fields
 * always come from the account, whatever the request body says.
 */
const applyVerifiedIdentity = (application, user) => {
    const locked = lockedFields(user);
    if (locked.includes('name')) application.applicantName = user.name;
    if (locked.includes('dateOfBirth') && user.dateOfBirth) application.dateOfBirth = user.dateOfBirth;
    if (locked.includes('gender') && user.gender) application.gender = user.gender;
    if (locked.includes('address') && user.address) application.address = user.address;
};

module.exports = {
    IDENTITY_FIELDS,
    verifiedFieldsFrom,
    isVerified,
    lockedFields,
    fieldToString,
    sameValue,
    normaliseIdentityField,
    applyVerifiedIdentity,
};

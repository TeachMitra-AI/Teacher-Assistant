// The school a sign-up lands at when no schoolCode is supplied. It must name an existing School, and this one
// already has a school_admin to review new accounts. Shared so the admin routes can't delete or re-code it.
const DEFAULT_REGISTRATION_SCHOOL_CODE = 'RAMPUR01';

module.exports = { DEFAULT_REGISTRATION_SCHOOL_CODE };

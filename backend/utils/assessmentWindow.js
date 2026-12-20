/**
 * Assessment slot window helpers.
 *
 * New schedules store absolute UTC instants (assessmentStartAt / assessmentEndAt),
 * computed in the admin's browser, so the window is the same no matter which
 * timezone the server or the users run in.
 *
 * Older records only have assessmentDate + a slot label ("10:00 AM - 11:00 AM");
 * for those we fall back to parsing the label. That fallback uses the SERVER's
 * local timezone, so run the server with TZ=Asia/Kolkata until old records are rescheduled.
 */
const DEFAULT_SLOT_MS = 60 * 60 * 1000;

const parseLegacyWindow = (dateVal, slotVal) => {
    if (!dateVal) return { startTs: null, endTs: null };
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return { startTs: null, endTs: null };

    const parseTimeOnDate = (timeStr) => {
        const m = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (!m) return null;
        let hour = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        const period = m[3]?.toUpperCase();
        if (period === 'PM' && hour < 12) hour += 12;
        if (period === 'AM' && hour === 12) hour = 0;
        const local = new Date(d);
        local.setHours(hour, min, 0, 0);
        return local.getTime();
    };

    if (slotVal && typeof slotVal === 'string') {
        const matches = slotVal.match(/\d{1,2}:\d{2}\s*(?:AM|PM)?/gi);
        if (matches && matches.length >= 2) {
            return { startTs: parseTimeOnDate(matches[0]), endTs: parseTimeOnDate(matches[1]) };
        }
        if (matches && matches.length === 1) {
            const startTs = parseTimeOnDate(matches[0]);
            return { startTs, endTs: startTs ? startTs + DEFAULT_SLOT_MS : null };
        }
    }
    const startTs = d.getTime();
    return { startTs, endTs: startTs + DEFAULT_SLOT_MS };
};

/**
 * @returns {{ startTs: number|null, endTs: number|null }} epoch milliseconds
 */
const getAssessmentWindow = (application) => {
    if (!application) return { startTs: null, endTs: null };
    const start = application.assessmentStartAt ? new Date(application.assessmentStartAt).getTime() : NaN;
    const end = application.assessmentEndAt ? new Date(application.assessmentEndAt).getTime() : NaN;
    if (!isNaN(start) && !isNaN(end)) {
        return { startTs: start, endTs: end };
    }
    return parseLegacyWindow(application.assessmentDate, application.assessmentTimeSlot);
};

/** Clear every scheduling field (used when a case moves to a new doctor). */
const clearAssessmentSchedule = (application) => {
    application.assessmentDate = undefined;
    application.assessmentTimeSlot = undefined;
    application.assessmentStartAt = undefined;
    application.assessmentEndAt = undefined;
    application.rescheduleRequest = { requested: false };
};

module.exports = { DEFAULT_SLOT_MS, getAssessmentWindow, clearAssessmentSchedule };

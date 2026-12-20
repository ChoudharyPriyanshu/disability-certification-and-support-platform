/**
 * Shared assessment timing & phase utility for User, Doctor, and Medical Authority views.
 * Ensures all three roles stay synchronized on UPCOMING, LIVE, PASSED (unattended), and COMPLETED states.
 */
export const getAssessmentRange = (dateVal, slotVal) => {
    if (!dateVal) return { startTs: null, endTs: null }
    const d = new Date(dateVal)
    if (isNaN(d.getTime())) return { startTs: null, endTs: null }

    const parseTimeOnDate = (timeStr) => {
        const timeMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
        if (!timeMatch) return null
        let hour = parseInt(timeMatch[1], 10)
        const min = parseInt(timeMatch[2], 10)
        const period = timeMatch[3]?.toUpperCase()
        if (period === 'PM' && hour < 12) hour += 12
        if (period === 'AM' && hour === 12) hour = 0
        const localDate = new Date(d)
        localDate.setHours(hour, min, 0, 0)
        return localDate.getTime()
    }

    if (slotVal && typeof slotVal === 'string') {
        const matches = slotVal.match(/\d{1,2}:\d{2}\s*(?:AM|PM)?/gi)
        if (matches && matches.length >= 2) {
            return {
                startTs: parseTimeOnDate(matches[0]),
                endTs: parseTimeOnDate(matches[1]),
            }
        }
        if (matches && matches.length === 1) {
            const startTs = parseTimeOnDate(matches[0])
            return { startTs, endTs: startTs ? startTs + 60 * 60 * 1000 : null }
        }
    }

    const startTs = d.getTime()
    return { startTs, endTs: startTs + 60 * 60 * 1000 }
}

export const getAssessmentState = (app) => {
    if (!app) {
        return { phase: 'NONE', startTs: null, endTs: null, isFuture: false, isLive: false, isPassed: false, isCompleted: false }
    }

    const isCompleted =
        ['EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED', 'DOCTOR_APPROVED', 'APPROVED'].includes(app.status) ||
        Boolean(app.doctorEvaluation?.submittedAt)

    if (!app.assessmentDate) {
        return { phase: isCompleted ? 'COMPLETED' : 'UNSCHEDULED', startTs: null, endTs: null, isFuture: false, isLive: false, isPassed: false, isCompleted }
    }

    // Prefer the absolute UTC window stored at scheduling time (same for every role and
    // timezone); fall back to parsing the slot label only for older records.
    const storedStart = app.assessmentStartAt ? new Date(app.assessmentStartAt).getTime() : NaN
    const storedEnd = app.assessmentEndAt ? new Date(app.assessmentEndAt).getTime() : NaN
    const { startTs, endTs } = (!isNaN(storedStart) && !isNaN(storedEnd))
        ? { startTs: storedStart, endTs: storedEnd }
        : getAssessmentRange(app.assessmentDate, app.assessmentTimeSlot)
    const now = Date.now()

    if (isCompleted) {
        return { phase: 'COMPLETED', startTs, endTs, isFuture: false, isLive: false, isPassed: false, isCompleted: true }
    }

    const isFuture = Boolean(startTs && startTs > now)
    const isPassed = Boolean(endTs && endTs < now)
    const isLive = Boolean(startTs && startTs <= now && (!endTs || endTs >= now))

    const phase = isFuture ? 'UPCOMING' : isPassed ? 'PASSED' : isLive ? 'LIVE' : 'UPCOMING'
    return { phase, startTs, endTs, isFuture, isLive, isPassed, isCompleted: false }
}

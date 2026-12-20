import api from './api'
import toast from 'react-hot-toast'

/**
 * Uploaded documents and certificate PDFs are no longer public static files.
 * They are served by authenticated API endpoints, so a plain <a href> cannot be
 * used (it would not carry the JWT). These helpers fetch the file with the
 * user's token and hand it to the browser as a temporary blob URL.
 */

export const applicationDocumentPath = (applicationId, docId) =>
    `/files/applications/${applicationId}/documents/${docId}`

export const evaluationEvidencePath = (applicationId, docId) =>
    `/files/applications/${applicationId}/evidence/${docId}`

export const certificateDownloadPath = (certificateId) =>
    `/certificates/${certificateId}/download`

const readBlobError = async (err) => {
    const data = err?.response?.data
    if (data instanceof Blob) {
        try {
            const parsed = JSON.parse(await data.text())
            return parsed.message
        } catch {
            return null
        }
    }
    return data?.message
}

const fetchBlobUrl = async (apiPath) => {
    const res = await api.get(apiPath, { responseType: 'blob' })
    return URL.createObjectURL(res.data)
}

/**
 * Open a protected file in a new tab. The tab is opened synchronously (inside the
 * click handler) so popup blockers allow it, then pointed at the blob once loaded.
 */
export const openProtectedFile = async (apiPath) => {
    const win = window.open('', '_blank')
    try {
        const url = await fetchBlobUrl(apiPath)
        if (win) {
            win.location.href = url
        } else {
            window.location.assign(url)
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
        if (win) win.close()
        toast.error((await readBlobError(err)) || 'Could not open file')
    }
}

/**
 * Download a protected file with the given file name.
 */
export const downloadProtectedFile = async (apiPath, filename = 'document') => {
    try {
        const url = await fetchBlobUrl(apiPath)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
        toast.error((await readBlobError(err)) || 'Could not download file')
    }
}
